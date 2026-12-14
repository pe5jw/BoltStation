import { T } from "../i18n";
// Tijdelijk paneel: laat zien wat er in dit venster komt.
const PLANNED: Record<string, string[]> = {
  dsp: [T("NR1–NR4, NB, ANF"), "Squelch"],
  cw: [T("Keyer-snelheid en -modus"), "Macro's", "CW-decoder", "Break-in"],
  digital: ["FT8-decoder", "WSPR", "RADE"],
  memory: [T("Geheugenkanalen en mappen"), "Bandstack", "Favorieten"],
  hardware: ["HL2-instellingen", T("IO-board en GPIO"), T("Antenne en ATU"), "Kalibratie"],
  log: ["Logboek", "Spotlijst", T("DX-cluster (optioneel, standaard uit)")],
  settings: [T("Engine-poort en bind"), T("Optionele netwerkfuncties (allemaal uit)")],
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
