using System.Numerics;

namespace BoltSimBridge;

/// <summary>Maakt van gewone audio een signaal met alleen positieve frequenties (complex banddoorlaat, 48 kHz).</summary>
public sealed class AnalyticFilter
{
    private const int Taps = 1023;                       // 10,6 ms vertraging, flank ongeveer 150 Hz
    private readonly float[] _re = new float[Taps], _im = new float[Taps];
    private readonly float[] _hist = new float[Taps * 2]; // dubbel geschreven: altijd een aaneengesloten venster
    private int _pos;

    public AnalyticFilter(double lowHz = 100, double highHz = 20_000)
    {
        double mid = (lowHz + highHz) / 2 / 48_000, half = (highHz - lowHz) / 2 / 48_000;
        for (int i = 0; i < Taps; i++)
        {
            double n = i - (Taps - 1) / 2.0;
            double sinc = n == 0 ? 2 * half : Math.Sin(2 * Math.PI * half * n) / (Math.PI * n);
            double w = 0.54 - 0.46 * Math.Cos(2 * Math.PI * i / (Taps - 1));
            // omgekeerd opslaan: het venster loopt van oud naar nieuw
            _re[Taps - 1 - i] = (float)(sinc * w * Math.Cos(2 * Math.PI * mid * n));
            _im[Taps - 1 - i] = (float)(sinc * w * Math.Sin(2 * Math.PI * mid * n));
        }
    }

    public Complex Next(float x)
    {
        _hist[_pos] = x;
        _hist[_pos + Taps] = x;
        _pos = (_pos + 1) % Taps;
        var win = new ReadOnlySpan<float>(_hist, _pos, Taps);
        return new Complex(Dot(win, _re), Dot(win, _im));
    }

    private static float Dot(ReadOnlySpan<float> a, ReadOnlySpan<float> b)
    {
        var sum = Vector<float>.Zero;
        int i = 0;
        for (; i <= a.Length - Vector<float>.Count; i += Vector<float>.Count)
            sum += new Vector<float>(a[i..]) * new Vector<float>(b[i..]);
        float r = Vector.Sum(sum);
        for (; i < a.Length; i++) r += a[i] * b[i];
        return r;
    }
}

/// <summary>48 kHz IQ naar 48, 96, 192 of 384 kHz.</summary>
public sealed class Upsampler
{
    private const int PerPhase = 24;
    private readonly double[] _h;
    private readonly Complex[] _hist = new Complex[PerPhase];
    private int _pos;

    public Upsampler(int factor)
    {
        Factor = factor;
        int n = PerPhase * factor;
        _h = new double[n];
        for (int i = 0; i < n; i++)
        {
            double t = (i - (n - 1) / 2.0) / factor;
            double w = 0.54 - 0.46 * Math.Cos(2 * Math.PI * i / (n - 1));
            _h[i] = (Math.Abs(t) < 1e-9 ? 1 : Math.Sin(Math.PI * t) / (Math.PI * t)) * w;
        }
    }

    public int Factor { get; }

    public void Next(Complex x, List<Complex> output)
    {
        if (Factor == 1) { output.Add(x); return; }
        _hist[_pos] = x;
        for (int p = 0; p < Factor; p++)
        {
            Complex sum = Complex.Zero;
            for (int k = 0; k < PerPhase; k++)
                sum += _hist[(_pos - k + PerPhase) % PerPhase] * _h[k * Factor + p];
            output.Add(sum);
        }
        _pos = (_pos + 1) % PerPhase;
    }
}
