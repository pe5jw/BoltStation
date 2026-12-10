// DeepCW in het venster: audio van de engine → omlaag naar 3200 Hz met het signaal
// op 800 Hz (main thread, licht) → worker (model). Volgt de toon zelf binnen ±70 Hz
// van de gewenste toon (CW-pitch of 'toon vast').
import { DownConverter, ToneTracker } from "./downconvert";

export interface DeepCwText {
  committed: string;
  pending: string;
}

export class DeepCwReceiver {
  private worker: Worker;
  private dc = new DownConverter();
  private tracker = new ToneTracker();
  private batch: Float32Array[] = [];
  private batchLen = 0;
  private lastTrack = 0;
  private wanted = -1;
  private lockTone = false;
  /** gevolgde toon in Hz (voor de weergave) */
  tone = 600;
  locked = false;

  constructor(
    onText: (t: DeepCwText) => void,
    onState: (s: { ready: boolean; error?: string }) => void,
  ) {
    this.worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    this.worker.onmessage = (ev) => {
      const m = ev.data;
      if (m.type === "text") onText({ committed: m.committed, pending: m.pending });
      else if (m.type === "ready") onState({ ready: true });
      else if (m.type === "error") onState({ ready: false, error: m.error });
    };
    this.worker.onerror = (e) => onState({ ready: false, error: e.message || "worker-fout" });
  }

  /**
   * Gewenste toon (CW-pitch) en of die vast staat (dan niet zoeken). Alleen bij
   * een echte wijziging opnieuw beginnen; anders blijft de gevolgde toon staan,
   * ook als het signaal even wegvalt (QSB, pauze tussen woorden).
   */
  setWanted(hz: number, fixed: boolean) {
    const changed = fixed !== this.lockTone || Math.abs(hz - this.wanted) > 1;
    this.wanted = hz;
    this.lockTone = fixed;
    if (!changed) return;
    this.tone = hz;
    this.locked = false;
    this.dc.setTone(hz);
    this.tracker.clear();
  }

  push(samples: Float32Array, rate: number) {
    const y = this.dc.process(samples, rate);
    if (y.length === 0) return;
    this.tracker.push(y);
    this.batch.push(y);
    this.batchLen += y.length;
    // ~0,25 s per bericht naar de worker
    if (this.batchLen >= 800) {
      const all = new Float32Array(this.batchLen);
      let o = 0;
      for (const b of this.batch) {
        all.set(b, o);
        o += b.length;
      }
      this.batch = [];
      this.batchLen = 0;
      this.worker.postMessage({ type: "audio", samples: all }, [all.buffer]);
    }
    const now = performance.now();
    if (!this.lockTone && now - this.lastTrack > 500) {
      this.lastTrack = now;
      const off = this.tracker.offset(this.wanted - this.tone);
      if (off == null) {
        this.locked = false;
      } else {
        this.locked = true;
        if (Math.abs(off) > 3) {
          this.tone = Math.round(this.tone + off);
          this.dc.setTone(this.tone);
          this.tracker.clear();
        }
      }
    }
  }

  reset() {
    this.worker.postMessage({ type: "reset" });
  }

  stop() {
    this.worker.terminate();
  }
}
