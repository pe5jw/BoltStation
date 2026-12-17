"""Werkt boltcluster/clusters.json bij. Draait wekelijks in GitHub Actions (cluster-list.yml).

1. Haalt de node-lijst van AD1C op (dxcluster.info, DXCLUSTER_NODES.CSV, alleen actieve nodes).
   Overgenomen: node, adres, poort, locator, plaats, software, skimmer. Geen namen of e-mailadressen.
2. Voegt die samen met onze eigen vaste items (RBN).
3. Test elke node zelf: verbinden en wachten op de eerste tekst. Er wordt niet ingelogd en niets verstuurd.
4. Houdt per node de laatste 12 uitslagen bij ("hist", 1 = antwoordde), daarmee rekent BoltCluster de stabiliteit uit.

Lukt het ophalen bij AD1C niet, dan wordt alleen de bestaande lijst getest.
"""

from __future__ import annotations

import asyncio
import csv
import datetime as dt
import io
import json
import sys
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from boltcluster.clusterlist import probe  # noqa: E402

LIST = Path(__file__).resolve().parents[1] / "boltcluster" / "clusters.json"
AD1C_CSV = "https://dxcluster.info/telnet/DXCLUSTER_NODES.CSV"
HIST = 12
RBN = {
    ("telnet.reversebeacon.net", 7000): {"call": "RBN CW/RTTY", "type": "rbn", "note": "Reverse Beacon Network, skimmers CW en RTTY"},
    ("telnet.reversebeacon.net", 7001): {"call": "RBN FT8/FT4", "type": "rbn", "note": "Reverse Beacon Network, FT8 en FT4"},
}


def fetch_ad1c() -> list[dict] | None:
    try:
        req = urllib.request.Request(AD1C_CSV, headers={"User-Agent": "BoltCluster-lijstcontrole (github.com/pe5jw/BoltStation)"})
        with urllib.request.urlopen(req, timeout=60) as r:
            text = r.read(5_000_000).decode("utf-8", "replace")
    except Exception as e:
        print(f"AD1C-lijst niet op te halen: {e}")
        return None
    lines = text.splitlines()
    while lines and not lines[0].startswith("Index,"):
        lines.pop(0)  # eerste regel is de tijd van de export
    out = []
    for row in csv.DictReader(io.StringIO("\n".join(lines))):
        if (row.get("Active") or "").strip().lower() != "yes":
            continue
        try:
            port = int(row.get("Port") or 0)
        except ValueError:
            continue
        host = (row.get("Address") or "").strip()
        if not host or not 0 < port < 65536:
            continue
        city = ", ".join(x for x in ((row.get("City") or "").strip(), (row.get("State") or "").strip()) if x)
        sk = (row.get("Skimmer") or "").strip().lower()
        out.append({
            "call": (row.get("Node") or "").strip().upper(),
            "host": host,
            "port": port,
            "type": "cluster",
            "grid": (row.get("Grid") or "").strip()[:6],
            "city": city[:60],
            "software": (row.get("Software") or "").strip()[:30],
            "skimmer": sk in ("yes", "also", "only"),
            "note": "",
            "src": "ad1c",
        })
    print(f"AD1C: {len(out)} actieve nodes")
    return out


def merge(old: dict, ad1c: list[dict] | None) -> list[dict]:
    keep = {(c["host"].lower(), c["port"]): c for c in old["clusters"]}
    if ad1c is None:
        return list(keep.values())
    out = []
    seen = set()
    for n in ad1c:
        k = (n["host"].lower(), n["port"])
        if k in seen:
            continue
        seen.add(k)
        prev = {**keep.get(k, {}), **RBN.get(k, {})}
        if prev.get("type") == "rbn":  # RBN blijft RBN (AD1C noemt de server naar de sysop)
            n = {**n, "call": prev["call"], "type": "rbn", "grid": "", "city": "", "src": "boltcluster"}
        out.append({**n, "note": prev.get("note", ""), "ok": prev.get("ok"), "ms": prev.get("ms"),
                    "lastOk": prev.get("lastOk"), "hist": prev.get("hist") or ("1" if prev.get("ok") else "")})
    for k, r in RBN.items():
        if k not in seen and k not in keep:
            keep[k] = {**r, "host": k[0], "port": k[1], "ok": None, "ms": None, "lastOk": None, "hist": ""}
    # eigen items die AD1C niet kent: RBN altijd, andere alleen als ze de laatste keren nog antwoordden
    for k, c in keep.items():
        if k in seen:
            continue
        if c.get("type") == "rbn" or "1" in (c.get("hist") or "")[-4:]:
            out.append({**c, "src": c.get("src", "boltcluster")})
    return out


async def safe_probe(c: dict) -> dict:
    try:
        return await asyncio.wait_for(probe(c["host"], c["port"], timeout=10), 30)
    except Exception as e:  # een rare node mag de hele controle niet stoppen
        return {"ok": False, "error": type(e).__name__}


async def main() -> int:
    old = json.loads(LIST.read_text(encoding="utf-8"))
    nodes = merge(old, await asyncio.to_thread(fetch_ad1c))
    today = dt.date.today().isoformat()
    sem = asyncio.Semaphore(32)

    async def one(c: dict) -> None:
        async with sem:
            r = await safe_probe(c)
            if not r["ok"]:  # één keer opnieuw: nodes hikken soms
                await asyncio.sleep(3)
                r = await safe_probe(c)
        c["ok"] = r["ok"]
        c["ms"] = r.get("ms") if r["ok"] else None
        if r["ok"]:
            c["lastOk"] = today
        c["hist"] = ((c.get("hist") or "") + ("1" if r["ok"] else "0"))[-HIST:]

    await asyncio.gather(*(one(c) for c in nodes))
    nodes.sort(key=lambda c: (c.get("type") != "rbn", c.get("call", "")))
    data = {**old, "updated": today, "checked": today, "clusters": nodes,
            "about": "Clusterlijst van BoltCluster (pe5jw/BoltStation). Nodes uit de DX Cluster Node Directory van "
                     "AD1C (dxcluster.info), elke week door GitHub Actions getest."}
    LIST.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    ok = sum(1 for c in nodes if c["ok"])
    print(f"{ok} van {len(nodes)} nodes antwoorden")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
