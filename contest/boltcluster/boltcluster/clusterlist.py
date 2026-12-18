"""Clusterlijst: meegeleverd in het programma, bij te werken uit de BoltStation-repo (alleen op de knop)."""

from __future__ import annotations

import asyncio
import json
import logging
import ssl
import time
import urllib.request
from importlib import resources
from pathlib import Path

from .cty import clean_call, distance_km, grid_to_latlon

log = logging.getLogger("boltcluster.list")

UPDATE_URL = "https://raw.githubusercontent.com/pe5jw/BoltStation/main/contest/boltcluster/boltcluster/clusters.json"
MAX_BYTES = 2_000_000


def _valid(data) -> bool:
    if not isinstance(data, dict) or data.get("format") != 1 or not isinstance(data.get("clusters"), list):
        return False
    for c in data["clusters"]:
        if not isinstance(c, dict) or not isinstance(c.get("host"), str) or not isinstance(c.get("port"), int):
            return False
        if not (0 < c["port"] < 65536) or not c["host"] or len(c["host"]) > 253:
            return False
    return True


def _bundled() -> dict:
    return json.loads(resources.files(__package__).joinpath("clusters.json").read_text(encoding="utf-8"))


class ClusterList:
    def __init__(self, data_dir: Path, cty) -> None:
        self.path = data_dir / "clusters.json"
        self.cty = cty
        self.data = self._load()

    def _load(self) -> dict:
        best = _bundled()
        try:
            if self.path.exists():
                own = json.loads(self.path.read_text(encoding="utf-8"))
                key = lambda d: (str(d.get("updated") or ""), str(d.get("checked") or ""))  # noqa: E731
                if _valid(own) and key(own) >= key(best):
                    best = own
        except Exception as e:  # kapot bestand: meegeleverde lijst gebruiken
            log.warning("clusterlijst in data-map niet te lezen: %s", e)
        return best

    def _home(self, locator: str, mycall: str):
        """Eigen positie: de locator, anders het midden van het land van de eigen roepnaam."""
        p = grid_to_latlon(locator)
        if p:
            return p, "locator"
        ent = self.cty.lookup(clean_call(mycall)) if mycall else None
        if ent:
            return (ent.lat, ent.lon), "land"
        return None, ""

    def view(self, locator: str = "", mycall: str = "") -> dict:
        home, how = self._home(locator, mycall)
        out = []
        for c in self.data["clusters"]:
            rbn = c.get("type") == "rbn"
            ent = None if rbn else self.cty.lookup(clean_call(c.get("call", "")))
            pos = grid_to_latlon(c.get("grid", "")) or ((ent.lat, ent.lon) if ent else None)
            hist = c.get("hist") or ""
            stab = round(100 * hist.count("1") / len(hist)) if hist else None
            out.append({**c,
                        "continent": "WW" if rbn else (ent.continent if ent else ""),
                        "country": ent.name if ent else "",
                        "km": round(distance_km(home, pos)) if home and pos and not rbn else None,
                        "stability": stab})
        # aanbevolen: de dichtstbijzijnde nodes die nu antwoorden en meestal antwoordden
        far = 1e9
        out.sort(key=lambda c: (c["type"] != "rbn", c["km"] if c["km"] is not None else far,
                                c["continent"] or "ZZ", c.get("call", "")))
        if home:
            good = [c for c in out if c["type"] != "rbn" and c.get("ok") and c["km"] is not None
                    and (c["stability"] or 0) >= 80]
            good.sort(key=lambda c: (c["km"] // 150, -(c["stability"] or 0), -len(c.get("hist") or ""), c["km"]))
            for c in good[:3]:
                c["recommended"] = True
        return {"updated": self.data.get("updated"), "checked": self.data.get("checked"), "clusters": out,
                "home": how, "source": self.data.get("_from", "app")}

    def _download(self) -> dict:
        ctx = ssl.create_default_context()
        try:
            import certifi  # meegeleverd in de build; systeem-certificaten zijn op Linux niet altijd te vinden

            ctx.load_verify_locations(certifi.where())
        except Exception:
            pass
        req = urllib.request.Request(UPDATE_URL, headers={"User-Agent": "BoltCluster"})
        with urllib.request.urlopen(req, timeout=20, context=ctx) as r:
            raw = r.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES:
            raise ValueError("lijst te groot")
        data = json.loads(raw)
        if not _valid(data):
            raise ValueError("geen geldige clusterlijst")
        return data

    async def update(self) -> dict:
        """Haalt de lijst uit de BoltStation-repo. Er gaat niets heen behalve het ophaalverzoek zelf."""
        data = await asyncio.to_thread(self._download)
        data["_from"] = "repo"
        self.path.write_text(json.dumps(data, indent=1, ensure_ascii=False), encoding="utf-8")
        self.data = data
        log.info("clusterlijst bijgewerkt: %d clusters, %s", len(data["clusters"]), data.get("updated"))
        return {"ok": True, "count": len(data["clusters"]), "updated": data.get("updated")}


async def probe(host: str, port: int, timeout: float = 8.0) -> dict:
    """Verbinden en wachten op de eerste tekst (meestal de login-vraag). Er wordt niets verstuurd."""
    t0 = time.monotonic()
    try:
        reader, writer = await asyncio.wait_for(asyncio.open_connection(host, port), timeout)
    except Exception as e:
        return {"ok": False, "error": type(e).__name__ if not str(e) else str(e)[:120]}
    ms = int((time.monotonic() - t0) * 1000)
    text = ""
    try:
        data = await asyncio.wait_for(reader.read(512), timeout)
        text = bytes(b for b in data if b < 0x80 and (b >= 32 or b in (10, 13))).decode("ascii", "ignore")
        if not data:
            return {"ok": False, "ms": ms, "error": "verbinding direct gesloten"}
    except asyncio.TimeoutError:
        pass  # sommige nodes zeggen pas iets na een toets: verbinding lukte wel
    except OSError as e:
        return {"ok": False, "ms": ms, "error": f"verbinding verbroken ({type(e).__name__})"}
    finally:
        try:
            writer.close()
            await asyncio.wait_for(writer.wait_closed(), 3)
        except Exception:
            pass
    lines = [x.strip() for x in text.splitlines() if x.strip()]
    return {"ok": True, "ms": ms, "greeting": lines[-1][:120] if lines else ""}
