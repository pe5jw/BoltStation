"""Draait alle tests van Not1MM op de gepatchte bron.

    python contest/not1mm/run_tests.py <gepatcht> <origineel>

Not1MM brengt zelf ruim 3000 tests mee, met per contest een golden Cabrillo, ADIF of EDI. Wat
daarvan faalt, draait hier nog eens op het origineel (``fetch.sh not1mm <map> --no-patches``).
Faalt het daar ook, dan ligt het aan Not1MM of aan de computer: alleen een waarschuwing. Al het
andere komt door onze patches en maakt de run rood.
"""

import os
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path


def pytest(source: Path, *args: str) -> tuple[int, set[str], int]:
    """Geeft de foutcode, de gefaalde tests (bestand::naam) en het aantal tests."""
    with tempfile.TemporaryDirectory() as home:
        report = Path(home) / "junit.xml"
        env = {**os.environ, "QT_QPA_PLATFORM": "offscreen", "NOT1MM_HOME": home}
        code = subprocess.run(
            [sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider", "-o",
             "junit_family=xunit1", f"--junitxml={report}", *args],
            cwd=source, env=env, check=False).returncode
        if not report.exists():
            return code, set(), 0
        cases = list(ET.parse(report).iter("testcase"))
    failed = set()
    for case in cases:
        if case.find("failure") is None and case.find("error") is None:
            continue
        # een bestand dat niet laadt, heeft geen "file"
        if case.get("file"):
            group = case.get("classname", "").rsplit(".", 1)[-1]
            group = f"{group}::" if group != Path(case.get("file")).stem else ""
            failed.add(f"{case.get('file')}::{group}{case.get('name')}")
        else:
            failed.add(case.get("name"))
    return code, failed, len(cases)


def main() -> int:
    patched, original = (Path(arg).resolve() for arg in sys.argv[1:3])
    code, failed, count = pytest(patched, "-n", "auto", "test")
    print(f"{count} tests, {len(failed)} fout", flush=True)
    # 1 = er faalden tests; al het andere is een kapotte run
    if code not in (0, 1) or count < 1000 or (code == 1 and not failed):
        print(f"::error::pytest is niet goed afgerond (code {code}, {count} tests)")
        return 1
    if not failed:
        return 0
    files = sorted({name.split("::")[0] for name in failed if "::" in name})
    files = [name for name in files if (original / name).exists()]
    upstream = pytest(original, *files)[1] if files else set()
    for name in sorted(failed & upstream):
        print(f"::warning::Faalt ook in de originele Not1MM: {name}")
    ours = sorted(failed - upstream)
    for name in ours:
        print(f"::error::Faalt door onze patches: {name}")
    return 1 if ours else 0


if __name__ == "__main__":
    sys.exit(main())
