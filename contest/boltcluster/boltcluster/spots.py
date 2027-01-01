"""Spotregels uit een DX-cluster of het RBN herkennen; band en mode bepalen."""

from __future__ import annotations

import re
import time
from dataclasses import dataclass, field

# "DX de PA1ABC-#:   14025.0  DL1XYZ       CW 22 dB 25 WPM CQ      1234Z"
# "DX de G4ABC:      14195.0  K1ABC        59 in EU            1234Z IO91"
SPOT_RE = re.compile(
    r"^DX de\s+(?P<spotter>[A-Z0-9/#\-]+):?\s+(?P<freq>\d+(?:\.\d+)?)\s+(?P<dx>[A-Z0-9/]+)\s*(?P<rest>.*)$",
    re.I,
)
TIME_RE = re.compile(r"\b(\d{4})Z\b(?:\s+(?P<grid>[A-R]{2}\d{2}(?:[A-X]{2})?))?\s*$", re.I)
SNR_RE = re.compile(r"(-?\d+)\s*dB", re.I)
WPM_RE = re.compile(r"(\d+)\s*(?:WPM|BPS)", re.I)

BANDS: list[tuple[str, float, float]] = [
    ("160m", 1800, 2000), ("80m", 3500, 4000), ("60m", 5250, 5450), ("40m", 7000, 7300),
    ("30m", 10100, 10150), ("20m", 14000, 14350), ("17m", 18068, 18168), ("15m", 21000, 21450),
    ("12m", 24890, 24990), ("10m", 28000, 29700), ("6m", 50000, 54000), ("4m", 70000, 70500),
    ("2m", 144000, 148000), ("70cm", 430000, 440000),
]

# Digitale "dial"-frequenties (kHz) voor FT8/FT4: ±3 kHz telt als die mode.
FT8 = [1840, 3573, 5357, 7074, 10136, 14074, 18100, 21074, 24915, 28074, 50313, 144174]
FT4 = [3575.5, 7047.5, 10140, 14080, 18104, 21140, 24919, 28180, 50318]
CW_TOP = {"160m": 1838, "80m": 3570, "60m": 5354, "40m": 7040, "30m": 10140, "20m": 14070, "17m": 18095,
          "15m": 21070, "12m": 24915, "10m": 28070, "6m": 50100, "2m": 144150}

MODE_WORDS = [
    ("FT8", "FT8"), ("FT4", "FT4"), ("RTTY", "RTTY"), ("PSK", "PSK"), ("BPSK", "PSK"), ("JT65", "DIGI"),
    ("JS8", "DIGI"), ("MFSK", "DIGI"), ("OLIVIA", "DIGI"), ("SSTV", "SSTV"), ("CW", "CW"), ("SSB", "SSB"),
    ("USB", "SSB"), ("LSB", "SSB"), ("AM", "AM"), ("FM", "FM"), ("DIGI", "DIGI"), ("FT-8", "FT8"),
]

MODES = ["CW", "SSB", "RTTY", "FT8", "FT4", "PSK", "DIGI", "AM", "FM", "SSTV"]
DIGITAL = {"RTTY", "FT8", "FT4", "PSK", "DIGI", "SSTV"}


def band_of(khz: float) -> str | None:
    for name, lo, hi in BANDS:
        if lo <= khz <= hi:
            return name
    return None


def guess_mode(khz: float, comment: str) -> str:
    words = re.findall(r"[A-Z0-9-]+", comment.upper())
    for w in words:
        for key, mode in MODE_WORDS:
            if w == key:
                return mode
    if any(abs(khz - f) <= 3 for f in FT8):
        return "FT8"
    if any(abs(khz - f) <= 2 for f in FT4):
        return "FT4"
    b = band_of(khz)
    if b and b in CW_TOP and khz < CW_TOP[b]:
        return "CW"
    return "SSB"


@dataclass
class Spot:
    dx: str
    khz: float
    spotter: str
    comment: str
    mode: str
    band: str | None
    source: str
    snr: int | None = None
    wpm: int | None = None
    spotter_grid: str | None = None
    utc: str | None = None
    received: float = field(default_factory=time.time)
    skimmer: bool = False

    @property
    def hz(self) -> int:
        return int(round(self.khz * 1000))


def parse_line(line: str, source: str) -> Spot | None:
    m = SPOT_RE.match(line.strip())
    if not m:
        return None
    try:
        khz = float(m.group("freq"))
    except ValueError:
        return None
    rest = m.group("rest") or ""
    grid = None
    utc = None
    tm = TIME_RE.search(rest)
    if tm:
        utc = tm.group(1)
        grid = tm.group("grid")
        rest = rest[: tm.start()]
    comment = re.sub(r"\s+", " ", rest).strip()
    spotter = m.group("spotter").upper()
    skimmer = spotter.endswith("-#")
    snr = None
    wpm = None
    if skimmer:
        sm = SNR_RE.search(comment)
        snr = int(sm.group(1)) if sm else None
        wm = WPM_RE.search(comment)
        wpm = int(wm.group(1)) if wm else None
    return Spot(
        dx=m.group("dx").upper(),
        khz=khz,
        spotter=spotter,
        comment=comment,
        mode=guess_mode(khz, comment),
        band=band_of(khz),
        source=source,
        snr=snr,
        wpm=wpm,
        spotter_grid=grid.upper() if grid else None,
        utc=utc,
        skimmer=skimmer,
    )


# Spotopdracht van een logger: "dx DL1XYZ 14025.0" (Not1MM) of "dx 14025.0 DL1XYZ cq" (DXSpider, N1MM).
COMMAND_RE = re.compile(
    r"^dx\s+(?:(?P<f1>\d+(?:\.\d+)?)\s+(?P<c1>[A-Z0-9/]+)|(?P<c2>[A-Z0-9/]+)\s+(?P<f2>\d+(?:\.\d+)?))(?:\s+(?P<rest>.*))?$",
    re.I,
)


def parse_command(line: str, spotter: str) -> Spot | None:
    m = COMMAND_RE.match(line.strip())
    if not m:
        return None
    dx = (m.group("c1") or m.group("c2")).upper()
    khz = round(float(m.group("f1") or m.group("f2")), 1)
    band = band_of(khz)
    if band is None or not 3 <= len(dx) <= 12 or not (re.search(r"[A-Z]", dx) and re.search(r"\d", dx)):
        return None
    comment = re.sub(r"\s+", " ", m.group("rest") or "").strip()[:30]
    return Spot(dx=dx, khz=khz, spotter=spotter.upper(), comment=comment, mode=guess_mode(khz, comment), band=band,
                source="eigen", utc=time.strftime("%H%M", time.gmtime()))


def tci_mode(spot: Spot) -> str:
    """Mode-tekst voor TCI spot: (en voor het afstemmen in de radio)."""
    if spot.mode == "SSB":
        return "lsb" if spot.khz < 10000 else "usb"
    return spot.mode.lower()
