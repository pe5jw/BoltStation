// Instellingen → Over: versie, licentie en het dankwoord (CREDITS.md, CREDITS.en.md of CREDITS.de.md uit de repo, naar de gekozen taal).

import type { ReactElement } from "react";
import creditsNl from "../../../CREDITS.md?raw";
import creditsEn from "../../../CREDITS.en.md?raw";
import creditsDe from "../../../CREDITS.de.md?raw";
import { lang, T } from "../i18n";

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
      <p className="dim">
        {T("BoltStation · MIT-licentie · de engine valt onder de GPL (zie NOTICE.md en de releasepagina voor de broncode).")}
      </p>
      {blocks}
    </div>
  );
}
