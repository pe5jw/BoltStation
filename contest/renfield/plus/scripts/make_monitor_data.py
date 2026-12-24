#!/usr/bin/env python3
"""Maak de offline gegevens voor de contest-monitor.

    python scripts/make_monitor_data.py <cty.json van Not1MM> <ne_110m_land.geojson>

- ``monitor/data/cty.json``: prefix -> land (naam, continent, CQ-zone, lat, lon), compact,
  uit de cty.json van Not1MM (bron: cty.dat van AD1C, country-files.com, vrij te verspreiden).
  Let op: cty.dat geeft lengtegraden west-positief; hier staan ze oost-positief.
- ``monitor/static/world.json``: de landen van de wereld als ringen [lon, lat] met één
  decimaal, uit Natural Earth 1:110m land (public domain, naturalearthdata.com).
"""

import json
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent.parent / "src" / "renfield_plus" / "monitor"


def make_cty(src: pathlib.Path) -> None:
    raw = json.loads(src.read_text(encoding="utf-8"))
    entities: list = []
    index: dict = {}
    prefixes = {}
    for pfx, e in raw.items():
        if not isinstance(e, dict):
            continue
        key = (e["entity"], e["continent"], e["cq"], round(e["lat"], 2), round(-e["long"], 2), e["primary_pfx"])
        if key not in index:
            index[key] = len(entities)
            entities.append(list(key))
        prefixes[pfx] = index[key] if not e.get("exact_match") else -1 - index[key]
    out = {"source": "cty.dat (AD1C, country-files.com) via Not1MM", "version": raw.get("version", ""), "entities": entities, "prefixes": prefixes}
    (HERE / "data" / "cty.json").write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
    print(f"cty.json: {len(entities)} landen, {len(prefixes)} prefixen")


def make_world(src: pathlib.Path) -> None:
    geo = json.loads(src.read_text(encoding="utf-8"))
    rings = []
    for feature in geo["features"]:
        g = feature["geometry"]
        polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        for poly in polys:
            for ring in poly:
                pts = []
                for lon, lat in ring:
                    p = [round(lon, 1), round(lat, 1)]
                    if not pts or pts[-1] != p:
                        pts.append(p)
                if len(pts) >= 4:
                    rings.append(pts)
    out = {"source": "Natural Earth 1:110m land (public domain)", "rings": rings}
    (HERE / "static" / "world.json").write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
    print(f"world.json: {len(rings)} ringen")


if __name__ == "__main__":
    make_cty(pathlib.Path(sys.argv[1]))
    make_world(pathlib.Path(sys.argv[2]))
