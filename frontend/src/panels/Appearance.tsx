// Instellingen → Weergave: taal en kleurthema.
import { useState } from "react";
import { getTheme, getTrxLayout, lang, setLang, setTheme, setTrxLayout, T, type Lang, type Theme, type TrxLayout } from "../i18n";

const THEMES: { id: Theme; label: string; sw: [string, string, string] }[] = [
  { id: "dark", label: "Donker (standaard)", sw: ["#0d1117", "#151b23", "#ffc400"] },
  { id: "night", label: "Nacht (rood, gedimd)", sw: ["#0a0505", "#140909", "#ff5040"] },
  { id: "blue", label: "Blauw", sw: ["#0a1020", "#101a30", "#4fb3ff"] },
  { id: "light", label: "Licht", sw: ["#f3f5f8", "#ffffff", "#c77a00"] },
  { id: "contrast", label: "Hoog contrast", sw: ["#000000", "#000000", "#ffe000"] },
];

export function AppearancePanel() {
  const [theme, setT] = useState<Theme>(getTheme);
  const [layout, setL] = useState<TrxLayout>(getTrxLayout);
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

      <h3>{T("Taal")}</h3>
      <div className="row">
        {(["nl", "en", "de"] as Lang[]).map((l) => (
          <button key={l} className={lang === l ? "on" : ""} onClick={() => lang !== l && setLang(l)}>
            {l === "nl" ? "Nederlands" : l === "en" ? "English" : "Deutsch"}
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
    </div>
  );
}
