// Binaire WebSocket-frames van station-engine (/ws).
// Alles little-endian. Bron: Zeus.Contracts/*Frame.cs, MsgType.cs, WireFormat.cs.
//
// Twee soorten frames:
//  - met 16-byte header: [type u8][flags u8][payloadLen u16][seq u32][tsUnixMs f64] + body
//    (o.a. DisplayFrame 0x01)
//  - "kaal": [type u8] + body (meters, MOX, VFO — lichtgewicht, geen header)

export const MsgType = {
  DisplayFrame: 0x01,
  AudioPcm: 0x02,
  TxMetersV2: 0x16,
  PsMeters: 0x18,
  RxMetersV2: 0x19,
  RxMetersV2Secondary: 0x27,
  MoxState: 0x1c,
  VfoState: 0x26,
  CwDecodedText: 0x31,
  // client → server
  AudioStreamRequest: 0x21,
  DisplayStreamRequest: 0x22,
} as const;

const HEADER = 16;

export interface DisplayFrame {
  seq: number;
  rxId: number;
  panValid: boolean;
  wfValid: boolean;
  width: number;
  centerHz: number;
  hzPerPixel: number;
  pan: Float32Array;
  wf: Float32Array;
}

export interface RxMeters {
  rxId: number;
  signalPk: number; // dBm
  signalAv: number; // dBm
  adcPk: number; // dBFS
  adcAv: number; // dBFS
  agcGain: number; // dB
  signalMaxBin: number; // dBm
}

export interface TxMeters {
  fwdWatts: number;
  refWatts: number;
  swr: number;
  micPk: number;
  alcPk: number;
  alcGr: number;
  compPk: number;
  outPk: number;
  lvlrGr: number;
  cfcGr: number;
}

/** PureSignal, 10× per seconde zolang het aan staat (PsMetersFrame.cs). */
export interface PsMeters {
  /** terugkoppelniveau 0…256; goed is 128…181 */
  feedback: number;
  correctionDb: number;
  calState: number;
  correcting: boolean;
  /** hoogste zendniveau dat de kalibratie zag (vergelijk met HW-piek) */
  maxTxEnvelope: number;
}

export interface CwDecoded {
  text: string;
  wpm: number;
  snrDb: number;
  confidence: number;
  pitchHz: number;
  locked: boolean;
  receiver: number;
}

export interface MoxState {
  mox: boolean;
  tun: boolean;
}

export interface VfoState {
  receiver: number;
  vfoHz: number;
  radioLoHz: number;
}

export type Frame =
  | { kind: "display"; f: DisplayFrame }
  | { kind: "rxMeters"; f: RxMeters }
  | { kind: "txMeters"; f: TxMeters }
  | { kind: "psMeters"; f: PsMeters }
  | { kind: "mox"; f: MoxState }
  | { kind: "vfo"; f: VfoState }
  | { kind: "audio"; f: { rxId: number; rate: number; samples: Float32Array } }
  | { kind: "cwText"; f: CwDecoded }
  | { kind: "other"; type: number; bytes: number };

/** WDSP-sentinel (≈ −400) betekent "trap niet actief". */
export const isBypassed = (v: number) => v < -300;

function i64(dv: DataView, off: number): number {
  return Number(dv.getBigInt64(off, true));
}

export function parseFrame(buf: ArrayBuffer): Frame {
  const dv = new DataView(buf);
  const type = dv.getUint8(0);
  switch (type) {
    case MsgType.DisplayFrame: {
      if (buf.byteLength < HEADER + 16) break;
      const payloadLen = dv.getUint16(2, true);
      const seq = dv.getUint32(4, true);
      const b = HEADER;
      const flags = dv.getUint8(b + 1);
      const width = dv.getUint16(b + 2, true);
      const centerHz = i64(dv, b + 4);
      const hzPerPixel = dv.getFloat32(b + 12, true);
      if (payloadLen < 16 + width * 8 || buf.byteLength < HEADER + 16 + width * 8) {
        return { kind: "other", type, bytes: buf.byteLength };
      }
      // Float32Array vereist 4-byte alignment: 16+16 = 32, dus ok.
      const pan = new Float32Array(buf, b + 16, width);
      const wf = new Float32Array(buf, b + 16 + width * 4, width);
      return {
        kind: "display",
        f: {
          seq,
          rxId: dv.getUint8(b),
          panValid: (flags & 1) !== 0,
          wfValid: (flags & 2) !== 0,
          width,
          centerHz,
          hzPerPixel,
          pan,
          wf,
        },
      };
    }
    case MsgType.RxMetersV2:
    case MsgType.RxMetersV2Secondary: {
      if (buf.byteLength < 29) break;
      const f = (i: number) => dv.getFloat32(1 + i * 4, true);
      return {
        kind: "rxMeters",
        f: {
          signalPk: f(0),
          signalAv: f(1),
          adcPk: f(2),
          adcAv: f(3),
          agcGain: f(4),
          signalMaxBin: buf.byteLength >= 33 ? f(7) : -200,
          rxId: buf.byteLength >= 34 ? dv.getUint8(33) : type === MsgType.RxMetersV2 ? 0 : 1,
        },
      };
    }
    case MsgType.TxMetersV2: {
      if (buf.byteLength < 81) break;
      const f = (i: number) => dv.getFloat32(1 + i * 4, true);
      return {
        kind: "txMeters",
        f: {
          fwdWatts: f(0),
          refWatts: f(1),
          swr: f(2),
          micPk: f(3),
          lvlrGr: f(9),
          cfcGr: f(12),
          compPk: f(13),
          alcPk: f(15),
          alcGr: f(17),
          outPk: f(18),
        },
      };
    }
    case MsgType.PsMeters: {
      if (buf.byteLength < 15) break;
      return {
        kind: "psMeters",
        f: {
          feedback: dv.getFloat32(1, true),
          correctionDb: dv.getFloat32(5, true),
          calState: dv.getUint8(9),
          correcting: dv.getUint8(10) !== 0,
          maxTxEnvelope: dv.getFloat32(11, true),
        },
      };
    }
    case 0x02: {
      // AudioPcm: 16-byte header + rxId u8, channels u8, rate u32, count u16, f32le
      const b = HEADER;
      if (buf.byteLength < b + 8) break;
      const ch = dv.getUint8(b + 1);
      const rate = dv.getUint32(b + 2, true);
      const n = dv.getUint16(b + 6, true);
      if (buf.byteLength < b + 8 + n * ch * 4 || ch < 1) break;
      const samples = new Float32Array(n);
      for (let i = 0; i < n; i++) samples[i] = dv.getFloat32(b + 8 + i * ch * 4, true);
      return { kind: "audio", f: { rxId: dv.getUint8(b), rate, samples } };
    }
    case 0x31: {
      // CwDecodedText: wpm u16, snr f32, conf f32, textLen u16, text, pitch u16, locked u8, receiver u8
      if (buf.byteLength < 13) break;
      const n = dv.getUint16(11, true);
      if (buf.byteLength < 13 + n) break;
      const text = new TextDecoder().decode(new Uint8Array(buf, 13, n));
      const t = 13 + n;
      const has = buf.byteLength >= t + 3;
      return {
        kind: "cwText",
        f: {
          text,
          wpm: dv.getUint16(1, true),
          snrDb: dv.getFloat32(3, true),
          confidence: dv.getFloat32(7, true),
          pitchHz: has ? dv.getUint16(t, true) : 0,
          locked: has ? dv.getUint8(t + 2) !== 0 : false,
          receiver: buf.byteLength >= t + 4 ? dv.getUint8(t + 3) : 0,
        },
      };
    }
    case MsgType.MoxState: {
      if (buf.byteLength < 4) break;
      return { kind: "mox", f: { mox: dv.getUint8(1) !== 0, tun: dv.getUint8(2) !== 0 } };
    }
    case MsgType.VfoState: {
      if (buf.byteLength < 18) break;
      return {
        kind: "vfo",
        f: { receiver: dv.getUint8(1), vfoHz: i64(dv, 2), radioLoHz: i64(dv, 10) },
      };
    }
  }
  return { kind: "other", type, bytes: buf.byteLength };
}

/** Vraag de engine om (geen) audio-PCM over de WebSocket te sturen. */
export function audioStreamRequest(on: boolean): Uint8Array {
  return new Uint8Array([MsgType.AudioStreamRequest, on ? 1 : 0]);
}

/** Vraag de engine om panadapter/waterval-frames. Zonder dit stuurt hij ze niet. */
export function displayStreamRequest(on: boolean): Uint8Array {
  return new Uint8Array([MsgType.DisplayStreamRequest, on ? 1 : 0]);
}
