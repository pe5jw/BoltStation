namespace BoltTRXsim;

/// <summary>De middenfrequentie: plek, breedte (0 = onbeperkt, afgetakt vóór het roofingfilter) en of het spectrum gespiegeld is.</summary>
public sealed record IfSettings(long Hz, int WidthHz, bool Inverted);

/// <summary>Gegevens van een nagebootste radio. UsbIf: de IF komt uit de USB-geluidskaart, een RTL-SDR kan er niet op.</summary>
public sealed record RadioModel(string Id, string Name, int Hamlib, int Baud, IfSettings If, bool UsbIf, int StepHz, int DelayMs);

/// <summary>De toestand van de radio: wat CAT, de knoppen op de pagina, audio en de IF samen delen.</summary>
public sealed class SimRadio
{
    public static readonly RadioModel[] Models =
    [
        // Eerste middenfrequenties uit de specificaties, breedte en spiegeling zijn aannames (instelbaar); de FT-897 stemt af in stappen van 10 Hz en is traag via CAT
        new("ft897", "Yaesu FT-897", 1023, 4800, new(68_330_000, 15_000, true), false, 10, 40),
        new("ft950", "Yaesu FT-950", 1028, 38400, new(69_450_000, 15_000, true), false, 1, 5),
        new("ic7300", "Icom IC-7300", 3073, 115200, new(12_000, 10_000, false), true, 1, 5),
    ];

    private readonly Lock _lock = new();
    private RadioModel _model = Models[0];
    private long _a = 7_150_000, _b = 14_150_000;
    private string _modeA = "LSB", _modeB = "USB";
    private bool _onB, _split, _ptt, _data;
    private long _pttAt;

    public event Action<string>? Changed;

    public RadioModel Model { get { lock (_lock) return _model; } }
    public bool RefusePtt { get; set; }
    /// <summary>De radio geeft geen antwoord meer op CAT, alsof hij uit staat of de kabel los zit.</summary>
    public bool CatDead { get; set; }
    /// <summary>Extra afwijking op de IF in Hz, om de correctie in BoltSimBridge te oefenen.</summary>
    public int IfErrorHz { get; set; }
    /// <summary>Menu "ACC/USB Output Select" van de IC-7300 op IF: de IF in plaats van audio op de USB-geluidskaart.</summary>
    public bool UsbIf { get; set; }

    private readonly Dictionary<string, IfSettings> _if = Models.ToDictionary(m => m.Id, m => m.If);
    /// <summary>De IF van de gekozen radio, zoals ingesteld op de pagina.</summary>
    public IfSettings If { get { lock (_lock) return _if[_model.Id]; } }
    public IReadOnlyDictionary<string, IfSettings> AllIf { get { lock (_lock) return new Dictionary<string, IfSettings>(_if); } }

    /// <summary>Geeft een foutmelding, of null als het goed is.</summary>
    public string? SetIf(IfSettings v, string? id = null)
    {
        lock (_lock)
        {
            if (Models.FirstOrDefault(m => m.Id == (id ?? _model.Id)) is not { } m) return "Onbekende radio.";
            if (m.UsbIf ? v.Hz is < 9_000 or > 15_000 : v.Hz is < 100_000 or > 1_700_000_000)
                return m.UsbIf ? "IF via USB: 9000 tot 15 000 Hz." : "IF: 0,1 tot 1700 MHz.";
            if (m.UsbIf ? v.WidthHz is < 500 or > 18_000 : v.WidthHz is < 0 or > 3_200_000)
                return m.UsbIf ? "Breedte via USB: 500 tot 18 000 Hz." : "Breedte: 0 (onbeperkt) tot 3 200 000 Hz.";
            _if[m.Id] = v;
            return null;
        }
    }
    /// <summary>Sterkte van de signalen uit de ether (niet de ruis) in dB: de S-meter gaat mee.</summary>
    public int SignalDb { get; set; }
    /// <summary>Uitgangsniveau van audio en IF in dB: de S-meter gaat niet mee.</summary>
    public int OutputDb { get; set; }

    private Ether? _ether;
    private double _s = Ether.NoiseDbm, _sAt;
    public void Connect(Ether e) => _ether = e;

    /// <summary>Wat er door het filter van de radio komt.</summary>
    public (double Low, double High) Passband
    {
        get
        {
            // SSB en RTTY: 200-2800 Hz in de eigen zijband. CW: de getoonde frequentie klinkt als 700 Hz.
            double f = Freq, shift = Mode is "CW" or "CWR" ? 700 : 0;
            int side = Side;
            return side == 0 ? (f - 4000, f + 4000) : side > 0 ? (f + 200 - shift, f + 2800 - shift) : (f - 2800 + shift, f - 200 + shift);
        }
    }

    /// <summary>De S-meter in dBm: snel omhoog, langzaam terug.</summary>
    public double SMeterDbm
    {
        get
        {
            if (_ether is null || Ptt) return -127;
            var (low, high) = Passband;
            int signal = SignalDb;
            lock (_lock)
            {
                double now = _ether.Now;
                for (_sAt = Math.Max(_sAt, now - 1); _sAt < now; _sAt += 0.02)
                {
                    double p = Ether.PowerDbm(low, high, _sAt, signal);
                    _s = p > _s ? _s + (p - _s) * 0.5 : Math.Max(p, _s - 0.8); // terug met 40 dB per seconde
                }
                return _s;
            }
        }
    }

    public int TotSeconds { get; set; } = 180;

    public long Freq { get { lock (_lock) return _onB ? _b : _a; } }
    public long Other { get { lock (_lock) return _onB ? _a : _b; } }
    public string Mode { get { lock (_lock) return _onB ? _modeB : _modeA; } }
    public bool Split { get { lock (_lock) return _split; } }
    public bool VfoB { get { lock (_lock) return _onB; } }
    public bool Data { get { lock (_lock) return _data; } }
    public long TxFreq { get { lock (_lock) return _split != _onB ? _b : _a; } }

    public bool Ptt
    {
        get
        {
            lock (_lock)
            {
                if (_ptt && Environment.TickCount64 - _pttAt > TotSeconds * 1000L) { _ptt = false; Say("Time-out: zender uit"); }
                return _ptt;
            }
        }
    }

    private void Say(string m) => Changed?.Invoke(m);

    public void Select(string id)
    {
        if (Models.FirstOrDefault(m => m.Id == id) is not { } n) return;
        lock (_lock) { _model = n; _ptt = _split = _onB = _data = false; _a = Round(_a); _b = Round(_b); }
        Say($"Radio: {n.Name}");
    }

    private long Round(long hz) => Math.Clamp((hz + _model.StepHz / 2) / _model.StepHz * _model.StepHz, 30_000, 470_000_000);

    public void SetFreq(long hz, bool? vfoB = null, string by = "CAT")
    {
        lock (_lock)
        {
            hz = Round(hz);
            bool b = vfoB ?? _onB;
            if ((b ? _b : _a) == hz) return;
            if (b) _b = hz; else _a = hz;
        }
        if (by != "CAT") Say($"{by}: {hz / 1e6:0.000000} MHz");
    }

    public void SetMode(string mode, string by = "CAT", bool? data = null)
    {
        lock (_lock)
        {
            if (data is { } d) _data = d;
            if ((_onB ? _modeB : _modeA) == mode) return;
            if (_onB) _modeB = mode; else _modeA = mode;
        }
        Say($"{by}: {mode}");
    }

    public void SetData(bool on) { lock (_lock) _data = on; }
    public void SetSplit(bool on) { lock (_lock) { if (_split == on) return; _split = on; } Say(on ? "Split aan" : "Split uit"); }
    public void SelectVfo(bool b) { lock (_lock) { if (_onB == b) return; _onB = b; } Say(b ? "VFO B" : "VFO A"); }
    public void Swap() { lock (_lock) { (_a, _b) = (_b, _a); (_modeA, _modeB) = (_modeB, _modeA); } }

    public bool SetPtt(bool on, string by = "CAT")
    {
        lock (_lock)
        {
            if (on && RefusePtt) { Say($"{by}: PTT geweigerd"); return false; }
            if (_ptt == on) return true;
            _ptt = on;
            _pttAt = Environment.TickCount64;
        }
        Say($"{by}: {(on ? $"ZENDT op {TxFreq / 1e6:0.000000} MHz, {Mode}" : "zender uit")}");
        return true;
    }

    /// <summary>+1 = USB-kant, -1 = LSB-kant, 0 = geen SSB of CW.</summary>
    public int Side => Mode switch { "USB" or "CW" or "RTTYR" => 1, "LSB" or "CWR" or "RTTY" => -1, _ => 0 };
}
