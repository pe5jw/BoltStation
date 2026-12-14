import { T } from "../i18n";
// Tijdelijk paneel: laat zien wat er in dit venster komt.
const PLANNED: Record<string, string[]> = {
  dsp: ["NR1–NR4, NB, ANF", "Squelch"],
  cw: ["Keyer-snelheid en -modus", "Macro's", "CW-decoder", "Break-in"],
  digital: ["FT8-decoder", "WSPR", "RADE"],
  memory: ["Geheugenkanalen en mappen", "Bandstack", "Favorieten"],
  hardware: ["HL2-instellingen", "IO-board en GPIO", "Antenne en ATU", "Kalibratie"],
  log: ["Logboek", "Spotlijst", "DX-cluster (optioneel, standaard uit)"],
  settings: ["Engine-poort en bind", "Optionele netwerkfuncties (allemaal uit)"],
};

export function Placeholder({ panel }: { panel: string }) {
  return (
    <div className="placeholder">
      <p className="dim">{T("Dit venster is nog in aanbouw. Hier komt:")}</p>
      <ul>
        {(PLANNED[panel] ?? []).map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
    </div>
  );
}
