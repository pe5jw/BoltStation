using System.Diagnostics;
using System.Globalization;
using System.Net;
using System.Net.Sockets;
using System.Text.RegularExpressions;
using BoltCat.Core;

namespace BoltSimBridge;

/// <param name="Id">Serienummer, of "#n" als dat niet uniek is.</param>
public sealed record RtlStick(string Id, string Name);

/// <summary>Het meegeleverde rtl_tcp, voor een RTL-SDR in deze pc. Bij elke nieuwe verbinding start het opnieuw.</summary>
public sealed partial class RtlProcess : IDisposable
{
    private readonly Process _proc;
    private readonly Queue<string> _lines;

    private RtlProcess(Process p, Queue<string> lines, int port) { _proc = p; _lines = lines; Port = port; }

    public int Port { get; }

    /// <summary>De RTL-SDR Blog V4 zet onder 28,8 MHz zelf om; de directe ingang van de V3 heeft hij niet.</summary>
    public bool IsV4 => Output.Contains("Blog V4 Detected", StringComparison.Ordinal);

    private string Output { get { lock (_lines) return string.Join('\n', _lines); } }

    /// <summary>BOLTSIMBRIDGE_RTLTCP, dan de map <c>rtl-sdr</c> naast de app, dan PATH.</summary>
    public static string? FindExecutable()
    {
        string name = OperatingSystem.IsWindows() ? "rtl_tcp.exe" : "rtl_tcp";
        var env = Environment.GetEnvironmentVariable("BOLTSIMBRIDGE_RTLTCP");
        if (!string.IsNullOrEmpty(env)) return File.Exists(env) ? env : null;
        return (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries)
            .Prepend(Path.Combine(AppContext.BaseDirectory, "rtl-sdr")).Select(d => Path.Combine(d.Trim('"'), name)).FirstOrDefault(File.Exists);
    }

    private static string Need() => FindExecutable() ?? throw new IOException("het programma rtl_tcp ontbreekt; pak BoltSimBridge opnieuw uit");

    private static (Process, Queue<string>) Launch(string exe, params string[] args)
    {
        var psi = new ProcessStartInfo(exe, args) { RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false, CreateNoWindow = true };
        var lines = new Queue<string>();
        void Add(string? l) { if (l is { Length: > 0 }) lock (lines) { lines.Enqueue(l); if (lines.Count > 40) lines.Dequeue(); } }
        Process p;
        try { p = Process.Start(psi) ?? throw new IOException("rtl_tcp start niet"); }
        catch (System.ComponentModel.Win32Exception ex) { throw new IOException($"rtl_tcp start niet: {ex.Message}", ex); }
        p.OutputDataReceived += (_, e) => Add(e.Data);
        p.ErrorDataReceived += (_, e) => Add(e.Data);
        p.BeginOutputReadLine();
        p.BeginErrorReadLine();
        return (p, lines);
    }

    /// <summary>De aangesloten sticks. rtl_tcp noemt ze op als de gevraagde stick niet bestaat, en stopt dan.</summary>
    public static async Task<List<RtlStick>> ListAsync(CancellationToken ct = default)
    {
        var (p, lines) = Launch(Need(), "-a", "127.0.0.1", "-d", "?");
        using (p)
        {
            using var t = CancellationTokenSource.CreateLinkedTokenSource(ct);
            t.CancelAfter(5000);
            try { await p.WaitForExitAsync(t.Token); }
            catch (OperationCanceledException) { Kill(p); ct.ThrowIfCancellationRequested(); throw new IOException("rtl_tcp antwoordt niet"); }
            lock (lines)
            {
                string all = string.Join('\n', lines);
                if (p.ExitCode != 0 && !all.Contains("devices found", StringComparison.Ordinal) && !all.Contains("device(s)", StringComparison.Ordinal)) throw new IOException(Explain(all, OperatingSystem.IsWindows()));
                return Parse(all);
            }
        }
    }

    [GeneratedRegex(@"^\s+(\d+):\s+(.*?), (.*), SN: (.*)$", RegexOptions.Multiline)]
    private static partial Regex StickLine();

    internal static List<RtlStick> Parse(string output)
    {
        // Zonder driver of rechten blijven de namen leeg of staat er onzin: dan alleen het nummer
        static string Clean(string s) => s.Trim().All(c => c is >= ' ' and <= '~') ? s.Trim() : "";
        var l = StickLine().Matches(output.Replace("\r", "")).Select(m => (Nr: m.Groups[1].Value, Name: $"{Clean(m.Groups[2].Value)} {Clean(m.Groups[3].Value)}".Trim(), Serial: Clean(m.Groups[4].Value))).ToList();
        return [.. l.Select(d => new RtlStick(d.Serial.Length > 0 && l.Count(x => x.Serial == d.Serial) == 1 ? d.Serial : "#" + d.Nr,
            (d.Name.Length > 0 ? d.Name : "RTL-SDR") + (d.Serial.Length > 0 ? $", serienummer {d.Serial}" : "") + (l.Count > 1 ? $" ({d.Nr})" : "")))];
    }

    /// <summary>Start rtl_tcp op een vrije poort van deze pc en wacht tot het luistert.</summary>
    /// <param name="stick"><see cref="RtlStick.Id"/>, of leeg voor de eerste.</param>
    public static async Task<RtlProcess> StartAsync(string stick, CancellationToken ct)
    {
        string exe = Need(), index = "0";
        if (stick.StartsWith('#')) index = stick[1..];
        else if (stick.Length > 0)
        {
            // Niet het serienummer zelf doorgeven: rtl_tcp leest 00000001 als stick nummer 1. En gelijke nummers staan op volgorde
            var l = await ListAsync(ct);
            int i = l.FindIndex(s => s.Id == stick);
            if (i < 0) throw new IOException(l.Count == 0 ? NoStick : "de gekozen stick is er niet; kies hem opnieuw");
            index = i.ToString(CultureInfo.InvariantCulture);
        }
        int port;
        using (var free = new TcpListener(IPAddress.Loopback, 0)) { free.Start(); port = ((IPEndPoint)free.LocalEndpoint).Port; }
        var (p, lines) = Launch(exe, "-a", "127.0.0.1", "-p", port.ToString(CultureInfo.InvariantCulture), "-d", index, "-s", RtlClient.Rate.ToString(CultureInfo.InvariantCulture));
        var r = new RtlProcess(p, lines, port);
        try
        {
            for (int i = 0; i < 100; i++)
            {
                if (p.HasExited)
                {
                    p.WaitForExit(); // ook de laatste uitvoer binnen
                    throw new IOException(Explain(r.Output, OperatingSystem.IsWindows()));
                }
                if (RigctldProcess.IsListening(port)) return r;
                await Task.Delay(100, ct);
            }
            throw new IOException("rtl_tcp antwoordt niet");
        }
        catch { r.Dispose(); throw; }
    }

    private const string NoStick = "geen RTL-SDR gevonden; zit de stick in deze pc?";

    /// <summary>Maakt van de Engelse uitvoer van rtl_tcp een melding waar je iets mee kunt.</summary>
    internal static string Explain(string output, bool windows)
    {
        bool Has(string s) => output.Contains(s, StringComparison.Ordinal);
        if (Has("No supported devices found")) return NoStick;
        if (Has("No matching devices found")) return "de gekozen stick is er niet; kies hem opnieuw";
        if (Has("usb_claim_interface error") || Has("usb_open error -6")) return "de stick is bezet; sluit andere SDR-programma's";
        if (Has("usb_open error"))
            return windows ? "de driver ontbreekt of de stick is bezet; zet met Zadig de WinUSB-driver op de stick (zie de handleiding)"
                : "geen rechten voor de stick; kopieer rtl-sdr/rtl-sdr.rules naar /etc/udev/rules.d (zie de handleiding)";
        if (Has("libusb-1.0.so")) return "libusb ontbreekt: sudo apt install libusb-1.0-0";
        var last = output.Split('\n', StringSplitOptions.RemoveEmptyEntries).LastOrDefault();
        return "rtl_tcp stopte" + (last is null ? "" : ": " + last.Trim());
    }

    private static void Kill(Process p)
    {
        try { p.Kill(); p.WaitForExit(2000); }
        catch (Exception ex) when (ex is InvalidOperationException or System.ComponentModel.Win32Exception) { }
    }

    public void Dispose() { Kill(_proc); _proc.Dispose(); }
}
