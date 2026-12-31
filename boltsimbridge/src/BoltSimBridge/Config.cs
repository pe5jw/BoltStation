using System.Text.Json;

namespace BoltSimBridge;

public sealed record BridgeConfig
{
    /// <summary>Hamlib-modelnummer; 1 = testradio zonder echte zender.</summary>
    public int RigModel { get; init; } = 1;
    public string RigPort { get; init; } = "";
    public int Baud { get; init; }
    public int RigctldPort { get; init; } = 4632;
    /// <summary>cat, rts of dtr.</summary>
    public string Ptt { get; init; } = "cat";
    public string PttPort { get; init; } = "";
    /// <summary>
    /// Ontvangstbron: audio, usbif (12 kHz-IF via de geluidskaart, zoals bij de IC-7300), rtl (RTL-SDR op de
    /// middenfrequentie, via rtl_tcp) of test (toon van 1000 Hz).
    /// </summary>
    public string RxSource { get; init; } = "audio";
    public string AudioIn { get; init; } = "";
    public string AudioOut { get; init; } = "";
    /// <summary>Adres van BoltTRXsim, voor de keuze "BoltTRXsim (netwerk)" bij in- en uitgang.</summary>
    public string AudioNet { get; init; } = "127.0.0.1:4710";
    /// <summary>Adres van rtl_tcp of BoltTRXsim in het netwerk; leeg = een RTL-SDR in deze pc.</summary>
    public string RtlAddress { get; init; } = "";
    /// <summary>Serienummer van de stick, of "#n"; leeg = de eerste.</summary>
    public string RtlStick { get; init; } = "";
    /// <summary>Afwijking van het kristal in de stick, in delen per miljoen.</summary>
    public int RtlPpm { get; init; }
    /// <summary>Middenfrequentie waar de RTL-SDR op zit; 0 = hij hangt aan de antenne en ontvangt de frequentie zelf. Bij usbif: de IF in het geluid.</summary>
    public long IfHz { get; init; } = 68_330_000;
    /// <summary>Breedte van de IF via de geluidskaart (usbif); alles daarbuiten wordt weggefilterd.</summary>
    public int UsbIfWidthHz { get; init; } = 16_000;
    public bool IfInverted { get; init; } = true;
    /// <summary>Correctie in Hz per zijband: positief als alles te laag in het spectrum staat.</summary>
    public int IfShiftUsb { get; init; }
    public int IfShiftLsb { get; init; }
    /// <summary>Versterking van de RTL-SDR in dB, 0 = automatisch.</summary>
    public double RtlGainDb { get; init; }
    /// <summary>Signaalsterkte: volg = de S-meter van de radio volgen, vast = de ijking <see cref="RxCalDb"/>.</summary>
    public string Level { get; init; } = "volg";
    /// <summary>Vaste ijking in dB, gezet met de knop "Gelijkzetten met de radio".</summary>
    public double RxCalDb { get; init; }
    /// <summary>Inkomende signalen versterken of verzwakken; werkt direct en schuift ook de S-meter.</summary>
    public double RxGainDb { get; init; }
    public double TxGainDb { get; init; } = -6;
    public bool TxAllowed { get; init; }
    public int MaxTxSeconds { get; init; } = 180;
    public bool AllowLan { get; init; }
    /// <summary>Mode en VFO uitwisselen: met BoltStation op deze pc, of via TCI met het programma dat verbonden is.</summary>
    public bool Link { get; init; } = true;
    public int TciPort { get; init; } = 40001;
    /// <summary>CAT-poort (rigctl) van het SDR-programma, zoals bij SparkSDR; 0 = niet gebruiken.</summary>
    public int CatPort { get; init; }
    public int BoltStationPort { get; init; } = 4040;
    /// <summary>PKTUSB en PKTLSB in plaats van USB en LSB.</summary>
    public bool DataMode { get; init; }
    /// <summary>Zonder koppeling: de radio volgt de VFO (zendfrequentie) in plaats van het midden van het spectrum.</summary>
    public bool FollowTx { get; init; } = true;
    public bool AutoStart { get; init; }

    public string? Validate() =>
        RigModel < 1 ? "Kies een radio."
        : RigctldPort is < 1024 or > 65535 ? "Ongeldige poort voor rigctld."
        : BoltStationPort is < 1 or > 65535 ? "Ongeldige poort voor BoltStation."
        : TciPort is < 1 or > 65535 ? "Ongeldige poort voor TCI."
        : CatPort is < 0 or > 65535 ? "Ongeldige CAT-poort van het SDR-programma."
        : CatPort > 0 && CatPort == RigctldPort ? $"Poort {RigctldPort} gebruikt BoltSimBridge zelf. Vul de CAT-poort van het SDR-programma in."
        : Ptt is not ("cat" or "rts" or "dtr") ? "Onbekende PTT-soort."
        : RxSource is not ("audio" or "test" or "rtl" or "usbif") ? "Onbekende ontvangstbron."
        : Level is not ("volg" or "vast") ? "Onbekende keuze voor de signaalsterkte."
        : !double.IsFinite(RxCalDb) || Math.Abs(RxCalDb) > 100 ? "IJking: -100 tot 100 dB."
        : MaxTxSeconds is < 5 or > 3600 ? "Maximale zendtijd: 5 tot 3600 seconden."
        : !double.IsFinite(RxGainDb) || Math.Abs(RxGainDb) > 60 || !double.IsFinite(TxGainDb) || Math.Abs(TxGainDb) > 60 ? "Versterking: -60 tot 60 dB."
        : Math.Abs((long)RtlPpm) > 200 ? "Afwijking van de RTL-SDR: -200 tot 200 ppm."
        : RxSource == "usbif" && (IfHz is < 9_000 or > 15_000) ? "Middenfrequentie via USB: 9000 tot 15 000 Hz (bij Icom 12 000)."
        : UsbIfWidthHz is < 500 or > 18_000 ? "Breedte van de IF via USB: 500 tot 18 000 Hz."
        : RxSource == "rtl" && IfHz != 0 && (IfHz is < 100_000 or > 1_700_000_000) ? "Middenfrequentie: 0,1 tot 1700 MHz, of 0 voor de antenne."
        : Math.Abs((long)IfShiftUsb) > 50_000 || Math.Abs((long)IfShiftLsb) > 50_000 ? "Correctie van de middenfrequentie: hoogstens 50 000 Hz."
        : !double.IsFinite(RtlGainDb) || RtlGainDb is < 0 or > 60 ? "Versterking van de RTL-SDR: 0 tot 60 dB."
        : RigPort.StartsWith('-') || PttPort.StartsWith('-') ? "Ongeldige poortnaam."
        : null;
}

public sealed class ConfigStore
{
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { WriteIndented = true };
    private readonly string _file;

    public ConfigStore(string dir)
    {
        Directory.CreateDirectory(dir);
        _file = Path.Combine(dir, "config.json");
        try { if (File.Exists(_file)) Current = JsonSerializer.Deserialize<BridgeConfig>(File.ReadAllText(_file), Json) ?? new(); }
        catch (JsonException) { File.Copy(_file, _file + ".kapot", true); }
        if (Current.Validate() is not null) Current = new();
    }

    public BridgeConfig Current { get; private set; } = new();

    public void Save(BridgeConfig c)
    {
        File.WriteAllText(_file + ".nieuw", JsonSerializer.Serialize(c, Json));
        File.Move(_file + ".nieuw", _file, true);
        Current = c;
    }
}
