using System.Runtime.InteropServices;
using System.Security.Cryptography;
using Hexa.NET.MiniAudio;

namespace BoltSimBridge;

public sealed record AudioDeviceInfo(string Id, string Name, bool IsDefault);

/// <summary>Lijst van geluidsapparaten (WASAPI op Windows, PulseAudio of ALSA op Linux).</summary>
public sealed unsafe class AudioDevices : IDisposable
{
    private readonly Lock _lock = new();
    private readonly Dictionary<string, MaDeviceId> _ids = [];
    private MaContext* _ctx; // native geheugen: miniaudio bewaart pointers naar deze struct

    public string? Error { get; private set; }

    private bool Init()
    {
        if (_ctx is not null) return true;
        try
        {
            var ctx = (MaContext*)NativeMemory.AllocZeroed((nuint)Math.Max(sizeof(MaContext), 1 << 16));
            var r = MiniAudio.ContextInit((MaBackend*)null, 0, MaContextConfigPtr.Null, ref *ctx);
            if (r == MaResult.Success) { _ctx = ctx; Error = null; return true; }
            NativeMemory.Free(ctx);
            Error = $"Geluid niet beschikbaar ({r})";
        }
        catch (Exception ex) when (ex is DllNotFoundException or TypeInitializationException or EntryPointNotFoundException)
        {
            Error = $"Geluidsbibliotheek niet geladen: {ex.Message}";
        }
        return false;
    }

    public (List<AudioDeviceInfo> Inputs, List<AudioDeviceInfo> Outputs) List()
    {
        lock (_lock)
        {
            var ins = new List<AudioDeviceInfo>();
            var outs = new List<AudioDeviceInfo>();
            if (!Init()) return (ins, outs);
            MaDeviceInfo* play = null, cap = null;
            uint np = 0, nc = 0;
            var r = MiniAudio.ContextGetDevices(ref *_ctx, new MaDeviceInfoPtrPtr(&play), &np, new MaDeviceInfoPtrPtr(&cap), &nc);
            if (r != MaResult.Success) { Error = $"Geluidsapparaten ophalen mislukt ({r})"; return (ins, outs); }
            for (uint i = 0; i < nc; i++) ins.Add(Describe(cap + i, "in:"));
            for (uint i = 0; i < np; i++) outs.Add(Describe(play + i, "uit:"));
            return (ins, outs);
        }
    }

    public bool TryResolve(string id, out MaDeviceId device)
    {
        lock (_lock) if (_ids.TryGetValue(id, out device)) return true;
        List();
        lock (_lock) return _ids.TryGetValue(id, out device);
    }

    private AudioDeviceInfo Describe(MaDeviceInfo* info, string prefix)
    {
        var id = prefix + Convert.ToHexString(SHA256.HashData(new ReadOnlySpan<byte>(&info->Id, sizeof(MaDeviceId))))[..16].ToLowerInvariant();
        _ids[id] = info->Id;
        return new AudioDeviceInfo(id, Marshal.PtrToStringUTF8((IntPtr)(&info->Name_0)) ?? "?", info->IsDefault != 0);
    }

    public void Dispose()
    {
        lock (_lock)
        {
            if (_ctx is null) return;
            MiniAudio.ContextUninit(ref *_ctx);
            NativeMemory.Free(_ctx);
            _ctx = null;
        }
    }
}

/// <summary>Eén geluidsapparaat, 48 kHz mono 16 bit. De callback loopt op een realtime thread.</summary>
public sealed unsafe class AudioStream : IDisposable
{
    private readonly Action<short[]>? _captured;
    private readonly SampleRing? _play;
    private MaDevice* _dev;
    private GCHandle _self;

    /// <summary>Opnemen als <paramref name="captured"/> is gezet, anders afspelen uit <paramref name="play"/>.</summary>
    public AudioStream(MaDeviceId id, Action<short[]>? captured, SampleRing? play)
    {
        _captured = captured;
        _play = play;
        _self = GCHandle.Alloc(this);
        _dev = (MaDevice*)NativeMemory.AllocZeroed((nuint)Math.Max(sizeof(MaDevice), 1 << 16));
        var cfg = MiniAudio.DeviceConfigInit(captured is not null ? MaDeviceType.Capture : MaDeviceType.Playback);
        cfg.Capture.Format = cfg.Playback.Format = MaFormat.S16;
        cfg.Capture.Channels = cfg.Playback.Channels = 1;
        if (captured is not null) cfg.Capture.PDeviceID = &id; else cfg.Playback.PDeviceID = &id;
        cfg.SampleRate = 48_000;
        cfg.PeriodSizeInFrames = 480;
        cfg.Periods = 3;
        cfg.DataCallback = (void*)(delegate* unmanaged<MaDevice*, void*, void*, uint, void>)&Callback;
        cfg.PUserData = (void*)GCHandle.ToIntPtr(_self);
        var r = MiniAudio.DeviceInit((MaContextPtr)null, in cfg, ref *_dev);
        if (r == MaResult.Success)
        {
            r = MiniAudio.DeviceStart(ref *_dev);
            if (r == MaResult.Success) return;
            MiniAudio.DeviceUninit(ref *_dev);
        }
        Free();
        throw new InvalidOperationException($"Geluidsapparaat openen mislukt ({r}). Is het in gebruik door een ander programma?");
    }

    [UnmanagedCallersOnly]
    private static void Callback(MaDevice* dev, void* output, void* input, uint frames)
    {
        try
        {
            if (GCHandle.FromIntPtr((IntPtr)dev->PUserData).Target is not AudioStream s) return;
            if (input is not null) s._captured?.Invoke(new ReadOnlySpan<short>(input, (int)frames).ToArray());
            if (output is not null) s._play?.Read(new Span<short>(output, (int)frames));
        }
        catch { /* een exception hier zou het hele programma stoppen */ }
    }

    private void Free()
    {
        if (_dev is null) return;
        NativeMemory.Free(_dev);
        _dev = null;
        _self.Free();
    }

    public void Dispose()
    {
        if (_dev is null) return;
        MiniAudio.DeviceUninit(ref *_dev);
        Free();
    }
}

/// <summary>Buffer naar de geluidskaart: begint pas bij genoeg voorraad en laat bij te veel de nieuwste samples vallen.</summary>
public sealed class SampleRing(int max = 9600)
{
    private readonly Lock _lock = new();
    private readonly Queue<short> _q = new(max);
    private bool _playing, _draining;

    /// <summary>Zoveel samples verzamelen voor het afspelen begint.</summary>
    public int Prime { get; set; } = 1440;

    public int Count { get { lock (_lock) return _q.Count; } }

    public void Write(ReadOnlySpan<short> x)
    {
        lock (_lock)
        {
            _draining = false;
            foreach (var s in x) if (_q.Count < max) _q.Enqueue(s);
        }
    }

    public void Read(Span<short> o)
    {
        lock (_lock)
        {
            if (!_playing && (_q.Count >= Prime || _draining)) _playing = true;
            int i = 0;
            if (_playing) for (; i < o.Length && _q.Count > 0; i++) o[i] = _q.Dequeue();
            if (i < o.Length) _playing = false;
            o[i..].Clear();
        }
    }

    /// <summary>Einde van de zendbeurt: ook een restje onder de drempel nog afspelen.</summary>
    public void Drain() { lock (_lock) _draining = true; }

    public void Clear() { lock (_lock) { _q.Clear(); _playing = _draining = false; } }
}
