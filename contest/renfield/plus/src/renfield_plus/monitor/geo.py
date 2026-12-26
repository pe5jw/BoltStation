"""Waar een station zit: uit de locator, of anders uit het land via cty.dat."""

from __future__ import annotations

import json
import re
from functools import lru_cache
from importlib import resources

_GRID = re.compile(r"^[A-R]{2}[0-9]{2}([A-X]{2})?$", re.IGNORECASE)


@lru_cache(maxsize=1)
def _cty() -> tuple[list, dict]:
    raw = json.loads(resources.files("renfield_plus.monitor").joinpath("data/cty.json").read_text("utf-8"))
    return raw["entities"], raw["prefixes"]


def grid_to_latlon(grid: str | None) -> tuple[float, float] | None:
    """Midden van een Maidenhead-locator (4 of 6 tekens); None als het geen locator is."""
    if not grid or not _GRID.match(grid.strip()):
        return None
    g = grid.strip().upper()
    lon = (ord(g[0]) - 65) * 20 - 180 + int(g[2]) * 2
    lat = (ord(g[1]) - 65) * 10 - 90 + int(g[3])
    if len(g) == 6:
        lon += (ord(g[4]) - 65) * (5 / 60) + 2.5 / 60
        lat += (ord(g[5]) - 65) * (2.5 / 60) + 1.25 / 60
    else:
        lon += 1
        lat += 0.5
    return round(lat, 3), round(lon, 3)


def _base_call(call: str) -> str:
    """Het deel van een call met / dat het land bepaalt (PA/DL1ABC -> PA, DL1ABC/P -> DL1ABC)."""
    parts = [p for p in call.split("/") if p]
    if len(parts) <= 1:
        return call
    parts = [p for p in parts if p not in ("P", "M", "MM", "AM", "QRP", "A", "LH") and not p.isdigit()]
    if not parts:
        return call.split("/")[0]
    return min(parts, key=len) if len(parts) > 1 else parts[0]


@lru_cache(maxsize=50_000)
def lookup(call: str | None) -> dict | None:
    """Land, continent, CQ-zone en positie van een call (langste prefix in cty.dat)."""
    if not call:
        return None
    call = call.strip().upper()
    entities, prefixes = _cty()
    hit = prefixes.get(call)
    if hit is not None and hit < 0:  # exacte call
        e = entities[-1 - hit]
    else:
        base = _base_call(call)
        e = None
        for n in range(len(base), 0, -1):
            hit = prefixes.get(base[:n])
            if hit is not None and hit >= 0:
                e = entities[hit]
                break
        if e is None:
            return None
    name, continent, cq, lat, lon, primary = e
    return {"country": name, "continent": continent, "cq": cq, "lat": lat, "lon": lon, "prefix": primary}


# Landen van cty.dat die niet op de DXCC-lijst staan, met het DXCC-land waar ze bij horen.
_DXCC_OF = {"IG9": "I", "IT9": "I", "JW/b": "JW", "TA1": "TA", "GM/s": "GM", "4U1V": "OE"}


@lru_cache(maxsize=1000)
def country_name(prefix: str | None) -> str:
    """De naam van het DXCC-land bij een ``CountryPrefix`` uit het log; leeg als die er niet is."""
    wanted = _DXCC_OF.get(prefix or "", prefix)
    return next((e[0] for e in _cty()[0] if e[5] == wanted), "")


def position(call: str | None, grid: str | None = None) -> tuple[float, float] | None:
    """(lat, lon): de locator als die er is, anders het midden van het land."""
    pos = grid_to_latlon(grid)
    if pos:
        return pos
    info = lookup(call)
    return (info["lat"], info["lon"]) if info else None
