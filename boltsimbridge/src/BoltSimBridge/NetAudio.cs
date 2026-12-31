using System.Buffers.Binary;
using System.Net.Sockets;

namespace BoltSimBridge;

/// <summary>Audio over TCP in plaats van een geluidskaart: 48 kHz mono, 16 bit little endian, beide kanten op. Voor BoltTRXsim.</summary>
public sealed class NetAudio : IDisposable
{
    public const string Id = "net";
    private readonly CancellationTokenSource _stop = new();

    public NetAudio(string address, Action<short[]> captured, SampleRing play, Action<string> log)
    {
        var (host, port) = Net.Split(address, 4710);
        _ = Task.Run(() => Run(host, port, captured, play, log));
    }

    private async Task Run(string host, int port, Action<short[]> captured, SampleRing play, Action<string> log)
    {
        var ct = _stop.Token;
        bool told = false;
        while (!ct.IsCancellationRequested)
        {
            try
            {
                using var tcp = new TcpClient { NoDelay = true };
                await tcp.ConnectAsync(host, port, ct);
                told = false;
                using var both = CancellationTokenSource.CreateLinkedTokenSource(ct);
                var s = tcp.GetStream();
                var rx = Read(s, captured, both.Token);
                var tx = Write(s, play, both.Token);
                await Task.WhenAny(rx, tx);
                both.Cancel();
                await Task.WhenAll(rx, tx);
            }
            catch (Exception ex) when (ex is IOException or SocketException or OperationCanceledException)
            {
                if (ct.IsCancellationRequested) return;
                if (!told) log($"Audio via het netwerk ({host}:{port}) niet bereikbaar. Draait BoltTRXsim?");
                told = true;
            }
            try { await Task.Delay(1000, ct); } catch (OperationCanceledException) { return; }
        }
    }

    private static async Task Read(Stream s, Action<short[]> captured, CancellationToken ct)
    {
        var b = new byte[960];
        while (true)
        {
            await s.ReadExactlyAsync(b, ct);
            var pcm = new short[480];
            for (int i = 0; i < pcm.Length; i++) pcm[i] = BinaryPrimitives.ReadInt16LittleEndian(b.AsSpan(i * 2));
            captured(pcm);
        }
    }

    private static async Task Write(Stream s, SampleRing play, CancellationToken ct)
    {
        var pcm = new short[480];
        var b = new byte[960];
        long next = Environment.TickCount64;
        while (true)
        {
            long now = Environment.TickCount64;
            if (now < next) { await Task.Delay((int)(next - now), ct); continue; }
            if (now - next > 500) next = now;
            next += 10;
            play.Read(pcm);
            for (int i = 0; i < pcm.Length; i++) BinaryPrimitives.WriteInt16LittleEndian(b.AsSpan(i * 2), pcm[i]);
            await s.WriteAsync(b, ct);
        }
    }

    public void Dispose() => _stop.Cancel();
}
