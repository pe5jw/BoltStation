"""Land, continent, zones en ligging bij een roepnaam (cty.json van Not1MM of AD1C's cty.dat)."""

from __future__ import annotations

import json
import math
import re
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Entity:
    name: str
    prefix: str
    continent: str
    cq: int
    itu: int
    lat: float
    lon: float  # oost = positief


class Cty:
    def __init__(self) -> None:
        self.prefixes: dict[str, Entity] = {}
        self.exact: dict[str, Entity] = {}
        self.maxlen = 1
        self.source = ""

    # ---- laden ----
    @classmethod
    def load(cls, *candidates: Path) -> "Cty":
        c = cls()
        for p in candidates:
            if p and p.is_file():
                try:
                    if p.suffix.lower() == ".json":
                        c._load_json(p)
                    else:
                        c._load_dat(p)
                    c.source = str(p)
                    break
                except Exception:  # noqa: BLE001 - volgende proberen
                    c.prefixes.clear()
                    c.exact.clear()
        c.maxlen = max((len(k) for k in c.prefixes), default=1)
        return c

    def _load_json(self, p: Path) -> None:
        data = json.loads(p.read_text(encoding="utf-8"))
        for key, v in data.items():
            if not isinstance(v, dict):
                continue  # "version"
            e = Entity(
                v.get("entity", ""),
                v.get("primary_pfx", key),
                v.get("continent", ""),
                int(v.get("cq", 0) or 0),
                int(v.get("itu", 0) or 0),
                float(v.get("lat", 0) or 0),
                -float(v.get("long", 0) or 0),  # cty: west = positief
            )
            if v.get("exact_match"):
                self.exact[key.upper()] = e
            else:
                self.prefixes[key.upper()] = e

    def _load_dat(self, p: Path) -> None:
        text = p.read_text(encoding="latin-1")
        for rec in text.split(";"):
            rec = rec.strip()
            if not rec or ":" not in rec:
                continue
            f = [x.strip() for x in rec.split(":")]
            if len(f) < 9:
                continue
            name, cq, itu, cont, lat, lon, _tz, primary = f[0], f[1], f[2], f[3], f[4], f[5], f[6], f[7]
            base = Entity(name, primary.lstrip("*"), cont, int(cq), int(itu), float(lat), -float(lon))
            for alias in re.split(r"[,\s]+", f[8]):
                if not alias:
                    continue
                e = base
                m = re.search(r"\((\d+)\)", alias)
                if m:
                    e = Entity(e.name, e.prefix, e.continent, int(m.group(1)), e.itu, e.lat, e.lon)
                m = re.search(r"\[(\d+)\]", alias)
                if m:
                    e = Entity(e.name, e.prefix, e.continent, e.cq, int(m.group(1)), e.lat, e.lon)
                m = re.search(r"\{(\w+)\}", alias)
                if m:
                    e = Entity(e.name, e.prefix, m.group(1), e.cq, e.itu, e.lat, e.lon)
                m = re.search(r"<([-\d.]+)/([-\d.]+)>", alias)
                if m:
                    e = Entity(e.name, e.prefix, e.continent, e.cq, e.itu, float(m.group(1)), -float(m.group(2)))
                key = re.sub(r"[\(\[\{<~].*$", "", alias).upper()
                if key.startswith("="):
                    self.exact[key[1:]] = e
                elif key:
                    self.prefixes[key] = e
            self.prefixes.setdefault(primary.lstrip("*").upper(), base)

    # ---- opzoeken ----
    def lookup(self, call: str) -> Entity | None:
        call = clean_call(call)
        if not call:
            return None
        if call in self.exact:
            return self.exact[call]
        # PA/DL1ABC → DL1ABC met prefix PA; DL1ABC/P → DL1ABC
        parts = call.split("/")
        if len(parts) > 1:
            cand = [p for p in parts if p not in ("P", "M", "MM", "AM", "QRP", "A", "B", "LH") and not p.isdigit()]
            if len(cand) >= 2:
                # de kortste is meestal het land-prefix
                pfx = min(cand, key=len)
                e = self._longest(pfx)
                if e:
                    return e
                call = max(cand, key=len)
            elif cand:
                call = cand[0]
        return self._longest(call)

    def _longest(self, s: str) -> Entity | None:
        for n in range(min(len(s), self.maxlen), 0, -1):
            e = self.prefixes.get(s[:n])
            if e:
                return e
        return None


def clean_call(call: str) -> str:
    """Spotter-achtervoegsels weg: PA1ABC-#, PA1ABC-2 → PA1ABC."""
    call = (call or "").strip().upper()
    call = re.sub(r"-(#|\d+|[A-Z]?)$", "", call)
    return call.rstrip(":")


# ---- locator en afstand ----
GRID_RE = re.compile(r"^[A-R]{2}[0-9]{2}([A-X]{2})?$", re.I)


def grid_to_latlon(grid: str) -> tuple[float, float] | None:
    g = (grid or "").strip().upper()
    if not GRID_RE.match(g):
        return None
    lon = (ord(g[0]) - 65) * 20 - 180 + int(g[2]) * 2
    lat = (ord(g[1]) - 65) * 10 - 90 + int(g[3])
    if len(g) >= 6:
        lon += (ord(g[4]) - 65) * (2 / 24) + 1 / 24
        lat += (ord(g[5]) - 65) * (1 / 24) + 0.5 / 24
    else:
        lon += 1
        lat += 0.5
    return lat, lon


def distance_km(a: tuple[float, float], b: tuple[float, float]) -> float:
    la1, lo1 = map(math.radians, a)
    la2, lo2 = map(math.radians, b)
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 6371.0 * 2 * math.asin(min(1.0, math.sqrt(h)))
