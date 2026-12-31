using System.Diagnostics;
using System.Net.Sockets;
using System.Reflection;
using System.Text.Json;
using BoltTRXsim;

int web = 4061, cat = 4711, audio = 4710, rtl = 1234;
bool browser = true, lan = false;
string? serial = null, model = null;
for (int i = 0; i < args.Length; i++)
{
    string a = args[i];
    if (a == "--no-browser") { browser = false; continue; }
    if (a == "--lan") { lan = true; continue; }
    string? v = i + 1 < args.Length ? args[++i] : null;
    if (a == "--serial" && v is not null) { serial = v; continue; }
    if (a == "--radio" && SimRadio.Models.Any(m => m.Id == v)) { model = v; continue; }
    if (int.TryParse(v, out int p) && p is > 0 and < 65536)
    {
        if (a == "--port") { web = p; continue; }
        if (a == "--cat") { cat = p; continue; }
        if (a == "--audio") { audio = p; continue; }
        if (a == "--rtl") { rtl = p; continue; }
    }
    Console.WriteLine("BoltTRXsim [--radio ft897|ft950|ic7300] [--serial COM5] [--lan] [--no-browser] [--port 4061] [--cat 4711] [--audio 4710] [--rtl 1234]");
    return 2;
}

ThreadPool.GetMinThreads(out int w, out int io);
ThreadPool.SetMinThreads(Math.Max(w, Environment.ProcessorCount + 8), io);

var log = new Queue<string>();
void Log(string m) { lock (log) { log.Enqueue($"{DateTime.Now:HH:mm:ss} {m}"); while (log.Count > 60) log.Dequeue(); } }

var radio = new SimRadio();
radio.Changed += Log;
var data = Environment.GetEnvironmentVariable("BOLTTRXSIM_DATA") ?? Path.Combine(AppContext.BaseDirectory, "data");
var ifFile = Path.Combine(data, "if.json");
try
{
    Directory.CreateDirectory(data);
    if (File.Exists(ifFile))
        foreach (var (id, v) in JsonSerializer.Deserialize<Dictionary<string, IfSettings>>(File.ReadAllText(ifFile)) ?? []) if (v is not null) radio.SetIf(v, id);
}
catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException) { Log($"IF-instellingen niet gelezen: {ex.Message}"); }
var radioFile = Path.Combine(data, "radio.json");
try { if (File.Exists(radioFile) && JsonSerializer.Deserialize<Choice>(File.ReadAllText(radioFile)) is { } ch) { radio.Select(ch.Model); radio.UsbIf = ch.UsbIf; } }
catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException) { Log($"Gekozen radio niet gelezen: {ex.Message}"); }
if (model is not null) radio.Select(model);
var levelFile = Path.Combine(data, "niveau.json");
try { if (File.Exists(levelFile) && JsonSerializer.Deserialize<Levels>(File.ReadAllText(levelFile)) is { } lv) { radio.OutputDb = Math.Clamp(lv.OutputDb, -40, 40); radio.SignalDb = Math.Clamp(lv.SignalDb, -40, 40); } }
catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException) { Log($"Niveaus niet gelezen: {ex.Message}"); }
var ether = new Ether();
radio.Connect(ether);
var meter = new TxMeter();
CatServer catS; AudioServer audioS; RtlServer rtlS;
int busy = 0;
try
{
    busy = cat; catS = new CatServer(radio, cat, lan);
    busy = audio; audioS = new AudioServer(radio, ether, meter, audio, lan);
    busy = rtl; rtlS = new RtlServer(radio, ether, rtl, lan);
}
catch (SocketException) { Console.Error.WriteLine($"Poort {busy} is bezet. Draait BoltTRXsim al, of een echte rtl_tcp?"); return 1; }

if (serial is not null)
    _ = Task.Run(async () =>
    {
        try { await catS.RunSerial(serial, CancellationToken.None); }
        catch (Exception ex) { Log($"Seriële poort {serial}: {ex.Message}"); Console.Error.WriteLine($"{serial}: {ex.Message}"); }
    });

var builder = WebApplication.CreateEmptyBuilder(new WebApplicationOptions());
builder.WebHost.UseKestrelCore().ConfigureKestrel(o => o.ListenLocalhost(web));
builder.Services.AddRoutingCore();
builder.Services.ConfigureHttpJsonOptions(_ => { });
var app = builder.Build();
app.Use(async (ctx, next) =>
{
    var origin = ctx.Request.Headers.Origin.ToString();
    if (ctx.Request.Host.Host is not ("localhost" or "127.0.0.1" or "[::1]") || origin.Length > 0 && origin != $"http://{ctx.Request.Host}"
        || HttpMethods.IsPost(ctx.Request.Method) && ctx.Request.Headers["X-BoltTRXsim"] != "1")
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
app.MapGet("/api/status", () =>
{
    string[] l; lock (log) l = [.. log];
    var m = radio.Model;
    return new
    {
        models = SimRadio.Models, model = m.Id, freq = radio.Freq, other = radio.Other, vfoB = radio.VfoB, split = radio.Split, mode = radio.Mode, data = radio.Data,
        ptt = radio.Ptt, txFreq = radio.TxFreq, refusePtt = radio.RefusePtt, catDead = radio.CatDead, ifError = radio.IfErrorHz, ifs = radio.If, usbIf = radio.UsbIf,
        sMeter = Math.Round(radio.SMeterDbm), outputDb = radio.OutputDb, signalDb = radio.SignalDb,
        cat = catS.Active, audio = audioS.Connected, rtl = rtlS.Connected, rtlHz = rtlS.CenterHz, rtlRate = rtlS.Rate,
        catPort = catS.Port, audioPort = audioS.Port, rtlPort = rtlS.Port, serial,
        txPeak = meter.PeakDb, txTone = meter.ToneHz(), txSeconds = meter.Seconds, log = l,
    };
});
app.MapGet("/api/tx.wav", () => Results.File(meter.Wav(), "audio/wav", "zending.wav"));
app.MapPost("/api/set", (Change c) =>
{
    if (c.Model is { } id && id != radio.Model.Id) { radio.Select(id); catS.Drop(); }
    if (c.Freq is { } f) radio.SetFreq(f, by: "Knop");
    if (c.Mode is "USB" or "LSB" or "CW" or "AM" or "FM") radio.SetMode(c.Mode, "Knop", false);
    if (c.VfoB is { } b) radio.SelectVfo(b);
    if (c.Split is { } s) radio.SetSplit(s);
    if (c.Ptt is { } p) radio.SetPtt(p, "Knop");
    if (c.RefusePtt is { } r) { radio.RefusePtt = r; Log(r ? "Storing: PTT weigeren aan" : "Storing: PTT weigeren uit"); }
    if (c.CatDead is { } d) { radio.CatDead = d; Log(d ? "Storing: CAT antwoordt niet" : "CAT antwoordt weer"); }
    if (c.UsbIf is { } ui) radio.UsbIf = ui;
    if (c.Model is not null || c.UsbIf is not null)
        try { File.WriteAllText(radioFile, JsonSerializer.Serialize(new Choice(radio.Model.Id, radio.UsbIf))); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { Log($"Gekozen radio niet bewaard: {ex.Message}"); }
    if (c.IfError is { } e) radio.IfErrorHz = Math.Clamp(e, -20_000, 20_000);
    if (c.OutputDb is not null || c.SignalDb is not null)
    {
        radio.OutputDb = Math.Clamp(c.OutputDb ?? radio.OutputDb, -40, 40);
        radio.SignalDb = Math.Clamp(c.SignalDb ?? radio.SignalDb, -40, 40);
        try { File.WriteAllText(levelFile, JsonSerializer.Serialize(new Levels(radio.OutputDb, radio.SignalDb))); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { Log($"Niveaus niet bewaard: {ex.Message}"); }
    }
    if (c.If is { } x)
    {
        if (radio.SetIf(x) is { } error) return Results.Ok(new { error });
        try { File.WriteAllText(ifFile, JsonSerializer.Serialize(radio.AllIf)); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { return Results.Ok(new { error = $"Bewaren mislukt: {ex.Message}" }); }
    }
    return Results.Ok(new { error = (string?)null });
});

try { await app.StartAsync(); }
catch (IOException) { Console.Error.WriteLine($"Poort {web} is bezet. Draait BoltTRXsim al?"); return 1; }
var url = $"http://127.0.0.1:{web}/";
Console.WriteLine($"BoltTRXsim: {url}  (stoppen met Ctrl+C)\nCAT: 127.0.0.1:{cat}   audio: 127.0.0.1:{audio}   RTL-SDR (rtl_tcp): 127.0.0.1:{rtl}");
if (browser)
    try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); } catch (Exception ex) { Console.WriteLine($"Open zelf {url} ({ex.Message})"); }
await app.WaitForShutdownAsync();
return 0;

internal sealed record Change(string? Model, long? Freq, string? Mode, bool? VfoB, bool? Split, bool? Ptt, bool? RefusePtt, bool? CatDead, int? IfError, bool? UsbIf, IfSettings? If, int? OutputDb, int? SignalDb);
internal sealed record Choice(string Model, bool UsbIf);
internal sealed record Levels(int OutputDb, int SignalDb);
