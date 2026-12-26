"""Nagespeeld N1MM Logger+-netwerk: stuurt N1MM-UDP-pakketten, om ``--n1mm`` zonder contest te testen.

  renfield-plus --n1mm-test [host] [poort]      (standaard 127.0.0.1 12060)
  python -m renfield_plus.n1mm_sim [host] [poort]

Drie N1MM-pc's (RUN, MULT, TENT) in CQ WW CW, met operatorwissels, af en toe een gewijzigd of
gewist contact, radio-informatie, en elk contact ook nog eens doorgestuurd door een andere pc
(``IsOriginal`` False), zoals in een netwerk waarin elke pc de broadcast aan heeft.
"""

from __future__ import annotations

import random
import socket
import sys
import time
import uuid
from datetime import UTC, datetime
from xml.sax.saxutils import escape

from renfield_plus.monitor import demo, geo
from renfield_plus.n1mm import TEST_APP

CONTEST = "CQWWCW"
MYCALL = "PA6D"
APP = TEST_APP  # Renfield-plus wist deze contacten als de echte N1MM begint
# pc: (band in MHz, mode, operators in volgorde van wisselen, QSO's per uur)
STATIONS = {
    "RUN": ("14", "CW", ["PE5JW", "PD1RUN"], 140),
    "MULT": ("21", "CW", ["PA1AA"], 60),
    "TENT": ("7", "CW", ["PD0ZZZ", "PA2OPS"], 50),
}


def _xml(root: str, fields: dict) -> bytes:
    body = "".join(f"\t<{k}>{escape(str(v))}</{k}>\r\n" for k, v in fields.items())
    return f'<?xml version="1.0" encoding="utf-8"?>\r\n<{root}>\r\n{body}</{root}>'.encode()


def contactinfo(rnd: random.Random, station: str, operator: str, when: datetime, original: bool = True,
                root: str = "contactinfo", qso_id: str | None = None, call: str | None = None) -> tuple[bytes, dict]:
    band, mode, _, _ = STATIONS[station]
    call = call or demo._call(rnd)
    info = geo.lookup(call) or {}
    freq = int(float(band) * 100000 + rnd.randint(10, 60) * 100)  # 10 Hz-eenheden
    fields = {
        "app": APP, "contestname": CONTEST, "contestnr": 1, "timestamp": when.strftime("%Y-%m-%d %H:%M:%S"),
        "mycall": MYCALL, "band": band, "rxfreq": freq, "txfreq": freq, "operator": operator, "mode": mode,
        "call": call, "countryprefix": info.get("prefix", ""), "wpxprefix": demo.calculate_wpx_prefix(call),
        "stationprefix": MYCALL, "continent": info.get("continent", ""), "snt": "599", "sntnr": 14,
        "rcv": "599", "rcvnr": info.get("cq", ""), "gridsquare": "", "exchange1": "", "section": "",
        "comment": "", "qth": "", "name": "", "power": "", "misctext": "", "zone": info.get("cq", ""),
        "prec": "", "ck": 0, "ismultiplier1": 0, "ismultiplier2": 0, "ismultiplier3": 0, "points": 3,
        "radionr": 1, "run1run2": 1, "RoverLocation": "", "RadioInterfaced": 1, "NetworkedCompNr": 0,
        "IsOriginal": "True" if original else "False", "NetBiosName": station, "IsRunQSO": int(station == "RUN"),
        "StationName": station, "ID": qso_id or uuid.uuid4().hex, "IsClaimedQso": 1,
    }
    return _xml(root, fields), fields


def radioinfo(station: str, operator: str) -> bytes:
    band, mode, _, _ = STATIONS[station]
    return _xml("RadioInfo", {
        "app": APP, "StationName": station, "RadioNr": 1, "Freq": int(float(band) * 100000 + 2500),
        "TXFreq": int(float(band) * 100000 + 2500), "Mode": mode, "OpCall": operator,
        "IsRunning": "True" if station == "RUN" else "False", "FocusEntry": 0, "Antenna": 1,
        "IsTransmitting": "False", "ActiveRadioNr": 1, "IsStereo": "False", "IsSplit": "False",
    })


def run(host: str = "127.0.0.1", port: int = 12060, speed: float = 1.0, seed: int = 5,
        limit: int | None = None, out=print) -> int:
    """Stuur pakketten tot Ctrl+C (of ``limit`` contacten). Geeft het aantal contacten terug."""
    rnd = random.Random(seed)
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
    target = (host, port)
    shift = dict.fromkeys(STATIONS, 0)
    due = {name: time.monotonic() for name in STATIONS}
    radio_at = 0.0
    sent: list[tuple[str, dict]] = []
    count = 0
    out(f"N1MM-test: stuurt contacten van {', '.join(STATIONS)} ({CONTEST}) naar {host}:{port}. Stoppen: Ctrl+C")
    try:
        while limit is None or count < limit:
            now_m = time.monotonic()
            if now_m >= radio_at:
                for name, (_, _, ops, _) in STATIONS.items():
                    sock.sendto(radioinfo(name, ops[shift[name] % len(ops)]), target)
                radio_at = now_m + 5 / speed
            for name, (_, _, ops, rate) in STATIONS.items():
                if now_m < due[name]:
                    continue
                if rnd.random() < 0.02 and len(ops) > 1:  # operatorwissel (Ctrl+O)
                    shift[name] += 1
                    out(f"  {name}: operator wordt {ops[shift[name] % len(ops)]}")
                operator = ops[shift[name] % len(ops)]
                payload, fields = contactinfo(rnd, name, operator, datetime.now(UTC))
                sock.sendto(payload, target)
                # dezelfde QSO, doorgestuurd door een andere pc in het netwerk
                other = rnd.choice([s for s in STATIONS if s != name])
                sock.sendto(payload.replace(b"<IsOriginal>True<", b"<IsOriginal>False<")
                            .replace(f"<StationName>{name}<".encode(), f"<StationName>{other}<".encode()), target)
                sent.append((name, fields))
                count += 1
                out(f"  {fields['timestamp'][11:]} {name:<5} {operator:<7} {fields['call']}")
                roll = rnd.random()
                if roll < 0.03 and sent:  # gecorrigeerde call
                    st, old = rnd.choice(sent[-20:])
                    fixed, _ = contactinfo(rnd, st, old["operator"], datetime.now(UTC), root="contactreplace",
                                           qso_id=old["ID"], call=old["call"] + "X")
                    sock.sendto(fixed, target)
                    out(f"  {st}: {old['call']} gewijzigd in {old['call']}X")
                elif roll < 0.05 and sent:  # gewist contact
                    st, old = sent.pop(rnd.randrange(max(0, len(sent) - 20), len(sent)))
                    sock.sendto(_xml("contactdelete", {"app": APP, "timestamp": old["timestamp"],
                                                       "call": old["call"], "contestnr": 1, "StationName": st,
                                                       "ID": old["ID"]}), target)
                    out(f"  {st}: {old['call']} gewist")
                due[name] = now_m + rnd.expovariate(rate / 3600) / speed
            time.sleep(0.05)
    except KeyboardInterrupt:
        pass
    finally:
        sock.close()
    return count


def main(argv: list[str] | None = None) -> None:
    args = list(sys.argv[1:] if argv is None else argv)
    host = args.pop(0) if args and not args[0].isdigit() else "127.0.0.1"
    port = int(args.pop(0)) if args and args[0].isdigit() else 12060
    run(host, port, speed=20.0)


if __name__ == "__main__":
    main()
