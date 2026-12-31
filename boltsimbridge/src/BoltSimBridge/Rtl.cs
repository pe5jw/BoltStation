using System.Buffers.Binary;
using System.Net.Sockets;
using System.Numerics;
using System.Threading.Channels;

namespace BoltSimBridge;

/// <summary>
/// Een RTL-SDR in deze pc (via het meegeleverde rtl_tcp) of via een rtl_tcp ergens in het netwerk. Verbindt vanzelf
/// opnieuw als de verbinding wegvalt.
/// </summary>
public sealed class RtlClient : IDisposable
{
    /// <summary>Past door 3, 6, 12 en 24 op 384, 192, 96 en 48 kHz.</summary>
    public const int Rate = 1_152_000;
    public const int Block = Rate / 100;

    private readonly string _address, _stick;
    private readonly int _ppm;
    private readonly Task _run;
    private bool _v4;
    private readonly double _gainDb;
    private readonly Action<string> _log;
    private readonly CancellationTokenSource _stop = new();
    private readonly Channel<byte[]> _blocks = Channel.CreateBounded<byte[]>(new BoundedChannelOptions(20) { FullMode = BoundedChannelFullMode.DropOldest });
    private readonly Lock _lock = new();
    private NetworkStream? _stream;
    private long _center;

    /// <param name="address">Adres van rtl_tcp, of leeg voor een stick in deze pc.</param>
    /// <param name="stick">Welke stick, of leeg voor de eerste.</param>
    public RtlClient(string address, string stick, double gainDb, int ppm, long centerHz, Action<string> log)
    {
        _address = address;
        _stick = stick;
        _ppm = ppm;
        _gainDb = gainDb;
        _center = centerHz;
        _log = log;
        _run = Task.Run(Run);
    }

    /// <summary>Blokken van 10 ms: I en Q om en om, 8 bit zonder teken.</summary>
    public ChannelReader<byte[]> Blocks => _blocks.Reader;
    public bool Connected { get; private set; }
    public long CenterHz => Interlocked.Read(ref _center);

    public void Tune(long hz)
    {
        lock (_lock)
        {
            Interlocked.Exchange(ref _center, hz);
            if (_stream is not null) SendTune(_stream);
        }
    }

    private void SendTune(NetworkStream s)
    {
        // Onder 24 MHz kan de tuner niet: dan direct op de Q-ingang (RTL-SDR Blog V3 en dergelijke)
        Send(s, 0x09, CenterHz < 24_000_000 && !_v4 ? 2u : 0u);
        Send(s, 0x01, (uint)CenterHz);
    }

    private static void Send(NetworkStream s, byte cmd, uint value)
    {
        var b = new byte[5];
        b[0] = cmd;
        BinaryPrimitives.WriteUInt32BigEndian(b.AsSpan(1), value);
        try { s.Write(b); } catch (Exception ex) when (ex is IOException or ObjectDisposedException) { }
    }

    private async Task Run()
    {
        string? last = null;
        var ct = _stop.Token;
        while (!ct.IsCancellationRequested)
        {
            string error;
            RtlProcess? own = null;
            try
            {
                if (_address.Length == 0) own = await RtlProcess.StartAsync(_stick, ct);
                var (host, port) = own is null ? Net.Split(_address, 1234) : ("127.0.0.1", own.Port);
                using var tcp = new TcpClient { NoDelay = true };
                using (var t = CancellationTokenSource.CreateLinkedTokenSource(ct)) { t.CancelAfter(3000); await tcp.ConnectAsync(host, port, t.Token); }
                var s = tcp.GetStream();
                var head = new byte[12];
                using (var t = CancellationTokenSource.CreateLinkedTokenSource(ct)) { t.CancelAfter(3000); await s.ReadExactlyAsync(head, t.Token); }
                if (!head.AsSpan(0, 4).SequenceEqual("RTL0"u8)) throw new IOException("dit is geen rtl_tcp");
                lock (_lock)
                {
                    _v4 = own?.IsV4 == true;
                    Send(s, 0x02, Rate);
                    if (_ppm != 0) Send(s, 0x05, unchecked((uint)_ppm));
                    Send(s, 0x03, _gainDb > 0 ? 1u : 0u);
                    if (_gainDb > 0) Send(s, 0x04, (uint)Math.Round(_gainDb * 10));
                    Send(s, 0x08, 0);
                    _stream = s;
                    SendTune(s);
                }
                Connected = true;
                last = null;
                _log("RTL-SDR verbonden");
                while (true)
                {
                    var b = new byte[Block * 2];
                    using var t = CancellationTokenSource.CreateLinkedTokenSource(ct);
                    t.CancelAfter(2000);
                    await s.ReadExactlyAsync(b, t.Token);
                    _blocks.Writer.TryWrite(b);
                }
            }
            catch (Exception ex) when (ex is IOException or SocketException or OperationCanceledException)
            {
                error = ex is OperationCanceledException ? "geen antwoord" : ex.Message;
            }
            finally
            {
                lock (_lock) _stream = null;
                Connected = false;
                own?.Dispose();
            }
            if (ct.IsCancellationRequested) return;
            if (error != last) _log(_address.Length == 0 ? $"RTL-SDR: {error}" : $"RTL-SDR ({_address}) niet bereikbaar: {error}. Draait rtl_tcp?");
            last = error;
            try { await Task.Delay(2000, ct); } catch (OperationCanceledException) { return; }
        }
    }

    /// <summary>Wacht tot rtl_tcp gestopt is: anders is de stick bij een nieuwe start nog bezet.</summary>
    public void Dispose()
    {
        _stop.Cancel();
        _run.Wait(4000);
    }
}

public static class Net
{
    public static (string Host, int Port) Split(string address, int port)
    {
        int i = address.LastIndexOf(':');
        return i > 0 && int.TryParse(address[(i + 1)..], out int p) && p is > 0 and < 65536 ? (address[..i], p) : (address, port);
    }
}

/// <summary>Haalt uit breed IQ van de RTL-SDR één ontvanger van 48, 96, 192 of 384 kHz.</summary>
public sealed class Ddc
{
    private const int TapsPerPhase = 32;
    private readonly float[] _h, _re, _im; // historie dubbel geschreven: altijd een aaneengesloten venster
    private readonly int _taps, _factor;
    private int _pos, _count;
    private double _phase;

    public Ddc(int rate)
    {
        OutRate = rate;
        _factor = RtlClient.Rate / rate;
        _taps = TapsPerPhase * _factor;
        _h = new float[_taps]; _re = new float[_taps * 2]; _im = new float[_taps * 2];
        double sum = 0;
        for (int i = 0; i < _taps; i++)
        {
            double n = i - (_taps - 1) / 2.0, fc = 0.46 / _factor;
            double w = 0.42 - 0.5 * Math.Cos(2 * Math.PI * i / (_taps - 1)) + 0.08 * Math.Cos(4 * Math.PI * i / (_taps - 1));
            sum += _h[i] = (float)(Math.Sin(2 * Math.PI * fc * n) / (Math.PI * n) * w);
        }
        for (int i = 0; i < _taps; i++) _h[i] /= (float)sum;
    }

    public int OutRate { get; }

    /// <param name="hz">Plek in het RTL-spectrum die op 0 Hz moet komen.</param>
    /// <param name="mirror">Spectrum terugspiegelen.</param>
    public void Run(ReadOnlySpan<byte> iq, double hz, bool mirror, double gain, List<Complex> output)
    {
        double step = -2 * Math.PI * hz / RtlClient.Rate;
        double c = Math.Cos(_phase), s = Math.Sin(_phase), dc = Math.Cos(step), ds = Math.Sin(step);
        int n = iq.Length / 2;
        for (int k = 0; k < n; k++)
        {
            double i = (iq[2 * k] - 127.5) / 128, q = (iq[2 * k + 1] - 127.5) / 128;
            _re[_pos] = _re[_pos + _taps] = (float)(i * c - q * s);
            _im[_pos] = _im[_pos + _taps] = (float)(i * s + q * c);
            (c, s) = (c * dc - s * ds, c * ds + s * dc);
            if (++_pos == _taps) _pos = 0;
            if (++_count < _factor) continue;
            _count = 0;
            double re = Dot(_re.AsSpan(_pos, _taps)) * gain, im = Dot(_im.AsSpan(_pos, _taps)) * gain;
            output.Add(new Complex(re, mirror ? -im : im));
        }
        _phase = Math.IEEERemainder(_phase + step * n, 2 * Math.PI);
    }

    private float Dot(ReadOnlySpan<float> a)
    {
        var sum = Vector<float>.Zero;
        int i = 0;
        for (; i <= a.Length - Vector<float>.Count; i += Vector<float>.Count) sum += new Vector<float>(a[i..]) * new Vector<float>(_h.AsSpan(i));
        float r = Vector.Sum(sum);
        for (; i < a.Length; i++) r += a[i] * _h[i];
        return r;
    }
}
