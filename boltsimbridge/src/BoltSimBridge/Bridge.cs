using System.Net;
using System.Net.Http.Json;
using System.Numerics;
using System.Text.Json;
using System.Threading.Channels;
using BoltCat.Core;

namespace BoltSimBridge;

public sealed record BridgeStatus(
    bool Active, string? Client, int SampleRate, int Receivers, long RxHz, long TxHz, long? RadioHz, string? RadioMode, bool RadioConnected,
    string? RadioError, bool Ptt, bool Mox, string? TxBlocked, bool Linked, double RxPeakDb, double TxPeakDb, string[] Log,
    int? RadioS, double? SignalDbm, double RxCalDb, double RxGainDb);

/// <summary>Verbindt de nagebootste Hermes-Lite 2 met de radio (Hamlib) en de geluidskaart.</summary>
public sealed class Bridge(AudioDevices devices) : IAsyncDisposable
{
    // Op Windows houdt het lezen van de uitvoer van rigctld threads bezet. Op een pc met weinig kernen bleven er dan
    // te weinig over en haperden geluid en PTT tot er vanzelf threads bij kwamen.
    static Bridge()
    {
        ThreadPool.GetMinThreads(out int w, out int io);
        ThreadPool.SetMinThreads(Math.Max(w, Environment.ProcessorCount + 16), io);
    }

    private readonly SemaphoreSlim _gate = new(1, 1);
    private readonly Queue<string> _log = new();
    private readonly HttpClient _http = new(new SocketsHttpHandler { UseProxy = false }) { Timeout = TimeSpan.FromSeconds(2) };
    private BridgeConfig _cfg = new();
    private Hl2Server? _hl2;
    private RigController? _rig;
    private AudioStream? _in, _out;
    private NetAudio? _net;
    private RigConnectionSettings? _rigSettings;
    private RtlClient? _rtl;
    private SampleRing _ring = new();
    private CancellationTokenSource? _cts;
    private Task[] _tasks = [];
    private volatile bool _pttOn, _acceptTx, _linked, _viaTci;
    private volatile ISdrLink? _tci;     // TCI, of de CAT-poort van het programma
    private volatile string? _txBlocked;
    private volatile string? _wantedMode, _progMode;
    private long _linkTarget;    // VFO van BoltStation bij CTUN, 0 = afstemming van de HL2 volgen
    private long _linkOffset;    // verschil tussen VFO en afstemming (CW-toonhoogte)
    private long _commanded;     // laatst door het programma gevraagde frequentie
    private double _rxPeak, _txPeak;
    private double _rxGainDb;
    private LevelControl? _level;
    private readonly BandMeter _band = new();
    private Ddc _probe = new(48_000);
    private readonly List<Complex> _probeIq = [];

    /// <summary>Inkomende signalen versterken of verzwakken, ook tijdens gebruik.</summary>
    public void SetRxGain(double db) => Volatile.Write(ref _rxGainDb, db);

    /// <summary>Zet de vaste ijking gelijk aan de S-meter van de radio. Geeft de ijking, of een foutmelding.</summary>
    public (double? CalDb, string? Error) Calibrate()
    {
        if (_level is not { } l || _rig?.State is not { Connected: true } s) return (null, "Druk eerst op Start.");
        if (_pttOn) return (null, "De radio zendt.");
        if (s.StrengthDb is not { } db) return (null, "Deze radio geeft geen S-meter door via CAT.");
        if (l.Calibrate(db) is not { } cal) return (null, "Er komt geen signaal binnen.");
        cal = Math.Round(cal, 1);
        l.Set(cal);
        _cfg = _cfg with { Level = "vast", RxCalDb = cal };
        Log($"Gelijkgezet met de S-meter van de radio (ijking {cal} dB)");
        return (cal, null);
    }

    /// <summary>Meet het blok en geeft de versterking tot het niveau van een HL2.</summary>
    private double Gain(double power, bool mute)
    {
        // De testtoon hoort niet bij wat de radio ontvangt; tijdens zenden meet de radio zijn eigen signaal
        if (!mute) _level!.Update(power, _rig!.State.StrengthDb, _cfg.Level == "volg" && _cfg.RxSource != "test", _cfg.RxSource == "audio" ? 0.05 : 0.002);
        return Math.Pow(10, (_level!.CalDb + Volatile.Read(ref _rxGainDb)) / 20);
    }

    /// <summary>Alleen voor tests: zenden zonder geluidskaart, de test leest <see cref="Ring"/> zelf leeg.</summary>
    internal bool FakeOutput { get; init; }
    internal SampleRing Ring => _ring;

    public bool Active => _hl2 is not null;
    /// <summary>De RTL-SDR in deze pc is in gebruik; dan kan er niet naar sticks worden gezocht.</summary>
    public bool UsesStick => _rtl is not null && _cfg.RtlAddress.Length == 0;

    public BridgeStatus Status()
    {
        var h = _hl2; var r = _rig; var s = r?.State;
        string[] log; lock (_log) log = [.. _log];
        return new(Active, h?.Client, h?.SampleRate ?? 0, h?.Receivers ?? 0, h?.RxHz ?? 0, h?.TxHz ?? 0, r?.DisplayFrequency, s?.Mode,
            s?.Connected == true, s?.Error, _pttOn, h?.Mox == true, _txBlocked, _linked, Db(_rxPeak), Db(_txPeak), log,
            s?.Connected == true ? s.StrengthDb : null, _level is { InputDb: > -150 } l && h is not null ? Math.Round(l.SignalDbm(_rxGainDb), 1) : null, Math.Round(_level?.CalDb ?? 0, 1), _rxGainDb);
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
            _rxGainDb = cfg.RxGainDb;
            _level = new LevelControl(cfg.Level == "vast" ? cfg.RxCalDb : cfg.RxSource == "test" ? 0 : LevelControl.StartCalDb);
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
                _rigSettings = new RigConnectionSettings
                {
                    Model = cfg.RigModel, SerialPort = cfg.RigPort, Baud = cfg.Baud > 0 ? cfg.Baud : null,
                    TcpPort = cfg.RigctldPort, ExtraArgs = extra,
                };
                if (!await _rig.ConnectAsync(_rigSettings))
                    throw new InvalidOperationException(_rig.State.Error ?? "Radio verbinden mislukt");

                bool sound = cfg.RxSource is "audio" or "usbif", netIn = sound && cfg.AudioIn == NetAudio.Id, netOut = cfg.AudioOut == NetAudio.Id;
                if (netIn || netOut)
                    _net = new NetAudio(cfg.AudioNet, x => { if (netIn) captured.Writer.TryWrite(x); }, netOut ? _ring : new SampleRing(), Log);
                if (cfg.RxSource == "rtl") _rtl = new RtlClient(cfg.RtlAddress, cfg.RtlStick, cfg.RtlGainDb, cfg.RtlPpm, RtlCenter(cfg, 14_100_000), Log);
                if (sound && cfg.AudioIn.Length > 0 && !netIn)
                    _in = new AudioStream(Resolve(cfg.AudioIn, "ingang"), x => captured.Writer.TryWrite(x), null);
                if (cfg.AudioOut.Length > 0 && !netOut)
                    _out = new AudioStream(Resolve(cfg.AudioOut, "uitgang"), null, _ring);

                _cts = new CancellationTokenSource();
                var ct = _cts.Token;
                _tasks = [Task.Run(() => Guard(() => RxLoop(captured.Reader, ct), ct)), Task.Run(() => Guard(() => RadioLoop(ct), ct)), Task.Run(() => Guard(() => LinkLoop(ct), ct))];
                Log("Gestart. Verbind je SDR-programma met " + (cfg.AllowLan ? string.Join(" of ", Hl2Server.LanAddresses().Prepend("127.0.0.1 (deze pc)")) : "127.0.0.1") + " (Hermes-Lite 2).");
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
        _net?.Dispose(); _net = null;
        _rtl?.Dispose(); _rtl = null;
        _hl2?.Dispose(); _hl2 = null;
        if (_rig is not null) await _rig.DisposeAsync();
        _rig = null;
        _cts?.Dispose(); _cts = null;
        _linked = false;
        _rxPeak = _txPeak = 0;
        _level = null;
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
        // Alleen de ingestelde breedte rond de IF; de rest van het geluid (brom, spiegel) blijft buiten het filter
        bool usbIf = _cfg.RxSource == "usbif";
        var filter = usbIf ? new AnalyticFilter(Math.Max(200, _cfg.IfHz - _cfg.UsbIfWidthHz / 2.0), Math.Min(23_800, _cfg.IfHz + _cfg.UsbIfWidthHz / 2.0)) : new AnalyticFilter();
        double ifPhase = 0, ifStep = 2 * Math.PI * _cfg.IfHz / 48_000;
        long clock = Environment.TickCount64, lastAudio = clock;
        double tone = 0;
        bool missing = false;
        while (true)
        {
            short[]? x = null;
            if (_rtl is { } rtl)
            {
                using var wait = CancellationTokenSource.CreateLinkedTokenSource(ct);
                wait.CancelAfter(50);
                byte[]? b = null;
                try { b = await rtl.Blocks.ReadAsync(wait.Token); lastAudio = Environment.TickCount64; }
                catch (OperationCanceledException) when (!ct.IsCancellationRequested) { }
                if (b is not null) { WideBlock(rtl, b); continue; }
                if (Environment.TickCount64 - lastAudio < 500) continue; // daarna stilte, zodat het programma verbonden blijft
            }
            if (_in is not null || _net is not null && _cfg is { RxSource: "audio" or "usbif", AudioIn: NetAudio.Id })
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
            bool mute = _pttOn || _hl2!.Mox || side == 0 && !usbIf;
            var iq = new Complex[x.Length];
            double peak = 0;
            for (int i = 0; i < x.Length; i++)
            {
                double v = x[i] / 32768.0;
                peak = Math.Max(peak, Math.Abs(v));
                var z = filter.Next((float)v);
                if (usbIf)
                {
                    z *= Complex.FromPolarCoordinates(1, -ifPhase);
                    ifPhase = (ifPhase + ifStep) % (2 * Math.PI);
                    iq[i] = _cfg.IfInverted ? Complex.Conjugate(z) : z;
                    continue;
                }
                iq[i] = side > 0 ? z : Complex.Conjugate(z);
            }
            _rxPeak = Math.Max(peak, _rxPeak * 0.95);
            int shift = side < 0 ? _cfg.IfShiftLsb : _cfg.IfShiftUsb;
            double power = 0;
            if (usbIf)
            {
                var (low, high) = LevelControl.Passband(rig.State.Mode, side);
                power = _band.Measure(iq, low - shift, high - shift);
            }
            else foreach (var z in iq) power += (z.Real * z.Real + z.Imaginary * z.Imaginary) / iq.Length;
            double g = Gain(power, mute);
            for (int i = 0; i < iq.Length; i++) iq[i] = mute ? Complex.Zero : iq[i] * g;
            _hl2!.PushRx(iq, usbIf && dial > 0 ? dial + shift : dial);
        }
    }

    /// <summary>
    /// De RTL-SDR staat naast het signaal: in het midden van zijn spectrum zit altijd een streepje. 288 kHz ernaast past
    /// ook het breedste spectrum (384 kHz) er nog helemaal bij.
    /// </summary>
    internal const int RtlOffset = 288_000;

    internal static long RtlCenter(BridgeConfig c, long dial) => (c.IfHz > 0 ? c.IfHz : dial) + RtlOffset;

    /// <summary>Plek in het spectrum van de RTL-SDR van ontvangstfrequentie <paramref name="hz"/>, als de radio op <paramref name="dial"/> staat.</summary>
    internal static double IfPlace(BridgeConfig c, long hz, long dial, int side, long center)
    {
        int shift = side < 0 ? c.IfShiftLsb : c.IfShiftUsb;
        if (c.IfHz == 0) return hz - shift - center;
        return c.IfHz + (c.IfInverted ? -1 : 1) * (hz - shift - dial) - center;
    }

    private void WideBlock(RtlClient rtl, byte[] b)
    {
        long dial = _rig!.DisplayFrequency ?? 0;
        int side = Sideband(_rig.State.Mode, dial);
        // Aan de antenne moet de RTL-SDR zelf mee afstemmen; op de middenfrequentie blijft hij staan
        if (_cfg.IfHz == 0 && dial > 0 && Math.Abs(RtlCenter(_cfg, dial) - rtl.CenterHz) > 90_000) rtl.Tune(RtlCenter(_cfg, dial));
        int peak = 0;
        for (int i = 0; i < b.Length; i += 7) peak = Math.Max(peak, Math.Abs(2 * b[i] - 255));
        _rxPeak = Math.Max(peak / 255.0, _rxPeak * 0.95);
        bool mute = _pttOn || _hl2!.Mox || dial == 0;
        long center = rtl.CenterHz;
        bool mirror = _cfg.IfHz > 0 && _cfg.IfInverted;
        _probeIq.Clear();
        double at = IfPlace(_cfg, dial, dial, side, center);
        if (Math.Abs(at) < RtlClient.Rate / 2.0) _probe.Run(b, at, mirror, 1, _probeIq);
        var (low, high) = LevelControl.Passband(_rig.State.Mode, side);
        double gain = Gain(_band.Measure(_probeIq, low, high), mute);
        _hl2!.PushWide(b, hz => IfPlace(_cfg, hz, dial, side, center), mirror, mute ? 0 : gain);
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
        if (!_cfg.TxAllowed) return "Zenden staat uit in BoltSimBridge";
        if (_out is null && !FakeOutput && !(_net is not null && _cfg.AudioOut == NetAudio.Id)) return "Geen geluidsuitgang gekozen";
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
        bool pttReadable = false;             // Yaesu's weigeren PTT zonder het te melden; alleen teruglezen laat dat zien
        long pttSeen = 0;
        string? modeSent = null;
        bool modeAgreed = false;
        long badSince = 0, goodSince = Environment.TickCount64, nextRestart = 0;
        int restarts = 0;
        while (true)
        {
            ct.ThrowIfCancellationRequested();
            // Was de radio bij het starten uit (of BoltTRXsim nog een andere radio), dan blijft Hamlib soms voorgoed fouten
            // geven, met af en toe een verzonnen antwoord ertussen. Alleen opnieuw starten helpt.
            long at = Environment.TickCount64;
            if (rig.State is { Connected: true, Error: null }) { if (badSince != 0 && at - goodSince > 3000) { badSince = 0; restarts = 0; } }
            else { goodSince = at; if (badSince == 0) badSince = at; }
            if (badSince != 0 && at - badSince > 5000 && at > nextRestart && !_pttOn && rig.State.Error is not null)
            {
                Log("De radio reageert niet; Hamlib start opnieuw. Staat de radio aan, en klopt het model?");
                await rig.ConnectAsync(_rigSettings!, ct);
                nextRestart = Environment.TickCount64 + Math.Min(60, 10 << Math.Min(restarts++, 3)) * 1000;
                badSince = goodSince = Environment.TickCount64;
                _commanded = 0; settled = null; modeSent = null;
                continue;
            }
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
                    // Over het netwerk (wifi) komen de pakketten minder regelmatig binnen: dan 60 ms voorraad in plaats van 30
                    _ring.Prime = hl2.ClientAddress is { } ca && !Hl2Server.IsOwn(ca) ? 2880 : 1440;
                    _pttOn = true;            // eerst onthouden: ook na een half gelukt commando moet hij uit
                    if (await rig.SetPttAsync(true)) { _acceptTx = true; since = pttSeen = Environment.TickCount64; }
                    else { _txBlocked = "De radio weigert PTT; probeer PTT via RTS of DTR"; Log(_txBlocked); await PttOff(5); }
                }
            }
            else if (_pttOn)
            {
                if (mox && hl2.TxHz is > 0 and var now && now != txOn) { txOn = now; rig.TuneTo(now); }
                long on = Environment.TickCount64 - since;
                // De eerste halve seconde kan Hamlib nog zijn eigen opdracht teruggeven in plaats van de radio
                if (rig.State.Ptt && on > 500) { pttReadable = true; pttSeen = Environment.TickCount64; }
                bool late = on > _cfg.MaxTxSeconds * 1000L, refused = pttReadable && Environment.TickCount64 - pttSeen > 1500;
                if (!mox || late || refused)
                {
                    _acceptTx = false;
                    if (late) { _txBlocked = $"Zender uit: langer dan {_cfg.MaxTxSeconds} s"; Log(_txBlocked); }
                    else if (refused && mox) { _txBlocked = "De radio zendt niet (meer)"; Log(_txBlocked); }
                    if (hl2.Running && !late && !refused)
                    {
                        _ring.Drain();        // laatste audio nog uitzenden
                        for (int i = 0; i < 50 && _ring.Count > 0; i++) await Task.Delay(10, ct);
                        await Task.Delay(40, ct);
                    }
                    _ring.Clear();
                    await PttOff(5);
                    if (!mox) tried = false; // snel opnieuw zenden mag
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
                if (want is null) { modeSent = null; modeAgreed = false; }
                else if (want != modeSent) { modeSent = want; modeAgreed = false; await rig.SetModeAsync(want); }
                else if (rig.State is { Connected: true, Error: null, Mode: { } now } && Ssb(now) is { } radio)
                {
                    // Stond de radio al goed en nu in de andere zijband? Dan is er aan de radio zelf gedraaid
                    if (want.EndsWith(radio, StringComparison.Ordinal)) modeAgreed = true;
                    else if (modeAgreed && _progMode is { } prog)
                    {
                        modeAgreed = false;
                        if (await PushMode(OtherSideband(prog), ct)) modeSent = (_cfg.DataMode ? "PKT" : "") + radio;
                        await Task.Delay(300, ct); // tot het programma de nieuwe mode terugmeldt
                    }
                }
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

    // ── Koppeling met het SDR-programma: BoltStation op deze pc rechtstreeks, anders via TCI ──

    private async Task<bool> PushVfo(long hz, CancellationToken ct)
    {
        if (_tci is { } t && _viaTci) return await t.SetVfoAsync(hz, ct);
        try
        {
            using var r = await _http.PostAsJsonAsync($"http://127.0.0.1:{_cfg.BoltStationPort}/api/vfo", new { hz, receiver = 0 }, ct);
            return r.IsSuccessStatusCode;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException && !ct.IsCancellationRequested) { return false; }
    }

    private async Task<bool> PushMode(string mode, CancellationToken ct)
    {
        if (_tci is { } t && _viaTci) return await t.SetModeAsync(mode, ct);
        try
        {
            using var r = await _http.PostAsJsonAsync($"http://127.0.0.1:{_cfg.BoltStationPort}/api/mode", new { mode }, ct);
            return r.IsSuccessStatusCode;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException && !ct.IsCancellationRequested) { return false; }
    }

    private static string? Ssb(string mode) => mode.EndsWith("USB", StringComparison.OrdinalIgnoreCase) ? "USB"
        : mode.EndsWith("LSB", StringComparison.OrdinalIgnoreCase) ? "LSB" : null;

    /// <summary>Dezelfde soort mode in de andere zijband.</summary>
    internal static string OtherSideband(string mode) => mode.ToUpperInvariant() switch
    {
        "USB" => "LSB", "LSB" => "USB", "DIGU" => "DIGL", "DIGL" => "DIGU", "CWU" or "CW" => "CWL", "CWL" => "CWU", _ => "LSB",
    };

    private async Task LinkLoop(CancellationToken ct)
    {
        if (!_cfg.Link) return;
        TciTracker track = new();
        long alone = Environment.TickCount64;
        bool told = false;
        try
        {
            while (true)
            {
                var client = _hl2!.ClientAddress;
                bool ok = false;
                if (client is not null)
                {
                    if (!_viaTci && Hl2Server.IsOwn(client)) ok = await FromBoltStation(ct);
                    if (ok) await CloseTci();
                    else
                    {
                        if (_tci is null || !_tci.Address.Equals(client)) { await CloseTci(); track = new(); _tci = _cfg.CatPort > 0 ? new RigctlLink(client, _cfg.CatPort) : new TciLink(client, _cfg.TciPort); }
                        var (vfo, dds, mode) = _tci.State;
                        // Tijdens zenden staat de ontvangstfrequentie van het programma soms op die van de zender (split)
                        var r = _hl2.Mox && _viaTci ? new(true, Interlocked.Read(ref _linkTarget), Interlocked.Read(ref _linkOffset))
                            : track.Update(vfo, dds, mode, _hl2.RxHz, _hl2.TxHz, Environment.TickCount64);
                        ok = r.Linked && vfo > 0;
                        if (ok) SetLink(r.Target, r.Offset, mode);
                        _viaTci = ok;
                    }
                }
                else await CloseTci();
                if (client is null || ok) alone = Environment.TickCount64;
                else if (!told && Environment.TickCount64 - alone > 6000)
                {
                    told = true;
                    Log(_cfg.CatPort > 0 ? $"Geen antwoord op CAT-poort {_cfg.CatPort} van het SDR-programma. Staat CAT daar aan, en klopt de poort?"
                        : $"Mode en VFO zijn niet gekoppeld: het SDR-programma heeft geen TCI op poort {_cfg.TciPort}. Vul bij SparkSDR de CAT-poort in.");
                }
                if (ok != _linked)
                {
                    _linked = ok;
                    Log(!ok ? "Koppeling met het SDR-programma weg: mode en VFO-knop gaan niet meer mee"
                        : _viaTci ? $"Mode en VFO gekoppeld via {_tci!.Name} met {_tci.Address}" : "Mode en VFO gekoppeld met BoltStation");
                }
                if (!ok) { _wantedMode = null; Interlocked.Exchange(ref _linkTarget, 0); }
                await Task.Delay(ok && !_viaTci ? 150 : _tci is not null && _tci.State.Vfo > 0 ? 30 : 500, ct);
            }
        }
        finally { await CloseTci(); }
    }

    private async Task CloseTci()
    {
        _viaTci = false;
        if (_tci is { } t) { _tci = null; await t.DisposeAsync(); }
    }

    private void SetLink(long target, long offset, string? mode)
    {
        Interlocked.Exchange(ref _linkTarget, target);
        Interlocked.Exchange(ref _linkOffset, offset);
        _progMode = mode;
        _wantedMode = SsbMode(mode);
    }

    /// <summary>USB of LSB voor de radio; andere modes blijven zoals ze zijn.</summary>
    internal static string? SsbMode(string? mode) => mode?.ToUpperInvariant() switch
    {
        "USB" or "DIGU" or "CWU" or "CW" or "FREEDV" => "USB",
        "LSB" or "DIGL" or "CWL" => "LSB",
        var m => m,
    };

    private async Task<bool> FromBoltStation(CancellationToken ct)
    {
        try
        {
            using var doc = JsonDocument.Parse(await _http.GetStringAsync($"http://127.0.0.1:{_cfg.BoltStationPort}/api/state", ct));
            var s = doc.RootElement;
            if (s.GetProperty("status").GetString() != "Connected" || !IsUs(s.GetProperty("endpoint").GetString())) return false;
            long vfo = s.GetProperty("vfoHz").GetInt64(), lo = s.GetProperty("radioLoHz").GetInt64();
            bool ctun = s.GetProperty("ctunEnabled").GetBoolean();
            SetLink(ctun ? vfo : 0, ctun || lo <= 0 || Math.Abs(lo - vfo) > 2000 ? 0 : lo - vfo, s.GetProperty("mode").GetString());
            return true;
        }
        catch (Exception ex) when (ex is HttpRequestException or JsonException or KeyNotFoundException or InvalidOperationException
                                   || ex is TaskCanceledException && !ct.IsCancellationRequested) { return false; }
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
