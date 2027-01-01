"""Klopt docs/handleiding/opties*.md met de code?

Vergelijkt per programma de opties in de code met de tabel in de handleiding, in alle drie de talen,
en de omgevingsvariabelen. Draait bij wijzigingen en vóór elke release (workflow options.yml).

    python scripts/ci/check-options.py [map met de engine-broncode, met patches]

Zonder die map worden de opties van de engine overgeslagen. Standaardwaarden en uitleg worden niet
gecontroleerd: kijk die zelf na als een optie verandert.
"""

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DOCS = [ROOT / f"docs/handleiding/opties{t}.md" for t in ("", ".en", ".de")]
OPTION = re.compile(r"^--?[A-Za-z][\w-]*")
VARIABLE = r"(?:NOT1MM|RENFIELD|BOLT[A-Z]*)_[A-Z0-9_]+"
# Zo leest een programma een variabele: Python, C#, Rust, en bash met een standaardwaarde
READS = re.compile(
    rf'(?:environ(?:\.get\(|\[)|getenv\(|GetEnvironmentVariable\(|env::var(?:_os)?\()\s*"({VARIABLE})"|\$\{{({VARIABLE}):-'
)
# Alleen voor tests, of de programma's zetten hem zelf
INTERNAL = {
    "BOLTCAT_REQUIRE_RIGCTLD", "BOLTSTATION_CERT_NAMES", "BOLTSTATION_CRASHTEST", "BOLTSTATION_MIDI_TEST_DEV",
    "BOLTSTATION_MOCK_PORT", "BOLTSTATION_SELFTEST", "BOLTVOICE_APP", "RENFIELD_DEMO", "RENFIELD_INTERFACE",
    "RENFIELD_MONITOR", "RENFIELD_N1MM", "RENFIELD_VPN",
}


def in_code(name: str, engine: Path | None) -> set[str] | None:
    """De opties die dit bestand kent; None als het niet te controleren is."""
    if name == "engine":
        if engine is None:
            return None
        return set(re.findall(r'case "(--[a-z-]+)"', (engine / "StationEngine/Program.cs").read_text("utf-8")))
    text = (ROOT / name).read_text("utf-8-sig")
    if name.endswith(".ps1"):
        block = re.search(r"^param\((.*?)\)\s*$", text, re.S | re.M).group(1)
        names = re.findall(r"\[(?:string|int|switch)(?:\[\])?\]\$(\w+)", block) + re.findall(r'\[Alias\("(\w+)"\)\]', block)
        return {f"-{n}" for n in names}
    if name.endswith(".sh"):
        labels = re.findall(r"^\s*(-[\w|-]+)\)", text, re.M)
        return {option for label in labels for option in label.split("|")}
    if "add_argument(" in text:
        return set(re.findall(r'add_argument\(\s*"(--[a-z-]+)"', text)) | {"--help", "-h"}
    if name.endswith(".rs"):
        return set(re.findall(r'== "(--[a-z-]+)"', text))  # niet de argumenten voor andere programma's
    return set(re.findall(r'"(--[a-z][a-z0-9-]*)"', text))


def sources() -> set[str]:
    """Alles wat opties aanneemt en dus een tabel hoort te hebben."""
    files = subprocess.run(["git", "ls-files"], cwd=ROOT, capture_output=True, text=True, check=True).stdout.split("\n")
    found = {"engine", "contest/renfield/launcher.py", "frontend/src-tauri/src/tray.rs"}
    for f in files:
        if re.fullmatch(r"scripts/(linux/|test/)?[\w-]+\.ps1|(contest|boltsimbridge)/.*/(__main__\.py|Program\.cs)", f):
            if "tests/" not in f and in_code(f, None):
                found.add(f)
        elif re.fullmatch(r"scripts/(linux/)?[\w-]+\.sh", f) and "while [[ $# -gt 0 ]]" in (ROOT / f).read_text("utf-8"):
            found.add(f)
    return found


def tables(doc: Path) -> dict[str, list[str]]:
    """Per markering de code uit de eerste kolom van de tabel eronder."""
    result = {}
    for m in re.finditer(r"^<!-- (?:opties: (\S+)|variabelen) -->\n((?:\|.*\n?)+)", doc.read_text("utf-8"), re.M):
        cells = [row.split("|")[1] for row in m.group(2).splitlines()[2:]]
        result[m.group(1) or "variabelen"] = [code for cell in cells for code in re.findall(r"`([^`]+)`", cell)]
    return result


def variables() -> set[str]:
    grep = ["git", "grep", "-hE", VARIABLE.replace("?:", ""), "--", ":!*.md", ":!*.yml", ":!*/tests/*", ":!scripts/ci", ":!scripts/test"]
    lines = subprocess.run(grep, cwd=ROOT, capture_output=True, text=True, encoding="utf-8", check=True).stdout
    return {a or b for a, b in READS.findall(lines)}


def main() -> int:
    engine = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    wrong = []

    def compare(doc: Path, what: str, code: set[str], text: set[str]) -> None:
        wrong.extend(f"{doc.name}: {what}: {o} ontbreekt in de handleiding" for o in sorted(code - text))
        wrong.extend(f"{doc.name}: {what}: {o} bestaat niet in de code" for o in sorted(text - code))

    expected, used = sources(), variables()
    for doc in DOCS:
        found = tables(doc)
        names = {v.split("=")[0] for v in found.pop("variabelen", [])}
        compare(doc, "omgevingsvariabelen", used - INTERNAL, names)
        wrong.extend(f"{doc.name}: geen tabel voor {name}" for name in sorted(expected - set(found)))
        for name, codes in found.items():
            if name != "engine" and not (ROOT / name).is_file():
                wrong.append(f"{doc.name}: {name} bestaat niet meer")
            elif (code := in_code(name, engine)) is not None:
                compare(doc, name, code, {m.group() for c in codes if (m := OPTION.match(c))})
    for line in wrong:
        print(f"FOUT: {line}")
    if engine is None:
        print("Opties van de engine niet gecontroleerd (geen broncode opgegeven).")
    if not wrong:
        print(f"In orde: {len(expected)} programma's en scripts, {len(used - INTERNAL)} omgevingsvariabelen, {len(DOCS)} talen.")
    return 1 if wrong else 0


if __name__ == "__main__":
    sys.exit(main())
