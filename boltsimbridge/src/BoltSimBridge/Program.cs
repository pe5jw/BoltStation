using System.Diagnostics;
using System.IO.Ports;
using System.Reflection;
using System.Runtime.InteropServices;
using BoltSimBridge;
using BoltCat.Core;

int port = 4060;
bool browser = true, start = false;
for (int i = 0; i < args.Length; i++)
{
    if (args[i] == "--port" && i + 1 < args.Length && int.TryParse(args[++i], out var p)) port = p;
    else if (args[i] == "--no-browser") browser = false;
    else if (args[i] == "--start") start = true;
    else { Console.WriteLine("BoltSimBridge [--port 4060] [--no-browser] [--start]"); return 2; }
}

var store = new ConfigStore(Environment.GetEnvironmentVariable("BOLTSIMBRIDGE_DATA") ?? Path.Combine(AppContext.BaseDirectory, "data"));
using var devices = new AudioDevices();
await using var bridge = new Bridge(devices);

var builder = WebApplication.CreateEmptyBuilder(new WebApplicationOptions());
builder.WebHost.UseKestrelCore().ConfigureKestrel(o => o.ListenLocalhost(port));
builder.Services.AddRoutingCore();
builder.Services.ConfigureHttpJsonOptions(_ => { });
var app = builder.Build();

// Alleen deze pc: andere websites in de browser mogen de zender niet kunnen bedienen
app.Use(async (ctx, next) =>
{
    var host = ctx.Request.Host.Host;
    var origin = ctx.Request.Headers.Origin.ToString();
    if (host is not ("localhost" or "127.0.0.1" or "[::1]") || origin.Length > 0 && origin != $"http://{ctx.Request.Host}"
        || HttpMethods.IsPost(ctx.Request.Method) && ctx.Request.Headers["X-BoltSimBridge"] != "1")
    {
        ctx.Response.StatusCode = 403;
        return;
    }
    await next();
});

using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("index.html")!)
{
    var html = new StreamReader(s).ReadToEnd();
    app.MapGet("/", () => Results.Content(html, "text/html; charset=utf-8"));
}
using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("icon.svg")!)
{
    var svg = new StreamReader(s).ReadToEnd();
    app.MapGet("/icon.svg", () => Results.Content(svg, "image/svg+xml"));
}
app.MapGet("/api/status", () => bridge.Status());
app.MapGet("/api/config", () => store.Current);
app.MapGet("/api/options", async () =>
{
    var exe = RigctldProcess.FindExecutable();
    var rigs = exe is null ? [] : await RigctldProcess.ListModelsAsync(exe);
    var (ins, outs) = devices.List();
    return new { hamlib = exe is not null, rigs, inputs = ins, outputs = outs, audioError = devices.Error, ports = Ports() };
});
app.MapPost("/api/config", (BridgeConfig c) =>
{
    if (c.Validate() is { } e) return Results.BadRequest(new { error = e });
    store.Save(c);
    return Results.Ok(new { error = (string?)null });
});
app.MapGet("/api/rtl", async (CancellationToken ct) =>
{
    if (bridge.UsesStick) return new { error = (string?)"De stick is in gebruik. Druk op Stop om opnieuw te zoeken.", sticks = new List<RtlStick>() };
    try { return new { error = (string?)null, sticks = await RtlProcess.ListAsync(ct) }; }
    catch (IOException ex) { return new { error = (string?)ex.Message, sticks = new List<RtlStick>() }; }
});
// Direct werkzaam, zonder opnieuw te starten
app.MapPost("/api/gain", (GainChange g) =>
{
    var c = store.Current with { RxGainDb = g.RxGainDb };
    if (c.Validate() is { } e) return Results.BadRequest(new { error = e });
    bridge.SetRxGain(g.RxGainDb);
    if (g.Save) store.Save(c);
    return Results.Ok(new { error = (string?)null });
});
app.MapPost("/api/calibrate", () =>
{
    var (cal, error) = bridge.Calibrate();
    if (cal is { } db) store.Save(store.Current with { Level = "vast", RxCalDb = db });
    return new { error, calDb = cal };
});
app.MapPost("/api/start", async () => new { error = await bridge.StartAsync(store.Current) });
app.MapPost("/api/stop", async () => { await bridge.StopAsync(); return new { error = (string?)null }; });

try { await app.StartAsync(); }
catch (IOException) { Console.Error.WriteLine($"Poort {port} is bezet. Draait BoltSimBridge al?"); return 1; }

var url = $"http://127.0.0.1:{port}/";
Console.WriteLine($"BoltSimBridge: {url}  (stoppen met Ctrl+C)");
if (start || store.Current.AutoStart)
    if (await bridge.StartAsync(store.Current) is { } error) Console.Error.WriteLine(error);
if (browser)
    try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); } catch (Exception ex) { Console.WriteLine($"Open zelf {url} ({ex.Message})"); }
// Venster van de app gesloten (ook met het kruisje onder Windows): net zo netjes stoppen als met Ctrl+C.
// Anders blijft rigctld draaien en kan de radio blijven zenden. Windows wacht hooguit 5 s op de handler.
using var stopped = new ManualResetEventSlim();
using var closed = PosixSignalRegistration.Create(PosixSignal.SIGHUP, c =>
{
    c.Cancel = true;
    app.Lifetime.StopApplication();
    stopped.Wait(4500);
});
await app.WaitForShutdownAsync();
await bridge.StopAsync();
stopped.Set();
return 0;

static string[] Ports()
{
    if (OperatingSystem.IsWindows()) return [.. SerialPort.GetPortNames().Distinct().Order()];
    var byId = Directory.Exists("/dev/serial/by-id") ? Directory.GetFiles("/dev/serial/by-id") : [];
    return [.. byId, .. Directory.GetFiles("/dev", "ttyUSB*"), .. Directory.GetFiles("/dev", "ttyACM*")];
}

internal sealed record GainChange(double RxGainDb, bool Save);
