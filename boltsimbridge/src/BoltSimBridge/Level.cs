using System.Numerics;

namespace BoltSimBridge;

/// <summary>
/// Zorgt dat de S-meter en het spectrum van het SDR-programma de echte signaalsterkte tonen. Een Hermes-Lite 2 geeft
/// signalen door met een vaste verhouding tot dBm; die verhouding wordt hier nagemaakt met de S-meter van de radio.
/// </summary>
public sealed class LevelControl
{
    /// <summary>
    /// dBm van een signaal van 0 dBFS bij de gewone voorversterking van de HL2 (+19 dB, demping 0).
    /// Nagemeten met BoltStation v0.4.4: een toon van -26,8 dBFS staat als -25,8 dBm op de S-meter en in het spectrum.
    /// </summary>
    public const double FullScaleDbm = 1;
    public const double S9 = -73;
    /// <summary>IJking zolang de radio nog geen S-meter gaf: audio van -23 dBFS staat dan op S9, niet op S9+50.</summary>
    public const double StartCalDb = -50;
    public const double MinCal = -80, MaxCal = 60;

    private double _env = -200;
    private volatile bool _steady;

    /// <summary>Gemeten niveau in het filter van de radio, in dBFS, met de demping van een S-meter.</summary>
    public double InputDb => _env;
    /// <summary>Huidige ijking in dB: van het gemeten niveau naar dat van een HL2.</summary>
    public double CalDb { get; private set; }
    public double SignalDbm(double userDb) => _env + CalDb + FullScaleDbm + userDb;

    public LevelControl(double calDb) => CalDb = calDb;

    /// <summary>Eén blok van 10 ms. Met <paramref name="follow"/> volgt de ijking de S-meter van de radio (dB ten opzichte van S9).
    /// Audio heeft al AGC gehad en moet dus vlot volgen (0,2 s); op de IF ligt de verhouding vast en is langzaam (5 s) rustiger.</summary>
    public void Update(double power, int? strength, bool follow, double speed = 0.05)
    {
        double db = 10 * Math.Log10(power + 1e-20);
        // Snel omhoog, 40 dB per seconde terug: ongeveer zoals de S-meter van een radio
        if (_env < -150) _env = db;
        else _env = db > _env ? _env + (db - _env) * 0.3 : Math.Max(db, _env - 0.4);
        if (!follow || strength is not { } s || _env < -100) return; // stil: niets om op te ijken
        double want = Math.Clamp(S9 + s - FullScaleDbm - _env, MinCal, MaxCal);
        CalDb = _steady ? CalDb + (want - CalDb) * speed : want;
        _steady = true;
    }

    /// <summary>IJking waarbij het huidige signaal gelijk staat aan de S-meter, of null als er te weinig signaal is.</summary>
    public double? Calibrate(int strength) => _env < -100 ? null : Math.Clamp(S9 + strength - FullScaleDbm - _env, MinCal, MaxCal);

    public void Set(double calDb) { CalDb = calDb; _steady = false; }

    /// <summary>Doorlaatband van de radio ten opzichte van de afstemming, bij ontvangst op de IF.</summary>
    public static (double Low, double High) Passband(string? mode, int side) => mode?.ToUpperInvariant() switch
    {
        "CW" or "CWR" => (-300, 300),
        _ => side > 0 ? (200, 2800) : side < 0 ? (-2800, -200) : (-4000, 4000),
    };
}

/// <summary>Vermogen in een stuk van een 48 kHz-spectrum. Rekent maar één op de zestien samples uit; voor een meting genoeg.</summary>
public sealed class BandMeter
{
    private const int Taps = 767, Step = 16;
    private readonly Complex[] _h = new Complex[Taps], _hist = new Complex[Taps];
    private double _low = double.NaN, _high;
    private int _pos, _count;

    public double Measure(IReadOnlyList<Complex> iq, double low, double high)
    {
        if (low != _low || high != _high)
        {
            (_low, _high) = (low, high);
            double mid = (low + high) / 2 / 48_000, half = (high - low) / 2 / 48_000;
            for (int i = 0; i < Taps; i++)
            {
                double n = i - (Taps - 1) / 2.0, w = 0.42 - 0.5 * Math.Cos(2 * Math.PI * i / (Taps - 1)) + 0.08 * Math.Cos(4 * Math.PI * i / (Taps - 1));
                _h[i] = Complex.FromPolarCoordinates((n == 0 ? 2 * half : Math.Sin(2 * Math.PI * half * n) / (Math.PI * n)) * w, 2 * Math.PI * mid * n);
            }
        }
        double p = 0; int m = 0;
        foreach (var x in iq)
        {
            _hist[_pos] = x;
            if (++_count == Step)
            {
                _count = 0;
                Complex s = 0;
                for (int k = 0, i = _pos; k < Taps; k++, i = i == 0 ? Taps - 1 : i - 1) s += _hist[i] * _h[k];
                p += s.Real * s.Real + s.Imaginary * s.Imaginary; m++;
            }
            _pos = _pos + 1 == Taps ? 0 : _pos + 1;
        }
        return m == 0 ? 0 : p / m;
    }
}
