"""Controleert elke node in boltcluster/clusters.json: verbinden en wachten op de eerste tekst.

Draait wekelijks in GitHub Actions (cluster-list.yml). Zet per node ok, ms en lastOk,
en bovenaan checked. Er wordt niet ingelogd en niets verstuurd.
"""

from __future__ import annotations

import asyncio
import datetime as dt
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from boltcluster.clusterlist import probe  # noqa: E402

LIST = Path(__file__).resolve().parents[1] / "boltcluster" / "clusters.json"


async def main() -> int:
    data = json.loads(LIST.read_text(encoding="utf-8"))
    today = dt.date.today().isoformat()
    sem = asyncio.Semaphore(20)

    async def one(c: dict) -> None:
        async with sem:
            r = await probe(c["host"], c["port"], timeout=10)
            if not r["ok"]:  # één keer opnieuw: nodes hikken soms
                await asyncio.sleep(3)
                r = await probe(c["host"], c["port"], timeout=10)
        c["ok"] = r["ok"]
        c["ms"] = r.get("ms") if r["ok"] else None
        if r["ok"]:
            c["lastOk"] = today
        print(f'{"OK  " if r["ok"] else "WEG "} {c["call"]:<12} {c["host"]}:{c["port"]}  {r.get("ms", "")} {r.get("greeting") or r.get("error") or ""}')

    await asyncio.gather(*(one(c) for c in data["clusters"]))
    data["checked"] = today
    LIST.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    ok = sum(1 for c in data["clusters"] if c["ok"])
    print(f"{ok} van {len(data['clusters'])} nodes antwoorden")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
