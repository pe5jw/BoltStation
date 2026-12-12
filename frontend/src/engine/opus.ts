// Opus voor de webtoegang (engine-patch 09): RX-audio gecomprimeerd van de engine,
// microfoon gecomprimeerd naar de engine. Decoderen/encoderen met WebCodecs; voor
// RX is er een WASM-decoder (opus-decoder, MIT) als de browser geen WebCodecs heeft.

export interface RxCodec {
  /** Opus gebruiken (anders ongecomprimeerde PCM, ±1,5 Mbit/s) */
  opus: boolean;
  /** bitrate in kbit/s */
  kbps: number;
  /** framelengte in ms: korter = minder vertraging */
  frameMs: 2.5 | 5 | 10 | 20;
  /** kleinste buffer in de browser (ms); groeit vanzelf bij haperingen */
  bufferMs: number;
}
export interface TxCodec {
  opus: boolean;
  kbps: number;
  frameMs: 10 | 20 | 40;
}
export interface WebCodec {
  rx: RxCodec;
  tx: TxCodec;
}

const KEY = "boltstation.webCodec2";
export const DEFAULT_CODEC: WebCodec = {
  rx: { opus: true, kbps: 32, frameMs: 5, bufferMs: 30 },
  tx: { opus: true, kbps: 64, frameMs: 20 },
};
export const OPUS_KBPS = [12, 16, 24, 32, 48, 64, 96];
export const RX_FRAMES: RxCodec["frameMs"][] = [2.5, 5, 10, 20];
export const RX_BUFFERS = [15, 20, 30, 40, 60];
export const TX_FRAMES: TxCodec["frameMs"][] = [10, 20, 40];

export function loadCodec(): WebCodec {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "");
    const d = DEFAULT_CODEC;
    return {
      rx: {
        opus: typeof v.rx?.opus === "boolean" ? v.rx.opus : d.rx.opus,
        kbps: OPUS_KBPS.includes(v.rx?.kbps) ? v.rx.kbps : d.rx.kbps,
        frameMs: RX_FRAMES.includes(v.rx?.frameMs) ? v.rx.frameMs : d.rx.frameMs,
        bufferMs: RX_BUFFERS.includes(v.rx?.bufferMs) ? v.rx.bufferMs : d.rx.bufferMs,
      },
      tx: {
        opus: typeof v.tx?.opus === "boolean" ? v.tx.opus : d.tx.opus,
        kbps: OPUS_KBPS.includes(v.tx?.kbps) ? v.tx.kbps : d.tx.kbps,
        frameMs: TX_FRAMES.includes(v.tx?.frameMs) ? v.tx.frameMs : d.tx.frameMs,
      },
    };
  } catch {
    return structuredClone(DEFAULT_CODEC);
  }
}

export function saveCodec(c: WebCodec) {
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    /* niet erg */
  }
  window.dispatchEvent(new CustomEvent("boltstation-webcodec"));
}

/** 0xB0: RX-audio als Opus aan/uit; frame in stappen van 2,5 ms. */
export function opusRequestFrame(c: WebCodec): Uint8Array {
  const f = new Uint8Array(5);
  f[0] = 0xb0;
  f[1] = c.rx.opus ? 1 : 0;
  f[2] = c.rx.kbps & 0xff;
  f[3] = (c.rx.kbps >> 8) & 0xff;
  f[4] = Math.round(c.rx.frameMs / 2.5);
  return f;
}

type Sink = (samples: Float32Array) => void;

/** Decodeert 0xB1-pakketten naar 48 kHz mono. */
export class OpusRxDecoder {
  private wc: AudioDecoder | null = null;
  private wasm: { decodeFrame: (f: Uint8Array) => { channelData: Float32Array[]; samplesDecoded: number }; free: () => void } | null = null;
  private queue: Uint8Array[] = [];
  private ready = false;
  private failed = false;
  private ts = 0;
  /** "webcodecs" of "wasm" zodra bekend */
  kind: string | null = null;

  constructor(private sink: Sink) {
    void this.init();
  }

  private async init() {
    try {
      if (typeof AudioDecoder !== "undefined") {
        const cfg: AudioDecoderConfig = { codec: "opus", sampleRate: 48_000, numberOfChannels: 1 };
        const ok = await AudioDecoder.isConfigSupported(cfg).catch(() => null);
        if (ok?.supported) {
          const d = new AudioDecoder({
            output: (ad) => {
              const n = ad.numberOfFrames;
              const out = new Float32Array(n);
              ad.copyTo(out, { planeIndex: 0, format: "f32-planar" });
              ad.close();
              this.sink(out);
            },
            error: () => {
              // decoder kapot: opnieuw beginnen bij het volgende pakket
              this.wc = null;
              this.ready = false;
              void this.init();
            },
          });
          d.configure(cfg);
          this.wc = d;
          this.kind = "webcodecs";
        }
      }
      if (!this.wc) {
        const { OpusDecoder } = await import("opus-decoder");
        const dec = new OpusDecoder({ channels: 1 });
        await dec.ready;
        this.wasm = dec;
        this.kind = "wasm";
      }
      this.ready = true;
      const q = this.queue;
      this.queue = [];
      for (const p of q) this.push(p);
    } catch {
      this.failed = true;
    }
  }

  push(packet: Uint8Array) {
    if (this.failed) return;
    if (!this.ready) {
      if (this.queue.length < 50) this.queue.push(packet);
      return;
    }
    if (this.wc) {
      try {
        this.wc.decode(new EncodedAudioChunk({ type: "key", timestamp: this.ts, data: packet }));
        this.ts += 10_000;
      } catch {
        /* één pakket overslaan */
      }
    } else if (this.wasm) {
      const r = this.wasm.decodeFrame(packet);
      if (r.samplesDecoded > 0) this.sink(r.channelData[0].slice(0, r.samplesDecoded));
    }
  }

  close() {
    try {
      this.wc?.close();
    } catch {
      /* al dicht */
    }
    this.wasm?.free();
    this.wc = null;
    this.wasm = null;
  }
}

/** Encodeert 48 kHz mono microfoonaudio naar Opus-pakketten (alleen WebCodecs). */
export class OpusMicEncoder {
  private enc: AudioEncoder | null = null;
  private ts = 0;
  static async supported(c: TxCodec): Promise<boolean> {
    if (typeof AudioEncoder === "undefined") return false;
    const r = await AudioEncoder.isConfigSupported(OpusMicEncoder.config(c)).catch(() => null);
    return !!r?.supported;
  }
  private static config(c: TxCodec): AudioEncoderConfig {
    return {
      codec: "opus",
      sampleRate: 48_000,
      numberOfChannels: 1,
      bitrate: c.kbps * 1000,
      // frameDuration in µs
      // zendkwaliteit: hoogste complexiteit
      opus: { frameDuration: c.frameMs * 1000, complexity: 10 },
    } as AudioEncoderConfig;
  }

  constructor(c: TxCodec, onPacket: (p: Uint8Array) => void) {
    this.enc = new AudioEncoder({
      output: (chunk) => {
        const b = new Uint8Array(chunk.byteLength);
        chunk.copyTo(b);
        onPacket(b);
      },
      error: () => {
        this.enc = null;
      },
    });
    this.enc.configure(OpusMicEncoder.config(c));
  }

  push(samples: Float32Array) {
    if (!this.enc) return;
    const ad = new AudioData({
      format: "f32-planar",
      sampleRate: 48_000,
      numberOfFrames: samples.length,
      numberOfChannels: 1,
      timestamp: this.ts,
      data: samples as Float32Array<ArrayBuffer>,
    });
    this.ts += Math.round((samples.length / 48_000) * 1e6);
    this.enc.encode(ad);
    ad.close();
  }

  close() {
    try {
      this.enc?.close();
    } catch {
      /* al dicht */
    }
    this.enc = null;
  }
}
