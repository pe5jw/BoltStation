using System.Buffers.Binary;
using System.IO.Ports;
using System.Net;
using System.Net.Sockets;

namespace BoltTRXsim;

/// <summary>Een TCP-poort waarop steeds één programma tegelijk verbonden is; een nieuwe verbinding vervangt de oude.</summary>
public abstract class SimServer : IDisposable
{
    private readonly TcpListener _listener;
    private readonly CancellationTokenSource _stop = new();
    private CancellationTokenSource? _session;

    protected SimServer(int port, bool lan)
    {
        _listener = new TcpListener(lan ? IPAddress.Any : IPAddress.Loopback, port);
        _listener.Start();
        _ = Task.Run(Accept);
    }

    public int Port => ((IPEndPoint)_listener.LocalEndpoint).Port;
    public bool Connected { get; private set; }

    /// <summary>Verbreekt de verbinding, alsof de stekker eruit gaat.</summary>
    public void Drop() => _session?.Cancel();

    private async Task Accept()
    {
        while (!_stop.IsCancellationRequested)
        {
            TcpClient c;
            try { c = await _listener.AcceptTcpClientAsync(_stop.Token); }
            catch (Exception ex) when (ex is OperationCanceledException or ObjectDisposedException) { return; }
            catch (SocketException) { continue; }
            _session?.Cancel();
            var s = _session = CancellationTokenSource.CreateLinkedTokenSource(_stop.Token);
            _ = Task.Run(async () =>
            {
                using (c)
                {
                    c.NoDelay = true;
                    Connected = true;
                    try { await Serve(c.GetStream(), s.Token); }
                    catch (Exception ex) when (ex is IOException or OperationCanceledException or SocketException or ObjectDisposedException) { }
                    if (_session == s) { Connected = false; Closed(); }
                }
            });
        }
    }

    protected abstract Task Serve(Stream s, CancellationToken ct);
    protected virtual void Closed() { }

    /// <summary>Roept elke 10 ms <paramref name="block"/> aan, op de klok; loopt niet weg als de pc even bezig is.</summary>
    protected static async Task Clocked(Func<Task> block, CancellationToken ct)
    {
        long next = Environment.TickCount64;
        while (true)
        {
            ct.ThrowIfCancellationRequested();
            long now = Environment.TickCount64;
            if (now < next) { await Task.Delay((int)(next - now), ct); continue; }
            if (now - next > 500) next = now;
            next += 10;
            await block();
        }
    }

    public virtual void Dispose() { _stop.Cancel(); _listener.Dispose(); }
}

/// <summary>CAT via TCP (Hamlib neemt adres:poort als seriële poort) en desgewenst ook via een echte of virtuele COM-poort.</summary>
public sealed class CatServer : SimServer
{
    private readonly SimRadio radio;
    private readonly UdpClient _udp;

    public CatServer(SimRadio r, int port, bool lan) : base(port, lan)
    {
        radio = r;
        // Hamlib praat met een Icom op een netwerkadres via UDP in plaats van TCP
        try { _udp = new UdpClient(new IPEndPoint(lan ? IPAddress.Any : IPAddress.Loopback, Port)); }
        catch (SocketException) { Dispose(); throw; }
        if (OperatingSystem.IsWindows()) _udp.Client.IOControl(-1744830452, [0], null); // SIO_UDP_CONNRESET uit
        _ = Task.Run(Udp);
    }

    private long _udpSeen = -10_000;
    public bool Active => Connected || Environment.TickCount64 - Interlocked.Read(ref _udpSeen) < 3000;

    private async Task Udp()
    {
        var input = new List<byte>();
        while (true)
        {
            try
            {
                var p = await _udp.ReceiveAsync();
                if (radio.CatDead) continue;
                Interlocked.Exchange(ref _udpSeen, Environment.TickCount64);
                input.Clear();
                input.AddRange(p.Buffer);
                foreach (var a in Cat.For(radio).Feed(input))
                {
                    await Task.Delay(radio.Model.DelayMs);
                    // Hamlib leest byte voor byte en verliest dan de rest van een UDP-pakket: dus één byte per pakket
                    for (int i = 0; i < a.Length; i++) await _udp.SendAsync(a.AsMemory(i, 1), p.RemoteEndPoint);
                }
            }
            catch (ObjectDisposedException) { return; }
            catch (SocketException) { if (_udp.Client is null) return; await Task.Delay(20); }
        }
    }

    public override void Dispose() { base.Dispose(); _udp?.Dispose(); }

    protected override Task Serve(Stream s, CancellationToken ct) => Run(s, ct);

    public async Task RunSerial(string name, CancellationToken ct)
    {
        using var p = new SerialPort(name, radio.Model.Baud);
        p.Open();
        await Run(p.BaseStream, ct);
    }

    private async Task Run(Stream s, CancellationToken ct)
    {
        var model = radio.Model;
        var cat = Cat.For(radio);
        var buf = new byte[1024];
        var input = new List<byte>();
        while (true)
        {
            int n = await s.ReadAsync(buf, ct);
            if (n == 0) return;
            if (radio.CatDead) { input.Clear(); continue; }
            if (radio.Model != model) { model = radio.Model; cat = Cat.For(radio); input.Clear(); }
            input.AddRange(buf.AsSpan(0, n));
            foreach (var a in cat.Feed(input))
            {
                await Task.Delay(model.DelayMs, ct);
                await s.WriteAsync(a, ct);
            }
        }
    }
}

/// <summary>De geluidskabel: 48 kHz mono, 16 bit little endian, beide kanten op over één verbinding.</summary>
public sealed class AudioServer(SimRadio radio, Ether ether, TxMeter meter, int port, bool lan) : SimServer(port, lan)
{
    protected override async Task Serve(Stream s, CancellationToken ct)
    {
        using var both = CancellationTokenSource.CreateLinkedTokenSource(ct);
        var rx = Receive(s, both.Token);
        var tx = Send(s, both.Token);
        await Task.WhenAny(rx, tx);
        both.Cancel();
        await Task.WhenAll(rx, tx);
    }

    private async Task Send(Stream s, CancellationToken ct)
    {
        var synth = new RxAudio(radio, ether);
        var pcm = new short[480];
        var b = new byte[960];
        await Clocked(async () =>
        {
            synth.Next(pcm);
            for (int i = 0; i < pcm.Length; i++) BinaryPrimitives.WriteInt16LittleEndian(b.AsSpan(i * 2), pcm[i]);
            await s.WriteAsync(b, ct);
        }, ct);
    }

    private async Task Receive(Stream s, CancellationToken ct)
    {
        var b = new byte[960];
        while (true)
        {
            await s.ReadExactlyAsync(b, ct);
            var pcm = new short[480];
            for (int i = 0; i < pcm.Length; i++) pcm[i] = BinaryPrimitives.ReadInt16LittleEndian(b.AsSpan(i * 2));
            meter.Write(pcm, radio.Ptt);
        }
    }
}

/// <summary>Wat er uit de luidspreker van de radio komt.</summary>
public sealed class RxAudio(SimRadio radio, Ether ether)
{
    private readonly Mixer _mix = new(48_000, 7);
    private readonly List<Ether.Tone> _tones = [];
    private readonly float[] _re = new float[480], _im = new float[480];
    private double _dc, _agc = 0.01;

    public void Next(Span<short> pcm)
    {
        if (radio.Ptt) { pcm.Clear(); return; }
        double f = radio.Freq, t = ether.Now, outGain = Ether.Db(radio.OutputDb);
        if (radio.UsbIf && radio.Model.UsbIf)
        {
            var x = radio.If;
            double half = x.WidthHz / 2.0, c = x.Hz + radio.IfErrorHz;
            int dir = x.Inverted ? -1 : 1;
            Ether.Tones(f - half, f + half, t, 0.01, _tones);
            _mix.Render(_tones, hz => c + dir * (hz - f), _re, _im, Ether.Noise(48_000), radio.SignalDb);
            for (int i = 0; i < pcm.Length; i++) pcm[i] = (short)Math.Clamp(_re[i] * 8 * outGain * 32767, -32767, 32767);
            return;
        }
        int side = radio.Side;
        double shift = radio.Mode is "CW" or "CWR" ? 700 : 0;
        var (a, b) = radio.Passband;
        Ether.Tones(a, b, t, 0.01, _tones);
        _mix.Render(_tones, hz => side == 0 ? hz - f : side * (hz - f) + shift, _re, _im, Ether.Noise(48_000), radio.SignalDb);
        for (int i = 0; i < pcm.Length; i++)
        {
            double v = _re[i];
            if (side == 0) { v = Math.Sqrt(v * v + _im[i] * _im[i]); _dc += (v - _dc) * 0.001; v -= _dc; } // AM; FM wordt niet nagebootst
            // AGC: snel omlaag, langzaam terug; sterke en zwakke signalen klinken dus even hard
            double abs = Math.Abs(v);
            _agc = abs > _agc ? _agc + (abs - _agc) * 0.02 : Math.Max(1e-4, _agc * 0.99996);
            pcm[i] = (short)Math.Clamp(v / _agc * 0.1 * outGain * 32767, -32767, 32767);
        }
    }
}

/// <summary>Meet en bewaart wat de radio uitzendt.</summary>
public sealed class TxMeter
{
    private readonly Lock _lock = new();
    private readonly List<short> _rec = [];
    private bool _on;
    private double _peak;

    public void Write(short[] pcm, bool ptt)
    {
        lock (_lock)
        {
            if (ptt && !_on) _rec.Clear();
            _on = ptt;
            if (!ptt) { _peak *= 0.9; return; }
            foreach (var x in pcm) _peak = Math.Max(_peak * 0.99999, Math.Abs((int)x) / 32767.0);
            if (_rec.Count < 48_000 * 180) _rec.AddRange(pcm);
        }
    }

    public double PeakDb { get { lock (_lock) return _peak < 1e-5 ? -100 : Math.Round(20 * Math.Log10(_peak), 1); } }
    public double Seconds { get { lock (_lock) return Math.Round(_rec.Count / 48_000.0, 1); } }

    /// <summary>Sterkste toon in de laatste halve seconde van de uitzending, op 10 Hz nauwkeurig; 0 = stil.</summary>
    public int ToneHz()
    {
        short[] x;
        lock (_lock) { if (_rec.Count < 4800) return 0; x = [.. _rec.Skip(Math.Max(0, _rec.Count - 28_800)).Take(4800)]; }
        double best = 0, sum = 0; int hz = 0;
        foreach (var v in x) sum += (double)v * v;
        if (sum / x.Length < 100) return 0;
        for (int f = 50; f <= 4000; f += 10)
        {
            double k = 2 * Math.Cos(2 * Math.PI * f / 48_000), a = 0, b = 0;
            foreach (var v in x) (a, b) = (v + k * a - b, a);
            double p = a * a + b * b - k * a * b;
            if (p > best) { best = p; hz = f; }
        }
        return hz;
    }

    public byte[] Wav()
    {
        short[] x; lock (_lock) x = [.. _rec];
        var m = new MemoryStream();
        var w = new BinaryWriter(m);
        w.Write("RIFF"u8); w.Write(36 + x.Length * 2); w.Write("WAVEfmt "u8); w.Write(16); w.Write((short)1); w.Write((short)1);
        w.Write(48_000); w.Write(96_000); w.Write((short)2); w.Write((short)16); w.Write("data"u8); w.Write(x.Length * 2);
        foreach (var s in x) w.Write(s);
        return m.ToArray();
    }
}

/// <summary>
/// Een RTL-SDR achter het programma rtl_tcp. Hangt aan de eerste middenfrequentie van de radio; bij een radio zonder
/// middenfrequentie die je kunt aftakken (IC-7300) aan de antenne-ingang.
/// </summary>
public sealed class RtlServer(SimRadio radio, Ether ether, int port, bool lan) : SimServer(port, lan)
{
    public long CenterHz { get; private set; } = 100_000_000;
    public int Rate { get; private set; } = 2_048_000;

    protected override async Task Serve(Stream s, CancellationToken ct)
    {
        // Begroeting: "RTL0", tuner 5 = R820T, 29 versterkingsstanden
        await s.WriteAsync(new byte[] { (byte)'R', (byte)'T', (byte)'L', (byte)'0', 0, 0, 0, 5, 0, 0, 0, 29 }, ct);
        using var both = CancellationTokenSource.CreateLinkedTokenSource(ct);
        var c = Commands(s, both.Token);
        var tx = Send(s, both.Token);
        await Task.WhenAny(c, tx);
        both.Cancel();
        await Task.WhenAll(c, tx);
    }

    private async Task Commands(Stream s, CancellationToken ct)
    {
        var b = new byte[5];
        while (true)
        {
            await s.ReadExactlyAsync(b, ct);
            uint v = BinaryPrimitives.ReadUInt32BigEndian(b.AsSpan(1));
            if (b[0] == 0x01) CenterHz = v;
            else if (b[0] == 0x02 && v is > 225_000 and <= 300_000 or > 900_000 and <= 3_200_000) Rate = (int)v;
        }
    }

    private async Task Send(Stream s, CancellationToken ct)
    {
        var tones = new List<Ether.Tone>();
        int rate = 0;
        Mixer mix = null!;
        float[] re = [], im = [];
        byte[] o = [];
        await Clocked(async () =>
        {
            if (rate != Rate)
            {
                rate = Rate;
                mix = new Mixer(rate, 11);
                re = new float[rate / 100]; im = new float[re.Length]; o = new byte[re.Length * 2];
            }
            Block(ether.Now, mix, rate, tones, re, im);
            for (int i = 0; i < re.Length; i++) { o[2 * i] = U8(re[i]); o[2 * i + 1] = U8(im[i]); }
            await s.WriteAsync(o, ct);
        }, ct);
    }

    private void Block(double t, Mixer mix, int rate, List<Ether.Tone> tones, float[] re, float[] im)
    {
        var m = radio.Model;
        double c = CenterHz, half = rate / 2.0, dial = radio.Freq, err = radio.IfErrorHz;
        // Hoge kant: de lokale oscillator ligt boven het signaal, dus het spectrum staat gespiegeld
        var x = radio.If;
        bool ant = m.UsbIf;
        int dir = x.Inverted ? -1 : 1;
        Func<double, double> map = ant ? hz => hz + err - c : hz => x.Hz + err + dir * (hz - dial) - c;
        double a = ant ? c - err - half : dial + dir * (c - half - x.Hz - err), b = a + dir * rate;
        if (ant) b = a + rate;
        double low = Math.Min(a, b), high = Math.Max(a, b);
        if (!ant && x.WidthHz > 0) { low = Math.Max(low, dial - x.WidthHz / 2.0); high = Math.Min(high, dial + x.WidthHz / 2.0); }
        if (radio.Ptt || low >= high) tones.Clear(); else Ether.Tones(low, high, t, 0.01, tones);
        float g = (float)Ether.Db(radio.OutputDb), band = Ether.Noise(rate) * g;
        // De RTL-SDR ruist zelf ook, een halve stap van zijn 8 bits: bij een zwak signaal wint die ruis
        mix.Render(tones, map, re, im, MathF.Sqrt(band * band + 0.004f * 0.004f), radio.SignalDb + radio.OutputDb);
        for (int i = 0; i < re.Length; i++) { re[i] += 0.01f; im[i] += 0.01f; } // het bekende streepje in het midden
    }

    private static byte U8(float v) => (byte)Math.Clamp(127.5f + 128 * v + 0.5f, 0, 255);
}
