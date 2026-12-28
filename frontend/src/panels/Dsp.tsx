import type { ReactNode } from "react";
import { digCenterOn, setDigCenter } from "../engine/centerview";
import { DEFAULT_NR, type FilterPhase, passbandHz, type NbMode, type NrConfig, type NrMode } from "../engine/client";
import { useEngine, useSignal } from "../engine/hooks";
import { Slider } from "../ui/Slider";

import { T } from "../i18n";
// Ruisonderdrukking (NR1/NR2/NR3/NR4), noise blanker (NB1/NB2), auto-notch (ANF)
// en spectrale noise blanker (SNB). Standaardwaarden volgens de engine (Thetis).

const NR_LABEL: Record<NrMode, string> = { Off: T("uit"), Anr: "NR1", Emnr: "NR2", Rnnr: "NR3", Sbnr: "NR4", Nnr: "NNR" };
const NR_TITLE: Record<NrMode, string> = {
  Off: T("Geen ruisonderdrukking"),
  Anr: T("NR1 — adaptief LMS-filter. Licht, goed voor CW en zwakke draaggolven"),
  Emnr: T("NR2 — spectrale ruisonderdrukking. Sterk, het meest gebruikt voor SSB"),
  Rnnr: T("NR3 — RNNoise (neuraal netwerk), voor spraak"),
  Sbnr: T("NR4 — libspecbleach spectrale ruisonderdrukking, instelbare sterkte"),
  Nnr: T("NNR — neurale ruisonderdrukking uit WDSP (NR0V), met aparte netwerken voor spraak en CW"),
};
const NB_LABEL: Record<NbMode, string> = { Off: T("uit"), Nb1: "NB1", Nb2: "NB2" };
const NB_TITLE: Record<NbMode, string> = {
  Off: T("Geen noise blanker"),
  Nb1: T("NB1 — snijdt korte pulsen (ontsteking, schrikdraad) weg"),
  Nb2: T("NB2 — vervangt pulsen door een interpolatie (zachter)"),
};

// Engine-standaarden (WdspDspEngine.NrDefaults)
const POST2 = { run: true, factor: 15, nlevel: 15, rate: 5, taper: 12 };
const NR4 = { reduction: 10, smoothing: 0, whitening: 0, rescale: 2, postThr: -10 };

function useNr() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const off = state?.status !== "Connected";
  const nr: NrConfig = { ...DEFAULT_NR, ...(state?.nr ?? {}) };
  const set = (p: Partial<NrConfig>) => engine.setNr(p);
  return { state, off, nr, set };
}

/** Tekst op de NR- en NB-knop in het TRX-scherm. */
export const nrChipLabel = (nr?: NrConfig | null) =>
  (!nr || nr.nrMode === "Off" ? T("NR uit") : NR_LABEL[nr.nrMode]) + (nr?.anfEnabled ? " · ANF" : "");
export const nbChipLabel = (nr?: NrConfig | null) =>
  (!nr || nr.nbMode === "Off" ? T("NB uit") : NB_LABEL[nr.nbMode]) + (nr?.snbEnabled ? " · SNB" : "");

/** Alles voor ontvangstruis: NR, NB, ANF en SNB (DSP-venster en Instellingen). */
export function DspControls() {
  const { off } = useNr();
  return (
    <div className="agc-full">
      <NrControls />
      <NbControls />
      <div className="row wrap">
        <AnfButton />
        <SnbButton />
      </div>
      {off && <p className="dim small">{T("Verbind eerst met de radio.")}</p>}
    </div>
  );
}

export function AnfButton() {
  const { off, nr, set } = useNr();
  return (
    <button disabled={off} className={nr.anfEnabled ? "on" : ""} title={T("Automatische notch: onderdrukt vaste tonen (draaggolven, fluittonen)")}
      onClick={() => set({ anfEnabled: !nr.anfEnabled })}>
      {T("ANF")}
    </button>
  );
}

export function SnbButton() {
  const { off, nr, set } = useNr();
  return (
    <button disabled={off} className={nr.snbEnabled ? "on" : ""} title={T("Spectrale noise blanker: onderdrukt pulsstoring in het frequentiedomein")}
      onClick={() => set({ snbEnabled: !nr.snbEnabled })}>
      {T("SNB")}
    </button>
  );
}

/** Ruisonderdrukking: soort en de opties van de gekozen soort. `extra` komt achter de keuzeknoppen. */
export function NrControls({ extra }: { extra?: ReactNode }) {
  const { state, off, nr, set } = useNr();

  const modes: NrMode[] = ["Off", "Anr", "Emnr"];
  if (state?.wdspNr3RnnrAvailable && state?.nr3ModelName) modes.push("Rnnr");
  modes.push("Sbnr", "Nnr");

  return (
    <div className="agc-full">
      <div className="row wrap">
        <span className="dim">{T("NR")}</span>
        {modes.map((m) => (
          <button key={m} disabled={off} title={NR_TITLE[m]} className={nr.nrMode === m ? "on" : ""} onClick={() => set({ nrMode: m })}>
            {NR_LABEL[m]}
          </button>
        ))}
        {extra}
      </div>

      {nr.nrMode === "Emnr" && (
        <div className="agc-custom">
          <div className="row">
            <label className="row" title={T("Voegt een beetje zachte ruis toe die de 'tjirpende' bijgeluiden van NR2 maskeert")}>
              <input type="checkbox" disabled={off} checked={nr.emnrPost2Run ?? POST2.run} onChange={(e) => set({ emnrPost2Run: e.target.checked })} />
              {T("comfort-ruis")}
            </label>
          </div>
          <Slider label={T("sterkte")} min={0} max={100} value={nr.emnrPost2Factor ?? POST2.factor} reset={POST2.factor} disabled={off}
            title={T("Hoeveel comfort-ruis wordt bijgemengd. Dubbelklik = 15")}
            onChange={(v) => set({ emnrPost2Factor: v })} />
          <Slider label={T("niveau")} min={0} max={100} value={nr.emnrPost2Nlevel ?? POST2.nlevel} reset={POST2.nlevel} disabled={off}
            title={T("Niveau van de comfort-ruis. Dubbelklik = 15")}
            onChange={(v) => set({ emnrPost2Nlevel: v })} />
          <Slider label={T("snelheid")} min={1} max={30} value={nr.emnrPost2Rate ?? POST2.rate} reset={POST2.rate} disabled={off}
            format={(v) => `${v} s`} title={T("Tijdconstante. Dubbelklik = 5 s")}
            onChange={(v) => set({ emnrPost2Rate: v })} />
          <Slider label={T("taper")} min={0} max={100} value={nr.emnrPost2Taper ?? POST2.taper} reset={POST2.taper} disabled={off}
            title={T("Overgang aan de randen van de doorlaat (bins). Dubbelklik = 12")}
            onChange={(v) => set({ emnrPost2Taper: v })} />
          <div className="row wrap">
            <span className="dim">{T("versterkingsfunctie")}</span>
            {["lineair", "log", "gamma", "getraind"].map((l, i) => (
              <button key={l} disabled={off} className={(nr.emnrGainMethod ?? 2) === i ? "on" : ""} onClick={() => set({ emnrGainMethod: i })}>
                {l}
              </button>
            ))}
          </div>
        </div>
      )}

      {nr.nrMode === "Sbnr" && (
        <div className="agc-custom">
          <Slider label={T("reductie")} min={0} max={40} value={nr.nr4ReductionAmount ?? NR4.reduction} reset={NR4.reduction} disabled={off}
            format={(v) => `${v} dB`} title={T("Hoeveel de ruis wordt verlaagd. Dubbelklik = 10 dB")}
            onChange={(v) => set({ nr4ReductionAmount: v })} />
          <Slider label={T("smoothing")} min={0} max={100} value={nr.nr4SmoothingFactor ?? NR4.smoothing} reset={NR4.smoothing} disabled={off}
            format={(v) => `${v} %`} title={T("Afvlakking tegen 'muzikale' ruis. Dubbelklik = 0")}
            onChange={(v) => set({ nr4SmoothingFactor: v })} />
          <Slider label={T("whitening")} min={0} max={100} value={nr.nr4WhiteningFactor ?? NR4.whitening} reset={NR4.whitening} disabled={off}
            format={(v) => `${v} %`} title={T("Maakt de restruis vlakker. Dubbelklik = 0")}
            onChange={(v) => set({ nr4WhiteningFactor: v })} />
          <Slider label={T("ruisschaal")} min={0} max={12} value={nr.nr4NoiseRescale ?? NR4.rescale} reset={NR4.rescale} disabled={off}
            format={(v) => `${v} dB`} title={T("Schaal van de ruisschatting. Dubbelklik = 2 dB")}
            onChange={(v) => set({ nr4NoiseRescale: v })} />
          <Slider label={T("SNR-drempel")} min={-20} max={20} value={nr.nr4PostFilterThreshold ?? NR4.postThr} reset={NR4.postThr} disabled={off}
            format={(v) => `${v} dB`} title={T("Drempel van het nafilter. Dubbelklik = −10 dB")}
            onChange={(v) => set({ nr4PostFilterThreshold: v })} />
        </div>
      )}

      {nr.nrMode === "Nnr" && (
        <div className="agc-custom">
          <div className="row wrap">
            <span className="dim">{T("netwerk")}</span>
            {[T("Standard"), T("Premium")].map((l, i) => (
              <button
                key={i}
                disabled={off}
                className={((nr.nnrModel as number | null | undefined) ?? 0) === i ? "on" : ""}
                title={
                  i === 0
                    ? T("Standard: kleiner netwerk, minder CPU. Aanrader voor een trage computer.")
                    : T("Premium: ruim twee keer zo groot netwerk, iets schoner geluid, ongeveer twee keer zoveel CPU.")
                }
                onClick={() => set({ nnrModel: i })}
              >
                {l}
              </button>
            ))}
          </div>
          <p className="dim small">{T("In CW kiest de engine vanzelf het CW-netwerk.")}</p>
        </div>
      )}

    </div>
  );
}

/** Noise blanker: soort en drempel. `extra` komt achter de keuzeknoppen. */
export function NbControls({ extra }: { extra?: ReactNode }) {
  const { off, nr, set } = useNr();
  return (
    <div className="agc-full">
      <div className="row wrap">
        <span className="dim">{T("NB")}</span>
        {(["Off", "Nb1", "Nb2"] as NbMode[]).map((m) => (
          <button key={m} disabled={off} title={NB_TITLE[m]} className={nr.nbMode === m ? "on" : ""} onClick={() => set({ nbMode: m })}>
            {NB_LABEL[m]}
          </button>
        ))}
        {extra}
      </div>
      <Slider label={T("NB-drempel")} min={0} max={100} value={Math.round(nr.nbThreshold)} reset={20} disabled={off || nr.nbMode === "Off"}
        title={T("Lager = gevoeliger (pakt meer pulsen, maar kan het signaal vervormen). Dubbelklik = 20")}
        onChange={(v) => set({ nbThreshold: v })} />
    </div>
  );
}

const fmtMHz = (hz: number) => {
  const t = (hz / 1e6).toFixed(6);
  return t.slice(0, -3) + "." + t.slice(-3);
};

/** Lijst met handmatige notches. Plaatsen gaat het makkelijkst met rechtsklik in het spectrum. */
export function NotchList() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const notches = useSignal(engine.notches);
  const off = state?.status !== "Connected";

  // Notch midden in de doorlaatband (handig zonder spectrum)
  const addInPassband = () => {
    if (!state) return;
    const pb = passbandHz(state);
    engine.addNotch(Math.round((pb.low + pb.high) / 2));
  };

  return (
    <div className="agc-full">
      <p className="dim small">
        {T("Rechtsklik in het spectrum plaatst een notch op die plek; rechtsklik op een notch verwijdert hem. Alt+muiswiel op een notch maakt hem breder of smaller. Notches liggen vast op de frequentie, ook als je verder afstemt.")}
      </p>
      {notches.length === 0 && <p className="dim small">{T("Nog geen notches.")}</p>}
      {notches.map((n, i) => (
        <div key={i} className="row wrap notch-row">
          <input type="checkbox" disabled={off} checked={n.active} title={T("Notch aan/uit")} onChange={(e) => engine.updateNotch(i, { active: e.target.checked })} />
          <span className="mono">{fmtMHz(n.centerHz)}</span>
          <span className="dim small">({Math.round(n.centerHz - (state?.vfoHz ?? 0)) >= 0 ? "+" : ""}{Math.round(n.centerHz - (state?.vfoHz ?? 0))} {T("Hz)")}</span>
          <Slider
            label={T("breedte")}
            min={10}
            max={1000}
            step={10}
            value={Math.round(n.widthHz / 10) * 10}
            reset={100}
            disabled={off}
            format={(v) => `${v} Hz`}
            title={T("Breedte van de notch. Muiswiel = 10 Hz, Shift = 100 Hz, dubbelklik = 100 Hz")}
            onChange={(v) => engine.updateNotch(i, { widthHz: v })}
          />
          <button disabled={off} title={T("Notch verwijderen")} onClick={() => engine.removeNotch(i)}>
            ✕
          </button>
        </div>
      ))}
      <div className="row wrap">
        <button disabled={off} onClick={addInPassband} title={T("Notch in het midden van de doorlaatband plaatsen")}>
          {T("+ notch in doorlaat")}
        </button>
        {notches.length > 0 && (
          <button disabled={off} onClick={() => engine.setNotches([])}>
            {T("alle verwijderen")}
          </button>
        )}
      </div>
    </div>
  );
}

const PHASES: { id: FilterPhase; label: string }[] = [
  { id: "Linear", label: T("lineair") },
  { id: "Minimum", label: T("minimaal") },
];

/** Filterfase voor ontvangen en zenden (FIR-filters van de engine). */
export function FilterPhaseControls() {
  const engine = useEngine();
  const state = useSignal(engine.state);
  const off = state?.status !== "Connected";
  const row = (dir: "rx" | "tx", label: string, cur: FilterPhase) => (
    <div className="row wrap">
      <span className="dim" style={{ minWidth: "5.5em" }}>{label}</span>
      {PHASES.map((p) => (
        <button key={p.id} disabled={off} className={cur === p.id ? "on" : ""} onClick={() => engine.setFilterPhase(dir, p.id)}>
          {p.label}
        </button>
      ))}
    </div>
  );
  return (
    <div className="agc-full">
      {row("rx", T("ontvangen"), state?.rxFilterPhase ?? "Linear")}
      {row("tx", T("zenden"), state?.txFilterPhase ?? "Linear")}
      <p className="dim small">
        <b>{T("Lineair")}</b>{T(": alle frequenties krijgen precies dezelfde vertraging; de golfvorm blijft intact. Het beste voor digimodes, RTTY en CW (geen naslingeren vóór de puls).")}{" "}<b>{T("Minimaal")}</b>{T(": zelfde filtervorm, maar met veel minder vertraging; prettiger bij luisteren tijdens het afstemmen en bij spreken met meeluisteren. Bij twijfel: lineair.")}
      </p>
    </div>
  );
}

/** Digimodes: filter in het midden van de panadapter (engine/centerview.ts). */
export function DigCenterToggle() {
  const on = useSignal(digCenterOn);
  return (
    <div>
      <label className="row">
        <input type="checkbox" checked={on} onChange={(e) => setDigCenter(e.target.checked)} />
        {T("digimodes (DIGU/DIGL): filter in het midden van de panadapter")}
      </label>
      <p className="dim small">
        {T("Bij RTTY, PSK31 en FT8 ligt het filter een paar kHz naast de VFO; zonder dit valt het bij inzoomen aan de rand. BoltStation zet de ontvanger van de radio dan op het midden van het filter (CTUN); de VFO, de tonen en het zenden veranderen niet.")}
      </p>
    </div>
  );
}
