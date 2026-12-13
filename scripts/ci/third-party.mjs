#!/usr/bin/env node
// Verzamelt de licenties van alles wat in de BoltStation-app meegaat:
//  - npm-pakketten die in de interface (dist/) worden gebundeld (productie-afhankelijkheden)
//  - Rust-crates die in het programma worden gelinkt
// Schrijft één tekstbestand met per onderdeel naam, versie, licentie en de licentieteksten.
//   node scripts/ci/third-party.mjs <uitvoerbestand> [rust-target]
import { execSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2] ?? "THIRD-PARTY-NOTICES-boltstation.txt";
const target = process.argv[3] ?? "";
// BOLTSTATION_FRONTEND: frontend-map van een andere checkout (bv. een oude release opnieuw inpakken)
const root = process.env.BOLTSTATION_FRONTEND ?? new URL("../../frontend/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

const LICENSE_FILE = /^(licen[cs]e|copying|notice|copyright)([.-].*)?$/i;
function licenseTexts(dir) {
  if (!dir || !existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => LICENSE_FILE.test(f))
    .sort()
    .map((f) => {
      try {
        return { file: f, text: readFileSync(join(dir, f), "utf8").trim() };
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

const entries = [];

// Standaardtekst voor pakketten zonder eigen licentiebestand (MIT/ISC eisen dat de tekst meegaat).
function standardText(license, holder) {
  const who = holder || "de auteurs van dit pakket";
  if (/\bMIT\b/.test(license))
    return `MIT License\n\nCopyright (c) ${who}\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;
  if (/\bISC\b/.test(license))
    return `ISC License\n\nCopyright (c) ${who}\n\nPermission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.\n\nTHE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.`;
  return null;
}
const authorOf = (a) => (typeof a === "string" ? a : a?.name) ?? "";
// rechthebbende waar het "author"-veld de beheerder noemt in plaats van de eigenaar
const HOLDER = { "onnxruntime-web": "Microsoft Corporation", "onnxruntime-common": "Microsoft Corporation" };

// ── npm (alleen productie-afhankelijkheden: die gaan mee in dist/) ─────────
const lines = execSync("npm ls --omit=dev --all --parseable", { cwd: root, encoding: "utf8", maxBuffer: 64 << 20 })
  .split(/\r?\n/)
  .filter((l) => l && l.includes("node_modules"));
const seen = new Set();
for (const dir of lines) {
  const pj = join(dir, "package.json");
  if (!existsSync(pj)) continue;
  const p = JSON.parse(readFileSync(pj, "utf8"));
  const key = `${p.name}@${p.version}`;
  if (seen.has(key)) continue;
  seen.add(key);
  const lic = typeof p.license === "string" ? p.license : p.license?.type ?? (p.licenses ?? []).map((l) => l.type).join(" OR ");
  entries.push({ kind: "npm", name: p.name, version: p.version, license: lic || "(onbekend)", url: p.homepage ?? "", holder: HOLDER[p.name] ?? authorOf(p.author), texts: licenseTexts(dir) });
}

// ── Rust-crates ──────────────────────────────────────────────────────────
const meta = JSON.parse(
  execSync(`cargo metadata --format-version 1 --locked${target ? ` --filter-platform ${target}` : ""}`, {
    cwd: join(root, "src-tauri"),
    encoding: "utf8",
    maxBuffer: 256 << 20,
  }),
);
const members = new Set(meta.workspace_members);
// alleen crates die echt in de build zitten (normale afhankelijkheden, niet dev)
const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]));
const used = new Set();
const stack = [...members];
while (stack.length) {
  const id = stack.pop();
  if (used.has(id)) continue;
  used.add(id);
  for (const d of nodes.get(id)?.deps ?? []) {
    if (d.dep_kinds.some((k) => k.kind !== "dev")) stack.push(d.pkg);
  }
}
for (const p of meta.packages) {
  if (members.has(p.id) || !used.has(p.id)) continue;
  const dir = p.manifest_path.replace(/[\\/]Cargo\.toml$/, "");
  const texts = licenseTexts(dir);
  if (p.license_file && !texts.length) {
    const f = join(dir, p.license_file);
    if (existsSync(f)) texts.push({ file: p.license_file, text: readFileSync(f, "utf8").trim() });
  }
  entries.push({ kind: "crate", name: p.name, version: p.version, license: p.license ?? p.license_file ?? "(onbekend)", url: p.repository ?? "", holder: (p.authors ?? []).join(", "), texts });
}

entries.sort((a, b) => (a.kind + a.name).localeCompare(b.kind + b.name));
// opus-decoder bevat libopus als WASM maar levert de libopus-licentie niet mee
const opus = entries.find((e) => e.name === "opus-decoder");
const ownLicenses = new URL("../../frontend/licenses/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const opusCopying = [join(root, "licenses", "libopus-COPYING"), join(ownLicenses, "libopus-COPYING")].find((f) => existsSync(f)) ?? "";
if (opus && opusCopying)
  opus.texts.push({ file: "libopus COPYING (gebundeld als WebAssembly; BSD-3-Clause, https://github.com/xiph/opus)", text: readFileSync(opusCopying, "utf8").trim() });
for (const e of entries) {
  if (e.texts.some((t) => /^(licen[cs]e|copying|notice|copyright)/i.test(t.file) && !t.file.startsWith("libopus"))) continue;
  const t = standardText(e.license, e.holder);
  if (t) e.texts.unshift({ file: `${/ISC/.test(e.license) ? "ISC" : "MIT"} (standaardtekst; het pakket heeft geen eigen licentiebestand)`, text: t });
}

// ── uitvoer ──────────────────────────────────────────────────────────────
const sep = "=".repeat(78);
let txt = `BoltStation: onderdelen van derden in de app\n${sep}\n\n`;
txt += "BoltStation zelf: MIT-licentie (zie LICENSE). Hieronder alle npm-pakketten die in de\n";
txt += "interface zijn gebundeld en alle Rust-crates die in het programma zijn gelinkt, met hun\n";
txt += "licentie en licentieteksten. De engine heeft eigen licentiebestanden in engine/.\n\n";
txt += "Overzicht\n---------\n";
for (const e of entries) txt += `${e.kind === "npm" ? "npm  " : "crate"}  ${e.name} ${e.version}  —  ${e.license}\n`;
txt += `\n${entries.length} onderdelen.\n\n`;
const mpl = entries.filter((e) => /MPL/.test(e.license));
if (mpl.length) {
  txt += "MPL-2.0: de broncode van deze onderdelen is ongewijzigd en openbaar beschikbaar op\n";
  txt += "https://crates.io (en de repository-links hieronder):\n";
  for (const e of mpl) txt += `  ${e.name} ${e.version}: https://crates.io/crates/${e.name}/${e.version}${e.url ? `  (${e.url})` : ""}\n`;
  txt += "\n";
}
const missing = entries.filter((e) => !e.texts.length);
for (const e of entries) {
  txt += `${sep}\n${e.name} ${e.version} (${e.kind})\nLicentie: ${e.license}${e.url ? `\n${e.url}` : ""}\n${sep}\n`;
  if (!e.texts.length) txt += "(geen licentiebestand in het pakket; zie de licentie-aanduiding hierboven)\n\n";
  for (const t of e.texts) txt += `--- ${t.file} ---\n${t.text}\n\n`;
}
writeFileSync(out, txt);
console.log(`${out}: ${entries.length} onderdelen, ${missing.length} zonder eigen licentiebestand`);
const odd = entries.filter((e) => !/MIT|Apache|BSD|ISC|Zlib|Unicode|0BSD|CC0|Unlicense|MPL|BSL|WTFPL|CDLA/i.test(e.license));
if (odd.length) console.log("Controleer:", odd.map((e) => `${e.name} (${e.license})`).join(", "));
