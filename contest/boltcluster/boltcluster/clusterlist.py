"""Clusterlijst: BoltCluster levert geen lijst mee, maar haalt hem op de knop zelf op bij dxcluster.info.

Vast in het programma zitten alleen de servers van het Reverse Beacon Network. De nodes komen uit de DX Cluster
Node Directory van AD1C; namen en e-mailadressen slaan we niet op. Of een node antwoordt, meet deze pc zelf.
"""

from __future__ import annotations

import asyncio
import csv
import datetime as dt
import io
import json
import logging
import ssl
import time
import urllib.request
from pathlib import Path

from . import __version__
from .cty import clean_call, distance_km, grid_to_latlon

log = logging.getLogger("boltcluster.list")

LIST_URL = "https://dxcluster.info/telnet/DXCLUSTER_NODES.CSV"
MAX_BYTES = 5_000_000
HIST = 12  # zoveel uitslagen per node bewaren ("hist", 1 = antwoordde)
NEAREST = 40  # zoveel nodes testen na het ophalen: de dichtstbijzijnde, niet de hele wereld
RBN = [
    {"call": "RBN CW/RTTY", "host": "telnet.reversebeacon.net", "port": 7000, "type": "rbn",
     "note": "Reverse Beacon Network, skimmers CW en RTTY", "src": "boltcluster"},
    {"call": "RBN FT8/FT4", "host": "telnet.reversebeacon.net", "port": 7001, "type": "rbn",
     "note": "Reverse Beacon Network, FT8 en FT4", "src": "boltcluster"},
]


def _key(c: dict) -> tuple[str, int]:
    return c["host"].lower(), c["port"]


def parse_nodes(text: str) -> list[dict]:
    """De actieve nodes uit DXCLUSTER_NODES.CSV."""
    lines = text.splitlines()
    while lines and not lines[0].startswith("Index,"):
        lines.pop(0)  # eerste regel is de tijd van de export
    out = []
    for row in csv.DictReader(io.StringIO("\n".join(lines))):
        def get(name: str, row=row) -> str:
            return (row.get(name) or "").strip()

        if get("Active").lower() != "yes":
            continue
        try:
            port = int(get("Port"))
        except ValueError:
            continue
        host = get("Address")
        if not host or len(host) > 253 or not 0 < port < 65536:
            continue
        out.append({
            "call": get("Node").upper()[:20],
            "host": host,
            "port": port,
            "type": "cluster",
            "grid": get("Grid")[:6],
            "city": ", ".join(x for x in (get("City"), get("State")) if x)[:60],
            "software": get("Software")[:30],
            "skimmer": get("Skimmer").lower() in ("yes", "also", "only"),
            "note": "",
            "src": "ad1c",
        })
    return out


def merge(old: list[dict], nodes: list[dict]) -> list[dict]:
    """RBN plus de opgehaalde nodes, met de eerdere meetuitslagen van deze pc erbij."""
    prev = {_key(c): c for c in old}
    out, seen = [], set()
    for n in [*RBN, *nodes]:  # RBN eerst: dxcluster.info noemt die servers ook, onder een andere naam
        k = _key(n)
        if k in seen:
            continue
        seen.add(k)
        p = prev.get(k, {})
        out.append({**n, "ok": p.get("ok"), "ms": p.get("ms"), "lastOk": p.get("lastOk"), "hist": p.get("hist") or ""})
    return out


def _valid(data) -> bool:
    if not isinstance(data, dict) or data.get("format") != 1 or not isinstance(data.get("clusters"), list):
        return False
    for c in data["clusters"]:
        if not isinstance(c, dict) or not isinstance(c.get("host"), str) or not isinstance(c.get("port"), int):
            return False
        if not (0 < c["port"] < 65536) or not c["host"] or len(c["host"]) > 253:
            return False
    return True


class ClusterList:
    def __init__(self, data_dir: Path, cty) -> None:
        self.path = data_dir / "clusters.json"
        self.cty = cty
        self.lock = asyncio.Lock()
        self.data = self._load()

    def _load(self) -> dict:
        try:
            if self.path.exists():
                own = json.loads(self.path.read_text(encoding="utf-8"))
                if _valid(own):
                    return own
        except Exception as e:  # kapot bestand: opnieuw ophalen kan altijd
            log.warning("clusterlijst in data-map niet te lezen: %s", e)
        return {"format": 1, "updated": None, "checked": None, "clusters": merge([], [])}

    def _save(self) -> None:
        self.path.write_text(json.dumps(self.data, indent=1, ensure_ascii=False), encoding="utf-8")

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
        out.sort(key=lambda c: (c.get("type") != "rbn", c["km"] if c["km"] is not None else far,
                                c["continent"] or "ZZ", c.get("call", "")))
        if home:
            good = [c for c in out if c.get("type") != "rbn" and c.get("ok") and c["km"] is not None
                    and (c["stability"] or 0) >= 80]
            good.sort(key=lambda c: (c["km"] // 150, -(c["stability"] or 0), -len(c.get("hist") or ""), c["km"]))
            for c in good[:3]:
                c["recommended"] = True
        return {"updated": self.data.get("updated"), "checked": self.data.get("checked"), "clusters": out,
                "home": how}

    def _download(self) -> list[dict]:
        ctx = ssl.create_default_context()
        try:
            import certifi  # meegeleverd in de build; systeem-certificaten zijn op Linux niet altijd te vinden

            ctx.load_verify_locations(certifi.where())
        except Exception:
            pass
        req = urllib.request.Request(
            LIST_URL, headers={"User-Agent": f"BoltCluster/{__version__} (github.com/pe5jw/BoltStation)"})
        with urllib.request.urlopen(req, timeout=20, context=ctx) as r:
            raw = r.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES:
            raise ValueError("lijst te groot")
        nodes = parse_nodes(raw.decode("utf-8", "replace"))
        if not nodes:
            raise ValueError("geen geldige clusterlijst")
        return nodes

    async def update(self) -> dict:
        """Haalt de lijst op bij dxcluster.info. Er gaat niets heen behalve het ophaalverzoek zelf."""
        async with self.lock:
            nodes = await asyncio.to_thread(self._download)
            self.data = {"format": 1, "updated": dt.date.today().isoformat(), "checked": self.data.get("checked"),
                         "clusters": merge(self.data["clusters"], nodes)}
            self._save()
        log.info("clusterlijst opgehaald: %d nodes", len(nodes))
        return {"ok": True, "count": len(self.data["clusters"]), "updated": self.data["updated"]}

    def _record(self, c: dict, r: dict) -> None:
        today = dt.date.today().isoformat()
        c["ok"] = r["ok"]
        c["ms"] = r.get("ms") if r["ok"] else None
        if r["ok"]:
            c["lastOk"] = today
        c["hist"] = ((c.get("hist") or "") + ("1" if r["ok"] else "0"))[-HIST:]
        self.data["checked"] = today

    async def test(self, host: str, port: int) -> dict:
        """Eén adres testen (Test nu). Staat het in de lijst, dan telt de uitslag mee voor de stabiliteit."""
        r = await probe(host, port)
        c = next((c for c in self.data["clusters"] if _key(c) == (host.lower(), port)), None)
        if c:
            self._record(c, r)
            self._save()
        return r

    async def check(self, locator: str = "", mycall: str = "") -> dict:
        """Test het RBN en de dichtstbijzijnde nodes. Zonder locator en roepnaam is er geen afstand: dan alleen het RBN."""
        async with self.lock:
            view = self.view(locator, mycall)["clusters"]  # staat al op afstand, RBN bovenaan
            near = [_key(c) for c in view if c.get("type") == "rbn"]
            near += [_key(c) for c in view if c["km"] is not None][:NEAREST]
            by_key = {_key(c): c for c in self.data["clusters"]}
            sem = asyncio.Semaphore(10)

            async def one(k: tuple[str, int]) -> dict:
                async with sem:
                    return await probe(by_key[k]["host"], k[1])

            results = await asyncio.gather(*(one(k) for k in near))
            ok = sum(r["ok"] for r in results)
            if not ok:  # dan ligt het aan deze verbinding, niet aan alle nodes tegelijk
                return {"ok": False, "error": "geen enkele node antwoordde; controleer internet en firewall"}
            for k, r in zip(near, results):
                self._record(by_key[k], r)
            self._save()
        return {"ok": True, "tested": len(near), "working": ok}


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
