using System.Numerics;

namespace BoltTRXsim;

/// <summary>
/// De nagebootste ether. Elke 25 kHz staat een signaal, dus op elke band en in elk spectrum van 100 kHz alle vier de soorten:
/// op x.000 een draaggolf, x.025 CW, x.050 spraakachtig SSB, x.075 RTTY.
/// </summary>
public sealed class Ether
{
    public const int Grid = 25_000;
    private static readonly string Cw = Morse("CQ CQ TEST DE BOLTSIM BOLTSIM K   ");
    private readonly double _t0 = Environment.TickCount64 / 1000.0;

    /// <summary>Amplitude 1 in dBm. S9 = -73 dBm; de sterkste signalen zijn S9+10, de zwakste S5.</summary>
    public const double FullScaleDbm = -29;
    /// <summary>Bandruis: S5 is -97 dBm, gemeten in een SSB-filter van 2600 Hz.</summary>
    public const double NoiseDbm = -97, NoiseBandHz = 2600;

    public static double Db(double db) => Math.Pow(10, db / 20);

    /// <summary>Ruis per component (I en Q) voor een ontvanger met deze bandbreedte.</summary>
    public static float Noise(double rate) => (float)(Db(NoiseDbm - FullScaleDbm) * Math.Sqrt(rate / NoiseBandHz / 2));

    /// <summary>Alles bij elkaar tussen twee frequenties, in dBm.</summary>
    public static double PowerDbm(double lowHz, double highHz, double t, double signalDb)
    {
        var l = new List<Tone>();
        Tones(lowHz, highHz, t, 0, l);
        double p = Math.Pow(10, (NoiseDbm - FullScaleDbm) / 10) * (highHz - lowHz) / NoiseBandHz, g = Math.Pow(10, signalDb / 10);
        foreach (var x in l) p += (double)x.To * x.To * g;
        return 10 * Math.Log10(p) + FullScaleDbm;
    }

    /// <summary>Eén toon op een echte frequentie, met sterkte aan het begin en het eind van het blok.</summary>
    public readonly record struct Tone(double Hz, float From, float To, long Key);

    /// <summary>Alle tonen tussen twee frequenties op tijdstip <paramref name="t"/>, voor een blok van <paramref name="dt"/> seconde.</summary>
    public static void Tones(double lowHz, double highHz, double t, double dt, List<Tone> o)
    {
        o.Clear();
        for (long k = (long)Math.Ceiling((lowHz - 3000) / Grid); k * Grid <= highHz + 3000; k++)
        {
            double f = k * Grid;
            float a = 0.02f * (float)Math.Pow(10, -(k * 7 % 5) * 8 / 20.0); // vijf sterktes, stappen van 8 dB
            switch ((k % 4 + 4) % 4)
            {
                case 0: Add(f, a, a, 0); break;
                case 1: Add(f, a * Key(t, k), a * Key(t + dt, k), 0); break;
                case 2:
                    int side = f < 10e6 ? -1 : 1; // LSB onder 10 MHz
                    for (int i = 0; i < 4; i++)
                        Add(f + side * (400 + 550 * i + 60 * Math.Sin(t * 0.7 + i)), a * Voice(t, i, k), a * Voice(t + dt, i, k), i);
                    break;
                default:
                    bool mark = (Hash((long)(t * 45.45) + k * 977) & 1) == 0;
                    Add(f + (mark ? 85 : -85), a, a, 0);
                    break;
            }

            void Add(double hz, float from, float to, int part)
            {
                if (hz >= lowHz && hz <= highHz) o.Add(new(hz, from, to, k * 4 + part));
            }
        }
    }

    public double Now => Environment.TickCount64 / 1000.0 - _t0;

    private static float Voice(double t, int i, long k)
    {
        double s = Math.Sin(2 * Math.PI * (1.7 + i * 0.6) * t + i * 2 + k), p = Math.Sin(2 * Math.PI * 0.21 * t + k);
        return p < -0.6 ? 0 : (float)(0.45 * Math.Max(0, s));
    }

    private static float Key(double t, long k)
    {
        const double dit = 0.06; // 20 woorden per minuut
        double x = (t + (k & 63) * 0.37) / dit;
        long i = (long)Math.Floor(x);
        return Cw[(int)((i % Cw.Length + Cw.Length) % Cw.Length)] == '1' ? 1 : 0;
    }

    private static ulong Hash(long v) { ulong x = (ulong)v * 0x9E3779B97F4A7C15; x ^= x >> 31; x *= 0xBF58476D1CE4E5B9; return x >> 40; }

    private static string Morse(string text)
    {
        const string abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
        string[] code = [".-", "-...", "-.-.", "-..", ".", "..-.", "--.", "....", "..", ".---", "-.-", ".-..", "--", "-.", "---", ".--.",
            "--.-", ".-.", "...", "-", "..-", "...-", ".--", "-..-", "-.--", "--.."];
        var s = new System.Text.StringBuilder();
        foreach (var c in text)
        {
            int i = abc.IndexOf(c);
            if (i < 0) { s.Append("0000"); continue; }
            foreach (var e in code[i]) s.Append(e == '.' ? "10" : "1110");
            s.Append("00");
        }
        return s.ToString();
    }
}

/// <summary>Telt tonen op tot IQ. Onthoudt de fase per signaal, zodat er geen klikken ontstaan.</summary>
public sealed class Mixer(double rate, int seed)
{
    private Dictionary<long, double> _phase = [], _next = [];
    private uint _rng = (uint)seed | 1;

    /// <param name="hz">Van echte frequentie naar frequentie in dit blok; ook de spiegeling zit hierin.</param>
    public void Render(List<Ether.Tone> tones, Func<double, double> hz, Span<float> re, Span<float> im, float noise, double signalDb = 0)
    {
        for (int i = 0; i < re.Length; i++) { re[i] = noise * Gauss(); im[i] = noise * Gauss(); }
        _next.Clear();
        float level = (float)Ether.Db(signalDb);
        foreach (var tone in tones)
        {
            var t = tone with { From = tone.From * level, To = tone.To * level };
            double step = 2 * Math.PI * hz(t.Hz) / rate;
            _phase.TryGetValue(t.Key, out double p);
            _next[t.Key] = Math.IEEERemainder(p + step * re.Length, 2 * Math.PI);
            if (t.From == 0 && t.To == 0) continue;
            int ramp = t.From == t.To ? 0 : Math.Min(re.Length, (int)(rate * 0.002)); // korte overgang, tegen klikken
            for (int i = 0; i < ramp; i++)
            {
                float a = t.From + (t.To - t.From) * i / ramp;
                re[i] += a * (float)Math.Cos(p + step * i);
                im[i] += a * (float)Math.Sin(p + step * i);
            }
            if (t.To != 0) Steady(re[ramp..], im[ramp..], p + step * ramp, step, t.To);
        }
        (_phase, _next) = (_next, _phase);
    }

    private static void Steady(Span<float> re, Span<float> im, double p, double step, float a)
    {
        int n = Vector<float>.Count;
        Span<float> c0 = stackalloc float[n], s0 = stackalloc float[n];
        for (int i = 0; i < n; i++) { c0[i] = a * (float)Math.Cos(p + step * i); s0[i] = a * (float)Math.Sin(p + step * i); }
        Vector<float> c = new(c0), s = new(s0), dc = new((float)Math.Cos(step * n)), ds = new((float)Math.Sin(step * n));
        int k = 0;
        for (; k <= re.Length - n; k += n)
        {
            (new Vector<float>(re[k..]) + c).CopyTo(re[k..]);
            (new Vector<float>(im[k..]) + s).CopyTo(im[k..]);
            (c, s) = (c * dc - s * ds, c * ds + s * dc);
        }
        for (; k < re.Length; k++) { re[k] += a * (float)Math.Cos(p + step * k); im[k] += a * (float)Math.Sin(p + step * k); }
    }

    private float Gauss()
    {
        // som van vier gelijke verdelingen: goed genoeg voor ruis, en snel
        _rng ^= _rng << 13; _rng ^= _rng >> 17; _rng ^= _rng << 5;
        uint r = _rng;
        return ((int)((r & 255) + (r >> 8 & 255) + (r >> 16 & 255) + (r >> 24)) - 510) / 148f;
    }
}
