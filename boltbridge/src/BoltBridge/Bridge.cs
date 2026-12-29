using System.Net;
using System.Net.Http.Json;
using System.Numerics;
using System.Text.Json;
using System.Threading.Channels;
using BoltCat.Core;

namespace BoltBridge;

public sealed record BridgeStatus(
    bool Active, string? Client, int SampleRate, int Receivers, long RxHz, long TxHz, long? RadioHz, string? RadioMode, bool RadioConnected,
    string? RadioError, bool Ptt, bool Mox, string? TxBlocked, bool BoltStationLinked, double RxPeakDb, double TxPeakDb, string[] Log);

/// <summary>Verbindt de nagebootste Hermes-Lite 2 met de radio (Hamlib) en de geluidskaart.</summary>
public sealed class Bridge(AudioDevices devices) : IAsyncDisposable
{
    // Op Windows houdt het lezen van de uitvoer van rigctld threads bezet. Op een pc met weinig kernen bleven er dan
    // te weinig over en haperden geluid en PTT tot er vanzelf threads bij kwamen.
    static Bridge()
    {
        ThreadPool.GetMinThreads(out int w, out int io);
        if (Environment.GetEnvironmentVariable("BB_NOMIN") != "1") ThreadPool.SetMinThreads(Math.Max(w, Environment.ProcessorCount + 16), io);
    }

    private readonly SemaphoreSlim _gate = new(1, 1);
    private readonly Queue<string> _log = new();
    private readonly HttpClient _http = new(new SocketsHttpHandler { UseProxy = false }) { Timeout = TimeSpan.FromSeconds(2) };
    private BridgeConfig _cfg = new();
    private Hl2Server? _hl2;
    private RigController? _rig;
    private AudioStream? _in, _out;
    private SampleRing _ring = new();
    private CancellationTokenSource? _cts;
    private Task[] _tasks = [];
    private volatile bool _pttOn, _acceptTx, _linked;
    private volatile string? _txBlocked;
    private volatile string? _wantedMode;
    private long _linkTarget;    // VFO van BoltStation bij CTUN, 0 = afstemming van de HL2 volgen
    private long _linkOffset;    // verschil tussen VFO en afstemming (CW-toonhoogte)
    private long _commanded;     // laatst door het programma gevraagde frequentie
    private double _rxPeak, _txPeak;

    /// <summary>Alleen voor tests: zenden zonder geluidskaart, de test leest <see cref="Ring"/> zelf leeg.</summary>
    internal bool FakeOutput { get; init; }
    internal SampleRing Ring => _ring;

    public bool Active => _hl2 is not null;

    public BridgeStatus Status()
    {
        var h = _hl2; var r = _rig; var s = r?.State;
        string[] log; lock (_log) log = [.. _log];
        return new(Active, h?.Client, h?.SampleRate ?? 0, h?.Receivers ?? 0, h?.RxHz ?? 0, h?.TxHz ?? 0, r?.DisplayFrequency, s?.Mode,
            s?.Connected == true, s?.Error, _pttOn, h?.Mox == true, _txBlocked, _linked, Db(_rxPeak), Db(_txPeak), log);
    }

    private static double Db(double v) => v <= 1e-6 ? -120 : Math.Round(20 * Math.Log10(v), 1);

    public void Log(string m)
    {
        lock (_log)
        {
            _log.Enqueue($"{DateTime.Now:HH:mm:ss} {m}");
            while (_log.Count > 60) _log.Dequeue();
        }
    }

    // ── Starten en stoppen ───────────────────────────────────────────────

    public async Task<string?> StartAsync(BridgeConfig cfg)
    {
        await _gate.WaitAsync();
        try
        {
            await StopCore();
            _cfg = cfg;
            _commanded = _linkTarget = _linkOffset = 0;
            _wantedMode = _txBlocked = null;
            _ring = new SampleRing();
            try
            {
                var captured = Channel.CreateBounded<short[]>(new BoundedChannelOptions(20) { FullMode = BoundedChannelFullMode.DropOldest });
                _hl2 = new Hl2Server(cfg.AllowLan);
                _hl2.TxIq += OnTxIq;

                _rig = new RigController();
                _rig.Notice += Log;
                _rig.RigctldOutput += Log;
                var extra = new List<string>();
                if (cfg.Ptt != "cat") extra.AddRange(["-P", cfg.Ptt.ToUpperInvariant(), "-p", cfg.PttPort.Length > 0 ? cfg.PttPort : cfg.RigPort]);
                if (!await _rig.ConnectAsync(new RigConnectionSettings
                    {
                        Model = cfg.RigModel, SerialPort = cfg.RigPort, Baud = cfg.Baud > 0 ? cfg.Baud : null,
                        TcpPort = cfg.RigctldPort, ExtraArgs = extra,
                    }))
                    throw new InvalidOperationException(_rig.State.Error ?? "Radio verbinden mislukt");

                if (cfg.RxSource == "audio" && cfg.AudioIn.Length > 0)
                    _in = new AudioStream(Resolve(cfg.AudioIn, "ingang"), x => captured.Writer.TryWrite(x), null);
                if (cfg.AudioOut.Length > 0)
                    _out = new AudioStream(Resolve(cfg.AudioOut, "uitgang"), null, _ring);

                _cts = new CancellationTokenSource();
                var ct = _cts.Token;
                _tasks = [Task.Run(() => Guard(() => RxLoop(captured.Reader, ct), ct)), Task.Run(() => Guard(() => RadioLoop(ct), ct)), Task.Run(() => Guard(() => LinkLoop(ct), ct))];
                Log("Gestart. Verbind je SDR-programma met 127.0.0.1 (Hermes-Lite 2).");
                return null;
            }
            catch (Exception ex)
            {
                Log(ex.Message);
                await StopCore();
                return ex.Message;
            }
        }
        finally { _gate.Release(); }
    }

    /// <summary>Een onverwachte fout in een van de lussen mag de zender nooit aan laten staan.</summary>
    private async Task Guard(Func<Task> loop, CancellationToken ct)
    {
        try { await loop(); }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { }
        catch (Exception ex)
        {
            Log($"Gestopt door een fout: {ex.GetType().Name}: {ex.Message}");
            _acceptTx = false;
            _ = Task.Run(StopAsync, CancellationToken.None); // zet ook de zender uit
        }
    }

    private Hexa.NET.MiniAudio.MaDeviceId Resolve(string id, string what) =>
        devices.TryResolve(id, out var d) ? d : throw new InvalidOperationException($"Geluids{what} niet gevonden. Kies hem opnieuw.");

    public async Task StopAsync()
    {
        await _gate.WaitAsync();
        try { if (Active) Log("Gestopt"); await StopCore(); }
        finally { _gate.Release(); }
    }

    private async Task StopCore()
    {
        _acceptTx = false;
        _ring.Clear();
        _cts?.Cancel();
        try { await Task.WhenAll(_tasks); } catch (OperationCanceledException) { }
        _tasks = [];
        if (_rig is not null && _pttOn) await PttOff(5);
        _in?.Dispose(); _in = null;
        _out?.Dispose(); _out = null;
        _hl2?.Dispose(); _hl2 = null;
        if (_rig is not null) await _rig.DisposeAsync();
        _rig = null;
        _cts?.Dispose(); _cts = null;
        _linked = false;
        _rxPeak = _txPeak = 0;
    }

    // ── Ontvangen ────────────────────────────────────────────────────────

    /// <summary>Zijband van de radio: +1 = USB, -1 = LSB, 0 = geen SSB.</summary>
    internal static int Sideband(string? mode, long hz) => mode?.ToUpperInvariant() switch
    {
        null or "" => hz is > 0 and < 10_000_000 && !(hz is > 5_300_000 and < 5_500_000) ? -1 : 1, // mode onleesbaar: gebruikelijke zijband
        var m when m.EndsWith("USB", StringComparison.Ordinal) || m is "CW" or "RTTYR" || m.StartsWith("USBD", StringComparison.Ordinal) => 1,
        var m when m.EndsWith("LSB", StringComparison.Ordinal) || m is "CWR" or "RTTY" || m.StartsWith("LSBD", StringComparison.Ordinal) => -1,
        _ => 0,
    };

    private async Task RxLoop(ChannelReader<short[]> audio, CancellationToken ct)
    {
        var filter = new AnalyticFilter();
        var gain = Math.Pow(10, _cfg.RxGainDb / 20) / 32768;
        long clock = Environment.TickCount64, lastAudio = clock;
        double tone = 0;
        bool missing = false;
        while (true)
        {
            short[]? x = null;
            if (_in is not null)
            {
                using var wait = CancellationTokenSource.CreateLinkedTokenSource(ct);
                wait.CancelAfter(50);
                try { x = await audio.ReadAsync(wait.Token); lastAudio = Environment.TickCount64; }
                catch (OperationCanceledException) when (!ct.IsCancellationRequested) { }
                bool gone = Environment.TickCount64 - lastAudio > 1000;
                if (gone != missing) { missing = gone; Log(gone ? "Geen geluid meer van de ingang (kabel los?)" : "Geluidsingang werkt weer"); clock = Environment.TickCount64; }
                if (x is null && !gone) continue;
            }
            // Zonder geluidskaart, of als die wegvalt: op de klok van de pc, anders denkt het programma dat de radio weg is
            if (x is null)
            {
                long now = Environment.TickCount64;
                if (now - clock > 500) clock = now - 10;
                if (now - clock < 10) { await Task.Delay(5, ct); continue; }
                clock += 10;
                x = new short[480];
                if (_cfg.RxSource == "test")
                    for (int i = 0; i < x.Length; i++) { x[i] = (short)(3000 * Math.Sin(tone)); tone = (tone + 2 * Math.PI * 1000 / 48_000) % (2 * Math.PI); }
            }
            ct.ThrowIfCancellationRequested();

            var rig = _rig!;
            long dial = rig.DisplayFrequency ?? 0;
            int side = Sideband(rig.State.Mode, dial);
            bool mute = _pttOn || _hl2!.Mox || side == 0;
            var iq = new Complex[x.Length];
            double peak = 0;
            for (int i = 0; i < x.Length; i++)
            {
                double v = x[i] * gain;
                peak = Math.Max(peak, Math.Abs(v));
                var z = filter.Next((float)v);
                iq[i] = mute ? Complex.Zero : side > 0 ? z : Complex.Conjugate(z);
            }
            _rxPeak = Math.Max(peak, _rxPeak * 0.95);
            _hl2!.PushRx(iq, dial);
        }
    }

    // ── Zenden ───────────────────────────────────────────────────────────

    private void OnTxIq(List<Complex> iq)
    {
        if (!_acceptTx) return;
        // Bij SSB is het reële deel van de IQ de audio zelf, voor USB en voor LSB
        double gain = Math.Pow(10, _cfg.TxGainDb / 20) * 32767, peak = 0;
        var pcm = new short[iq.Count];
        for (int i = 0; i < pcm.Length; i++)
        {
            double v = iq[i].Real * gain;
            peak = Math.Max(peak, Math.Abs(v) / 32767);
            pcm[i] = (short)Math.Clamp(v, -32767, 32767);
        }
        _txPeak = Math.Max(peak, _txPeak * 0.98);
        _ring.Write(pcm);
    }

    /// <summary>Waarom zenden nu niet mag, of null.</summary>
    private string? Blocked(RigController rig)
    {
        if (!_cfg.TxAllowed) return "Zenden staat uit in BoltBridge";
        if (_out is null && !FakeOutput) return "Geen geluidsuitgang gekozen";
        if (!rig.State.Connected || rig.State.Error is not null) return "Radio reageert niet";
        var want = _wantedMode;
        if (want is not null && want != "USB" && want != "LSB") return $"Zenden in {want} kan nog niet, alleen SSB en digimodes";
        var m = rig.State.Mode?.ToUpperInvariant();
        if (m is not null && !m.EndsWith("USB", StringComparison.Ordinal) && !m.EndsWith("LSB", StringComparison.Ordinal))
            return $"De radio staat in {m}; zet hem in USB of LSB";
        if (want is not null && m is not null && !m.EndsWith(want, StringComparison.Ordinal))
            return $"De radio staat in {m}, het programma in {want}";
        return null;
    }

    private async Task<bool> PttOff(int tries)
    {
        for (int i = 0; i < tries; i++)
        {
            if (await _rig!.SetPttAsync(false)) { _pttOn = false; return true; }
            await Task.Delay(100);
        }
        Log("LET OP: de radio bevestigt het uitschakelen van de zender niet. Controleer de radio.");
        return false;
    }

    private async Task RadioLoop(CancellationToken ct)
    {
        var rig = _rig!; var hl2 = _hl2!;
        long? settled = null;
        long since = 0, knobPushed = 0, txOn = 0;
        bool tried = false;                   // deze zendbeurt is al geprobeerd of afgebroken
        string? modeSent = null;
        while (true)
        {
            ct.ThrowIfCancellationRequested();
            bool mox = hl2.Mox;               // false zodra het programma een seconde niets stuurt
            if (!mox && !_pttOn) { tried = false; _txBlocked = null; }

            if (mox && !_pttOn && !tried)
            {
                tried = true;
                _txBlocked = Blocked(rig);
                if (_txBlocked is not null) Log(_txBlocked);
                else
                {
                    // De zendfrequentie (split, CTUN) komt net na het zendbit binnen
                    await Task.Delay(60, ct);
                    long tx = hl2.TxHz;
                    if (tx > 0 && tx != rig.DisplayFrequency)
                    {
                        rig.TuneTo(tx);
                        if (!await Settle(rig, tx, ct))
                        {
                            _txBlocked = "De radio ging niet op tijd naar de zendfrequentie";
                            Log(_txBlocked);
                            _commanded = 0;
                            continue;
                        }
                    }
                    if (!hl2.Mox) { _commanded = 0; tried = false; continue; }
                    txOn = tx;
                    _ring.Clear();
                    _pttOn = true;            // eerst onthouden: ook na een half gelukt commando moet hij uit
                    if (await rig.SetPttAsync(true)) { _acceptTx = true; since = Environment.TickCount64; }
                    else { _txBlocked = "De radio weigert PTT; probeer PTT via RTS of DTR"; Log(_txBlocked); await PttOff(5); }
                }
            }
            else if (_pttOn)
            {
                if (mox && hl2.TxHz is > 0 and var now && now != txOn) { txOn = now; rig.TuneTo(now); }
                bool late = Environment.TickCount64 - since > _cfg.MaxTxSeconds * 1000L;
                if (!mox || late)
                {
                    _acceptTx = false;
                    if (late) { _txBlocked = $"Zender uit: langer dan {_cfg.MaxTxSeconds} s"; Log(_txBlocked); }
                    if (hl2.Running && !late)
                    {
                        _ring.Drain();        // laatste audio nog uitzenden
                        for (int i = 0; i < 50 && _ring.Count > 0; i++) await Task.Delay(10, ct);
                        await Task.Delay(40, ct);
                    }
                    _ring.Clear();
                    await PttOff(5);
                    if (!late) tried = false; // snel opnieuw zenden mag
                    _commanded = 0;           // na split terug naar de ontvangstfrequentie
                }
            }

            if (!_pttOn && !mox && hl2.Running)
            {
                long target = Interlocked.Read(ref _linkTarget) is > 0 and var v ? v : _linked || !_cfg.FollowTx ? hl2.RxHz : Dial(hl2.RxHz, hl2.TxHz, hl2.SampleRate);
                if (target > 0 && target != _commanded)
                {
                    _commanded = target;
                    settled = null;
                    if (target != rig.DisplayFrequency) rig.TuneTo(target);
                }
                else if (_linked && rig.State is { Connected: true, Error: null, FrequencyA: { } f } && f == rig.DisplayFrequency)
                {
                    // Eerste rustige stand na een opdracht is de basis (radio's ronden af); daarna is een verschil de knop
                    if (settled is null) settled = f;
                    else if (settled != f && Environment.TickCount64 - knobPushed > 100)
                    {
                        knobPushed = Environment.TickCount64;
                        if (await PushVfo(f - Interlocked.Read(ref _linkOffset), ct)) settled = f;
                    }
                }
                var want = _wantedMode is "USB" or "LSB" ? (_cfg.DataMode ? "PKT" : "") + _wantedMode : null;
                if (want is not null && want != modeSent) { modeSent = want; await rig.SetModeAsync(want); }
                if (want is null) modeSent = null;
            }
            await Task.Delay(10, ct);
        }
    }

    /// <summary>
    /// Veel programma's laten het midden van het spectrum staan en verschuiven alleen de VFO. Aan de HL2-kant is die
    /// VFO dan de zendfrequentie. Ligt die buiten het spectrum, dan is het split en telt de ontvangstfrequentie.
    /// </summary>
    internal static long Dial(long rx, long tx, int rate) => tx > 0 && Math.Abs(tx - rx) < rate / 2 ? tx : rx;

    private static async Task<bool> Settle(RigController rig, long hz, CancellationToken ct)
    {
        for (int i = 0; i < 150; i++)
        {
            if (Math.Abs((rig.State.FrequencyA ?? 0) - hz) <= 100) return true;
            await Task.Delay(10, ct);
        }
        return false;
    }

    // ── BoltStation (alleen als die met deze brug verbonden is) ──────────

    private async Task<bool> PushVfo(long hz, CancellationToken ct)
    {
        try
        {
            using var r = await _http.PostAsJsonAsync($"http://127.0.0.1:{_cfg.BoltStationPort}/api/vfo", new { hz, receiver = 0 }, ct);
            return r.IsSuccessStatusCode;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException && !ct.IsCancellationRequested) { return false; }
    }

    private async Task LinkLoop(CancellationToken ct)
    {
        while (_cfg.BoltStation)
        {
            bool ok = false;
            if (_hl2!.Running)
            {
                try
                {
                    using var doc = JsonDocument.Parse(await _http.GetStringAsync($"http://127.0.0.1:{_cfg.BoltStationPort}/api/state", ct));
                    var s = doc.RootElement;
                    if (s.GetProperty("status").GetString() == "Connected" && IsUs(s.GetProperty("endpoint").GetString()))
                    {
                        ok = true;
                        long vfo = s.GetProperty("vfoHz").GetInt64(), lo = s.GetProperty("radioLoHz").GetInt64();
                        bool ctun = s.GetProperty("ctunEnabled").GetBoolean();
                        Interlocked.Exchange(ref _linkTarget, ctun ? vfo : 0);
                        Interlocked.Exchange(ref _linkOffset, ctun || lo <= 0 || Math.Abs(lo - vfo) > 2000 ? 0 : lo - vfo);
                        _wantedMode = s.GetProperty("mode").GetString() switch
                        {
                            "USB" or "DIGU" or "CWU" or "FreeDv" => "USB",
                            "LSB" or "DIGL" or "CWL" => "LSB",
                            var m => m,
                        };
                    }
                }
                catch (Exception ex) when (ex is HttpRequestException or JsonException or KeyNotFoundException or InvalidOperationException
                                           || ex is TaskCanceledException && !ct.IsCancellationRequested) { }
            }
            if (ok != _linked) { _linked = ok; Log(ok ? "Gekoppeld met BoltStation" : "Koppeling met BoltStation weg"); }
            if (!ok) { _wantedMode = null; Interlocked.Exchange(ref _linkTarget, 0); }
            await Task.Delay(ok ? 150 : 1000, ct);
        }
    }

    private static bool IsUs(string? endpoint) =>
        IPEndPoint.TryParse(endpoint ?? "", out var ep) && ep.Port is 0 or Hl2Protocol.Port
        && IPEndPoint.Parse(endpoint!).Address is var a
        && (IPAddress.IsLoopback(a) || System.Net.NetworkInformation.NetworkInterface.GetAllNetworkInterfaces()
            .Any(i => i.GetIPProperties().UnicastAddresses.Any(u => u.Address.Equals(a))));

    public async ValueTask DisposeAsync()
    {
        await StopAsync();
        _http.Dispose();
    }
}
