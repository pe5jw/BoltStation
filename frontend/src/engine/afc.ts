// AFC: de VFO volgt het signaal binnen de filterbandbreedte, zodat ontvangen én
// zenden precies op de frequentie van het tegenstation liggen.
//  - CW: op basis van de toonhoogte die de CW-decoder van de engine volgt.
//  - RTTY: op basis van een toonzoeker over de ontvangen audio (mark + space).
// Bijsturen gebeurt rustig (max. 1× per seconde, nooit tijdens zenden) en alleen
// als het signaal duidelijk genoeg is.

import { type EngineClient, passbandHz, Signal } from "./client";
import type { RttySettings } from "./rtty";
import type { CwDecoded } from "./wire";

const KEY = "boltstation.afc";
const LAST_KEY = "boltstation.afcLast";

/** AFC aan/uit, gedeeld tussen vensters. */
export const afcOn = new Signal<boolean>(typeof localStorage !== "undefined" && localStorage.getItem(KEY) === "1");
export function setAfc(on: boolean) {
  afcOn.set(on);
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    /* niet erg */
  }
}
if (typeof window !== "undefined")
  window.addEventListener("storage", (e) => {
    if (e.key === KEY) afcOn.set(e.newValue === "1");
  });

/** Eén bijsturing per seconde over alle vensters samen. */
function mayAdjust() {
  const last = Number(localStorage.getItem(LAST_KEY) ?? 0);
  if (Date.now() - last < 1000) return false;
  localStorage.setItem(LAST_KEY, String(Date.now()));
  return true;
}

function canTune(engine: EngineClient) {
  const s = engine.state.get();
  const m = engine.mox.get();
  return s && s.status === "Connected" && !m.mox && !m.tun ? s : null;
}

/**
 * CW: decoder volgt toon `pitchHz`; die moet op de CW-toonhoogte liggen.
 * `force` = eenmalig nuldraaien (knop), ook als AFC uit staat.
 */
export function cwAfcStep(engine: EngineClient, d: CwDecoded, force = false): number | null {
  const s = canTune(engine);
  if (!s || (s.mode !== "CWU" && s.mode !== "CWL")) return null;
  if (!force && !afcOn.get()) return null;
  if (!d.pitchHz) return null;
  // `locked` = de zoeker van de decoder heeft een signaal vast (geen handmatige toon)
  if (!force && (!(d.locked || d.confidence >= 0.55) || d.snrDb < 6)) return null;
  const pitch = s.cwPitchHz ?? 600;
  const err = d.pitchHz - pitch; // positief = toon te hoog
  const halfBw = Math.abs(s.filterHighHz - s.filterLowHz) / 2;
  if (Math.abs(err) < 8 || Math.abs(err) > halfBw + 50) return null;
  if (!force && !mayAdjust()) return null;
  const step = Math.round(err * (force ? 1 : 0.7));
  const delta = s.mode === "CWU" ? step : -step;
  void engine.setVfo(s.vfoHz + delta);
  return delta;
}

// ── RTTY ────────────────────────────────────────────────────────────────

/** Verzamelt audio en zoekt het toonpaar (mark + space) rond de ingestelde tonen. */
export class RttyAfc {
  private buf: Float32Array = new Float32Array(0);
  private rate = 48000;
  /** laatst gevonden afwijking van het midden in Hz (+ = hogere audio), of null */
  lastOffset: number | null = null;

  /** na bijsturen: oude audio (van vóór de verschuiving) weggooien */
  reset() {
    this.buf = new Float32Array(0);
    this.lastOffset = null;
  }

  push(samples: Float32Array, rate: number) {
    this.rate = rate;
    const keep = Math.round(rate * 0.6);
    const n = new Float32Array(Math.min(keep, this.buf.length + samples.length));
    const both = new Float32Array(this.buf.length + samples.length);
    both.set(this.buf);
    both.set(samples, this.buf.length);
    n.set(both.subarray(both.length - n.length));
    this.buf = n;
  }

  private power(hz: number) {
    // Goertzel over de buffer (decimatie 4 voor snelheid)
    const x = this.buf;
    const dec = 4;
    const w = (2 * Math.PI * hz * dec) / this.rate;
    const c = 2 * Math.cos(w);
    let s1 = 0;
    let s2 = 0;
    for (let i = 0; i < x.length; i += dec) {
      const s0 = x[i] + c * s1 - s2;
      s2 = s1;
      s1 = s0;
    }
    return s1 * s1 + s2 * s2 - c * s1 * s2;
  }

  /** Afwijking van het toonpaar t.o.v. de instellingen, of null als er geen duidelijk signaal is. */
  estimate(s: RttySettings, searchHz: number): number | null {
    if (this.buf.length < this.rate * 0.4) return null;
    const center = s.lowHz + s.shiftHz / 2;
    let best = -1;
    let bestOff = 0;
    let sum = 0;
    let n = 0;
    for (let off = -searchHz; off <= searchHz; off += 4) {
      // beide tonen moeten er zijn: meetkundig gemiddelde (één sterke toon telt niet)
      const p = Math.sqrt(this.power(center + off - s.shiftHz / 2) * this.power(center + off + s.shiftHz / 2));
      sum += p;
      n++;
      if (p > best) {
        best = p;
        bestOff = off;
      }
    }
    const avg = sum / n;
    // duidelijk boven de rest, anders niet bijsturen
    if (best < avg * 4) return (this.lastOffset = null);
    // fijner rond het beste punt
    let fine = bestOff;
    let fbest = best;
    for (let off = bestOff - 3; off <= bestOff + 3; off += 1) {
      const p = Math.sqrt(this.power(center + off - s.shiftHz / 2) * this.power(center + off + s.shiftHz / 2));
      if (p > fbest) {
        fbest = p;
        fine = off;
      }
    }
    return (this.lastOffset = fine);
  }
}

/**
 * RTTY: VFO zo verschuiven dat het toonpaar op de ingestelde tonen valt.
 * LSB/DIGL: hogere audio = lagere RF; USB/DIGU andersom.
 */
export function rttyAfcStep(engine: EngineClient, afc: RttyAfc, s: RttySettings, force = false): number | null {
  const st = canTune(engine);
  if (!st || (!force && !afcOn.get())) return null;
  const pb = passbandHz(st);
  const search = Math.max(40, Math.min(250, (pb.high - pb.low) / 2 - s.shiftHz / 2));
  const off = afc.estimate(s, search);
  if (off == null || Math.abs(off) < 5) return null;
  if (!force && !mayAdjust()) return null;
  const step = Math.round(off * (force ? 1 : 0.7));
  const lsb = st.mode === "DIGL" || st.mode === "LSB";
  const delta = lsb ? -step : step;
  void engine.setVfo(st.vfoHz + delta);
  afc.reset();
  return delta;
}

