
namespace BoltSimBridge.Tests;

[Collection("rtl")]
public class RtlTests
{
    [Fact]
    public void Sticks_UitDeUitvoerVanRtlTcp()
    {
        const string two = "Found 2 device(s):\r\n  0:  Realtek, RTL2838UHIDIR, SN: 00000001\r\n  1:  RTLSDRBlog, Blog V4, SN: IF-FT897\r\n\r\nNo matching devices found.\r\n";
        Assert.Equal([new("00000001", "Realtek RTL2838UHIDIR, serienummer 00000001 (0)"), new("IF-FT897", "RTLSDRBlog Blog V4, serienummer IF-FT897 (1)")], RtlProcess.Parse(two));
        // Gelijke serienummers (komt veel voor) en onleesbare namen (geen driver)
        Assert.Equal(["#0", "#1"], RtlProcess.Parse(two.Replace("IF-FT897", "00000001")).Select(s => s.Id));
        Assert.Equal([new("#0", "RTL-SDR")], RtlProcess.Parse("Found 1 device(s):\n  0:  \u0001\u00ff, , SN: \n"));
        Assert.Empty(RtlProcess.Parse("No supported devices found.\n"));
    }

    [Theory]
    [InlineData("No supported devices found.", true, "geen RTL-SDR gevonden")]
    [InlineData("Using device 0\nusb_open error -12", true, "Zadig")]
    [InlineData("Using device 0\nusb_open error -3\nPlease fix the device permissions", false, "udev")]
    [InlineData("usb_claim_interface error -6", false, "bezet")]
    public void Fout_InGewoneTaal(string output, bool windows, string expect) => Assert.Contains(expect, RtlProcess.Explain(output, windows));

    /// <summary>Nagebootst rtl_tcp: twee sticks, en de tweede is een Blog V4. Schrijft op wat het krijgt.</summary>
    private const string Fake = """
        #!/usr/bin/env python3
        import socket, struct, sys, os
        a = dict(zip(sys.argv[1::2], sys.argv[2::2])); log = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'log'), 'a', buffering=1)
        print('Found 2 device(s):\n  0:  Realtek, RTL, SN: 00000001\n  1:  RTLSDRBlog, Blog V4, SN: IF\n', file=sys.stderr, flush=True)
        if a['-d'] == '?': print('No matching devices found.', file=sys.stderr); sys.exit(1)
        print('RTL-SDR Blog V4 Detected', file=sys.stderr, flush=True)
        log.write(f"start {a['-d']}\n")
        l = socket.create_server((a['-a'], int(a['-p']))); s, _ = l.accept(); s.sendall(b'RTL0' + struct.pack('>II', 5, 29)); s.settimeout(0.01)
        for i in range(60):
            s.sendall(bytes(range(256)) * 90)
            try:
                b = s.recv(500)
                for k in range(0, len(b), 5): log.write('%d %d\n' % struct.unpack('>Bi', b[k:k+5]))
            except TimeoutError: pass
        """;

    [Fact]
    public async Task StickInDezePc_StartKiestEnHerstelt()
    {
        if (OperatingSystem.IsWindows()) return; // het nagebootste rtl_tcp is een script
        var dir = Directory.CreateTempSubdirectory("rtl"); var exe = Path.Combine(dir.FullName, "rtl_tcp"); var log = Path.Combine(dir.FullName, "log");
        File.WriteAllText(exe, Fake);
        File.SetUnixFileMode(exe, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
        Environment.SetEnvironmentVariable("BOLTSIMBRIDGE_RTLTCP", exe);
        try
        {
            Assert.Equal(["00000001", "IF"], (await RtlProcess.ListAsync()).Select(s => s.Id));
            var said = new List<string>();
            string Read() => File.Exists(log) ? File.ReadAllText(log) : "";
            using (var c = new RtlClient("", "IF", 20, -3, 10_700_000, m => { lock (said) said.Add(m); }))
            {
                using var t = new CancellationTokenSource(15_000);
                for (int i = 0; i < 20; i++) Assert.Equal(RtlClient.Block * 2, (await c.Blocks.ReadAsync(t.Token)).Length);
                // Het script stopt na een poosje (stick los): opnieuw starten
                while (Read().Split("start 1").Length < 3) await Task.Delay(50, t.Token);
            }
            var got = Read().Split('\n');
            Assert.Contains("5 -3", got);          // ppm
            Assert.Contains("9 0", got);           // V4: geen directe ingang onder 24 MHz
            Assert.Contains("1 10700000", got);
            Assert.DoesNotContain("start 0", got);
            Assert.Contains("RTL-SDR verbonden", said);
            Assert.DoesNotContain(System.Diagnostics.Process.GetProcesses(), p => { try { return File.ReadAllText($"/proc/{p.Id}/cmdline").Contains(exe); } catch (Exception) { return false; } });

            var none = new RtlClient("", "weg", 0, 0, 10_700_000, m => { lock (said) said.Add(m); });
            await Task.Delay(1000); none.Dispose();
            Assert.Contains(said, m => m.Contains("de gekozen stick is er niet"));
        }
        finally { Environment.SetEnvironmentVariable("BOLTSIMBRIDGE_RTLTCP", null); dir.Delete(true); }
    }
}
