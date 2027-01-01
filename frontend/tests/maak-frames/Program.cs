// Golden frames voor frontend/src/engine/wire.ts: elk soort bericht dat de engine over de
// WebSocket stuurt, gemaakt met de code van de engine zelf (Zeus.Contracts) en met waarden die
// allemaal verschillen. Verschuift er in een nieuwe engine een veld, dan verandert dit bestand.
//
//   dotnet run --project frontend/tests/maak-frames -p:EngineSrc=<engine-src> -- <uitvoer.json>
using System.Buffers;
using System.Globalization;
using System.Text;
using Zeus.Contracts;

CultureInfo.CurrentCulture = CultureInfo.InvariantCulture;
var frames = new List<(string Name, byte[] Bytes)>();
void Add(string name, Action<IBufferWriter<byte>> write)
{
    var buffer = new ArrayBufferWriter<byte>();
    write(buffer);
    frames.Add((name, buffer.WrittenSpan.ToArray()));
}

Add("display", w => new DisplayFrame(
    Seq: 70000, TsUnixMs: 1767225600123, RxId: 1,
    BodyFlags: DisplayBodyFlags.PanValid | DisplayBodyFlags.WfValid, Width: 4,
    CenterHz: 10_368_100_000, HzPerPixel: 46.875f,
    PanDb: new float[] { -120.5f, -100.25f, -73f, -130f },
    WfDb: new float[] { -121.5f, -101.25f, -74f, -131f }).Serialize(w));
Add("display-alleen-pan", w => new DisplayFrame(
    Seq: 1, TsUnixMs: 0, RxId: 0, BodyFlags: DisplayBodyFlags.PanValid, Width: 1,
    CenterHz: 7_012_345, HzPerPixel: 0.5f,
    PanDb: new float[] { -90f }, WfDb: new float[] { -91f }).Serialize(w));
Add("rx-meters", w => new RxMetersV2Frame(-73.5f, -75.25f, -20.5f, -22.25f, 61.5f, -63.5f, -64.25f, -71.75f).Serialize(w));
Add("rx-meters-tweede", w => new RxMetersV2Frame(-83.5f, -85.25f, -30.5f, -32.25f, 51.5f, -53.5f, -54.25f, -81.75f, 2).Serialize(w));
Add("tx-meters", w => new TxMetersV2Frame(
    FwdWatts: 4.5f, RefWatts: 0.25f, Swr: 1.5f, MicPk: -3.5f, MicAv: -12.5f, EqPk: -4.5f, EqAv: -13.5f,
    LvlrPk: -5.5f, LvlrAv: -14.5f, LvlrGr: 6.5f, CfcPk: -7.5f, CfcAv: -15.5f, CfcGr: 8.5f,
    CompPk: -9.5f, CompAv: -16.5f, AlcPk: -0.5f, AlcAv: -17.5f, AlcGr: 2.5f, OutPk: -1.5f, OutAv: -18.5f,
    AmModPosPct: 95.5f, AmModNegPct: 94.5f).Serialize(w));
Add("ps-meters", w => new PsMetersFrame(152.5f, 1.25f, 4, true, 0.2331f).Serialize(w));
Add("mox-zenden", w => new MoxStateFrame(MoxOn: true, TunOn: false).Serialize(w));
Add("mox-tune", w => new MoxStateFrame(MoxOn: false, TunOn: true).Serialize(w));
Add("vfo", w => new VfoStateFrame(1, 10_368_123_456, 10_368_100_000).Serialize(w));
Add("cw-tekst", w => new CwDecodedTextFrame("CQ é PE5JW", 28, 14.5f, 0.75f, 612, true, 1).Serialize(w));
Add("audio-mono", w => new AudioFrame(5, 0, 0, 1, 48000, 3, new float[] { 0.5f, -0.25f, 0.125f }).Serialize(w));
Add("audio-stereo", w => new AudioFrame(6, 0, 1, 2, 12000, 2, new float[] { 0.5f, -0.5f, 0.25f, -0.25f }).Serialize(w));
Add("wisdom", w => new WisdomStatusFrame(WisdomPhase.Building, "Planning COMPLEX FORWARD FFT size 4096").Serialize(w));

// de verzoeken van de frontend aan de engine: alleen het soort
var ask = new[] { ("audioverzoek", (byte)MsgType.AudioStreamRequest), ("cw-verzoek", (byte)MsgType.CwDecoderRequest) };

var json = new StringBuilder("{\n");
foreach (var (name, bytes) in frames) json.Append($"  \"{name}\": \"{Convert.ToHexString(bytes).ToLowerInvariant()}\",\n");
json.Append("  \"verzoeken\": {").AppendJoin(", ", ask.Select(a => $"\"{a.Item1}\": {a.Item2}")).Append("}\n}\n");
File.WriteAllText(args[0], json.ToString());
Console.WriteLine($"{frames.Count} frames in {args[0]}");
