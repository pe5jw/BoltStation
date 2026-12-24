"""Demo voor de contest-monitor: een nagespeelde PACC (CW en SSB) met drie werkplekken.

``renfield-plus --demo`` (eigen datamap, raakt het echte log niet): de app krijgt dezelfde pakketten
die Not1MM stuurt. Eerst NEWDB (contest en station), dan 18 uur log tot nu, en daarna blijven er
live QSO's binnenkomen zodat de kaart, de rates en de meldingen bewegen.
"""

from __future__ import annotations

import json
import math
import random
import threading
import time
import uuid
from datetime import UTC, datetime, timedelta

from renfield.lib.ham_utility import calculate_wpx_prefix

from . import geo

CONTEST = "PACC"
PLUGIN = "pacc"
STATION = {"Call": "PE5JW", "GridSquare": "JO22", "CQZone": "14", "Country": "Netherlands"}
# werkplek: (operator, [(uur, band in MHz, mode)], basisrate per uur)
STATIONS = {
    "shack-run": ("PE5JW", [(0, "14", "CW"), (4, "21", "CW"), (7, "14", "USB"), (10, "7", "CW"), (14, "3.5", "CW")], 110),
    "shack-mult": ("PA1AA", [(0, "21", "USB"), (3, "28", "USB"), (6, "7", "CW"), (9, "3.5", "LSB"), (13, "7", "LSB")], 50),
    "tent": ("PD0ZZZ", [(1, "7", "LSB"), (5, "14", "CW"), (9, "1.8", "CW")], 60),
}
# Operatorwissels (Ctrl+O / OPON in Not1MM): werkplek -> [(vanaf uur, operator)].
SHIFTS = {
    "shack-run": [(0, "PE5JW"), (6, "PD1RUN"), (11, "PE5JW"), (16, "PA2OPS")],
    "shack-mult": [(0, "PA1AA"), (11, "PD1RUN")],
}
HOURS_DONE = 18  # van de 24 uur
PROVINCES = ("DR", "FL", "FR", "GD", "GR", "LB", "NB", "NH", "OV", "UT", "ZH", "ZL")
PREFIXES = [
    "K1", "K3", "W4", "W6", "W9", "N2", "VE3", "VE7", "JA1", "JA3", "VK2", "VK6", "ZL2", "LU1", "PY2", "CE3",
    "CX2", "ZS6", "UA9", "UA0", "G4", "M0", "F5", "OH2", "EA5", "EA8", "I2", "SP3", "OK1", "OM3", "YO3",
    "4X4", "VU2", "BY1", "HL1", "9A2", "S5", "UR5", "LZ1", "EI5", "SM5", "LA9", "TF3", "CT1", "KH6", "KL7",
    "5B4", "A71", "HZ1", "9K2", "EX8", "UN7", "YB1", "DU1", "HS0", "9M2", "CN8", "SU1", "5H3", "ZD8", "D4C",
    "DL1", "DL5", "ON4", "PA3", "HB9", "OE1", "YU1", "SV1", "TA1", "ES5", "YL2", "LY2", "ER1", "4L1", "EK6",
]
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"


def _rate(base: float, hours: float) -> float:
    return base * (0.5 + 0.5 * abs(math.sin(hours / 3.5)))


def _band(plan, hours: float) -> tuple[str, str]:
    return [(b, m) for h, b, m in plan if h <= hours][-1]


def _call(rnd: random.Random) -> str:
    if rnd.random() < 0.08:  # andere Nederlanders: die sturen hun provincie
        return rnd.choice(("PA", "PD", "PE", "PH")) + str(rnd.randint(0, 9)) + "".join(rnd.choice(LETTERS) for _ in range(3))
    return rnd.choice(PREFIXES) + "".join(rnd.choice(LETTERS) for _ in range(rnd.randint(1, 3)))


def operator_at(station: str, hours: float) -> str:
    shifts = [op for h, op in SHIFTS.get(station, []) if h <= hours]
    return shifts[-1] if shifts else STATIONS[station][0]


def qso(rnd: random.Random, when: datetime, station: str, band_mode: tuple[str, str], hours: float = HOURS_DONE) -> dict:
    """Een POST zoals Not1MM die stuurt (de velden die Renfield gebruikt). PACC: 1 punt per QSO."""
    band, mode = band_mode
    operator = operator_at(station, hours)
    call = _call(rnd)
    info = geo.lookup(call) or {}
    dutch = info.get("country") == "Netherlands"
    report = "599" if mode == "CW" else "59"
    return {
        "cmd": "POST", "TS": when.strftime("%Y-%m-%d %H:%M:%S"), "Call": call,
        "Freq": float(band) * 1000 + (25 if mode == "CW" else 150), "QSXFreq": 0, "Mode": mode,
        "ContestName": CONTEST, "SNT": report, "RCV": report,
        "NR": rnd.choice(PROVINCES) if dutch else rnd.randint(1, 900), "SentNr": "GD",
        "WPXPrefix": calculate_wpx_prefix(call),
        "CountryPrefix": info.get("prefix", ""), "Continent": info.get("continent", ""),
        "ZN": str(info.get("cq", "")), "Points": 1, "Band": band, "Operator": operator,
        "NetBiosName": station, "IsRunQSO": int(station == "shack-run"), "ID": uuid.uuid4().hex,
    }


def history(now: datetime, seed: int = 7) -> list[dict]:
    """Het log van de eerste ``HOURS_DONE`` uur tot ``now``; de tent valt na 12,5 uur stil."""
    rnd = random.Random(seed)
    start = now - timedelta(hours=HOURS_DONE)
    rows = []
    for station, (_, plan, base) in STATIONS.items():
        t = start + timedelta(hours=plan[0][0])
        while True:
            hours = (t - start).total_seconds() / 3600
            if station == "tent" and hours > 12.5:
                break
            t += timedelta(seconds=rnd.expovariate(_rate(base, hours) / 3600))
            if t >= now:
                break
            hours = (t - start).total_seconds() / 3600
            rows.append(qso(rnd, t, station, _band(plan, hours), hours))
    rows.sort(key=lambda r: r["TS"])
    return rows


def newdb(now: datetime) -> dict:
    start = now - timedelta(hours=HOURS_DONE)
    return {
        "cmd": "NEWDB", "ContestName": PLUGIN, "NetBiosName": "shack-run", "Operator": "PE5JW",
        "Station": dict(STATION), "StartDate": start.strftime("%Y-%m-%d %H:%M:%S"),
        "OperatorCategory": "MULTI-TWO", "BandCategory": "ALL", "PowerCategory": "HIGH",
        "ModeCategory": "SSB+CW", "SentExchange": "GD", "ID": uuid.uuid4().hex,
    }


class Demo:
    """Stuurt de pakketten naar ``feed`` (de wachtrij van de ontvanger)."""

    def __init__(self, feed, stop: threading.Event, speed: float = 2.0, seed: int = 11):
        self.feed, self.stop, self.speed = feed, stop, speed
        self.rnd = random.Random(seed)

    def _send(self, packet: dict) -> None:
        self.feed(json.dumps(packet).encode())

    def prepare(self, database, now: datetime | None = None) -> int:
        """Leeg demolog, NEWDB en de geschiedenis (direct in de database: sneller dan 5.000 pakketten)."""
        now = now or datetime.now(UTC)
        with database._write() as conn:
            conn.execute("delete from DXLOG where ContestName = ?;", (CONTEST,))
        database._invalidate()
        rows = history(now)
        with database.batch():
            for row in rows:
                database.log_contact({k: v for k, v in row.items() if k != "cmd"})
        self._send(newdb(now))
        return len(rows)

    def run(self) -> None:
        """Live QSO's: elke werkplek volgens zijn rate (de tent blijft stil)."""
        due = {name: time.monotonic() for name in STATIONS if name != "tent"}
        while not self.stop.is_set():
            now_m = time.monotonic()
            for name, at in due.items():
                if now_m >= at:
                    self._send(qso(self.rnd, datetime.now(UTC), name, _band(STATIONS[name][1], HOURS_DONE)))
                    rate = _rate(STATIONS[name][2], HOURS_DONE)
                    due[name] = now_m + self.rnd.expovariate(rate / 3600) / self.speed
            self.stop.wait(0.25)

    def start(self, database) -> int:
        count = self.prepare(database)
        threading.Thread(target=self.run, name="renfield-plus-demo", daemon=True).start()
        return count
