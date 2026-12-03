// Gedeeld tussen TRX-venster en MIDI: stapgrootte en bandlijst.
import { Signal, type RxMode } from "./client";

export const STEPS = [1, 10, 50, 100, 500, 1000, 5000, 10000];

const STEP_KEY = "boltstation.step";
export const tuneStep = new Signal<number>(Number(localStorage.getItem(STEP_KEY)) || 100);
tuneStep.subscribe(() => localStorage.setItem(STEP_KEY, String(tuneStep.get())));

/**
 * Huidige stap. Ook uit de gedeelde opslag gelezen, zodat MIDI altijd de laatste
 * keuze uit het TRX-venster volgt, ongeacht welk venster hem zette.
 */
export function currentStep(): number {
  const saved = Number(localStorage.getItem(STEP_KEY));
  return STEPS.includes(saved) ? saved : tuneStep.get();
}

export function cycleStep(dir: 1 | -1) {
  const i = Math.max(0, STEPS.indexOf(currentStep()));
  tuneStep.set(STEPS[(i + dir + STEPS.length) % STEPS.length]);
}

export interface Band {
  name: string;
  low: number;
  high: number;
  hz: number;
  mode: RxMode;
}

// IARU regio 1; hz/mode = waar je landt bij kiezen.
export const BANDS: Band[] = [
  { name: "160", low: 1_810_000, high: 2_000_000, hz: 1_840_000, mode: "LSB" },
  { name: "80", low: 3_500_000, high: 3_800_000, hz: 3_700_000, mode: "LSB" },
  { name: "60", low: 5_351_500, high: 5_366_500, hz: 5_354_000, mode: "USB" },
  { name: "40", low: 7_000_000, high: 7_200_000, hz: 7_100_000, mode: "LSB" },
  { name: "30", low: 10_100_000, high: 10_150_000, hz: 10_136_000, mode: "DIGU" },
  { name: "20", low: 14_000_000, high: 14_350_000, hz: 14_200_000, mode: "USB" },
  { name: "17", low: 18_068_000, high: 18_168_000, hz: 18_130_000, mode: "USB" },
  { name: "15", low: 21_000_000, high: 21_450_000, hz: 21_200_000, mode: "USB" },
  { name: "12", low: 24_890_000, high: 24_990_000, hz: 24_940_000, mode: "USB" },
  { name: "10", low: 28_000_000, high: 29_700_000, hz: 28_500_000, mode: "USB" },
  { name: "6", low: 50_000_000, high: 52_000_000, hz: 50_150_000, mode: "USB" },
];

/** Volgende/vorige band vanaf een frequentie (buiten een band: de dichtstbijzijnde in die richting). */
export function nextBand(hz: number, dir: 1 | -1): Band {
  const i = BANDS.findIndex((b) => hz >= b.low && hz <= b.high);
  if (i >= 0) return BANDS[Math.min(BANDS.length - 1, Math.max(0, i + dir))];
  return dir > 0 ? BANDS.find((b) => b.low > hz) ?? BANDS[BANDS.length - 1] : [...BANDS].reverse().find((b) => b.high < hz) ?? BANDS[0];
}
