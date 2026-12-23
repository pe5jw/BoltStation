"""Leest een reglement uit ``rules/*.toml`` en rekent er een log mee na.

Dit is de scheidsrechter: hij kent alleen het regelbestand en de stationstabel, en gebruikt
niets van de code van Not1MM of Renfield. Voorwaarden in een regelbestand zijn korte
Python-uitdrukkingen met: ``me`` en ``he`` (stations, zie world.py), ``band`` (MHz),
``mode`` (CW/SSB/RTTY), ``hour`` (UTC) en ``power`` (HIGH/LOW/QRP).
"""

from __future__ import annotations

import tomllib
from dataclasses import dataclass, field
from datetime import datetime
from functools import cache
from math import acos, cos, radians, sin
from pathlib import Path

from .world import Station

RULES_DIR = Path(__file__).resolve().parent.parent / "rules"

# Handige verzamelingen voor de regelbestanden.
SETS = {
    "WVE": {"K", "VE"},
    "RUSSIA": {"UA", "UA9", "UA2"},
    "SPAIN": {"EA", "EA6", "EA8", "EA9"},
    "ITALY": {"I", "IS"},
    "UKEI": {"G", "GD", "GI", "GJ", "GM", "GU", "GW", "EI"},
    "SCANDINAVIA": {"JW", "JX", "LA", "OH", "OH0", "OJ0", "OX", "OY", "OZ", "SM", "TF"},
    "FRANCE": {"F", "TK", "FG", "FH", "FJ", "FK", "FM", "FO", "FP", "FR", "FT", "FW", "FY"},
}
SAFE = {
    "__builtins__": {},
    "distance": lambda a, b: distance(a, b),
    "int": int, "str": str, "len": len, "min": min, "max": max, "round": round, "bool": bool,
}


def distance(one: str, two: str) -> float:
    """Afstand in km tussen de middens van twee locatorvakken van vier tekens."""

    def centre(grid):
        lon = (ord(grid[0]) - 65) * 20 + int(grid[2]) * 2 + 1 - 180
        lat = (ord(grid[1]) - 65) * 10 + int(grid[3]) + 0.5 - 90
        return radians(lat), radians(lon)

    (lat1, lon1), (lat2, lon2) = centre(one), centre(two)
    cosine = sin(lat1) * sin(lat2) + cos(lat1) * cos(lat2) * cos(lon1 - lon2)
    return 6371 * acos(max(-1.0, min(1.0, cosine)))


class RuleError(ValueError):
    """Een regelbestand klopt niet."""


@dataclass
class Qso:
    """Eén gesimuleerde verbinding."""

    nr: int
    time: datetime
    he: Station
    band: float
    mode: str
    station: int  # welke werkplek (0, 1, ...)
    received: str  # de uitwisseling die het tegenstation geeft
    note: str = ""  # bv. "dubbel, zelfde station"


@dataclass
class Verdict:
    """Wat een verbinding volgens het reglement waard is."""

    points: int = 0
    dupe: bool = False
    new_mults: list[str] = field(default_factory=list)


@dataclass
class Score:
    """De uitkomst volgens het reglement."""

    points: int
    mults: int
    score: int
    verdicts: list[Verdict]
    mult_names: dict[str, int]


@dataclass
class Rules:
    """Het reglement van één contest."""

    id: str
    name: str
    source: str
    read: str
    bands: list[float]
    dupe: str
    exchange: list[dict]
    points: list[dict]
    mults: list[dict]
    score: str
    contests: list[dict]
    sides: list[str]
    focus: list[str]
    quotes: list[str] = field(default_factory=list)
    notes: str = ""
    extra: list[str] = field(default_factory=list)
    skip: list[str] = field(default_factory=list)  # bijzondere calls die hier niet meedoen
    status: str = "official"

    def __post_init__(self):
        for text in self._expressions():
            try:
                _compiled(text)
            except SyntaxError as err:
                raise RuleError(f"{self.id}: fout in {text!r}: {err}") from err

    def _expressions(self):
        for row in self.exchange + self.points + self.mults:
            if "if" in row:
                yield row["if"]
        for row in self.points:
            yield str(row["points"])
        for row in self.mults:
            yield row["key"]
        yield self.score

    def _eval(self, text: str, **names):
        try:
            return eval(_compiled(text), {**SAFE, **SETS, **names})  # noqa: S307
        except Exception as err:
            raise RuleError(f"{self.id}: {text!r}: {err}") from err

    def dupe_key(self, qso: Qso) -> tuple:
        return (qso.he.call, *_per(self.dupe, qso.band, qso.mode))

    def exchange_of(self, station: Station, serial: int | str) -> str:
        """Wat dit station doorgeeft, zonder het rapport."""
        for row in self.exchange:
            if self._eval(row.get("if", "True"), he=station):
                number = f"{serial:03d}" if isinstance(serial, int) else serial
                values = {**station.attrs, "serial": number}
                for key in ("dxcc", "cq", "itu", "call"):
                    values[key] = getattr(station, key)
                return row["send"].format(**values).strip()
        raise RuleError(f"{self.id}: geen uitwisseling voor {station.call}")

    def judge(self, log: list[Qso], me: Station, power: str = "HIGH") -> Score:
        """Reken het hele log na, op volgorde van tijd."""
        worked, seen, verdicts, total, counts = set(), set(), [], 0, {}
        for mult in self.mults:
            counts[mult["name"]] = 0
        for qso in log:
            key = self.dupe_key(qso)
            if key in worked:
                verdicts.append(Verdict(dupe=True))
                continue
            worked.add(key)
            names = {
                "me": me, "he": qso.he, "band": qso.band, "mode": qso.mode,
                "hour": qso.time.hour, "power": power,
            }
            verdict = Verdict()
            for row in self.points:
                if self._eval(row.get("if", "True"), **names):
                    verdict.points = int(self._eval(str(row["points"]), **names))
                    break
            total += verdict.points
            names["points"] = verdict.points
            for mult in self.mults:
                if not self._eval(mult.get("if", "True"), **names):
                    continue
                value = self._eval(mult["key"], **names)
                if value in ("", None):
                    raise RuleError(f"{self.id}: lege multiplier {mult['name']} bij {qso.he.call}")
                full = (mult["name"], value, *_per(mult.get("per", ""), qso.band, qso.mode))
                if full not in seen:
                    seen.add(full)
                    counts[mult["name"]] += 1
                    verdict.new_mults.append(f"{mult['name']} {value}")
            verdicts.append(verdict)
        mults = len(seen)
        score = self._eval(self.score, points=total, mults=mults, power=power)
        return Score(total, mults, int(score), verdicts, counts)


@cache
def _compiled(text: str):
    return compile(text, "<reglement>", "eval")


def _per(text: str, band: float, mode: str) -> tuple:
    parts = set(text.split("+")) - {""}
    if parts - {"band", "mode", "contest"}:
        raise RuleError(f"onbekende telling {text!r}")
    return (band if "band" in parts else None, mode if "mode" in parts else None)


def load(path: Path) -> Rules:
    data = tomllib.loads(path.read_text(encoding="utf-8"))
    data.setdefault("mults", [])  # Stew Perry heeft geen multipliers
    try:
        return Rules(id=path.stem, **data)
    except TypeError as err:
        raise RuleError(f"{path.name}: {err}") from err


def load_all(directory: Path = RULES_DIR) -> dict[str, tuple[Rules, dict]]:
    """Alle contests met een reglement: naam in Not1MM -> (reglement, contest)."""
    result = {}
    for path in sorted(directory.glob("*.toml")):
        rules = load(path)
        for contest in rules.contests:
            result[contest["id"]] = (rules, contest)
    return result
