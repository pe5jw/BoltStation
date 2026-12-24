"""Tekst voor Chatterbox: roepletters spellen (NAVO), letters en cijfers voor Not1MM.

Zelfde regels als BoltStation (frontend/src/engine/tts.ts), alleen Engels.
"""

from __future__ import annotations

import re

NATO = {
    "A": "Alpha", "B": "Bravo", "C": "Charlie", "D": "Delta", "E": "Echo", "F": "Foxtrot", "G": "Golf",
    "H": "Hotel", "I": "India", "J": "Juliet", "K": "Kilo", "L": "Lima", "M": "Mike", "N": "November",
    "O": "Oscar", "P": "Papa", "Q": "Quebec", "R": "Romeo", "S": "Sierra", "T": "Tango", "U": "Uniform",
    "V": "Victor", "W": "Whiskey", "X": "X-ray", "Y": "Yankee", "Z": "Zulu",
}
DIGITS = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"]

# Iets dat op een roepnaam lijkt: prefix (1–2 tekens), cijfer, 1–4 letters; eventueel /P, PA/…
CALL_RE = re.compile(
    r"\b(?:[A-Z0-9]{1,4}/)?(?:[A-Z]{1,2}|[0-9][A-Z]|[A-Z][0-9])[0-9][A-Z]{1,4}(?:/[A-Z0-9]{1,4})?\b",
    re.IGNORECASE,
)

LETTER_CHARS = list("abcdefghijklmnopqrstuvwxyz0123456789")


def spell_call(call: str) -> str:
    out = []
    for c in call.upper():
        if c == "/":
            out.append("stroke")
        elif c.isdigit():
            out.append(DIGITS[int(c)])
        else:
            out.append(NATO.get(c, c))
    # Komma's: Chatterbox maakt er dan duidelijk losse woorden van
    return ", ".join(out)


def spell_callsigns(text: str) -> str:
    return CALL_RE.sub(lambda m: spell_call(m.group(0)), text)


def parse_replacements(text: str) -> list[tuple[str, str]]:
    """Regels `woord=uitspraak` (zoals in BoltStation), lege regels en # overslaan."""
    pairs = []
    for line in (text or "").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        a, _, b = line.partition("=")
        if a.strip():
            pairs.append((a.strip(), b.strip()))
    return pairs


def apply_replacements(text: str, pairs: list[tuple[str, str]]) -> str:
    for a, b in pairs:
        text = re.sub(re.escape(a), lambda _m, b=b: b, text, flags=re.IGNORECASE)
    return text


def spoken_text(text: str, replace: str = "", spell: bool = True) -> str:
    """De tekst zoals Chatterbox hem krijgt: eerst eigen uitspraakregels, dan roepletters spellen."""
    t = apply_replacements(text, parse_replacements(replace))
    return spell_callsigns(t) if spell else t


def letter_text(c: str, nato: bool = True) -> str:
    """Wat er voor één teken (a–z, 0–9) wordt uitgesproken."""
    if c.isdigit():
        return DIGITS[int(c)]
    return NATO[c.upper()] if nato else c.upper()
