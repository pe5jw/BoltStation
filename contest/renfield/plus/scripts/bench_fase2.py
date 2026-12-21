#!/usr/bin/env python3
"""Fase 2-meting: echte app (zonder scherm), echte multicast.

    python scripts/bench_fase2.py [--origineel] [--bestaand 50000] [--aantal 1000] [--seconden 10]

1. Database met ``--bestaand`` QSO's (CQ-WW-CW) in een tijdelijke RENFIELD_HOME.
2. Renfield-plus (of met ``--origineel`` het ongewijzigde Renfield) draait headless.
3. NEWDB zet de contest; daarna ``--aantal`` POST's verspreid over ``--seconden``.
4. Gemeten: hoeveel er opgeslagen en bevestigd (ACK) zijn, en hoe lang de event
   loop stilstond (een timer van 10 ms die zijn eigen vertraging bijhoudt).

Acceptatiecriteria fase 2 (roadmap): alles opgeslagen en bevestigd, stilstand < 50 ms.
De database komt in RENFIELD_HOME als die gezet is (vóór het starten), anders in een tijdelijke map.
"""

import argparse
import asyncio
import json
import os
import socket
import sys
import tempfile
import threading
import time
import uuid

GROUP, PORT = "239.1.1.1", 2239
BANDS = ["1.8", "3.5", "7", "14", "21", "28"]
PREFIXES = ["PA", "DL", "G", "F", "K", "JA", "VK", "OH", "SP", "I"]


def qso(i, ts=None):
    return {
        "TS": ts or f"2026-11-28 {i // 3600 % 24:02d}:{i // 60 % 60:02d}:{i % 60:02d}",
        "Call": f"{PREFIXES[i % 10]}{i % 9}X{i:05d}",
        "Freq": 14030.0,
        "Mode": "CW",
        "ContestName": "CQ-WW-CW",
        "SNT": "599",
        "RCV": "599",
        "CountryPrefix": PREFIXES[i % 10],
        "ZN": str(i % 40 + 1),
        "Points": 1 + i % 3,
        "Band": BANDS[i % 6],
        "Operator": f"OP{i % 4}",
        "NetBiosName": f"shack{i % 4}",
        "IsMultiplier1": 0,
        "IsMultiplier2": 0,
        "ID": uuid.uuid4().hex,
    }


def fill(home, n):
    from renfield_plus.db import SafeDataBase  # pylint: disable=import-outside-toplevel

    db = SafeDataBase("server_database.db", home)
    db.current_contest = "CQ-WW-CW"
    with db.batch():
        for i in range(n):
            db.log_contact(qso(i))
    db.close()


def sender():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
    s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 0)
    s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_LOOP, 1)
    return s


class AckListener(threading.Thread):
    def __init__(self, wanted):
        super().__init__(daemon=True)
        self.wanted = set(wanted)
        self.acked = set()
        self.stop = False
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        s.bind(("", PORT))
        s.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP,
                     socket.inet_aton(GROUP) + socket.inet_aton("0.0.0.0"))
        s.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 4 << 20)
        s.settimeout(0.2)
        self.sock = s

    def run(self):
        while not self.stop:
            try:
                data = json.loads(self.sock.recv(65535))
            except (TimeoutError, ValueError):
                continue
            if (
                data.get("cmd") == "RESPONSE"
                and data.get("subject") == "POST"
                and data.get("unique_id") in self.wanted
            ):
                self.acked.add(data["unique_id"])


async def main(args):
    home = os.environ.get("RENFIELD_HOME") or tempfile.mkdtemp(prefix="renfield-bench-")
    os.makedirs(home, exist_ok=True)
    os.environ["RENFIELD_HOME"] = home
    t0 = time.monotonic()
    fill(home, args.bestaand)
    print(f"database: {args.bestaand} QSO's in {time.monotonic() - t0:.1f} s ({home})")

    if args.origineel:
        from renfield.__main__ import Application as App  # pylint: disable=import-outside-toplevel
    else:
        from renfield_plus.app import PlusApplication as App  # pylint: disable=import-outside-toplevel

    packets = [qso(100000 + i, ts=f"2026-11-29 12:{i // 60 % 60:02d}:{i % 60:02d}")
               for i in range(args.aantal)]
    listener = AckListener(p["ID"] for p in packets)
    listener.start()
    tx = sender()

    app = App()
    gaps = []
    async with app.run_test(headless=True, size=(160, 50)):
        last = [time.monotonic()]

        def beat():
            now = time.monotonic()
            gaps.append(now - last[0])
            last[0] = now

        app.set_interval(0.01, beat)
        newdb = {"cmd": "NEWDB", "ContestName": "cq_ww_cw", "Station": {"Call": "PE5JW"},
                 "NetBiosName": "bench", "Operator": "PE5JW", "ID": uuid.uuid4().hex}
        tx.sendto(json.dumps(newdb).encode(), (GROUP, PORT))
        await asyncio.sleep(1.5)
        gaps.clear()
        last[0] = time.monotonic()

        start = time.monotonic()
        step = args.seconden / max(1, args.aantal)
        for i, p in enumerate(packets):
            tx.sendto(json.dumps({"cmd": "POST", **p}).encode(), (GROUP, PORT))
            target = start + (i + 1) * step
            delay = target - time.monotonic()
            if delay > 0:
                await asyncio.sleep(delay)
        sent = time.monotonic() - start
        deadline = time.monotonic() + args.wacht
        while len(listener.acked) < args.aantal and time.monotonic() < deadline:
            await asyncio.sleep(0.1)
        done = time.monotonic() - start
        stored = app.database.exec_sql(
            "select count(*) as n from dxlog where TS >= '2026-11-29'")
    listener.stop = True

    gaps_ms = sorted(g * 1000 for g in gaps)
    worst = gaps_ms[-1] if gaps_ms else 0
    p99 = gaps_ms[int(len(gaps_ms) * 0.99)] if gaps_ms else 0
    n_stored = (stored or {}).get("n", 0)
    print(f"{'origineel' if args.origineel else 'renfield-plus'}: verstuurd in {sent:.1f} s, klaar na {done:.1f} s")
    print(f"  opgeslagen: {n_stored}/{args.aantal}   ACK's: {len(listener.acked)}/{args.aantal}")
    print(f"  event loop: grootste stilstand {worst:.0f} ms, p99 {p99:.0f} ms (timer 10 ms)")
    ok = n_stored == args.aantal and len(listener.acked) == args.aantal and worst < args.max_stilstand
    print(f"  criteria fase 2 (stilstand < {args.max_stilstand:.0f} ms):", "GEHAALD" if ok else "niet gehaald")
    return 0 if ok else 1


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--origineel", action="store_true")
    parser.add_argument("--bestaand", type=int, default=50000)
    parser.add_argument("--aantal", type=int, default=1000)
    parser.add_argument("--seconden", type=float, default=10)
    parser.add_argument("--max-stilstand", type=float, default=50, help="ms; in CI ruimer (gedeelde runner)")
    parser.add_argument("--wacht", type=float, default=30, help="na het versturen nog zo lang op ACK's wachten")
    sys.exit(asyncio.run(main(parser.parse_args())))
