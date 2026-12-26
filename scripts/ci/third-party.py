#!/usr/bin/env python3
"""Verzamelt de licenties van alles wat PyInstaller in een contest-programma meeneemt.

    python scripts/ci/third-party.py <uitvoer.txt> --pakket not1mm [--pakket ...]
        [--map dist/not1mm-plus] [--niet dicttoxml] [--tekst contest/licenses/pyserial.txt ...]

Voor elk Python-pakket dat ``--pakket`` nodig heeft: naam, versie, licentie en de licentieteksten.
``--map`` is het gebouwde programma: van Linux-bibliotheken uit het systeem komt de tekst uit
/usr/share/doc erbij. Ontbreekt er een licentietekst, dan stopt het script met een fout.
Draai het met dezelfde Python als waarmee het programma is gebouwd.
"""

import argparse
import pathlib
import re
import shutil
import subprocess
import sys
import sysconfig
from importlib import metadata

LICENSE_FILE = re.compile(r"(^|/)(licen[cs]es?|licensing|copying|notice)[^/]*(/[^/]+)*$", re.IGNORECASE)
CODE = (".py", ".pyc", ".pyi", ".so", ".pyd", ".dll")
SEP = "=" * 78


def key(name):
    return re.sub(r"[-_.]+", "-", name).lower()


def closure(roots, skip):
    """De pakketten zelf en alles wat ze op dit systeem nodig hebben."""
    found, todo = {}, list(roots)
    while todo:
        name = key(todo.pop())
        if name in found or name in skip:
            continue
        dist = metadata.distribution(name)
        found[name] = dist
        for line in dist.requires or []:
            requirement, _, marker = line.partition(";")
            needed = re.match(r"\s*([A-Za-z0-9._-]+)", requirement).group(1)
            if "extra" in marker:
                continue
            try:
                metadata.distribution(needed)
            except metadata.PackageNotFoundError:
                if not marker:
                    raise
                continue  # alleen voor een ander systeem
            todo.append(needed)
    return [found[name] for name in sorted(found)]


def license_name(dist):
    meta = dist.metadata
    if meta.get("License-Expression"):
        return meta["License-Expression"]
    kinds = [c.split("::")[-1].strip() for c in meta.get_all("Classifier") or [] if c.startswith("License ::")]
    kinds = [kind for kind in kinds if kind != "OSI Approved"]
    return ", ".join(kinds) or (meta.get("License") or "zie de tekst").strip().splitlines()[0]


def license_texts(dist):
    texts = []
    for file in dist.files or []:
        if not LICENSE_FILE.search(str(file).replace("\\", "/")) or str(file).endswith(CODE):
            continue
        path = pathlib.Path(dist.locate_file(file))
        if path.is_file():
            texts.append((str(file).replace("\\", "/"), path.read_text("utf-8", "replace").strip()))
    return texts


def python_license():
    base = pathlib.Path(sys.base_prefix)
    stdlib = pathlib.Path(sysconfig.get_path("stdlib"))
    for path in (base / "LICENSE.txt", base / "LICENSE", stdlib / "LICENSE.txt"):
        if path.is_file():
            return path.read_text("utf-8", "replace").strip()
    raise SystemExit("FOUT: licentietekst van Python niet gevonden")


def system_libraries(folder):
    """Linux: Debian-pakketten waar meegenomen bibliotheken uit komen, met hun copyright-bestand."""
    if not folder or not shutil.which("dpkg"):
        return {}
    packages = {}
    for path in sorted((pathlib.Path(folder) / "_internal").glob("*.so*")):
        found = subprocess.run(["dpkg", "-S", f"*/{path.name}"], capture_output=True, text=True, check=False)
        for line in found.stdout.splitlines():
            package = line.split(":")[0]
            text = pathlib.Path("/usr/share/doc") / package / "copyright"
            if text.is_file():
                packages.setdefault(package, (text.read_text("utf-8", "replace").strip(), []))[1].append(path.name)
                break
    return packages


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("uitvoer")
    parser.add_argument("--pakket", action="append", required=True)
    parser.add_argument("--niet", action="append", default=[])
    parser.add_argument("--map")
    parser.add_argument("--tekst", nargs="*", default=[])
    args = parser.parse_args()

    extra = {pathlib.Path(p).stem: pathlib.Path(p).read_text("utf-8").strip() for p in args.tekst}
    parts, overview, missing = [], [], []
    for dist in closure(args.pakket, {key(name) for name in args.niet}):
        name, version = dist.metadata["Name"], dist.version
        texts = license_texts(dist)
        if not texts and key(name) in map(key, extra):
            texts = [(k, v) for k, v in extra.items() if key(k) == key(name)]
            extra = {k: v for k, v in extra.items() if key(k) != key(name)}
        if not texts:
            missing.append(name)
        overview.append(f"{name} {version}: {license_name(dist)}")
        body = "\n\n".join(f"--- {file} ---\n{text}" for file, text in texts)
        parts.append(f"{SEP}\n{name} {version}\nLicentie: {license_name(dist)}\nhttps://pypi.org/project/{name}/{version}/\n{SEP}\n{body}")
    if missing:
        raise SystemExit(f"FOUT: geen licentietekst gevonden voor {', '.join(missing)}")

    version = sys.version.split()[0]
    overview.append(f"Python {version}: PSF-2.0 (en de licenties van wat erin zit)")
    parts.append(f"{SEP}\nPython {version}\nhttps://www.python.org\n{SEP}\n{python_license()}")
    for name, text in extra.items():
        overview.append(f"{name}: zie de tekst")
        parts.append(f"{SEP}\n{name}\n{SEP}\n{text}")
    for package, (text, files) in system_libraries(args.map).items():
        overview.append(f"{package} (Linux-bibliotheek: {', '.join(files)})")
        parts.append(f"{SEP}\n{package}: {', '.join(files)}\nBroncode: https://packages.ubuntu.com/source/{package}\n{SEP}\n{text}")

    head = (
        f"Onderdelen van derden in dit programma\n{SEP}\n\n"
        "Het programma is met PyInstaller gebouwd en bevat de onderdelen hieronder, elk met de eigen\n"
        "licentie. Alleen Not1MM en Renfield zelf zijn aangepast (zie BRON.txt); de rest is ongewijzigd.\n\nOverzicht\n---------\n"
    )
    text = head + "\n".join(overview) + "\n\n" + "\n\n".join(parts) + "\n"
    pathlib.Path(args.uitvoer).write_text(text, encoding="utf-8")
    print(f"{args.uitvoer}: {len(overview)} onderdelen")


if __name__ == "__main__":
    main()
