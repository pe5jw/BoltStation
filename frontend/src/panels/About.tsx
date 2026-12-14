// Instellingen → Over: versie, licentie en het dankwoord (CREDITS.md, CREDITS.en.md of CREDITS.de.md uit de repo, naar de gekozen taal).

import type React from "react";
import type { ReactElement } from "react";
import creditsNl from "../../../CREDITS.md?raw";
import creditsEn from "../../../CREDITS.en.md?raw";
import creditsDe from "../../../CREDITS.de.md?raw";
import { lang, T } from "../i18n";
import { APP_VERSION, ENGINE_COMMIT, ENGINE_VERSION } from "../version";

const credits = lang === "de" ? creditsDe : lang === "en" ? creditsEn : creditsNl;

/** Heel eenvoudige weergave van CREDITS.md: kopjes, opsommingen, alinea's en **vet**. */
function inline(t: string) {
  return t.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((p, i) =>
    p.startsWith("**") ? <b key={i}>{p.slice(2, -2)}</b> : p.startsWith("`") ? <code key={i}>{p.slice(1, -1)}</code> : p,
  );
}

export function AboutPanel() {
  const blocks: ReactElement[] = [];
  let list: string[] = [];
  let para: string[] = [];
  const flush = () => {
    if (list.length) blocks.push(<ul key={blocks.length}>{list.map((l, i) => <li key={i}>{inline(l)}</li>)}</ul>);
    if (para.length) blocks.push(<p key={blocks.length}>{inline(para.join(" "))}</p>);
    list = [];
    para = [];
  };
  for (const raw of credits.split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (line.startsWith("# ")) {
      flush();
      blocks.push(<h3 key={blocks.length}>{line.slice(2)}</h3>);
    } else if (line.startsWith("## ")) {
      flush();
      blocks.push(<h4 key={blocks.length}>{line.slice(3)}</h4>);
    } else if (line.startsWith("- ")) {
      if (para.length) flush();
      list.push(line.slice(2));
    } else if (/^\s+\S/.test(line) && list.length) {
      list[list.length - 1] += " " + line.trim();
    } else if (line === "" || line === "---") {
      flush();
    } else para.push(line);
  }
  flush();
  return (
    <div className="about">
      <KoFi />
      <p className="about-version">
        <b>{T("BoltStation v")}{APP_VERSION}</b>
        {ENGINE_VERSION && (
          <span className="dim">
            {" "}· {T("engine")} {T("station-engine")}{" "}{ENGINE_VERSION} {T("met BoltStation-patches")} ({ENGINE_COMMIT})
          </span>
        )}
      </p>
      <p className="dim">
        {T("BoltStation · MIT-licentie · de engine valt onder de GPL (zie NOTICE.md en de releasepagina voor de broncode).")}
      </p>
      {blocks}
    </div>
  );
}

const KOFI = "https://ko-fi.com/pe5jw";

/** Bovenaan de Over-pagina: een kop koffie voor de maker. */
function KoFi() {
  const open = async (e: React.MouseEvent) => {
    e.preventDefault();
    if ("__TAURI_INTERNALS__" in window) {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("open_url", { url: KOFI }).catch(() => window.open(KOFI, "_blank"));
    } else window.open(KOFI, "_blank", "noopener");
  };
  return (
    <div className="kofi">
      <span className="kofi-cup" aria-hidden="true">☕</span>
      <div>
        <p>{T("BoltStation wordt gemaakt met veel liefde voor de radio, en nog meer koffie. Een flink deel van de code is geschreven met een dampende mok naast het toetsenbord en een S9+ signaal in de koptelefoon.")}</p>
        <p>
          {T("Heb je plezier van BoltStation en wil je de koffiepot vol houden? Trakteer me dan op een kopje via Ko-fi. Elke kop wordt dankbaar opgedronken, en meestal komt er een nieuwe functie uit.")}{" "}
          <a href={KOFI} onClick={(e) => void open(e)}>
            {T("ko-fi.com/pe5jw")}
          </a>
        </p>
        <p className="dim">{T("Geen koffie? Ook goed: een QSO, een bugmelding of een idee op GitHub is net zo welkom. 73, Joeri (PE5JW)")}</p>
      </div>
    </div>
  );
}
