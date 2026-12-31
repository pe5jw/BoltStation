using System.Globalization;
using System.Net;
using System.Net.WebSockets;
using System.Text;

namespace BoltSimBridge;

/// <summary>
/// Mode en VFO uitwisselen via TCI (WebSocket) met het SDR-programma dat met ons verbonden is, ook op een andere pc.
/// De HPSDR-verbinding zelf kent geen mode en kan de VFO van het programma niet verzetten.
/// </summary>
public sealed class TciLink : ISdrLink
{
    private readonly CancellationTokenSource _cts = new();
    private readonly SemaphoreSlim _sending = new(1, 1);
    private readonly Task _run;
    private readonly Lock _lock = new();
    private ClientWebSocket? _ws;
    private long _vfo, _dds;
    private string? _mode;

    public TciLink(IPAddress address, int port)
    {
        Address = address;
        Port = port;
        _run = Task.Run(Run);
    }

    public IPAddress Address { get; }
    public int Port { get; }
    public string Name => "TCI";
    /// <summary>VFO en midden van het spectrum van ontvanger 1 (0 = nog onbekend), en de mode.</summary>
    public (long Vfo, long Dds, string? Mode) State { get { lock (_lock) return (_vfo, _dds, _mode); } }

    private async Task Run()
    {
        var ct = _cts.Token;
        while (!ct.IsCancellationRequested)
        {
            using var ws = new ClientWebSocket();
            ws.Options.Proxy = null;
            ws.Options.KeepAliveInterval = TimeSpan.FromSeconds(5);
            ws.Options.KeepAliveTimeout = TimeSpan.FromSeconds(5);
            try
            {
                using (var wait = CancellationTokenSource.CreateLinkedTokenSource(ct))
                {
                    wait.CancelAfter(3000);
                    await ws.ConnectAsync(new UriBuilder("ws", Address.ToString(), Port).Uri, wait.Token);
                }
                _ws = ws;
                var buf = new byte[16384];
                var text = new StringBuilder();
                while (true)
                {
                    var r = await ws.ReceiveAsync(buf.AsMemory(), ct);
                    if (r.MessageType == WebSocketMessageType.Close) break;
                    if (r.MessageType != WebSocketMessageType.Text) continue;
                    text.Append(Encoding.UTF8.GetString(buf, 0, r.Count));
                    if (text.Length > 1 << 20) break;
                    if (!r.EndOfMessage) continue;
                    foreach (var c in text.ToString().Split(';')) Handle(c);
                    text.Clear();
                }
            }
            catch (Exception ex) when (ex is WebSocketException or OperationCanceledException or IOException) { }
            finally
            {
                _ws = null;
                lock (_lock) { _vfo = _dds = 0; _mode = null; }
            }
            try { await Task.Delay(2000, ct); } catch (OperationCanceledException) { }
        }
    }

    internal void Handle(string command)
    {
        int i = command.IndexOf(':');
        if (i < 0) return;
        var a = command[(i + 1)..].Split(',');
        if (a[0].Trim() != "0") return; // alleen ontvanger 1
        lock (_lock)
            switch (command[..i].Trim().ToLowerInvariant())
            {
                case "vfo" when a.Length >= 3 && a[1].Trim() == "0" && Hz(a[2]) is var v and > 0: _vfo = v; break;
                case "dds" when a.Length >= 2 && Hz(a[1]) is var d and > 0: _dds = d; break;
                case "modulation" when a.Length >= 2 && a[1].Trim().Length > 0: _mode = a[1].Trim().ToUpperInvariant(); break;
            }
    }

    private static long Hz(string s) => double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out var v) && v is > 0 and < 1e11 ? (long)v : 0;

    public Task<bool> SetVfoAsync(long hz, CancellationToken ct) => Send($"vfo:0,0,{hz};", ct);
    public Task<bool> SetModeAsync(string mode, CancellationToken ct) => Send($"modulation:0,{mode};", ct);

    private async Task<bool> Send(string command, CancellationToken ct)
    {
        if (_ws is not { State: WebSocketState.Open } ws) return false;
        await _sending.WaitAsync(ct);
        try
        {
            await ws.SendAsync(Encoding.UTF8.GetBytes(command), WebSocketMessageType.Text, true, ct);
            return true;
        }
        catch (Exception ex) when (ex is WebSocketException or ObjectDisposedException or InvalidOperationException) { return false; }
        finally { _sending.Release(); }
    }

    public async ValueTask DisposeAsync()
    {
        _cts.Cancel();
        await _run;
        _cts.Dispose();
    }
}

/// <summary>Maakt van VFO en spectrummidden waar de radio heen moet.</summary>
public sealed class TciTracker
{
    private long _seenVfo, _seenDds, _pairSince, _badSince = long.MinValue;
    private bool _linked, _ctun;

    /// <param name="Target">Frequentie voor de radio; 0 = het spectrummidden (HL2-ontvangstfrequentie) volgen.</param>
    /// <param name="Offset">Wat van de radio af moet om de VFO te krijgen (CW-toonhoogte).</param>
    public readonly record struct Result(bool Linked, long Target, long Offset);

    public Result Update(long vfo, long dds, string? mode, long rxHz, long txHz, long now)
    {
        if (dds == 0) dds = rxHz;
        // Is dit wel het programma dat onze HL2 gebruikt? Dan staat er ergens dezelfde frequentie. Tijdens het draaien lopen ze even uiteen.
        bool same = vfo > 0 && rxHz > 0 && (dds == rxHz && Math.Abs(vfo - rxHz) < 400_000 || vfo == rxHz || vfo == txHz);
        if (same) { _linked = true; _badSince = long.MinValue; }
        else if (vfo == 0) _linked = false;
        else if (_badSince == long.MinValue) _badSince = now;
        else if (now - _badSince > 3000) _linked = false;
        if (!_linked) { _ctun = false; return default; }

        if (vfo != _seenVfo || dds != _seenDds) { (_seenVfo, _seenDds) = (vfo, dds); _pairSince = now; }
        long d = dds - vfo;
        if (mode?.StartsWith("CW", StringComparison.Ordinal) == true && Math.Abs(d) <= 2000) { _ctun = false; return new(true, 0, d); }
        // VFO en midden komen apart binnen: pas als ze even stilstaan is een verschil echt CTUN
        if (d == 0) { if (now - _pairSince > 150) _ctun = false; }
        else if (now - _pairSince > 150) _ctun = true;
        return new(true, _ctun ? vfo : 0, 0);
    }
}
