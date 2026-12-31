using System.Globalization;
using System.Text;

namespace BoltTRXsim;

/// <summary>Vertaalt CAT-bytes naar de radio en geeft het antwoord terug.</summary>
public interface ICat
{
    /// <summary>Haalt hele commando's uit <paramref name="input"/> (en verwijdert ze) en geeft de antwoorden.</summary>
    IEnumerable<byte[]> Feed(List<byte> input);
}

public static class Cat
{
    public static ICat For(SimRadio r) => r.Model.Id switch { "ft897" => new Cat897(r), "ft950" => new Cat950(r), _ => new CatIcom(r) };
}

/// <summary>FT-897: blokken van vijf bytes, het laatste is het commando. Frequentie in BCD, stappen van 10 Hz.</summary>
public sealed class Cat897(SimRadio r) : ICat
{
    private static readonly (byte Code, string Mode)[] Modes =
        [(0x00, "LSB"), (0x01, "USB"), (0x02, "CW"), (0x03, "CWR"), (0x04, "AM"), (0x08, "FM"), (0x0A, "DIG"), (0x0C, "PKT")];

    public IEnumerable<byte[]> Feed(List<byte> input)
    {
        while (input.Count >= 5)
        {
            var c = input.Take(5).ToArray();
            input.RemoveRange(0, 5);
            yield return Run(c);
        }
    }

    private byte[] Run(byte[] c)
    {
        switch (c[4])
        {
            case 0x01: r.SetFreq(FromBcd(c.AsSpan(0, 4)) * 10); return [0];
            case 0x03:
                var b = new byte[5];
                ToBcd(r.Freq / 10, b.AsSpan(0, 4));
                b[4] = r.Data ? (byte)0x0A : Modes.FirstOrDefault(m => m.Mode == r.Mode, Modes[1]).Code;
                return b;
            case 0x07:
                // DIG op de FT-897 is een gebruikersmode; hier als USB-datamode
                if (c[0] == 0x0A) r.SetMode("USB", data: true);
                else if (Modes.FirstOrDefault(m => m.Code == (c[0] & 0x7F)).Mode is { } m) r.SetMode(m, data: false);
                return [0];
            case 0x08: { bool was = r.Ptt; return [r.SetPtt(true) && !was ? (byte)0 : (byte)0xF0]; }
            case 0x88: { bool was = r.Ptt; r.SetPtt(false); return [was ? (byte)0 : (byte)0xF0]; }
            case 0x02: r.SetSplit(true); return [0];
            case 0x82: r.SetSplit(false); return [0];
            case 0x81: r.SelectVfo(!r.VfoB); return [0];
            case 0xE7: return [(byte)Meter(r.SMeterDbm, [(-54, 0), (0, 9), (60, 15)])];       // 0-15, squelch open
            case 0xF7: return [r.Ptt ? (byte)(r.Split ? 0x05 : 0x25) : (byte)0xFF];           // bit 7 = ontvangst, bit 5 = geen split
            case 0xBB: return [0, 0];
            default: return [0];
        }
    }

    /// <summary>S-meter in dBm naar de schaal van de radio; punten in dB ten opzichte van S9 (-73 dBm).</summary>
    internal static int Meter(double dbm, (int Db, int Value)[] scale)
    {
        double x = Math.Clamp(dbm + 73, scale[0].Db, scale[^1].Db);
        int i = 1;
        while (scale[i].Db < x) i++;
        var (a, b) = (scale[i - 1], scale[i]);
        return (int)Math.Round(a.Value + (x - a.Db) * (b.Value - a.Value) / (b.Db - a.Db));
    }

    internal static long FromBcd(ReadOnlySpan<byte> b) { long v = 0; foreach (var x in b) v = v * 100 + (x >> 4) * 10 + (x & 15); return v; }
    internal static void ToBcd(long v, Span<byte> b) { for (int i = b.Length - 1; i >= 0; i--, v /= 100) b[i] = (byte)(v % 100 / 10 << 4 | (byte)(v % 10)); }
}

/// <summary>FT-950: tekst die met een puntkomma eindigt.</summary>
public sealed class Cat950(SimRadio r) : ICat
{
    private const string Codes = "?123456789ABC";
    private static readonly string[] Names = ["", "LSB", "USB", "CW", "FM", "AM", "RTTY", "CWR", "PKTLSB", "RTTYR", "PKTFM", "FM", "PKTUSB"];

    public IEnumerable<byte[]> Feed(List<byte> input)
    {
        int i;
        while ((i = input.IndexOf((byte)';')) >= 0)
        {
            var c = Encoding.ASCII.GetString([.. input.Take(i)]).Trim();
            input.RemoveRange(0, i + 1);
            if (Run(c) is { } a) yield return Encoding.ASCII.GetBytes(a);
        }
        if (input.Count > 200) input.Clear();
    }

    private static readonly (int, int)[] Scale = [(-54, 0), (-42, 27), (-30, 55), (-18, 80), (-6, 112), (0, 130), (10, 150), (20, 172), (40, 220), (60, 255)];
    private char _narrow = '0';
    private string _width = "16";

    private char ModeCode()
    {
        var m = r.Data && (r.Mode is "USB" or "LSB") ? "PKT" + r.Mode : r.Mode;
        int i = Array.IndexOf(Names, m);
        return i > 0 ? Codes[i] : '2';
    }

    private string? Run(string c)
    {
        if (c.Length < 2) return "?;";
        string op = c[..2].ToUpperInvariant(), a = c[2..];
        bool vfoB = r.VfoB;
        switch (op)
        {
            case "ID": return "ID0310;";
            case "FA": case "FB":
                bool b = op == "FB";
                if (a.Length == 0) return $"{op}{(b == vfoB ? r.Freq : r.Other):00000000};";
                if (!long.TryParse(a, NumberStyles.None, CultureInfo.InvariantCulture, out var hz)) return "?;";
                r.SetFreq(hz, b); return null;
            case "MD":
                if (a.Length <= 1) return $"MD0{ModeCode()};";
                int k = Codes.IndexOf(char.ToUpperInvariant(a[1]));
                if (k < 1) return "?;";
                r.SetMode(Names[k].Replace("PKT", ""), data: Names[k].StartsWith("PKT", StringComparison.Ordinal)); return null;
            case "TX":
                if (a.Length == 0) return r.Ptt ? "TX1;" : "TX0;";
                r.SetPtt(a[0] != '0'); return null;
            case "VS": if (a.Length == 0) return vfoB ? "VS1;" : "VS0;"; r.SelectVfo(a[0] == '1'); return null;
            // FT: met welke VFO wordt gezonden (0/2 = A, 1/3 = B)
            case "FT": if (a.Length == 0) return r.Split != vfoB ? "FT1;" : "FT0;"; r.SetSplit((a[0] is '1' or '3') != vfoB); return null;
            case "FR": return a.Length == 0 ? "FR0;" : null;
            case "SV": r.Swap(); return null;
            case "AI": return a.Length == 0 ? "AI0;" : null;
            case "PS": return a.Length == 0 ? "PS1;" : null;
            case "NA": if (a.Length <= 1) return $"NA0{_narrow};"; _narrow = a[1]; return null;
            case "SH": if (a.Length <= 1) return $"SH0{_width};"; _width = a[1..]; return null;
            case "SM": return $"SM0{Cat897.Meter(r.SMeterDbm, Scale):000};";
            case "RM": return a.Length > 0 && a[0] == '1' ? $"RM1{Cat897.Meter(r.SMeterDbm, Scale):000};" : "?;";
            case "IF": return $"IF001{r.Freq:00000000}+000000{ModeCode()}00000;";
            default: return "?;";
        }
    }
}

/// <summary>IC-7300: CI-V, adres 94h, met echo zoals op de USB-poort.</summary>
public sealed class CatIcom(SimRadio r) : ICat
{
    private const byte Me = 0x94;
    private static readonly string[] Modes = ["LSB", "USB", "AM", "CW", "RTTY", "FM", "", "CWR", "RTTYR"];

    public IEnumerable<byte[]> Feed(List<byte> input)
    {
        int end;
        while ((end = input.IndexOf(0xFD)) >= 0)
        {
            var f = input.Take(end + 1).ToArray();
            input.RemoveRange(0, end + 1);
            int s = Array.LastIndexOf(f, (byte)0xFE);
            if (s < 1 || f.Length - s < 5 || f[s + 1] is not (Me or 0)) continue;
            yield return f; // echo
            byte from = f[s + 2];
            var body = Run(f[(s + 3)..^1]) ?? [0xFA];
            yield return [0xFE, 0xFE, from, Me, .. body, 0xFD];
        }
        if (input.Count > 200) input.Clear();
    }

    private static readonly byte[] Ok = [0xFB];

    private static byte[] Freq(long hz) { var b = new byte[5]; for (int i = 0; i < 5; i++, hz /= 100) b[i] = (byte)(hz % 100 / 10 << 4 | (byte)(hz % 10)); return b; }
    private static long Freq(ReadOnlySpan<byte> b) { long v = 0; for (int i = b.Length - 1; i >= 0; i--) v = v * 100 + (b[i] >> 4) * 10 + (b[i] & 15); return v; }
    private byte ModeCode() => (byte)Math.Max(0, Array.IndexOf(Modes, r.Mode));

    private byte[]? Run(byte[] c)
    {
        if (c.Length == 0) return null;
        byte sub = c.Length > 1 ? c[1] : (byte)0;
        switch (c[0])
        {
            case 0x03: return [0x03, .. Freq(r.Freq)];
            case 0x00 or 0x05 when c.Length >= 6: r.SetFreq(Freq(c.AsSpan(1, 5))); return Ok;
            case 0x04: return [0x04, ModeCode(), 1];
            case 0x01 or 0x06 when sub < Modes.Length && Modes[sub].Length > 0: r.SetMode(Modes[sub]); return Ok;
            case 0x07:
                if (c.Length == 1) return Ok;
                if (sub is 0 or 1) r.SelectVfo(sub == 1); else if (sub == 0xB0) r.Swap(); else if (sub == 0xA0) r.SetFreq(r.Freq, !r.VfoB); else return null;
                return Ok;
            case 0x0F:
                if (c.Length == 1) return [0x0F, r.Split ? (byte)1 : (byte)0];
                r.SetSplit(sub == 1); return Ok;
            case 0x14: return c.Length == 2 ? [0x14, sub, 0x01, 0x28] : Ok;
            case 0x15: 
                if (sub != 0x02) return [0x15, sub, 0, 0];
                int v = Cat897.Meter(r.SMeterDbm, [(-54, 0), (0, 120), (60, 241)]);
                return [0x15, 0x02, (byte)(v / 100), (byte)(v / 10 % 10 << 4 | v % 10)];
            case 0x18: return c.Length == 1 ? [0x18, 1] : Ok;
            case 0x19: return [0x19, 0, Me];
            case 0x1A when sub == 0x06:
                if (c.Length == 2) return [0x1A, 0x06, r.Data ? (byte)1 : (byte)0, r.Data ? (byte)1 : (byte)0];
                r.SetData(c[2] != 0); return Ok;
            case 0x1C when sub == 0x00:
                if (c.Length == 2) return [0x1C, 0, r.Ptt ? (byte)1 : (byte)0];
                return r.SetPtt(c[2] == 1) ? Ok : null;
            case 0x25 when sub <= 1:                        // 0 = gekozen VFO, 1 = de andere
                if (c.Length == 2) return [0x25, sub, .. Freq(sub == 0 ? r.Freq : r.Other)];
                r.SetFreq(Freq(c.AsSpan(2, 5)), sub == 0 ? r.VfoB : !r.VfoB); return Ok;
            case 0x26 when sub <= 1:
                if (c.Length == 2) return [0x26, sub, ModeCode(), r.Data ? (byte)1 : (byte)0, 1];
                if (c[2] >= Modes.Length) return null;
                if (sub == 0) r.SetMode(Modes[c[2]], data: c.Length > 3 && c[3] != 0);
                return Ok;
            default: return null;
        }
    }
}
