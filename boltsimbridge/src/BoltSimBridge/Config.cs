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
    /// <summary>Ontvangstbron: audio of test (toon van 1000 Hz).</summary>
    public string RxSource { get; init; } = "audio";
    public string AudioIn { get; init; } = "";
    public string AudioOut { get; init; } = "";
    public double RxGainDb { get; init; }
    public double TxGainDb { get; init; } = -6;
    public bool TxAllowed { get; init; }
    public int MaxTxSeconds { get; init; } = 180;
    public bool AllowLan { get; init; }
    /// <summary>Mode en VFO uitwisselen: met BoltStation op deze pc, of via TCI met het programma dat verbonden is.</summary>
    public bool Link { get; init; } = true;
    public int TciPort { get; init; } = 40001;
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
        : Ptt is not ("cat" or "rts" or "dtr") ? "Onbekende PTT-soort."
        : RxSource is not ("audio" or "test") ? "Onbekende ontvangstbron."
        : MaxTxSeconds is < 5 or > 3600 ? "Maximale zendtijd: 5 tot 3600 seconden."
        : !double.IsFinite(RxGainDb) || Math.Abs(RxGainDb) > 60 || !double.IsFinite(TxGainDb) || Math.Abs(TxGainDb) > 60 ? "Versterking: -60 tot 60 dB."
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
