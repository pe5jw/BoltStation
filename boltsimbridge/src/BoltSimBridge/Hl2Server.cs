using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Numerics;

namespace BoltSimBridge;

/// <summary>
/// De UDP-kant: beantwoordt zoeken, start en stop, ontvangt instellingen en zend-IQ, en verstuurt
/// ontvangst-IQ. Eén programma tegelijk. Standaard alleen voor programma's op deze pc.
/// </summary>
public sealed class Hl2Server : IDisposable
{
    public static readonly TimeSpan LinkTimeout = TimeSpan.FromMilliseconds(1000);

    private readonly Socket _socket;
    private readonly bool _allowLan;
    private readonly Thread _thread;
    private readonly Lock _lock = new();
    private readonly Hl2Commands _cmd = new();
    private readonly List<Complex> _txIq = new(256);
    private volatile bool _stop;
    private IPEndPoint? _client, _sender;
    private long _lastPacket;
    private static readonly Lock OwnLock = new();
    private static HashSet<IPAddress> _own = [];
    private static long _ownRead = -60_000;

    // zendkant van de ontvangst-IQ
    private Upsampler _up = new(1);
    private readonly List<Complex> _pending = new(4096);
    private readonly double[] _phase = new double[Hl2Protocol.MaxReceivers];
    private readonly byte[] _packet = new byte[Hl2Protocol.PacketLength];
    private uint _seq;
    private Ddc[] _ddc = [];
    private List<Complex>[] _wide = [];

    /// <summary>Zend-IQ van het programma, 48 kHz, op de ontvangstthread. De lijst wordt hergebruikt.</summary>
    public event Action<List<Complex>>? TxIq;

    public Hl2Server(bool allowLan, int port = Hl2Protocol.Port)
    {
        _allowLan = allowLan;
        _socket = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp) { ReceiveBufferSize = 1 << 20, ReceiveTimeout = 200 };
        if (OperatingSystem.IsWindows()) _socket.IOControl(-1744830452, [0], null); // SIO_UDP_CONNRESET uit
        try { _socket.Bind(new IPEndPoint(IPAddress.Any, port)); }
        catch (SocketException ex)
        {
            _socket.Dispose();
            throw new InvalidOperationException($"UDP-poort {port} is bezet. Draait BoltSimBridge al, of een ander programma dat een HPSDR-radio nabootst?", ex);
        }
        _thread = new Thread(Receive) { IsBackground = true, Name = "hl2-udp" };
        _thread.Start();
    }

    public bool Running { get { lock (_lock) return Alive(); } }
    public string? Client { get { lock (_lock) return Alive() ? _client!.ToString() : null; } }
    public IPAddress? ClientAddress { get { lock (_lock) return Alive() ? _client!.Address : null; } }
    public bool Mox { get { lock (_lock) return Alive() && _cmd.Mox; } }
    public long RxHz { get { lock (_lock) return Alive() ? _cmd.RxHz[0] : 0; } }
    public long TxHz { get { lock (_lock) return Alive() ? _cmd.TxHz : 0; } }
    public int SampleRate { get { lock (_lock) return _cmd.SampleRate; } }
    public int Receivers { get { lock (_lock) return _cmd.Receivers; } }

    private double Lna => Math.Pow(10, (_cmd.LnaDb - Hl2Commands.DefaultLnaDb) / 20.0);

    private bool Alive() => _client is not null && Environment.TickCount64 - _lastPacket < LinkTimeout.TotalMilliseconds;

    private void Receive()
    {
        var buf = new byte[2048];
        EndPoint from = new IPEndPoint(IPAddress.Any, 0);
        while (!_stop)
        {
            int n;
            try { n = _socket.ReceiveFrom(buf, ref from); }
            catch (SocketException ex) when (ex.SocketErrorCode is SocketError.TimedOut or SocketError.ConnectionReset or SocketError.WouldBlock or SocketError.MessageSize) { continue; }
            catch (Exception) when (_stop) { return; }
            catch (SocketException) { Thread.Sleep(50); continue; }
            var ep = (IPEndPoint)from;
            if (!Allowed(ep.Address)) continue;
            Handle(buf.AsSpan(0, n), ep);
        }
    }

    private void Handle(ReadOnlySpan<byte> p, IPEndPoint ep)
    {
        bool tx = false;
        lock (_lock)
        {
            bool mine = _client is not null && _client.Equals(ep);
            if (Hl2Protocol.IsDiscovery(p))
            {
                Send(Hl2Protocol.DiscoveryReply(Alive() && !mine), ep);
                return;
            }
            if (Hl2Protocol.IsStartStop(p))
            {
                if ((p[3] & 1) != 0)
                {
                    if (Alive() && !mine) return; // bezet
                    if (!mine) { _seq = 0; _cmd.Mox = false; _pending.Clear(); }
                    _client = new IPEndPoint(ep.Address, ep.Port);
                    _lastPacket = Environment.TickCount64;
                }
                else if (mine) { _client = null; _cmd.Mox = false; }
                return;
            }
            // Instellingen komen vaak al vóór het startcommando; pas na start telt het als verbinding
            if (_client is not null && !mine && Alive()) return;
            // Een ander programma begint met de gewone voorversterking, niet met die van het vorige
            if (Hl2Protocol.IsData(p) && !ep.Equals(_sender)) { _sender = new IPEndPoint(ep.Address, ep.Port); _cmd.LnaDb = Hl2Commands.DefaultLnaDb; }
            _txIq.Clear();
            if (!Hl2Protocol.ParseData(p, _cmd, _txIq)) return;
            if (!mine) { _cmd.Mox = false; return; }
            _lastPacket = Environment.TickCount64;
            tx = _txIq.Count > 0;
        }
        if (tx) TxIq?.Invoke(_txIq);
    }

    /// <summary>
    /// Ontvangst: 48 kHz IQ waarin 0 Hz de frequentie <paramref name="dialHz"/> is. Elke ontvanger van
    /// het programma krijgt het op de goede plek in zijn eigen spectrum.
    /// </summary>
    public void PushRx(ReadOnlySpan<Complex> iq, long dialHz)
    {
        lock (_lock)
        {
            if (!Alive()) { _pending.Clear(); return; }
            int factor = _cmd.SampleRate / 48_000;
            if (_up.Factor != factor) { _up = new Upsampler(factor); _pending.Clear(); }
            double lna = Lna;
            foreach (var x in iq) _up.Next(x * lna, _pending);

            foreach (var w in _wide) w.Clear(); // resten van voor de RTL-SDR wegviel
            int rx = _cmd.Receivers, per = Hl2Protocol.SamplesPerPacket(rx), used = 0;
            var block = new Complex[rx * per];
            while (_pending.Count - used >= per)
            {
                for (int r = 0; r < rx; r++)
                {
                    long lo = _cmd.RxHz[r];
                    double offset = dialHz > 0 && lo > 0 ? dialHz - lo : 0;
                    bool visible = Math.Abs(offset) < _cmd.SampleRate / 2.0;
                    double step = 2 * Math.PI * offset / _cmd.SampleRate;
                    for (int s = 0; s < per; s++)
                    {
                        block[r * per + s] = visible ? _pending[used + s] * Complex.FromPolarCoordinates(1, _phase[r]) : Complex.Zero;
                        _phase[r] = Math.IEEERemainder(_phase[r] + step, 2 * Math.PI);
                    }
                }
                Hl2Protocol.BuildRx(_packet, _seq++, rx, block, _cmd.PendingAck);
                _cmd.PendingAck = null;
                Send(_packet, _client!);
                used += per;
            }
            _pending.RemoveRange(0, used);
        }
    }

    /// <summary>
    /// Ontvangst van een breed spectrum (RTL-SDR op de middenfrequentie, blokken van 10 ms). <paramref name="place"/>
    /// geeft voor een ontvangstfrequentie de plek in dat spectrum.
    /// </summary>
    public void PushWide(ReadOnlySpan<byte> iq, Func<long, double> place, bool mirror, double gain)
    {
        lock (_lock)
        {
            _pending.Clear();
            if (!Alive()) { foreach (var w in _wide) w.Clear(); return; }
            int rx = _cmd.Receivers, per = Hl2Protocol.SamplesPerPacket(rx), rate = _cmd.SampleRate, used = 0;
            if (_ddc.Length != rx || _ddc[0].OutRate != rate)
            {
                _ddc = [.. Enumerable.Range(0, rx).Select(_ => new Ddc(rate))];
                _wide = [.. Enumerable.Range(0, rx).Select(_ => new List<Complex>())];
            }
            gain *= Lna;
            for (int r = 0; r < rx; r++)
            {
                double hz = _cmd.RxHz[r] > 0 ? place(_cmd.RxHz[r]) : double.NaN;
                bool visible = Math.Abs(hz) < RtlClient.Rate / 2.0;
                _ddc[r].Run(iq, visible ? hz : 0, mirror, visible ? gain : 0, _wide[r]);
            }
            var block = new Complex[rx * per];
            while (_wide[0].Count - used >= per)
            {
                for (int r = 0; r < rx; r++) _wide[r].CopyTo(used, block, r * per, per);
                Hl2Protocol.BuildRx(_packet, _seq++, rx, block, _cmd.PendingAck);
                _cmd.PendingAck = null;
                Send(_packet, _client!);
                used += per;
            }
            foreach (var w in _wide) w.RemoveRange(0, used);
        }
    }

    private void Send(byte[] data, IPEndPoint ep)
    {
        try { _socket.SendTo(data, ep); }
        catch (Exception ex) when (ex is SocketException or ObjectDisposedException) { /* programma weg: de timeout ruimt op */ }
    }

    private bool Allowed(IPAddress ip) => _allowLan || IsOwn(ip);

    /// <summary>Is dit adres van deze pc zelf?</summary>
    public static bool IsOwn(IPAddress ip)
    {
        if (IPAddress.IsLoopback(ip)) return true;
        lock (OwnLock)
        {
            if (Environment.TickCount64 - _ownRead > 10_000)
            {
                _ownRead = Environment.TickCount64;
                try { _own = [.. Addresses()]; } catch (NetworkInformationException) { }
            }
            return _own.Contains(ip);
        }
    }

    private static IEnumerable<IPAddress> Addresses() => NetworkInterface.GetAllNetworkInterfaces()
        .Where(i => i.OperationalStatus == OperationalStatus.Up).SelectMany(i => i.GetIPProperties().UnicastAddresses).Select(a => a.Address);

    /// <summary>IPv4-adressen waarop andere computers deze pc kunnen bereiken.</summary>
    public static string[] LanAddresses()
    {
        try
        {
            return [.. Addresses().Where(a => a.AddressFamily == AddressFamily.InterNetwork && !IPAddress.IsLoopback(a)
                && a.GetAddressBytes() is not [169, 254, ..]).Select(a => a.ToString()).Distinct()];
        }
        catch (NetworkInformationException) { return []; }
    }

    public void Dispose()
    {
        _stop = true;
        _socket.Dispose();
        _thread.Join(1000);
    }
}
