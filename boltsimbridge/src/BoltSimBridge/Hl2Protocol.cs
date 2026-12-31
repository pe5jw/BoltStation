using System.Buffers.Binary;
using System.Numerics;

namespace BoltSimBridge;

/// <summary>Wat het SDR-programma de "Hermes-Lite 2" heeft opgedragen.</summary>
public sealed class Hl2Commands
{
    public int SampleRate = 48_000;
    public int Receivers = 1;
    public bool Mox;
    public long TxHz;
    /// <summary>Voorversterking (-12 tot +48 dB). Het programma telt die van de S-meter af, dus het signaal moet ermee veranderen.</summary>
    public int LnaDb = DefaultLnaDb;
    public const int DefaultLnaDb = 19;
    public readonly long[] RxHz = new long[Hl2Protocol.MaxReceivers];
    /// <summary>Antwoord dat het programma met het RQST-bit vroeg (C0..C4), of null.</summary>
    public byte[]? PendingAck;
}

/// <summary>
/// openHPSDR protocol 1 zoals een Hermes-Lite 2 het spreekt, zonder sockets.
/// Bron: https://github.com/softerhardware/Hermes-Lite2/wiki/Protocol
/// IQ op de draad is gespiegeld ten opzichte van het gebruikelijke teken (positief = boven de
/// afstemfrequentie); daarom wordt Q overal omgekeerd.
/// </summary>
public static class Hl2Protocol
{
    public const int Port = 1024;
    public const int PacketLength = 1032;
    public const int MaxReceivers = 12;
    private const byte FirmwareVersion = 74;
    // Lokaal beheerd adres, per computer anders: een SDR-programma houdt twee radio's met hetzelfde MAC-adres voor één
    private static readonly byte[] Mac = [0x02, 0x4A, 0x57, .. System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(Environment.MachineName)).AsSpan(0, 3)];

    public static bool IsDiscovery(ReadOnlySpan<byte> p) => p.Length >= 3 && p[0] == 0xEF && p[1] == 0xFE && p[2] == 0x02;
    public static bool IsStartStop(ReadOnlySpan<byte> p) => p.Length >= 4 && p[0] == 0xEF && p[1] == 0xFE && p[2] == 0x04;
    public static bool IsData(ReadOnlySpan<byte> p) =>
        p.Length == PacketLength && p[0] == 0xEF && p[1] == 0xFE && p[2] == 0x01 && p[3] == 0x02;

    public static byte[] DiscoveryReply(bool busy)
    {
        var b = new byte[60];
        b[0] = 0xEF; b[1] = 0xFE; b[2] = busy ? (byte)3 : (byte)2;
        Mac.CopyTo(b, 3);
        b[9] = FirmwareVersion;
        b[10] = 0x06;      // Hermes-Lite 2
        b[0x13] = 4;       // aantal ontvangers
        b[0x15] = 2;       // subversie
        return b;
    }

    /// <summary>Verwerkt een pakket van het programma. Zend-IQ (48 kHz) gaat naar <paramref name="txIq"/> als de zender aan staat.</summary>
    public static bool ParseData(ReadOnlySpan<byte> p, Hl2Commands c, List<Complex> txIq)
    {
        if (!IsData(p)) return false;
        for (int f = 0; f < 2; f++)
        {
            var u = p.Slice(8 + f * 512, 512);
            if (u[0] != 0x7F || u[1] != 0x7F || u[2] != 0x7F) return false;
            byte c0 = u[3];
            c.Mox = (c0 & 1) != 0;
            int addr = (c0 >> 1) & 0x3F;
            uint data = BinaryPrimitives.ReadUInt32BigEndian(u[4..8]);
            switch (addr)
            {
                case 0x00:
                    c.SampleRate = 48_000 << (int)((data >> 24) & 3);
                    c.Receivers = Math.Clamp((int)((data >> 3) & 0x0F) + 1, 1, MaxReceivers);
                    break;
                case 0x01: c.TxHz = data; break;
                case 0x0A: // bit 6: versterking zoals de HL2; anders de stapverzwakker van de Hermes, aan met bit 5
                    c.LnaDb = (u[7] & 0x40) != 0 ? (u[7] & 0x3F) - 12 : Hl2Commands.DefaultLnaDb - ((u[7] & 0x20) != 0 ? u[7] & 0x1F : 0);
                    break;
                case >= 0x02 and <= 0x08: c.RxHz[addr - 0x02] = data; break;
                case >= 0x12 and <= 0x16: c.RxHz[addr - 0x12 + 7] = data; break;
            }
            if ((c0 & 0x80) != 0)
            {
                // Instellingen bevestigen; I2C en SPI zijn er niet, dus daarop een fout
                bool bus = addr is 0x3B or 0x3C or 0x3D;
                c.PendingAck = [(byte)(0x80 | (bus ? 0x3F : addr) << 1), u[4], u[5], u[6], u[7]];
            }
            if (!c.Mox) continue;
            for (int i = 8; i < 512; i += 8)
                txIq.Add(new Complex(
                    BinaryPrimitives.ReadInt16BigEndian(u.Slice(i + 4, 2)) / 32768.0,
                    -BinaryPrimitives.ReadInt16BigEndian(u.Slice(i + 6, 2)) / 32768.0));
        }
        return true;
    }

    /// <summary>Samples per ontvanger in één pakket (twee frames).</summary>
    public static int SamplesPerPacket(int receivers) => 504 / (receivers * 6 + 2) * 2;

    /// <param name="iq">Per ontvanger <see cref="SamplesPerPacket"/> samples, achter elkaar.</param>
    public static void BuildRx(Span<byte> p, uint seq, int receivers, ReadOnlySpan<Complex> iq, byte[]? ack)
    {
        p[..PacketLength].Clear();
        p[0] = 0xEF; p[1] = 0xFE; p[2] = 0x01; p[3] = 0x06;
        BinaryPrimitives.WriteUInt32BigEndian(p[4..8], seq);
        int perPacket = SamplesPerPacket(receivers), perFrame = perPacket / 2;
        for (int f = 0; f < 2; f++)
        {
            var u = p.Slice(8 + f * 512, 512);
            u[0] = u[1] = u[2] = 0x7F;
            if (f == 0 && ack is not null) ack.CopyTo(u[3..]);
            else Telemetry(u.Slice(3, 5), (int)((seq * 2 + f) % 3));
            int o = 8;
            for (int s = 0; s < perFrame; s++)
            {
                for (int r = 0; r < receivers; r++)
                {
                    var x = iq[r * perPacket + f * perFrame + s];
                    Write24(u.Slice(o, 3), x.Real);
                    Write24(u.Slice(o + 3, 3), -x.Imaginary);
                    o += 6;
                }
                o += 2; // microfoon: niet aanwezig
            }
        }
    }

    private static void Telemetry(Span<byte> cc, int addr)
    {
        // Bit 0 is de PTT-ingang van de HL2, niet de zendstand. Zou hier de MOX van het programma terugkomen, dan houdt
        // een programma als Quisk dat voor een ingedrukte PTT en blijft het zenden.
        cc[0] = (byte)(addr << 3);
        if (addr == 0) { cc[1] = 0x02; cc[4] = FirmwareVersion; }                  // zenden niet geblokkeerd
        else if (addr == 1) BinaryPrimitives.WriteUInt16BigEndian(cc[1..3], 942);  // vaste 25 °C
    }

    private static void Write24(Span<byte> b, double v)
    {
        int i = (int)Math.Clamp(v * 8_388_607.0, -8_388_608.0, 8_388_607.0);
        b[0] = (byte)(i >> 16); b[1] = (byte)(i >> 8); b[2] = (byte)i;
    }
}
