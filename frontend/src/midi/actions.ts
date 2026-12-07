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
    group: "F-toetsen (alle modes)",
    actions: [
      ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ id: `fkey.${n}`, label: `F${n}` })),
      { id: "fkey.stop", label: "Zenden stoppen (Esc)" },
    ],
  },
  {
    group: "VFO",
    actions: [
      { id: "vfo", label: "VFO-knop", turn: true },
      { id: "split", label: "Split aan/uit" },
      { id: "splitTx", label: "TX-frequentie (split)", turn: true },
      { id: "step.next", label: "Stapgrootte groter", opposite: "step.prev" },
      { id: "step.prev", label: "Stapgrootte kleiner", opposite: "step.next" },
    ],
  },
  {
    group: "Zenden",
    actions: [
      { id: "ptt", label: "PTT" },
      { id: "mox", label: "MOX aan/uit" },
      { id: "tune", label: "TUNE aan/uit" },
      { id: "drive", label: "Drive", turn: true },
      { id: "mic", label: "Mic-versterking", turn: true },
    ],
  },
  {
    group: "Audio",
    actions: [
      { id: "af", label: "Volume (AF)", turn: true },
      { id: "mute", label: "Geluid aan/uit" },
      { id: "leveler", label: "Leveler aan/uit" },
    ],
  },
  {
    group: "Band",
    actions: [
      { id: "band.up", label: "Band omhoog", opposite: "band.down" },
      { id: "band.down", label: "Band omlaag", opposite: "band.up" },
      ...["160", "80", "60", "40", "30", "20", "17", "15", "12", "10", "6"].map((b) => ({ id: `band.${b}`, label: `${b} m` })),
    ],
  },
  {
    group: "Mode",
    actions: [
      { id: "mode.next", label: "Volgende mode", opposite: "mode.prev" },
      { id: "mode.prev", label: "Vorige mode", opposite: "mode.next" },
      ...["LSB", "USB", "CWL", "CWU", "AM", "FM", "DIGL", "DIGU"].map((m) => ({ id: `mode.${m}`, label: m })),
    ],
  },
  {
    group: "DSP",
    actions: [
      { id: "nr.next", label: "NR: volgende (uit/NR1/NR2/NR4)" },
      { id: "nr.off", label: "NR uit" },
      { id: "nr.Emnr", label: "NR2 aan/uit" },
      { id: "nb.next", label: "NB: volgende (uit/NB1/NB2)" },
      { id: "anf", label: "ANF aan/uit" },
      { id: "snb", label: "SNB aan/uit" },
      { id: "notch", label: "Notches aan/uit" },
      { id: "nbThr", label: "NB-drempel", turn: true },
    ],
  },
  {
    group: "CW",
    actions: [
      { id: "cw.stop", label: "CW stoppen" },
      { id: "cwWpm", label: "CW-snelheid", turn: true },
    ],
  },
  {
    group: "Seinsleutel (MIDI)",
    actions: [
      { id: "cw.key", label: "Handsleutel" },
      { id: "cw.dot", label: "Paddle punt" },
      { id: "cw.dash", label: "Paddle streep" },
    ],
  },
  {
    group: "Geheugen",
    actions: [
      { id: "mem.next", label: "Volgend kanaal" },
      { id: "mem.prev", label: "Vorig kanaal" },
      { id: "mem.save", label: "Huidige frequentie opslaan" },
    ],
  },
  {
    group: "Hardware",
    actions: [
      { id: "lna", label: "LNA-versterking", turn: true },
      { id: "autoAtt", label: "Auto-ATT aan/uit" },
    ],
  },
  {
    group: "AGC",
    actions: [
      { id: "agc.next", label: "Volgende AGC-modus" },
      { id: "agcTop", label: "AGC-T", turn: true },
    ],
  },
  {
    group: "Spectrum",
    actions: [
      { id: "zoom", label: "Zoom (draaiknop)", turn: true },
      { id: "zoom.in", label: "Inzoomen", opposite: "zoom.out" },
      { id: "zoom.out", label: "Uitzoomen", opposite: "zoom.in" },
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
  { label: "rond 64 (63 / 65)", enc: { mode: "offset", center: 64, invert: false } },
  { label: "rond 65 (64 / 66)", enc: { mode: "offset", center: 65, invert: false } },
  { label: "1 / 127 (two's complement)", enc: { mode: "twosComplement", center: 64, invert: false } },
  { label: "1 / 65 (signed bit)", enc: { mode: "signedBit", center: 64, invert: false } },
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
