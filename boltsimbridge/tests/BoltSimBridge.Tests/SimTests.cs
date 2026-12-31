using System.Numerics;
using BoltCat.Core;
using BoltTRXsim;

namespace BoltSimBridge.Tests;

/// <summary>BoltSimBridge met de nagebootste radio's van BoltTRXsim, met echte Hamlib ertussen.</summary>
public class SimTests
{
    private const int Cat = 4811, Audio = 4810, Rtl = 4812;

    private sealed class Sim : IDisposable
    {
        public readonly SimRadio Radio = new();
        public readonly TxMeter Meter = new();
        public readonly CatServer CatS;
        public readonly AudioServer AudioS;
        public readonly RtlServer RtlS;
        public Sim(string id)
        {
            var ether = new Ether();
            Radio.Select(id); Radio.Connect(ether);
            CatS = new(Radio, Cat, false); AudioS = new(Radio, ether, Meter, Audio, false); RtlS = new(Radio, ether, Rtl, false);
        }
        public void Dispose() { CatS.Dispose(); AudioS.Dispose(); RtlS.Dispose(); }
    }

    private static async Task<bool> Until(Func<bool> f, int ms = 8000)
    {
        for (int i = 0; i < ms / 20; i++) { if (f()) return true; await Task.Delay(20); }
        return f();
    }

    private static BridgeConfig Cfg(SimRadio r, string source) => new()
    {
        RigModel = r.Model.Hamlib, RigPort = $"127.0.0.1:{Cat}", RigctldPort = 4633, Link = false, TxAllowed = true, TxGainDb = 0,
        RxSource = source, AudioIn = NetAudio.Id, AudioOut = NetAudio.Id, AudioNet = $"127.0.0.1:{Audio}",
        RtlAddress = $"127.0.0.1:{Rtl}", IfHz = source == "rtl" && r.Model.UsbIf ? 0 : r.If.Hz, IfInverted = r.If.Inverted,
    };

    private static List<Complex> Fresh(FakeSdr a)
    {
        while (a.Udp.Available > 0) a.Receive();
        return a.Iq(12_000, 1, 0);
    }

    /// <summary>Hoeveel sterker <paramref name="hz"/> is dan het spiegelbeeld ervan.</summary>
    private static double Above(FakeSdr a, double hz)
    {
        var iq = Fresh(a);
        return Tests.Level(iq, hz, 48_000) - Tests.Level(iq, -hz, 48_000);
    }

    [Theory]
    [InlineData("ft897", "rtl")]
    [InlineData("ft950", "rtl")]
    [InlineData("ic7300", "rtl")]
    [InlineData("ft897", "audio")]
    [InlineData("ft950", "audio")]
    [InlineData("ic7300", "audio")]
    [InlineData("ic7300", "usbif")]
    public async Task NagebootsteRadio_OntvangenAfstemmenEnZenden(string id, string source)
    {
        if (RigctldProcess.FindExecutable() is null) return;
        using var sim = new Sim(id);
        sim.Radio.SetMode("USB"); sim.Radio.UsbIf = source == "usbif";
        if (source == "usbif") Assert.Null(sim.Radio.SetIf(new(11_000, 12_000, true))); // andere instelling dan standaard
        using var dev = new AudioDevices();
        await using var br = new Bridge(dev);
        var cfg = Cfg(sim.Radio, source);
        Assert.Null(await br.StartAsync(cfg));
        string Info() => $"{br.Status()}\n{string.Join("\n", br.Status().Log)}";
        using var a = new FakeSdr();
        uint rx = 14_098_000, tx = 14_098_000; bool on = true, mox = false;
        a.Send(2, rx); a.Command(1); a.Send(1, tx);
        // Zend-IQ in het tempo van 48 kHz (126 samples per pakket), zoals een echt programma; anders vallen er gaten in de audio
        var feed = Task.Run(async () =>
        {
            var clock = System.Diagnostics.Stopwatch.StartNew();
            for (long n = 0; on; await Task.Delay(2))
                for (; n * 126 < clock.Elapsed.TotalSeconds * 48_000; n++)
                    if (n % 2 == 0) a.Send(1, tx, mox, 700); else a.Send(2, rx, mox, 700);
        });
        try
        {
            // Draaggolf op 14 100 kHz: 2 kHz boven de afstemming
            Assert.True(await Until(() => sim.Radio.Freq == 14_098_000 && br.Status() is { RadioHz: 14_098_000, RadioMode: "USB" }), Info());
            await Task.Delay(500);
            Assert.True(Above(a, 2000) > 25, Info());

            if (source != "audio")
            {
                // Het spectrum hoeft niet op de VFO te staan: midden 12 kHz hoger, zelfde draaggolf
                rx = 14_110_000; await Task.Delay(400);
                Assert.Equal(14_098_000, sim.Radio.Freq);
                Assert.True(Above(a, -10_000) > 25, Info());

                // De IF is smal: RTTY op 14 075 kHz valt er bij een RTL-SDR op de IF alleen in als hij breed is afgetakt
                if (!sim.Radio.Model.UsbIf)
                {
                    rx = 14_090_000; await Task.Delay(400);
                    double Rtty() { var iq = Fresh(a); return Math.Max(Tests.Level(iq, -14_915, 48_000), Tests.Level(iq, -15_085, 48_000)); }
                    double narrow = Rtty(); sim.Radio.SetIf(sim.Radio.If with { WidthHz = 0 }); await Task.Delay(400);
                    double wide = Rtty(); sim.Radio.SetIf(sim.Radio.Model.If);
                    Assert.True(wide - narrow > 15, $"breed {wide:0} dB, smal {narrow:0} dB");
                }

                // Andere kant van de draaggolf, en LSB: de richting van het spectrum blijft goed
                sim.Radio.SetMode("LSB"); rx = tx = 14_103_000;
                Assert.True(await Until(() => sim.Radio.Freq == 14_103_000 && br.Status().RadioMode == "LSB"), Info());
                await Task.Delay(500);
                Assert.True(Above(a, -3000) > 25, Info());
                sim.Radio.SetMode("USB"); Assert.True(await Until(() => br.Status().RadioMode == "USB"), Info());
            }

            mox = true;
            Assert.True(await Until(() => sim.Radio.Ptt), Info());
            Assert.Equal(tx, sim.Radio.TxFreq);
            Assert.True(await Until(() => sim.Meter.Seconds > 1.2), Info());
            Assert.InRange(sim.Meter.ToneHz(), 690, 710);
            mox = false;
            Assert.True(await Until(() => !sim.Radio.Ptt), Info());

            sim.Radio.RefusePtt = true; await Task.Delay(200); mox = true;
            Assert.True(await Until(() => br.Status().TxBlocked is not null), Info());
            Assert.False(sim.Radio.Ptt);
        }
        finally { on = false; await feed; }
    }

    /// <summary>Een signaal van -87 dBm (S7) hoort bij een HL2 op -88 dBFS te staan, wat de radio ook aan niveau levert.</summary>
    [Theory]
    [InlineData("ic7300", "audio")]
    [InlineData("ft950", "rtl")]
    public async Task Signaalsterkte_IsGelijkAanDeSMeterVanDeRadio(string id, string source)
    {
        if (RigctldProcess.FindExecutable() is null) return;
        using var sim = new Sim(id);
        sim.Radio.SetMode("USB");
        using var dev = new AudioDevices();
        await using var br = new Bridge(dev);
        Assert.Null(await br.StartAsync(Cfg(sim.Radio, source)));
        using var a = new FakeSdr();
        bool on = true; uint lna = 0x40 | 31; // +19 dB, de gewone stand
        a.Send(2, 14_098_000); a.Command(1);
        var feed = Task.Run(async () => { while (on) { a.Send(1, 14_098_000); a.Send(2, 14_098_000); a.Send(0x0A, lna); await Task.Delay(5); } });
        double Db() => Tests.Level(Fresh(a), 2000, 48_000);
        try
        {
            Assert.True(await Until(() => sim.Radio.Freq == 14_098_000)); await Task.Delay(2500);
            if (source == "rtl") Assert.Null(br.Calibrate().Error);
            await Task.Delay(300);
            Assert.InRange(Db(), -92, -84);
            lna = 0x40 | 11; await Task.Delay(300);        // 20 dB demping in het programma
            Assert.InRange(Db(), -112, -104);
            lna = 0x40 | 31; br.SetRxGain(10); await Task.Delay(300);
            Assert.InRange(Db(), -82, -74);
            br.SetRxGain(0);
            if (source == "audio") { sim.Radio.OutputDb = -20; await Task.Delay(2500); Assert.InRange(Db(), -92, -84); }
        }
        finally { on = false; await feed; }
    }

    /// <summary>Een programma zonder TCI maar met een CAT-poort, zoals SparkSDR. rigctld met de testradio speelt die poort.</summary>
    [Fact]
    public async Task CatPoortVanHetProgramma_KoppeltModeEnVfo()
    {
        if (RigctldProcess.FindExecutable() is null) return;
        const int port = 4634;
        await using var own = new RigctldProcess(new RigctldOptions { Model = 1, TcpPort = port });
        await own.StartAsync();
        await using var spark = new RigctldClient("127.0.0.1", port);
        await spark.ConnectAsync();
        await spark.SetFrequencyAsync(14_098_000); await spark.SetModeAsync("USB", 2400);
        using var sim = new Sim("ic7300");
        using var dev = new AudioDevices();
        await using var br = new Bridge(dev);
        Assert.Null(await br.StartAsync(Cfg(sim.Radio, "audio") with { Link = true, CatPort = port, BoltStationPort = 4699 }));
        string Info() => string.Join("\n", br.Status().Log);
        using var a = new FakeSdr();
        bool on = true;
        a.Send(2, 14_098_000); a.Command(1);
        var feed = Task.Run(async () => { while (on) { a.Send(2, 14_098_000); await Task.Delay(10); } });
        try
        {
            Assert.True(await Until(() => br.Status().Linked && sim.Radio.Freq == 14_098_000 && sim.Radio.Mode == "USB"), Info());
            await spark.SetFrequencyAsync(14_103_000);                      // in het programma, het spectrum blijft staan
            Assert.True(await Until(() => sim.Radio.Freq == 14_103_000), Info());
            await Task.Delay(1000);
            sim.Radio.SetFreq(14_107_000, by: "Knop");                      // aan de radio
            long f = 0;
            for (int i = 0; i < 50 && f != 14_107_000; i++) { await Task.Delay(100); f = await spark.GetFrequencyAsync(); }
            Assert.True(f == 14_107_000, $"{f}\n{Info()}");
            await Task.Delay(1000);
            Assert.Equal(14_107_000, sim.Radio.Freq);                       // en hij springt niet terug
            await spark.SetModeAsync("LSB", 2400);
            Assert.True(await Until(() => sim.Radio.Mode == "LSB"), Info());
            await Task.Delay(1000);
            sim.Radio.SetMode("USB", "Knop");
            string m = "";
            for (int i = 0; i < 50 && m != "USB"; i++) { await Task.Delay(100); m = (await spark.GetModeAsync()).Mode; }
            Assert.True(m == "USB", $"{m}\n{Info()}");
        }
        finally { on = false; await feed; }
    }

    [Fact]
    public async Task RadioPasLaterAan_HamlibHerstelt()
    {
        if (RigctldProcess.FindExecutable() is null) return;
        using var sim = new Sim("ft897");                                   // nog de verkeerde radio
        using var dev = new AudioDevices();
        await using var br = new Bridge(dev);
        Assert.Null(await br.StartAsync(Cfg(sim.Radio, "audio") with { RigModel = 3073 }));
        await Task.Delay(1000);
        sim.Radio.Select("ic7300"); sim.Radio.SetFreq(14_074_000);
        Assert.True(await Until(() => br.Status() is { RadioError: null, RadioHz: 14_074_000 }, 25_000), string.Join("\n", br.Status().Log));
        await Task.Delay(4000);
        sim.Radio.SetFreq(14_075_000);
        Assert.True(await Until(() => br.Status() is { RadioError: null, RadioHz: 14_075_000 }, 2000), string.Join("\n", br.Status().Log));
    }

    [Fact]
    public async Task RtlSdr_ValtWegEnKomtTerug()
    {
        if (RigctldProcess.FindExecutable() is null) return;
        using var sim = new Sim("ft897");
        sim.Radio.SetMode("USB"); sim.Radio.IfErrorHz = 300; // gespiegeld: alles staat dan 300 Hz te laag
        using var dev = new AudioDevices();
        await using var br = new Bridge(dev);
        Assert.Null(await br.StartAsync(Cfg(sim.Radio, "rtl") with { IfShiftUsb = 300 }));
        using var a = new FakeSdr();
        bool on = true;
        a.Send(2, 14_098_000); a.Command(1);
        var feed = Task.Run(async () => { while (on) { a.Send(1, 14_098_000); a.Send(2, 14_098_000); await Task.Delay(5); } });
        try
        {
            Assert.True(await Until(() => sim.Radio.Freq == 14_098_000)); await Task.Delay(500);
            Assert.True(Above(a, 2000) > 25);
            sim.RtlS.Drop();
            await Task.Delay(1000);
            a.Iq(4800, 1, 0); // stilte, maar het programma blijft verbonden
            Assert.True(await Until(() => sim.RtlS.Connected)); await Task.Delay(500);
            Assert.True(Above(a, 2000) > 25, string.Join("\n", br.Status().Log));
        }
        finally { on = false; await feed; }
    }

    [Theory]
    [InlineData(0L, false, 14_110_000L, 12_000.0 - Bridge.RtlOffset)]
    [InlineData(68_330_000L, true, 14_110_000L, -12_000.0 - Bridge.RtlOffset)]
    [InlineData(68_330_000L, false, 14_110_000L, 12_000.0 - Bridge.RtlOffset)]
    public void PlekInHetIfSpectrum(long ifHz, bool mirror, long hz, double place)
    {
        var c = new BridgeConfig { IfHz = ifHz, IfInverted = mirror };
        Assert.Equal(place, Bridge.IfPlace(c, hz, 14_098_000, 1, Bridge.RtlCenter(c, 14_098_000)));
    }

    [Theory]
    [InlineData(48_000)]
    [InlineData(384_000)]
    public void Ddc_LaatDoorEnOnderdrukt(int rate)
    {
        List<Complex> Run(double tone)
        {
            var b = new byte[RtlClient.Block * 20];
            for (int i = 0; i < b.Length / 2; i++)
            {
                double p = 2 * Math.PI * tone * i / RtlClient.Rate;
                b[2 * i] = (byte)Math.Round(127.5 + 100 * Math.Cos(p)); b[2 * i + 1] = (byte)Math.Round(127.5 + 100 * Math.Sin(p));
            }
            var o = new List<Complex>();
            new Ddc(rate).Run(b, -288_000, false, 1, o);
            return o.Skip(200).ToList();
        }
        Assert.InRange(Tests.Level(Run(-288_000 + rate * 0.35), rate * 0.35, rate), -2.5, -1.8);
        // 0,65 keer de samplerate ernaast zou op -0,35 terugvouwen
        Assert.True(Tests.Level(Run(-288_000 + rate * 0.65), -rate * 0.35, rate) < -60);
    }
}
