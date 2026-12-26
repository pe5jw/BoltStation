"""Spraakbestanden die aan het geluid te herkennen zijn: wie sprak er, en welk bestand was het?

Elk bestand is precies ``SIZE`` samples lang en uniek. Uit wat de radio uitzendt is daardoor
af te leiden welke bestanden van welke operator er in welke volgorde zijn afgespeeld.
"""

from __future__ import annotations

import string
import wave
import zlib
from pathlib import Path

import numpy as np

SIZE = 2400  # 50 ms op 48 kHz
SHARED = "gezamenlijk"
OWN_FOLDER = "Not1MM-map"
FKEYS = tuple(f"F{n}" for n in range(1, 9))
LETTERS = tuple(string.ascii_lowercase + string.digits)


def signal(owner: str, name: str) -> np.ndarray:
    """Zachte ruis die hoort bij deze eigenaar en dit bestand."""
    seed = zlib.crc32(f"{owner}/{name}".encode())
    return np.random.default_rng(seed).integers(-3000, 3000, SIZE, dtype=np.int16)


class Recordings:
    """Alle opnames in de spraakmappen (``data/dvk``) van de werkplekken."""

    def __init__(self):
        self.known: dict[bytes, tuple[str, str]] = {}
        self.present: set[tuple[str, str]] = set()

    def write(self, folder: Path, owner: str, names) -> None:
        """Zet bestanden van ``owner`` neer; ``folder`` is zijn map (of data/dvk zelf)."""
        for name in names:
            single = len(name) == 1 or name == "space"
            path = folder / "letters" / f"{name}.wav" if single else folder / f"{name}.wav"
            path.parent.mkdir(parents=True, exist_ok=True)
            data = signal(owner, name)
            with wave.open(str(path), "wb") as out:
                out.setnchannels(1)
                out.setsampwidth(2)
                out.setframerate(48000)
                out.writeframes(data.astype("<i2").tobytes())
            self.known[data.tobytes()] = (owner, name.lower())
            self.present.add((owner, name.lower()))

    def expected(self, operator: str | None, text: str) -> list[tuple[str, str]]:
        """Wat er te horen moet zijn: eigen opname, anders de gezamenlijke."""
        names, rest = [], text.lower()
        while rest:
            if rest[0] == "[" and "]" in rest:
                name, _, rest = rest[1:].partition("]")
                names.append(name)
                continue
            if rest[0] in LETTERS or rest[0] == " ":
                names.append("space" if rest[0] == " " else rest[0])
            rest = rest[1:]
        found = []
        for name in names:
            for owner in (operator, SHARED):
                if owner and (owner, name) in self.present:
                    found.append((owner, name))
                    break
            else:
                found.append((OWN_FOLDER, name))
        return found

    def heard(self, audio: np.ndarray) -> list[tuple[str, str]]:
        """Welke bestanden zitten er in dit geluid? Stilte aan het eind telt niet."""
        loud = np.flatnonzero(audio)
        if not len(loud):
            return []
        blocks = -(-(int(loud[-1]) + 1) // SIZE)
        return [
            self.known.get(audio[n * SIZE : (n + 1) * SIZE].tobytes(), ("onbekend", "?"))
            for n in range(blocks)
        ]


def describe(files: list[tuple[str, str]]) -> str:
    """Leesbaar: ``PA1AA: f1`` of ``PA1AA: p a 3; gezamenlijk: space``."""
    parts: list[list] = []
    for owner, name in files:
        if not parts or parts[-1][0] != owner:
            parts.append([owner, []])
        parts[-1][1].append(name)
    return "; ".join(f"{owner}: {' '.join(names)}" for owner, names in parts) or "stilte"
