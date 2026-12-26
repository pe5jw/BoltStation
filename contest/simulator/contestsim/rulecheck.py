"""Haalt de reglementen op en kijkt of de geciteerde zinnen er nog staan.

Zo valt een regelwijziging op voordat iemand op een oud reglement vertrouwt. Een pagina die
niet bereikbaar is, is geen fout maar wordt wel gemeld. Dat geldt ook voor een pagina zonder
één woord over punten of multipliers: dan stuurt de site iets anders, zoals een wachtpagina.
"""

from __future__ import annotations

import io
import re
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser
from pathlib import Path

from .rules import Rules

AGENT = "Mozilla/5.0 (compatible; contest-rule-check)"


SCORING = re.compile(
    r"multipl|\bpoints?\b|\bscor|punkt|punti|dupe|duplicate|once|each band|per band|exchange"
    r"|poäng|kordaja|boonus|staaž|staaz|\bpontos?\b|очк|множит|повторн", re.I
)


class _Text(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts, self.hidden = [], 0

    def handle_starttag(self, tag, attrs):
        self.hidden += tag in ("script", "style")

    def handle_endtag(self, tag):
        self.hidden -= tag in ("script", "style") and self.hidden > 0

    def handle_data(self, data):
        if not self.hidden:
            self.parts.append(data)


def fetch(url: str) -> str:
    """De leesbare tekst van een pagina of PDF."""
    request = urllib.request.Request(url, headers={"User-Agent": AGENT})  # noqa: S310
    with urllib.request.urlopen(request, timeout=30) as reply:  # noqa: S310
        data = reply.read(20_000_000)
    if data[:5] == b"%PDF-":
        from pypdf import PdfReader

        return "\n".join(page.extract_text() or "" for page in PdfReader(io.BytesIO(data)).pages)
    parser = _Text()
    parser.feed(_decode(data))
    return "\n".join(parser.parts)


def _decode(data: bytes) -> str:
    """Oude pagina's zijn geen UTF-8; dan staat de tekenset in de kop van de pagina."""
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError:
        found = re.search(rb"charset=[\"']?([\w-]+)", data[:4000])
        try:
            return data.decode(found[1].decode() if found else "utf-8", errors="replace")
        except LookupError:
            return data.decode("utf-8", errors="replace")


def normal(text: str) -> str:
    """Zonder verschil in spaties, aanhalingstekens en hoofdletters."""
    text = text.translate(str.maketrans("“”„’‘–—\u00a0", "\"\"\"''-- "))
    return re.sub(r"\s+", " ", text).strip().lower()


def missing(text: str, quotes: list[str]) -> list[str]:
    """De citaten die niet in de tekst staan."""
    squeezed = normal(text).replace(" ", "")
    return [quote for quote in quotes if normal(quote).replace(" ", "") not in squeezed]


def passages(text: str, width: int = 1) -> list[str]:
    """De regels over uitwisseling, punten, multipliers en score, met de regels eromheen."""
    lines = [" ".join(line.split()) for line in text.splitlines()]
    lines = [line for line in lines if line]
    keep = {
        near
        for n, line in enumerate(lines) if SCORING.search(line)
        for near in range(n - width, n + width + 1)
    }
    return [line for n, line in enumerate(lines) if n in keep]


def _one(rules: Rules) -> tuple[Rules, str, str]:
    try:
        text = fetch(rules.source)
    except Exception as err:  # noqa: BLE001 - netwerk, certificaat, PDF: alles melden
        return rules, "", f"{type(err).__name__}: {err}"
    if rules.quotes and not SCORING.search(text):
        return rules, "", f"geen reglement ontvangen, wel: {' '.join(text.split())[:120]!r}"
    return rules, text, ""


def check(rules: list[Rules], folder: Path | None = None) -> int:
    """Controleer alle reglementen; 1 als een citaat verdwenen is."""
    unique = {item.id: item for item in rules}.values()
    changed = 0
    with ThreadPoolExecutor(8) as pool:
        for item, text, error in pool.map(_one, unique):
            if error:
                print(f"NIET BEREIKBAAR  {item.id}: {item.source} ({error})")
                continue
            if folder:
                folder.mkdir(parents=True, exist_ok=True)
                (folder / f"{item.id}.txt").write_text(text, encoding="utf-8")
                found = "\n".join(passages(text))
                (folder / f"{item.id}-telling.txt").write_text(found, encoding="utf-8")
            gone = missing(text, item.quotes)
            changed += bool(gone)
            if not item.quotes:
                print(f"GEEN CITATEN     {item.id}: {item.source}")
            elif gone:
                print(f"GEWIJZIGD?       {item.id}: {item.source}")
                for quote in gone:
                    print(f"    niet gevonden: {quote}")
            else:
                print(f"GOED             {item.id}: {len(item.quotes)} citaten gevonden")
    return 1 if changed else 0
