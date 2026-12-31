using System.Buffers.Binary;
using System.Net;
using System.Net.Sockets;
using System.Numerics;
using BoltSimBridge;
using BoltCat.Core;

[assembly: CollectionBehavior(DisableTestParallelization = true)]

namespace BoltSimBridge.Tests;

internal sealed class Release(ManualResetEvent free) : IAsyncDisposable
{
    public ValueTask DisposeAsync() { free.Set(); return ValueTask.CompletedTask; }
}

/// <summary>Een SDR-programma: praat protocol 1 tegen de nagebootste Hermes-Lite 2.</summary>
internal sealed class FakeSdr : IDisposable
{
    public readonly UdpClient Udp = new(new IPEndPoint(IPAddress.Loopback, 0));
    private uint _seq;
    private double _t;
    public FakeSdr() => Udp.Client.ReceiveTimeout = 1000;
    public void Command(byte start) { var b = new byte[64]; b[0] = 0xEF; b[1] = 0xFE; b[2] = 4; b[3] = start; Udp.Send(b, 64, "127.0.0.1", 1024); }

    /// <param name="toneHz">Zendtoon boven (+) of onder (-) de draaggolf.</param>
    public void Send(int addr, uint data, bool mox = false, double toneHz = 0, bool request = false)
    {
        var p = new byte[1032];
        p[0] = 0xEF; p[1] = 0xFE; p[2] = 1; p[3] = 2;
        BinaryPrimitives.WriteUInt32BigEndian(p.AsSpan(4), _seq++);
        for (int f = 0; f < 2; f++)
        {
            var u = p.AsSpan(8 + f * 512, 512);
            u[0] = u[1] = u[2] = 0x7F;
            u[3] = (byte)(addr << 1 | (mox ? 1 : 0) | (request ? 0x80 : 0));
            BinaryPrimitives.WriteUInt32BigEndian(u[4..], data);
            for (int i = 8; i < 512; i += 8, _t += 1.0 / 48_000)
            {
                double a = 2 * Math.PI * toneHz * _t;
                BinaryPrimitives.WriteInt16BigEndian(u[(i + 4)..], (short)(16000 * Math.Cos(a)));
                BinaryPrimitives.WriteInt16BigEndian(u[(i + 6)..], (short)(-16000 * Math.Sin(a)));
            }
        }
        Udp.Send(p, p.Length, "127.0.0.1", 1024);
    }

    public byte[] Receive() { IPEndPoint? ep = null; return Udp.Receive(ref ep); }

    public List<Complex> Iq(int count, int receivers, int rx, Action? keepAlive = null)
    {
        var l = new List<Complex>();
        while (l.Count < count)
        {
            var p = Receive();
            if (p.Length != 1032) continue;
            keepAlive?.Invoke();
            for (int f = 0; f < 2; f++)
                for (int s = 0; s < 504 / (receivers * 6 + 2); s++)
                {
                    int o = 8 + f * 512 + 8 + s * (receivers * 6 + 2) + rx * 6;
                    l.Add(new Complex(I24(p, o), -I24(p, o + 3)));
                }
        }
        return l;
    }

    private static double I24(byte[] p, int o) => ((sbyte)p[o] << 16 | p[o + 1] << 8 | p[o + 2]) / 8388608.0;
    public void Dispose() { Command(0); Udp.Dispose(); }
}

public class Tests
{
    /// <summary>Sterkte in dB van één frequentie.</summary>
    internal static double Level(IReadOnlyList<Complex> x, double hz, double rate)
    {
        Complex s = 0; double w = 0;
        for (int i = 0; i < x.Count; i++)
        {
            double h = 0.5 - 0.5 * Math.Cos(2 * Math.PI * i / x.Count);
            s += x[i] * h * Complex.FromPolarCoordinates(1, -2 * Math.PI * hz * i / rate); w += h;
        }
        return 20 * Math.Log10(s.Magnitude / w + 1e-9);
    }

    [Theory]
    [InlineData(300)]
    [InlineData(1000)]
    [InlineData(2900)]
    public void AnalytischFilter_OnderdruktDeSpiegel(double hz)
    {
        var f = new AnalyticFilter();
        var o = Enumerable.Range(0, 9600).Select(i => f.Next((float)Math.Cos(2 * Math.PI * hz * i / 48_000))).Skip(2400).ToList();
        Assert.InRange(Level(o, hz, 48_000), -6.5, -5.5);
        Assert.True(Level(o, -hz, 48_000) < -50);
    }

    [Theory]
    [InlineData("USB", 7_100_000, 1)]
    [InlineData("PKTUSB", 7_100_000, 1)]
    [InlineData("PKTLSB", 14_100_000, -1)]
    [InlineData("FM", 14_100_000, 0)]
    [InlineData(null, 7_100_000, -1)]
    [InlineData(null, 5_360_000, 1)]
    [InlineData(null, 14_100_000, 1)]
    public void Zijband(string? mode, long hz, int side) => Assert.Equal(side, Bridge.Sideband(mode, hz));

    [Theory]
    [InlineData(1, 126)]
    [InlineData(2, 72)]
    [InlineData(4, 38)]
    public void SamplesPerPakket(int rx, int n) => Assert.Equal(n, Hl2Protocol.SamplesPerPacket(rx));

    [Fact]
    public void Zoeken_BezetEnInstellingen()
    {
        using var srv = new Hl2Server(false);
        using var a = new FakeSdr(); using var b = new FakeSdr();
        var find = new byte[63]; find[0] = 0xEF; find[1] = 0xFE; find[2] = 2;
        a.Udp.Send(find, 63, "127.0.0.1", 1024);
        var r = a.Receive();
        Assert.Equal([0xEF, 0xFE, 2], r[..3]); Assert.Equal(6, r[10]);
        a.Send(2, 7_100_000); a.Command(1); a.Send(0, 0x0200_0000 | 1 << 3); Thread.Sleep(100);
        Assert.Equal((192_000, 2, 7_100_000L), (srv.SampleRate, srv.Receivers, srv.RxHz));
        b.Udp.Send(find, 63, "127.0.0.1", 1024);
        Assert.Equal(3, b.Receive()[2]);
        b.Command(1); b.Send(2, 14_000_000, mox: true); Thread.Sleep(100);
        Assert.Equal(7_100_000, srv.RxHz); Assert.False(srv.Mox);
    }

    [Fact]
    public void ZendstandVanHetProgramma_KomtNietTerugAlsPttIngang()
    {
        using var srv = new Hl2Server(false);
        using var a = new FakeSdr();
        a.Command(1); a.Send(2, 7_100_000, mox: true); Thread.Sleep(100);
        Assert.True(srv.Mox);
        srv.PushRx(new Complex[480], 7_100_000);
        for (int i = 0; i < 3; i++) { var p = a.Receive(); Assert.Equal((0, 0), (p[11] & 1, p[523] & 1)); }
    }

    [Theory]
    [InlineData(0u, 48_000)]
    [InlineData(2u, 192_000)]
    [InlineData(3u, 384_000)]
    public async Task Ontvangers_KrijgenSignaalOpDeEchteFrequentie(uint speed, int rate)
    {
        using var srv = new Hl2Server(false); using var a = new FakeSdr();
        a.Send(2, 7_100_000); a.Send(3, 7_105_000); a.Command(1); a.Send(0, speed << 24 | 1 << 3); Thread.Sleep(50);
        int n = 0;
        foreach (int rx in new[] { 0, 1 })
        {
            // per ontvangen pakket een klein blok aanbieden, zodat er niets overloopt
            void Feed()
            {
                a.Send(0, speed << 24 | 1 << 3);
                var x = new Complex[48];
                for (int i = 0; i < x.Length; i++, n++) x[i] = Complex.FromPolarCoordinates(1, 2 * Math.PI * 1000 * n / 48_000);
                srv.PushRx(x, 7_100_000);
            }
            for (int i = 0; i < 4; i++) Feed();
            using var stop = new CancellationTokenSource();
            var feeder = Task.Run(() => { while (!stop.IsCancellationRequested) { Feed(); Thread.Sleep(1); } });
            var got = a.Iq(rate / 5, 2, rx);
            stop.Cancel(); await feeder;
            Assert.InRange(Level(got.Skip(rate / 20).ToList(), rx == 0 ? 1000 : -4000, rate), -1.5, 0.5);
        }
    }

    /// <summary>Wisselen van SDR-programma: de versterking van het vorige programma mag niet blijven hangen.</summary>
    [Fact]
    public void Voorversterking_PerProgramma()
    {
        using var srv = new Hl2Server(false);
        double Db(FakeSdr s, uint? lna)
        {
            s.Send(2, 7_100_000); s.Command(1); s.Send(2, 7_100_000);
            if (lna is { } v) s.Send(0x0A, v);
            Thread.Sleep(100);
            var x = new Complex[480]; Array.Fill(x, 0.01);
            for (int i = 0; i < 4; i++) srv.PushRx(x, 7_100_000);
            var y = s.Iq(1000, 1, 0);
            s.Command(0); Thread.Sleep(50);
            return Level(y.Skip(500).ToList(), 0, 48_000);
        }
        using var a = new FakeSdr(); using var b = new FakeSdr(); using var c = new FakeSdr();
        Assert.Equal(-20, Db(a, 0x40 | 51), 0.5); // HL2-stand, +39 dB
        Assert.Equal(-40, Db(b, null), 0.5);      // stuurt niets
        Assert.Equal(-60, Db(c, 0x20 | 20), 0.5); // verzwakker van de Hermes, 20 dB
        using var d = new FakeSdr();
        Assert.Equal(-40, Db(d, 20), 0.5);        // verzwakker uit
    }

    [Fact]
    public void I2cVraag_KrijgtFout()
    {
        using var srv = new Hl2Server(false); using var a = new FakeSdr();
        a.Command(1); a.Send(0x3D, 0x07_C1_00_00, request: true); Thread.Sleep(50);
        srv.PushRx(new Complex[480], 0);
        Assert.Equal(0x80 | 0x3F << 1, a.Receive()[8 + 3]);
    }

    private static readonly BridgeConfig Cfg = new() { RxSource = "test", TxAllowed = true, Link = false, TxGainDb = 0, RigctldPort = 4633, MaxTxSeconds = 5 };

    private static async Task<bool> Until(Func<bool> f, int ms = 4000)
    {
        for (int i = 0; i < ms / 20; i++) { if (f()) return true; await Task.Delay(20); }
        return f();
    }

    /// <summary>Testradio waarvan ook de PTT terug te lezen is.</summary>
    private static async Task<RigctldProcess> TestRadio()
    {
        var p = new RigctldProcess(new RigctldOptions { Model = 1, TcpPort = 4633, ExtraArgs = ["-P", "RIG"] });
        await p.StartAsync();
        return p;
    }

    [Fact]
    public async Task HeleKeten_MetHamlibTestradio()
    {
        if (RigctldProcess.FindExecutable() is null)
        {
            Assert.True(Environment.GetEnvironmentVariable("BOLTCAT_REQUIRE_RIGCTLD") is null, "rigctld ontbreekt");
            return;
        }
        // Bezette threads, zoals op Windows bij het lezen van de uitvoer van rigctld: de brug mag daar niet van haperen
        var free = new ManualResetEvent(false);
        await using var release = new Release(free);
        for (int i = 0; i < Environment.ProcessorCount; i++) _ = Task.Run(() => free.WaitOne(60_000));
        await using var own = await TestRadio();
        using var dev = new AudioDevices();
        await using var br = new Bridge(dev) { FakeOutput = true };
        Assert.Null(await br.StartAsync(Cfg));
        await using var cat = new RigctldClient("127.0.0.1", 4633);
        await cat.ConnectAsync();
        await cat.SetModeAsync("USB");
        using var a = new FakeSdr();
        a.Send(2, 7_100_000); a.Command(1); a.Send(1, 7_100_000);

        bool on = true, mox = false; double tone = 700; uint txHz = 7_100_000;
        var feed = Task.Run(async () => { while (on) { a.Send(1, txHz, mox, tone); a.Send(2, 7_100_000, mox, tone); await Task.Delay(5); } });
        try
        {
            Assert.True(await Until(() => br.Status() is { RadioHz: 7_100_000, RadioMode: "USB" }));
            Assert.Equal(7_100_000, await cat.GetFrequencyAsync());

            await Task.Delay(300);
            while (a.Udp.Available > 0) a.Receive();
            List<Complex> iq = [];
            try { iq = a.Iq(9600, 1, 0); }
            catch (SocketException) { Assert.Fail($"geen IQ, threads: {ThreadPool.ThreadCount}, wachtend: {ThreadPool.PendingWorkItemCount}, feed: {feed.Status} {feed.Exception?.InnerException}, {br.Status()}\n{string.Join("\n", br.Status().Log)}"); }
            Assert.True(Level(iq, 1000, 48_000) - Level(iq, -1000, 48_000) > 50);

            // split: zenden op een andere frequentie, daarna terug
            txHz = 7_160_000; await Task.Delay(100); mox = true;
            Assert.True(await Until(() => br.Status().Ptt), string.Join("\n", br.Status().Log));
            Assert.Equal(7_160_000, await cat.GetFrequencyAsync());
            // de status staat al op zenden vóór de radio het bevestigt
            bool keyed = false;
            for (int i = 0; i < 50 && !(keyed = await cat.GetPttAsync()); i++) await Task.Delay(20);
            Assert.True(keyed);
            await Until(() => br.Ring.Count > 4800);
            var pcm = new short[4800]; br.Ring.Read(pcm);
            Assert.InRange(Level(pcm.Select(s => new Complex(s / 32768.0, 0)).ToList(), 700, 48_000), -13.5, -11);
            mox = false;
            Assert.True(await Until(() => !br.Status().Ptt)); Assert.False(await cat.GetPttAsync());
            Assert.True(await Until(() => br.Status().RadioHz == 7_100_000));
            txHz = 7_100_000;

            // heel kort loslaten en opnieuw zenden
            await Task.Delay(100); mox = true; Assert.True(await Until(() => br.Status().Ptt));
            mox = false; await Task.Delay(40); mox = true; await Task.Delay(1200);
            Assert.True(br.Status().Ptt);
            mox = false; Assert.True(await Until(() => !br.Status().Ptt)); await Task.Delay(100);

            // niet zenden als de radio in FM staat
            await cat.SetModeAsync("FM"); await Until(() => br.Status().RadioMode == "FM");
            mox = true;
            Assert.True(await Until(() => br.Status().TxBlocked is not null)); Assert.False(await cat.GetPttAsync());
            mox = false; await cat.SetModeAsync("USB"); await Until(() => br.Status().RadioMode == "USB");
            await Task.Delay(200);

            // maximale zendtijd, en niet vanzelf opnieuw aan
            mox = true; Assert.True(await Until(() => br.Status().Ptt));
            Assert.True(await Until(() => !br.Status().Ptt, 8000)); await Task.Delay(300); Assert.False(await cat.GetPttAsync());
            mox = false; await Task.Delay(200);

            // programma valt weg tijdens zenden
            mox = true; Assert.True(await Until(() => br.Status().Ptt));
        }
        finally { on = false; await feed; }
        Assert.True(await Until(() => !br.Status().Ptt, 2500));
        Assert.False(await cat.GetPttAsync());
    }

    [Fact]
    public async Task Stoppen_ZetDeZenderUit()
    {
        if (RigctldProcess.FindExecutable() is null) return;
        await using var own = await TestRadio();
        using var dev = new AudioDevices();
        await using var br = new Bridge(dev) { FakeOutput = true };
        Assert.Null(await br.StartAsync(Cfg));
        await using var cat = new RigctldClient("127.0.0.1", 4633); await cat.ConnectAsync(); await cat.SetModeAsync("USB");
        await Until(() => br.Status().RadioMode == "USB");
        using var a = new FakeSdr(); a.Command(1);
        for (int i = 0; i < 400 && !br.Status().Ptt; i++) { a.Send(2, 7_100_000, true); await Task.Delay(5); }
        bool keyed = false; // de status staat al op zenden vóór de radio het bevestigt; blijf dus pakketten sturen
        for (int i = 0; i < 200 && !(keyed = await cat.GetPttAsync()); i++) { a.Send(2, 7_100_000, true); await Task.Delay(5); }
        Assert.True(keyed, $"{br.Status()}\n{string.Join("\n", br.Status().Log)}");
        await br.StopAsync();
        Assert.False(await cat.GetPttAsync());
    }

    [Fact]
    public async Task Rigctld_DieVanzelfStopt_StartOpnieuw()
    {
        if (RigctldProcess.FindExecutable() is null) return;
        await using var own = await TestRadio();
        int first = own.ProcessId!.Value;
        System.Diagnostics.Process.GetProcessById(first).Kill();
        Assert.True(await Until(() => own.ProcessId is { } id && id != first && RigctldProcess.IsListening(4633)));
        await using (var cat = new RigctldClient("127.0.0.1", 4633)) { await cat.ConnectAsync(); Assert.True(await cat.GetFrequencyAsync() > 0); }
        await own.StopAsync();
        await Task.Delay(700);
        Assert.False(RigctldProcess.IsListening(4633));
    }

    [Fact]
    public async Task RadioZonderPttUitlezen_Werkt()
    {
        if (RigctldProcess.FindExecutable() is null) return;
        using var dev = new AudioDevices();
        await using var br = new Bridge(dev);
        Assert.Null(await br.StartAsync(Cfg)); // onze eigen rigctld: de testradio geeft dan RPRT -11 op get_ptt
        Assert.True(await Until(() => br.Status() is { RadioConnected: true, RadioError: null, RadioHz: > 0 }), $"{br.Status()}\n{string.Join("\n", br.Status().Log)}");
    }

    [Theory]
    [InlineData(7_095_000, 7_100_000, 48_000, 7_100_000)]   // VFO naast het midden (Quisk)
    [InlineData(7_100_000, 7_180_000, 48_000, 7_100_000)]   // ver weg: split
    [InlineData(7_100_000, 0, 48_000, 7_100_000)]
    public void Radio_VolgtDeVfo(long rx, long tx, int rate, long dial) => Assert.Equal(dial, Bridge.Dial(rx, tx, rate));

    [Fact]
    public async Task Tci_LeestEnZetModeEnVfo()
    {
        int port; using (var u = new TcpListener(IPAddress.Loopback, 0)) { u.Start(); port = ((IPEndPoint)u.LocalEndpoint).Port; }
        using var http = new HttpListener(); http.Prefixes.Add($"http://127.0.0.1:{port}/"); http.Start();
        await using var link = new TciLink(IPAddress.Loopback, port);
        using var ws = (await (await http.GetContextAsync().WaitAsync(TimeSpan.FromSeconds(10))).AcceptWebSocketAsync(null)).WebSocket;
        await ws.SendAsync("protocol:x,2.0;dds:0,7100000;vfo:0,0,7101000;vfo:0,1,1;vfo:1,0,2;modulation:0,digu;modulation:1,am;ready;"u8.ToArray(),
            System.Net.WebSockets.WebSocketMessageType.Text, true, default);
        Assert.True(await Until(() => link.State == (7_101_000, 7_100_000, "DIGU")));
        Assert.True(await link.SetVfoAsync(7_123_456, default)); Assert.True(await link.SetModeAsync("DIGL", default));
        var buf = new byte[200]; var got = "";
        while (!got.Contains("DIGL")) got += System.Text.Encoding.UTF8.GetString(buf, 0, (await ws.ReceiveAsync(buf, default).WaitAsync(TimeSpan.FromSeconds(5))).Count);
        Assert.Equal("vfo:0,0,7123456;modulation:0,DIGL;", got);
    }

    [Fact]
    public void Tci_VfoCwEnCtun()
    {
        var t = new TciTracker();
        // ander programma (andere frequentie): geen koppeling
        Assert.False(t.Update(14_000_000, 14_000_000, "USB", 7_100_000, 7_100_000, 0).Linked);
        Assert.Equal(new(true, 0, 0), t.Update(7_100_000, 7_100_000, "USB", 7_100_000, 7_100_000, 100));
        // draaien: midden al nieuw, VFO nog oud. De radio mag niet terugspringen naar de oude VFO
        Assert.Equal(new(true, 0, 0), t.Update(7_100_000, 7_101_000, "USB", 7_101_000, 7_101_000, 1000));
        Assert.Equal(new(true, 0, 0), t.Update(7_101_000, 7_101_000, "USB", 7_101_000, 7_101_000, 1050));
        // CW: toonhoogte telt als verschil
        Assert.Equal(new(true, 0, -600), t.Update(7_010_600, 7_010_000, "CWU", 7_010_000, 7_010_600, 2000));
        // CTUN: midden blijft staan
        t.Update(7_120_000, 7_100_000, "USB", 7_100_000, 7_120_000, 3000);
        Assert.Equal(new(true, 7_120_000, 0), t.Update(7_120_000, 7_100_000, "USB", 7_100_000, 7_120_000, 3200));
        Assert.Equal(new(true, 7_121_000, 0), t.Update(7_121_000, 7_100_000, "USB", 7_100_000, 7_121_000, 3230));
        // programma gaat naar een andere radio
        t.Update(14_000_000, 14_000_000, "USB", 7_100_000, 7_100_000, 5000);
        Assert.False(t.Update(14_000_000, 14_000_000, "USB", 7_100_000, 7_100_000, 8100).Linked);
    }

    [Fact]
    public void Instellingen_WordenGecontroleerd()
    {
        Assert.Null(new BridgeConfig().Validate());
        Assert.NotNull(new BridgeConfig { Ptt = "x" }.Validate());
        Assert.NotNull(new BridgeConfig { RigPort = "-x" }.Validate());
        Assert.False(new BridgeConfig().TxAllowed);
    }
}
