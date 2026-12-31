using System.Globalization;
using System.Net;
using System.Net.Sockets;
using System.Text;

namespace BoltSimBridge;

/// <summary>Uitwisselen van mode en VFO met het SDR-programma dat met ons verbonden is.</summary>
public interface ISdrLink : IAsyncDisposable
{
    IPAddress Address { get; }
    string Name { get; }
    /// <summary>VFO en midden van het spectrum (0 = nog onbekend), en de mode zoals TCI die noemt.</summary>
    (long Vfo, long Dds, string? Mode) State { get; }
    Task<bool> SetVfoAsync(long hz, CancellationToken ct);
    Task<bool> SetModeAsync(string mode, CancellationToken ct);
}

/// <summary>
/// Via de CAT-poort van het programma: het eenvoudige netwerkprotocol van Hamlib (rigctl), zoals in SparkSDR. Hier is het
/// programma de "radio" en vragen wij. Gebruikt alleen f, m, F en M; meer kennen de meeste programma's niet.
/// </summary>
public sealed class RigctlLink : ISdrLink
{
    private readonly CancellationTokenSource _cts = new();
    private readonly SemaphoreSlim _busy = new(1, 1);
    private readonly Lock _lock = new();
    private readonly Task _run;
    private readonly int _port;
    private StreamReader? _in;
    private NetworkStream? _out;
    private long _vfo, _setAt = -10_000;
    private string? _mode, _width;

    public RigctlLink(IPAddress address, int port)
    {
        Address = address;
        _port = port;
        _run = Task.Run(Run);
    }

    public IPAddress Address { get; }
    public string Name => "de CAT-poort";
    public (long Vfo, long Dds, string? Mode) State { get { lock (_lock) return (_vfo, 0, _mode); } }

    private async Task Run()
    {
        var ct = _cts.Token;
        // Op deze pc luistert een programma soms alleen op 127.0.0.1, ook al verbindt het met ons via het netwerkadres
        IPAddress[] at = Hl2Server.IsOwn(Address) && !IPAddress.IsLoopback(Address) ? [IPAddress.Loopback, Address] : [Address];
        for (int n = 0; !ct.IsCancellationRequested; n++)
        {
            try
            {
                using var tcp = new TcpClient { NoDelay = true };
                using (var wait = CancellationTokenSource.CreateLinkedTokenSource(ct)) { wait.CancelAfter(2000); await tcp.ConnectAsync(at[n % at.Length], _port, wait.Token); }
                _out = tcp.GetStream();
                _in = new StreamReader(_out, Encoding.ASCII);
                bool modes = true;
                for (int i = 0; ; i++)
                {
                    long asked = Environment.TickCount64;
                    var f = await Ask("f", 1, ct);
                    if (!double.TryParse(f[0], NumberStyles.Float, CultureInfo.InvariantCulture, out double hz) || hz is < 1 or > 1e11) throw new IOException("geen frequentie");
                    // Een antwoord van vlak voor of na onze eigen opdracht kan nog de oude frequentie zijn
                    lock (_lock) if (asked - _setAt > 200) _vfo = (long)hz;
                    if (modes && i % 3 == 0)
                    {
                        var m = await Ask("m", 2, ct);
                        modes = !m[0].StartsWith("RPRT", StringComparison.Ordinal);
                        lock (_lock) (_mode, _width) = modes ? (FromHamlib(m[0]), m[1]) : (null, null);
                    }
                    await Task.Delay(80, ct);
                }
            }
            catch (Exception ex) when (ex is IOException or SocketException or OperationCanceledException or ObjectDisposedException) { }
            _in = null; _out = null;
            lock (_lock) { _vfo = 0; _mode = null; }
            try { await Task.Delay(1000, ct); } catch (OperationCanceledException) { }
        }
    }

    private async Task<string[]> Ask(string command, int lines, CancellationToken ct)
    {
        using var wait = CancellationTokenSource.CreateLinkedTokenSource(ct);
        wait.CancelAfter(2000);
        await _busy.WaitAsync(wait.Token);
        try
        {
            if (_in is not { } r || _out is not { } w) throw new IOException("niet verbonden");
            await w.WriteAsync(Encoding.ASCII.GetBytes(command + "\n"), wait.Token);
            var a = new string[lines];
            for (int i = 0; i < lines; i++)
            {
                a[i] = (await r.ReadLineAsync(wait.Token) ?? throw new IOException("verbroken")).Trim();
                if (a[i].StartsWith("RPRT", StringComparison.Ordinal)) { Array.Fill(a, a[i]); break; }
            }
            return a;
        }
        catch (OperationCanceledException) { _out?.Dispose(); throw; } // een laat antwoord zou bij de volgende vraag terechtkomen
        finally { _busy.Release(); }
    }

    internal static string FromHamlib(string m) => m.ToUpperInvariant() switch { "PKTUSB" => "DIGU", "PKTLSB" => "DIGL", "CWR" => "CWL", var x => x };
    internal static string ToHamlib(string m) => m.ToUpperInvariant() switch { "DIGU" => "PKTUSB", "DIGL" => "PKTLSB", "CWL" => "CWR", "CWU" => "CW", var x => x };

    private async Task<bool> Set(string command, CancellationToken ct)
    {
        try { return (await Ask(command, 1, ct))[0] == "RPRT 0"; }
        catch (Exception ex) when (ex is IOException or SocketException or ObjectDisposedException || ex is OperationCanceledException && !ct.IsCancellationRequested) { return false; }
    }

    public async Task<bool> SetVfoAsync(long hz, CancellationToken ct)
    {
        if (!await Set($"F {hz}", ct)) return false;
        lock (_lock) { _vfo = hz; _setAt = Environment.TickCount64; }
        return true;
    }

    // De breedte die het programma zelf noemde gaat mee terug: 0 of -1 snapt niet elk programma
    public async Task<bool> SetModeAsync(string mode, CancellationToken ct)
    {
        if (!await Set($"M {ToHamlib(mode)} {_width ?? "0"}", ct)) return false;
        lock (_lock) _mode = mode;
        return true;
    }

    public async ValueTask DisposeAsync()
    {
        _cts.Cancel();
        await _run;
        _cts.Dispose();
    }
}
