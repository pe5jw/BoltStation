import { T } from "../i18n";
// Alle MIDI-acties van BoltStation. `turn` = leren als draaiknop (rechtsom, dan linksom);
// anders als knop. Een knop-actie op een encoder werkt ook: rechtsom = de actie,
// linksom = de tegenhanger (`opposite`).

export interface MidiActionDef {
  id: string;
  label: string;
  turn?: boolean;
  opposite?: string;
}

export const MIDI_GROUPS: { group: string; actions: MidiActionDef[] }[] = [
  {
    group: T("F-toetsen (alle modes)"),
    actions: [
      ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ id: `fkey.${n}`, label: `F${n}` })),
      { id: "fkey.stop", label: T("Zenden stoppen (Esc)") },
    ],
  },
  {
    group: T("VFO"),
    actions: [
      { id: "vfo", label: T("VFO-knop"), turn: true },
      { id: "split", label: T("Split aan/uit") },
      { id: "splitTx", label: T("TX-frequentie (split)"), turn: true },
      { id: "step.next", label: T("Stapgrootte groter"), opposite: "step.prev" },
      { id: "step.prev", label: T("Stapgrootte kleiner"), opposite: "step.next" },
    ],
  },
  {
    group: T("Zenden"),
    actions: [
      { id: "ptt", label: T("PTT") },
      { id: "mox", label: T("MOX aan/uit") },
      { id: "tune", label: T("TUNE aan/uit") },
      { id: "drive", label: T("Drive"), turn: true },
      { id: "mic", label: T("Mic-versterking"), turn: true },
    ],
  },
  {
    group: T("Audio"),
    actions: [
      { id: "af", label: T("Volume (AF)"), turn: true },
      { id: "mute", label: T("Geluid aan/uit") },
      { id: "leveler", label: T("Leveler aan/uit") },
    ],
  },
  {
    group: T("Band"),
    actions: [
      { id: "band.up", label: T("Band omhoog"), opposite: "band.down" },
      { id: "band.down", label: T("Band omlaag"), opposite: "band.up" },
      ...["160", "80", "60", "40", "30", "20", "17", "15", "12", "10", "6"].map((b) => ({ id: `band.${b}`, label: `${b} m` })),
    ],
  },
  {
    group: T("Mode"),
    actions: [
      { id: "mode.next", label: T("Volgende mode"), opposite: "mode.prev" },
      { id: "mode.prev", label: T("Vorige mode"), opposite: "mode.next" },
      ...["LSB", "USB", "CWL", "CWU", "AM", "FM", "DIGL", "DIGU"].map((m) => ({ id: `mode.${m}`, label: m })),
    ],
  },
  {
    group: T("DSP"),
    actions: [
      { id: "nr.next", label: T("NR: volgende (uit/NR1/NR2/NR4)") },
      { id: "nr.off", label: T("NR uit") },
      { id: "nr.Emnr", label: T("NR2 aan/uit") },
      { id: "nb.next", label: T("NB: volgende (uit/NB1/NB2)") },
      { id: "anf", label: T("ANF aan/uit") },
      { id: "snb", label: T("SNB aan/uit") },
      { id: "notch", label: T("Notches aan/uit") },
      { id: "nbThr", label: T("NB-drempel"), turn: true },
    ],
  },
  {
    group: T("CW"),
    actions: [
      { id: "cw.stop", label: T("CW stoppen") },
      { id: "cwWpm", label: T("CW-snelheid"), turn: true },
    ],
  },
  {
    group: T("Seinsleutel (MIDI)"),
    actions: [
      { id: "cw.key", label: T("Handsleutel") },
      { id: "cw.dot", label: T("Paddle punt") },
      { id: "cw.dash", label: T("Paddle streep") },
    ],
  },
  {
    group: T("Geheugen"),
    actions: [
      { id: "mem.next", label: T("Volgend kanaal") },
      { id: "mem.prev", label: T("Vorig kanaal") },
      { id: "mem.save", label: T("Huidige frequentie opslaan") },
    ],
  },
  {
    group: T("Hardware"),
    actions: [
      { id: "lna", label: T("LNA-versterking"), turn: true },
      { id: "autoAtt", label: T("Auto-ATT aan/uit") },
    ],
  },
  {
    group: T("AGC"),
    actions: [
      { id: "agc.next", label: T("Volgende AGC-modus") },
      { id: "agcTop", label: T("AGC-T"), turn: true },
    ],
  },
  {
    group: T("Spectrum"),
    actions: [
      { id: "zoom", label: T("Zoom (draaiknop)"), turn: true },
      { id: "zoom.in", label: T("Inzoomen"), opposite: "zoom.out" },
      { id: "zoom.out", label: T("Uitzoomen"), opposite: "zoom.in" },
    ],
  },
];

export const MIDI_ACTIONS = new Map(MIDI_GROUPS.flatMap((g) => g.actions).map((a) => [a.id, a]));

// ── Instellingen (zoals Rust ze opslaat in data/midi.json) ────────────────

export type MidiKind = "controlChange" | "noteOn" | "noteOff" | "other";
export type ControlType = "button" | "encoder" | "knob";
export type EncoderMode = "offset" | "twosComplement" | "signedBit";

export interface EncoderSettings {
  mode: EncoderMode;
  center: number;
  invert: boolean;
}

export interface MidiControl {
  kind: MidiKind;
  channel: number;
  number: number;
  type: ControlType;
}

export interface MidiBinding {
  action: string;
  control: MidiControl;
  encoder?: EncoderSettings;
}

export interface MidiConfig {
  enabled: boolean;
  device: string | null;
  pttMode: "hold" | "toggle";
  bindings: MidiBinding[];
}

export interface MidiMessage {
  kind: MidiKind;
  channel: number;
  number: number;
  value: number;
}

export interface MidiActionEvent {
  action: string;
  /** PTT: "on" | "off" | "toggle" (modus al toegepast door de shell) */
  event: "press" | "release" | "turn" | "value" | "on" | "off" | "toggle";
  steps: number;
  value: number;
}

export const ENCODER_CHOICES: { label: string; enc: EncoderSettings }[] = [
  { label: T("rond 64 (63 / 65)"), enc: { mode: "offset", center: 64, invert: false } },
  { label: T("rond 65 (64 / 66)"), enc: { mode: "offset", center: 65, invert: false } },
  { label: T("1 / 127 (two's complement)"), enc: { mode: "twosComplement", center: 64, invert: false } },
  { label: T("1 / 65 (signed bit)"), enc: { mode: "signedBit", center: 64, invert: false } },
];

export function describeControl(c: MidiControl, enc?: EncoderSettings): string {
  const addr = c.kind === "controlChange" ? `CC ${c.number}` : `Noot ${c.number}`;
  const type = c.type === "encoder" ? "encoder" : c.type === "knob" ? "draaiknop/schuif" : "knop";
  const coding =
    c.type === "encoder" && enc
      ? ` (${ENCODER_CHOICES.find((x) => x.enc.mode === enc.mode && (enc.mode !== "offset" || x.enc.center === enc.center))?.label ?? enc.mode}${enc.invert ? ", omgedraaid" : ""})`
      : "";
  return `${addr} · kanaal ${c.channel} · ${type}${coding}`;
}

export function describeMessage(m: MidiMessage): string {
  if (m.kind === "controlChange") return `CC ${m.number} · kanaal ${m.channel} · waarde ${m.value}`;
  if (m.kind === "noteOn" && m.value > 0) return `Noot ${m.number} · kanaal ${m.channel} · ingedrukt (${m.value})`;
  return `Noot ${m.number} · kanaal ${m.channel} · losgelaten`;
}
