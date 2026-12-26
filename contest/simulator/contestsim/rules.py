"""Leest een reglement uit ``rules/*.toml`` en rekent er een log mee na.

Dit is de scheidsrechter: hij kent alleen het regelbestand en de stationstabel, en gebruikt
niets van de code van Not1MM of Renfield. Voorwaarden in een regelbestand zijn korte
Python-uitdrukkingen met: ``me`` en ``he`` (stations, zie world.py), ``band`` (MHz),
``mode`` (CW/SSB/FM/RTTY), ``hour`` (UTC), ``local`` (de klok van de deelnemer, bv. 130 voor
01:30), ``period`` (nummer van het tijdvak) en ``power`` (HIGH/LOW/QRP).
"""

from __future__ import annotations

import tomllib
from collections import Counter
from dataclasses import dataclass, field
from datetime import UTC, datetime
from functools import cache
from math import acos, cos, degrees, radians, sin
from pathlib import Path
from zoneinfo import ZoneInfo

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
    "km": lambda a, b: km(a, b),
    "started_km": lambda a, b: started_km(a, b),
    "sum": sum, "int": int, "str": str, "len": len, "min": min, "max": max,
    "round": round, "bool": bool,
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


def _angle(one: str, two: str) -> float:
    """Hoek in graden tussen de middens van twee locatorvakken van vier of zes tekens."""

    def centre(grid):
        lon = (ord(grid[0]) - 65) * 20 + int(grid[2]) * 2 - 180
        lat = (ord(grid[1]) - 65) * 10 + int(grid[3]) - 90
        if len(grid) == 4:
            return radians(lat + 0.5), radians(lon + 1)
        lon += (ord(grid[4]) - 65 + 0.5) / 12
        lat += (ord(grid[5]) - 65 + 0.5) / 24
        # Tien meter nauwkeurig, zoals gebruikelijk; anders verschilt soms de afronding.
        return radians(round(lat, 4)), radians(round(lon, 4))

    (lat1, lon1), (lat2, lon2) = centre(one), centre(two)
    cosine = sin(lat1) * sin(lat2) + cos(lat1) * cos(lat2) * cos(lon1 - lon2)
    return degrees(acos(max(-1.0, min(1.0, cosine))))


def km(one: str, two: str) -> int:
    """Afstand in hele km, afgerond (als het reglement niets over afronden zegt)."""
    return round(radians(_angle(one, two)) * 6372.8)


def started_km(one: str, two: str) -> int:
    """Afstand in begonnen kilometers, met de 111,2 km per graad van de IARU."""
    return int(_angle(one, two) * 111.2) + 1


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
class Block:
    """Een deel van het log dat apart geteld wordt."""

    points: int = 0
    mults: int = 0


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
    world: list[str] = field(default_factory=list)  # eigen stationsgroepen, zie world.GROUPS
    only_extra: bool = False  # zonder de bijzondere roepnamen uit de hele wereld
    locator: int = 4  # 6: de deelnemer vult een locator van zes tekens in
    start: str = "22:00"  # begin van de simulatie, UTC
    # Tijdvakken van ``period`` minuten vanaf ``period_start`` ("period" in dupe en per).
    period: int = 0
    period_start: str = "00:00"
    interval: int = 0  # opnieuw werken mag pas zoveel minuten na het vorige QSO
    mode_groups: dict = field(default_factory=dict)  # bv. FM = "SSB": telt als dezelfde mode
    best: bool = False  # van dubbele QSO's telt het QSO met de meeste punten
    bonus: list[dict] = field(default_factory=list)  # extra punten voor de eerste ``first`` QSO's
    split: str = ""  # aparte tellingen; in ``score`` te gebruiken als ``blocks``

    def __post_init__(self):
        for text in self._expressions():
            try:
                _compiled(text)
            except SyntaxError as err:
                raise RuleError(f"{self.id}: fout in {text!r}: {err}") from err

    def _expressions(self):
        for row in self.exchange + self.points + self.mults + self.bonus:
            if "if" in row:
                yield row["if"]
        for row in self.points:
            yield str(row["points"])
        for row in self.mults + self.bonus:
            yield row["key"]
        yield self.score
        if self.split:
            yield self.split

    def _eval(self, text: str, **names):
        try:
            return eval(_compiled(text), {**SAFE, **SETS, **names})  # noqa: S307
        except Exception as err:
            raise RuleError(f"{self.id}: {text!r}: {err}") from err

    def dupe_key(self, qso: Qso) -> tuple:
        return (qso.he.call, *self._per(self.dupe, qso))

    def period_of(self, time: datetime) -> int:
        """Het nummer van het tijdvak."""
        if not self.period:
            return 0
        hour, minute = map(int, self.period_start.split(":"))
        return (int(time.replace(tzinfo=UTC).timestamp()) // 60 - hour * 60 - minute) // self.period

    def is_dupe(self, qso: Qso, worked: dict) -> bool:
        """``worked``: tijd van het laatste geldige QSO per ``dupe_key``."""
        last = worked.get(self.dupe_key(qso))
        if last is None:
            return False
        return not self.interval or (qso.time - last).total_seconds() < self.interval * 60

    def _per(self, text: str, qso: Qso) -> tuple:
        parts = set(text.split("+")) - {""}
        if parts - {"band", "mode", "period", "contest"}:
            raise RuleError(f"onbekende telling {text!r}")
        return (
            qso.band if "band" in parts else None,
            self.mode_groups.get(qso.mode, qso.mode) if "mode" in parts else None,
            self.period_of(qso.time) if "period" in parts else None,
        )

    def exchange_of(self, station: Station, serial: int | str, band: float = 14) -> str:
        """Wat dit station doorgeeft, zonder het rapport."""
        for row in self.exchange:
            if self._eval(row.get("if", "True"), he=station, band=band):
                number = f"{serial:03d}" if isinstance(serial, int) else serial
                values = {**station.attrs, "serial": number, "serial2": number[-2:]}
                for key in ("dxcc", "cq", "itu", "call"):
                    values[key] = getattr(station, key)
                return row["send"].format(**values).strip()
        raise RuleError(f"{self.id}: geen uitwisseling voor {station.call}")

    def judge(self, log: list[Qso], me: Station, power: str = "HIGH") -> Score:
        """Reken het hele log na, op volgorde van tijd."""
        worked: dict[tuple, datetime] = {}
        best: dict[tuple, int] = {}
        bonus: Counter = Counter()
        blocks: dict = {}
        seen, verdicts, total, counts = set(), [], 0, {}
        for mult in self.mults:
            counts[mult["name"]] = 0
        for qso in log:
            key = self.dupe_key(qso)
            dupe = self.is_dupe(qso, worked)
            verdict = Verdict(dupe=dupe)
            verdicts.append(verdict)
            if dupe and not self.best:
                continue
            worked[key] = qso.time
            clock = qso.time.replace(tzinfo=UTC).astimezone(ZoneInfo(me.tz or "UTC"))
            names = {
                "me": me, "he": qso.he, "band": qso.band, "mode": qso.mode,
                "hour": qso.time.hour, "local": clock.hour * 100 + clock.minute,
                "period": self.period_of(qso.time), "power": power,
            }
            for row in self.points:
                if self._eval(row.get("if", "True"), **names):
                    verdict.points = int(self._eval(str(row["points"]), **names))
                    break
            if self.best:  # alleen wat dit QSO beter is dan het vorige met dit station
                full, verdict.points = verdict.points, max(0, verdict.points - best.get(key, 0))
                best[key] = max(full, best.get(key, 0))
            for row in self.bonus:
                if self._eval(row.get("if", "True"), **names):
                    value = (self._eval(row["key"], **names), *self._per(row.get("per", ""), qso))
                    bonus[value] += 1
                    verdict.points += row["points"] * (bonus[value] <= row.get("first", 1))
            total += verdict.points
            block = blocks.setdefault(
                self._eval(self.split, **names) if self.split else "", Block()
            )
            block.points += verdict.points
            names["points"] = verdict.points
            for mult in self.mults:
                if not self._eval(mult.get("if", "True"), **names):
                    continue
                value = self._eval(mult["key"], **names)
                if value in ("", None):
                    raise RuleError(f"{self.id}: lege multiplier {mult['name']} bij {qso.he.call}")
                full = (mult["name"], value, *self._per(mult.get("per", ""), qso))
                if full not in seen:
                    seen.add(full)
                    counts[mult["name"]] += 1
                    block.mults += 1
                    verdict.new_mults.append(f"{mult['name']} {value}")
        mults = len(seen)
        score = self._eval(
            self.score, points=total, mults=mults, power=power, me=me, blocks=list(blocks.values())
        )
        return Score(total, mults, int(score), verdicts, counts)


@cache
def _compiled(text: str):
    return compile(text, "<reglement>", "eval")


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
