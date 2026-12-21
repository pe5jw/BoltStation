// Instellingen → Weergave: hoofdscherm, TCI-spots, taal en kleurthema.
import { useState } from "react";
import { setSpotsEnabled, useSpotsEnabled } from "../engine/spots";
import { openPanel } from "../ui/windows";
import { useEngine } from "../engine/hooks";
import { LOW_POWER_FPS, setLowPower, useLowPower } from "../engine/lowpower";
import { paletteCss, setSpecColors, SPEC_LINES, useSpecColors, WF_PALETTES, type SpecFill } from "../engine/specColors";
import { getTheme, getTrxLayout, lang, setLang, setTheme, setTrxLayout, T, type Lang, type Theme, type TrxLayout } from "../i18n";

const THEMES: { id: Theme; label: string; sw: [string, string, string] }[] = [
  { id: "dark", label: T("Donker (standaard)"), sw: ["#0d1117", "#151b23", "#ffc400"] },
  { id: "night", label: T("Nacht (rood, gedimd)"), sw: ["#0a0505", "#140909", "#ff5040"] },
  { id: "blue", label: T("Blauw"), sw: ["#0a1020", "#101a30", "#4fb3ff"] },
  { id: "light", label: T("Licht"), sw: ["#f3f5f8", "#ffffff", "#c77a00"] },
  { id: "contrast", label: T("Hoog contrast"), sw: ["#000000", "#000000", "#ffe000"] },
];

export function AppearancePanel() {
  const [theme, setT] = useState<Theme>(getTheme);
  const [layout, setL] = useState<TrxLayout>(getTrxLayout);
  const spotsOn = useSpotsEnabled();
  const sc = useSpecColors();
  const engine = useEngine();
  const saving = useLowPower();
  const [savingMsg, setSavingMsg] = useState("");
  const chooseSaving = async (on: boolean) => {
    setSavingMsg("");
    const ok = await setLowPower(engine, on);
    if (!ok) setSavingMsg(T("engine niet bereikbaar: beeldinstellingen volgen bij de volgende keer"));
  };
  return (
    <div className="panel-body appearance">
      <h3>{T("Hoofdscherm")}</h3>
      <div className="row">
        {(["compact", "full"] as TrxLayout[]).map((l) => (
          <button key={l} className={layout === l ? "on" : ""} onClick={() => { setTrxLayout(l); setL(l); }}>
            {l === "compact" ? T("Compact") : T("Uitgebreid")}
          </button>
        ))}
      </div>
      <p className="dim small">
        {T("Compact: band, mode, filter, AGC en stap als één regel die je openklapt (met vastzetten), één meter en de spectrum-instellingen onder het tandwiel. Uitgebreid: alle knoppen zichtbaar, zoals vroeger.")}
      </p>

      <h3>{T("Zuinig (minder CPU)")}</h3>
      <div className="row">
        <button className={!saving ? "on" : ""} onClick={() => void chooseSaving(false)}>
          {T("Normaal")}
        </button>
        <button className={saving ? "on" : ""} onClick={() => void chooseSaving(true)}>
          {T("Zuinig")}
        </button>
        {savingMsg && <span className="warn small">{savingMsg}</span>}
      </div>
      <p className="dim small">
        {T("Voor een oudere laptop of kleine computer: spectrum en waterval {0} keer per seconde (normaal 30) met een kleinere FFT, getekend op schermpixels, geen breedband-spectrum, en DeepRTTY rekent half zo vaak. Ontvangst en decoders blijven verder hetzelfde.", LOW_POWER_FPS)}
      </p>

      <h3>{T("TCI-spots in het spectrum")}</h3>
      <div className="row">
        <button className={spotsOn ? "on" : ""} onClick={() => setSpotsEnabled(true)}>
          {T("Aan")}
        </button>
        <button className={!spotsOn ? "on" : ""} onClick={() => setSpotsEnabled(false)}>
          {T("Uit")}
        </button>
        <button className="ghost" onClick={() => void openPanel("bandmap")}>
          {T("Bandmap openen")}
        </button>
      </div>
      <p className="dim small">
        {T("DX-spots die BoltCluster of je logger via TCI stuurt, als calls in het spectrum. Uit: het spectrum blijft rustig, de bandmap toont de spots wel (en de engine en andere TCI-programma's krijgen ze gewoon).")}
      </p>

      <h3>{T("Taal")}</h3>
      <div className="row">
        {(["nl", "en", "de"] as Lang[]).map((l) => (
          <button key={l} className={lang === l ? "on" : ""} onClick={() => lang !== l && setLang(l)}>
            {l === "nl" ? T("Nederlands") : l === "en" ? T("English") : T("Deutsch")}
          </button>
        ))}
      </div>
      <p className="dim small">
        {T("De taal geldt voor alle vensters; die laden daarvoor even opnieuw. Nog niet alle vensters zijn vertaald: wat nog niet vertaald is, blijft Nederlands.")}
      </p>

      <h3>{T("Kleurthema")}</h3>
      <div className="theme-grid">
        {THEMES.map((t) => (
          <button
            key={t.id}
            className={`theme-choice ${theme === t.id ? "on" : ""}`}
            onClick={() => {
              setTheme(t.id);
              setT(t.id);
            }}
          >
            <span className="theme-sw">
              {t.sw.map((c, i) => (
                <span key={i} style={{ background: c }} />
              ))}
            </span>
            {T(t.label)}
          </button>
        ))}
      </div>
      <p className="dim small">{T("Het thema geldt meteen voor alle vensters. Nacht is rood en gedimd, zodat je ogen in het donker gewend blijven.")}</p>

      <h3>{T("Spectrum en waterval")}</h3>
      <div className="dim small">{T("Watervalkleuren")}</div>
      <div className="theme-grid">
        {WF_PALETTES.map((p) => (
          <button key={p.id} className={`theme-choice ${sc.palette === p.id ? "on" : ""}`} onClick={() => setSpecColors({ palette: p.id })}>
            <span className="wf-sw" style={{ background: paletteCss(p.id) }} />
            {T(p.label)}
          </button>
        ))}
      </div>
      <div className="dim small spec-label">{T("Lijn van het spectrum")}</div>
      <div className="row wrap">
        {SPEC_LINES.map((c) => (
          <button
            key={c}
            className={`line-sw ${sc.line.toLowerCase() === c ? "on" : ""}`}
            style={{ background: c }}
            title={c}
            onClick={() => setSpecColors({ line: c })}
          />
        ))}
        <label className="small" title={T("Eigen kleur")}>
          <input type="color" value={sc.line} onChange={(e) => setSpecColors({ line: e.target.value })} /> {T("eigen kleur")}
        </label>
      </div>
      <div className="dim small spec-label">{T("Vulling onder de lijn")}</div>
      <div className="row">
        {([
          ["none", T("geen")],
          ["light", T("licht")],
          ["palette", T("in de watervalkleuren")],
        ] as [SpecFill, string][]).map(([id, label]) => (
          <button key={id} className={sc.fill === id ? "on" : ""} onClick={() => setSpecColors({ fill: id })}>
            {label}
          </button>
        ))}
      </div>
      <label className="small spec-label">
        <input type="checkbox" checked={sc.decoder} onChange={(e) => setSpecColors({ decoder: e.target.checked })} />{" "}
        {T("dezelfde watervalkleuren ook in de Decoder (CW, RTTY, PSK, Analyse)")}
      </label>
      <p className="dim small">{T("Geldt meteen in alle vensters. De achtergrond volgt het kleurthema.")}</p>
    </div>
  );
}
