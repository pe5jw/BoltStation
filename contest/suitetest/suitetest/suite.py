"""Start en configureert alle apps, speelt het draaiboek na en controleert de uitkomst."""

from __future__ import annotations

import contextlib
import json
import os
import random
import socket
import sqlite3
import subprocess
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from pathlib import Path

from aiohttp import ClientSession

from . import audio
from . import plan as plans
from .checks import Checks
from .link import AppError, Server
from .plan import (
    FULL,
    KHZ,
    METERS,
    NONE,
    PART,
    PART_KEYS,
    STATION,
    Plan,
    Qso,
    on_air,
)
from .radio import ClusterFeed, Loop, Radio

HERE = Path(__file__).resolve().parent
CONTEST = HERE.parents[1]
GROUP = "239.1.1.77"  # niet 239.1.1.1 van de echte apps
MODE_NAMES = {"CW": {"CW", "CWL", "CWU", "CW-L", "CW-U"}, "SSB": {"USB", "LSB"}}


def free_port(kind=socket.SOCK_STREAM) -> int:
    """Een vrije poort, onder het bereik waaruit het systeem zelf poorten voor verbindingen pakt.

    Anders kan een andere app hem net bezet hebben als het programma dat hem krijgt opstart.
    """
    while True:
        port = random.randrange(20000, 32000)  # noqa: S311
        with contextlib.suppress(OSError), socket.socket(socket.AF_INET, kind) as sock:
            sock.bind(("127.0.0.1", port))
            if port not in given_ports:
                given_ports.add(port)
                return port


given_ports: set[int] = set()


def get_json(url: str, timeout: float = 5.0):
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with opener.open(url, timeout=timeout) as answer:
        body = answer.read()
    return json.loads(body) if "json" in answer.headers.get("Content-Type", "") else body


def until(condition, timeout: float, pause: float = 0.1):
    """Wacht tot ``condition()`` iets oplevert; geeft de laatste uitkomst."""
    end = time.monotonic() + timeout
    while True:
        with contextlib.suppress(OSError, ValueError):
            if result := condition():
                return result
        if time.monotonic() > end:
            return None
        time.sleep(pause)


class Place:
    """Een werkplek: BoltStation (nagebootst), zijn mappen en Not1MM."""

    def __init__(self, number: int, root: Path, recordings: audio.Recordings, team: dict):
        self.number, self.band = number, plans.BANDS[number]
        self.name = f"STN{number + 1}-{METERS[self.band]}M"
        self.bolt = root / self.name / "BoltStation"
        self.home = root / self.name / "not1mm"
        self.dvk = self.bolt / "data" / "dvk"
        self.app = Server(f"Not1MM {self.name}")
        self.radio = Radio(self.name, free_port(), free_port(), KHZ[self.band]["CW"] * 1000)
        self.recordings, self.team = recordings, team
        self.log: list[Qso] = []
        self.rows: list[dict] = []  # wat Not1MM bij elk QSO opsloeg
        self.operators: list[str] = []  # wie elk QSO maakte
        self.started: list[float] = []
        self.engine_port = 0

    def configure(self, group_port: int, vpn_port: int = 0) -> None:
        """Mappen, spraakbestanden, macro's en instellingen zoals op een echte pc."""
        self.recordings.write(self.dvk, audio.SHARED, (*audio.FKEYS, *audio.LETTERS, "space"))
        for call, has in self.team.items():
            names = {FULL: (*audio.FKEYS, *audio.LETTERS), PART: PART_KEYS}.get(has, ())
            self.recordings.write(self.dvk / call.replace("/", "-"), call, names)
        (self.bolt / "data" / "engine-port").write_text(str(self.radio.http_port))
        (self.home / "pacc").mkdir(parents=True)
        (self.home / "pacc" / "ssbmacros.txt").write_text(plans.SSB_MACROS, encoding="utf-8")
        settings = {
            "useserver": True, "im_the_master": self.number == 0,
            "multicast_group": GROUP, "multicast_port": group_port,
        }
        if vpn_port:  # zoals een station op afstand: het adres van de server, dus TCP
            settings |= {"multicast_group": "127.0.0.1", "multicast_port": vpn_port}
        (self.home / "not1mm.json").write_text(json.dumps(settings), encoding="utf-8")

    def voice_owner(self, operator: str) -> str | None:
        """Wiens eigen opnames gelden; None als het de gezamenlijke zijn."""
        return operator if self.team[operator] in (FULL, PART) else None


class Suite:
    """De hele test."""

    def __init__(self, plan: Plan, folder: Path, windows: bool = False, engine: Path | None = None):
        self.plan, self.folder, self.windows, self.engine = plan, folder, windows, engine
        self.me = plan.me
        self.checks = Checks()
        self.recordings = audio.Recordings()
        self.places = [Place(n, folder, self.recordings, plan.operators)
                       for n in range(plan.stations)]
        self.renfield = Server("Renfield-plus")
        self.monitor_port, self.group_port = free_port(), free_port(socket.SOCK_DGRAM)
        self.vpn_port = free_port()
        # De laatste twee werkplekken bellen in met TCP; de rest zit op de multicast.
        self.remote = self.places[1:][-2:]
        self.cluster_ports = {"web": free_port(), "telnet": free_port()}
        self.feed = ClusterFeed(free_port())
        self.loop = Loop()
        self.processes: dict[str, subprocess.Popen] = {}
        self.waits: list[float] = []  # s tot het volgnummer er was
        self.waits_lost: list[float] = []  # idem, als de eerste aanvraag verloren ging

    # ---- starten ----

    def start(self, name: str, command: list, cwd: Path | None = None, **environment) -> None:
        output = open(self.folder / f"{name}-app.txt", "ab")  # noqa: SIM115 - van het proces
        self.processes[name] = subprocess.Popen(  # noqa: S603
            [str(part) for part in command], cwd=cwd or self.folder, stdout=output, stderr=output,
            stdin=subprocess.DEVNULL,
            env={**os.environ, "PYTHONUNBUFFERED": "1", "PYTHONUTF8": "1",
                 **{key: str(value) for key, value in environment.items()}},
        )
        output.close()

    def run(self) -> Checks:
        """Alles; ook na een fout worden de apps gestopt."""
        begin = time.monotonic()
        try:
            self.start_all()
            print(f"Alle apps draaien na {time.monotonic() - begin:.0f} s; de contest begint.")
            self.play()
            self.finish()
            self.correct_call()
            self.outage()
        except AppError as err:
            self.checks.add("Verloop", "Alle apps blijven werken", False, str(err))
        finally:
            self.stop_all()
        self.checks.fact("Duur", f"{time.monotonic() - begin:.0f} s")
        return self.checks

    def start_all(self) -> None:
        checks, group = self.checks, "Starten en instellen"
        (self.folder / "renfield").mkdir()
        self.start_renfield()
        for place in self.places:
            place.configure(self.group_port, self.vpn_port if place in self.remote else 0)
            self.loop.run(place.radio.start())
        self.loop.run(self.feed.start())
        self.start_cluster()
        if self.engine:
            self.start_engine()
        self.renfield.accept(60)

        def start_place(place: Place) -> dict:
            self.start_not1mm(place)
            place.app.ask(
                "setup",
                station={"Call": self.me.call, "Operator": self.me.call, "Name": "Suite Test",
                         "GridSquare": self.me.grid, "Address1": "Teststraat 1",
                         "City": "Testdorp", "Zip": "1234 AB"},
                contest={"contest": "pacc", "operator_class": "MULTI-OP",
                         "transmitter": "UNLIMITED", "band": "ALL", "mode": "MIXED",
                         "power": "HIGH", "assisted": "ASSISTED", "exchange": self.plan.exchange,
                         "operators": " ".join(self.plan.operators)},
            )
            first = place.app.ask("ready", timeout=120)
            state = place.app.ask("menu_setup")
            state["messages"] = first["messages"] + state["messages"]
            return state

        with ThreadPoolExecutor(len(self.places)) as pool:
            states = list(pool.map(start_place, self.places))
        for place, state in zip(self.places, states, strict=True):
            where = place.name
            checks.same(group, "Not1MM: PACC geladen", state["contest"], "PACC", where)
            checks.same(group, "Not1MM: verbonden met BoltStation via TCI", state["radio"], "tci",
                        where)
            checks.same(group, "Not1MM: verbonden met BoltCluster", state["cluster"], True, where)
            checks.add(group, "Not1MM: vindt de spraakbestanden van BoltStation",
                       str(place.dvk) in state["voice"], f"{where}: {state['voice']}")
            odd = [m for m in state["messages"] if "is set up for BoltStation" not in m]
            checks.add(group, "Not1MM: geen onverwachte meldingen", not odd, f"{where}: {odd}")
        found = until(lambda: self.score()["contest"]["cabrillo"] == "PACC", 15)
        checks.add(group, "Renfield: neemt PACC over van de hoofdwerkplek", found, "niet geladen")
        checks.same(group, "Renfield: kent het station", self.score()["station"]["call"],
                    self.me.call)
        checks.same(group, "Renfield: de VPN-stations zijn ingebeld",
                    self.renfield.ask("stations"), sorted(place.name for place in self.remote))
        self.check_cluster(group)
        if self.engine:
            self.check_engine_tci(group)

    def start_renfield(self) -> None:
        home = self.folder / "renfield"
        self.start(
            "renfield", [sys.executable, HERE / "server.py", self.renfield.port, GROUP,
                         self.group_port],
            RENFIELD_HOME=home, HOME=home, USERPROFILE=home,
            RENFIELD_MONITOR=f"127.0.0.1:{self.monitor_port}", RENFIELD_VPN=self.vpn_port,
        )

    def start_not1mm(self, place: Place) -> None:
        environment = {} if self.windows else {"QT_QPA_PLATFORM": "offscreen"}
        self.start(
            place.name, [sys.executable, HERE / "station.py", place.app.port, place.name],
            NOT1MM_HOME=place.home, BOLTSTATION_HOME=place.bolt, HOME=self.folder,
            BOLTCLUSTER_HOME=self.folder / "boltcluster", **environment,
        )
        place.app.accept(90)

    def close(self, name: str, app: Server) -> None:
        """Sluit één app tijdens de contest, zoals een operator dat doet."""
        app.ask("stop")
        code = until(lambda: str(self.processes[name].poll() or 0)
                     if self.processes[name].poll() is not None else None, 15)
        self.checks.same("Verloop", "Apps sluiten netjes af", code, "0", name)

    def start_cluster(self) -> None:
        home = self.folder / "boltcluster"
        home.mkdir()
        settings = {
            "mycall": self.me.call, "locator": self.me.grid,
            "http": {"port": self.cluster_ports["web"]},
            "tci": {"enabled": True, "url": f"ws://127.0.0.1:{self.places[0].radio.tci_port}"},
            "telnet": {"enabled": True, "port": self.cluster_ports["telnet"], "lan": False},
            "sources": [{"name": "Test", "type": "cluster", "enabled": True, "host": "127.0.0.1",
                         "port": self.feed.port, "login": self.me.call, "commands": []}],
        }
        (home / "boltcluster.json").write_text(json.dumps(settings), encoding="utf-8")
        self.start("boltcluster", [sys.executable, "-m", "boltcluster", "--no-browser"],
                   cwd=CONTEST / "boltcluster", BOLTCLUSTER_HOME=home)
        # Not1MM zoekt BoltCluster maar één keer, bij het starten.
        until(lambda: self.feed.connected and socket.create_connection(
            ("127.0.0.1", self.cluster_ports["telnet"]), 1).close() is None, 20)

    def check_cluster(self, group: str) -> None:
        """Een spot gaat van het cluster via BoltCluster naar de radio en alle bandmaps."""
        call = "JA1ZZZ"
        self.loop.run(self.feed.spot(call, 14025.0, "CQ PACC CW"))
        radio = self.places[0].radio
        self.checks.add(group, "BoltCluster: spot komt op de radio",
                        until(lambda: any(call in spot for spot in radio.spots), 8), "niet gezien")
        for place in self.places:
            self.checks.add(
                group, "BoltCluster: spot komt in Not1MM",
                until(lambda p=place: call in p.app.ask("spots"), 8), f"{place.name}: niet gezien",
            )

    def start_engine(self) -> None:
        """De echte engine van BoltStation op de spraakmap van de eerste werkplek."""
        place = self.places[0]
        place.engine_port, self.engine_tci = free_port(), free_port()
        self.start(
            "engine", [self.engine, "--port", place.engine_port, "--bind", "loopback"],
            BOLTSTATION_DATA_DIR=place.bolt / "data", Tci__Enabled="true",
            Tci__Port=self.engine_tci, Tci__BindAddress="127.0.0.1",
        )

    def check_engine_tci(self, group: str) -> None:
        """Gedraagt de nagebootste radio zich bij de modes als de echte engine?"""
        place = self.places[0]
        up = until(lambda: get_json(f"http://127.0.0.1:{place.engine_port}/api/tci/status"), 60)
        if not self.checks.add(group, "BoltStation-engine: draait", up, "geen antwoord"):
            place.engine_port = 0
            return
        modes = ("USB", "CWU", "LSB", "cw", "CWL", "rtty", "DIGL")
        answers = [self.loop.run(ask_modes(port, modes))
                   for port in (self.engine_tci, place.radio.tci_port)]
        self.checks.same(group, "Nagebootste radio: modes als de echte engine", answers[1],
                         answers[0])

    # ---- de contest ----

    def play(self) -> None:
        for turn, row in enumerate(self.plan.shifts):
            with ThreadPoolExecutor(len(self.places)) as pool:
                jobs = [pool.submit(self.work, place, shift, turn)
                        for place, shift in zip(self.places, row, strict=True)]
                for job in jobs:
                    job.result()
            self.compare(f"na dienst {turn + 1}")

    def work(self, place: Place, shift: plans.Shift, turn: int) -> None:
        """Eén dienst op één werkplek."""
        for index, half in enumerate(shift.halves):
            if index == 0:
                # De wissel gebeurt in de mode waarin de vorige dienst eindigde.
                self.switch(place, shift, turn)
            self.tune(place, shift, half.mode)
            self.try_keys(place, shift.operator, half.mode)
            for qso in half.qsos:
                self.work_one(place, shift.operator, qso)

    def switch(self, place: Place, shift: plans.Shift, turn: int) -> None:
        checks, group, call = self.checks, "Operatorwissel", shift.operator
        state = place.app.ask("operator", call=call, command=turn % 2 == 1)
        where = f"{place.name}, {call}"
        checks.same(group, "Not1MM: operator overgenomen", state["operator"], call, where)
        # Not1MM noemt de operator alleen als die anders is dan de roepnaam van het station
        own = self.plan.operators[call] == STATION
        shown = f" {call} " in state["title"] and ("Op: " in state["title"]) != own
        checks.add(group, "Not1MM: operator in de titelbalk", shown,
                   f"{where}: {state['title']}")
        folder = call.replace("/", "-")
        marker = place.dvk / "operator.txt"
        active = marker.read_text(encoding="utf-8").strip() if marker.exists() else None
        expected = None if self.plan.operators[call] == STATION else folder
        checks.same(group, "BoltStation: spraakgeheugen op deze operator", active, expected, where)
        first = Path(state["voice"][0]) if state["voice"] else None
        checks.same(group, "Not1MM: zoekt eerst bij deze operator", first,
                    place.dvk / folder if expected else place.dvk, where)
        warned = any("no own recordings" in message for message in state["messages"])
        checks.same(group, "Melding alleen zonder eigen opnames", warned,
                    self.plan.operators[call] == NONE, where)
        if place.engine_port:
            base = f"http://127.0.0.1:{place.engine_port}/api/boltstation"
            checks.same(group, "Echte engine: volgt de operator",
                        get_json(f"{base}/dvk-operator")["current"], expected, where)
            for key in audio.FKEYS:
                sound = get_json(f"{base}/dvk/{key[1]}")
                [(owner, _)] = self.recordings.expected(place.voice_owner(call), f"[{key}]")
                checks.add(group, "Echte engine: F1 t/m F8 van deze operator",
                           sound.endswith(audio.signal(owner, key).tobytes()),
                           f"{where}: {key} is niet die van {owner}")

    def tune(self, place: Place, shift: plans.Shift, mode: str) -> None:
        khz = KHZ[shift.band][mode]
        state = place.app.ask("tune", khz=khz, mode=mode)
        group, where = "Band en mode", f"{place.name}, {mode} op {khz} kHz"
        radio = place.radio
        self.checks.same(group, "Radio: frequentie", radio.freq, khz * 1000, where)
        self.checks.add(group, "Radio: mode", radio.mode in MODE_NAMES[mode],
                        f"{where}: radio staat in {radio.mode}")
        self.checks.same(group, "Not1MM: mode volgt de radio", state["mode"], mode, where)
        self.checks.same(group, "Not1MM: rapport past bij de mode", state["report"],
                         "599" if mode == "CW" else "59", where)

    def try_keys(self, place: Place, operator: str, mode: str) -> None:
        """Alle macro's van deze operator in deze mode, in S&P en in Run."""
        for run in (False, True):
            place.app.ask("run", run=run)
            for key, text in plans.ON_AIR[mode, run].items():
                if text == "{he}" or (self.plan.serial and "{exch}" in text):
                    continue  # zonder roepnaam niets te seinen en geen nummer; komt bij de QSO's
                self.press(place, operator, mode, run, key, "Macro's per operator",
                           exch=self.plan.exchange)

    def press(self, place, operator, mode, run, key, group, he="", exch="") -> None:
        """Druk op een functietoets en controleer wat de radio uitzendt."""
        before = len(place.radio.sent)
        place.app.ask("key", key=key)
        self.check_sent(before, place, operator, mode, run, key, group, he, exch)

    def check_sent(self, before, place, operator, mode, run, key, group, he="", exch="") -> None:
        """Controleer wat de radio uitzond na ``before`` eerdere uitzendingen."""
        radio = place.radio
        text = on_air(self.me.call, mode, run, key, he, exch)
        name = f"{mode}: juiste {'tekst' if mode == 'CW' else 'spraakbestanden'}"
        where = f"{place.name}, {operator}, {'Run' if run else 'S&P'} {key}"
        if not radio.wait_sent(before + 1):
            self.checks.add(group, name, False, f"{where}: er wordt niets uitgezonden")
            return
        sent = radio.sent[before]
        if mode == "CW":
            found = sent.text if sent.kind == "cw" else self.describe(sent)
            self.checks.same(group, name, found, text, where)
            return
        expected = self.recordings.expected(place.voice_owner(operator), text)
        found = self.recordings.heard(sent.audio) if sent.kind == "spraak" else [("CW", sent.text)]
        self.checks.add(group, name, found == expected,
                        f"{where}: {audio.describe(found)}, moet zijn {audio.describe(expected)}")

    def describe(self, sent) -> str:
        return "spraak: " + audio.describe(self.recordings.heard(sent.audio))

    def work_one(self, place: Place, operator: str, qso: Qso) -> None:
        checks, group, app = self.checks, "QSO's", place.app
        elsewhere = qso.note == "dubbel, andere werkplek"
        where = f"{place.name} {qso.he.call} {METERS[qso.band]} m {qso.mode}"
        # Af en toe een operator die F2 al indrukt voor het volgnummer er is, en af en toe een
        # aanvraag die onderweg verloren gaat. Ook dan moet het goede nummer de lucht in.
        number = len(place.log)
        hasty = self.plan.serial and number % 4 == 1
        before = len(place.radio.sent)
        answer = app.ask("call", call=qso.he.call, dupe=bool(qso.note), serial=self.plan.serial,
                         key="F2" if hasty else "",
                         lose=self.plan.serial and number % 8 in (1, 6))
        shown = answer["shown"]
        exch = self.plan.exchange
        if self.plan.serial:
            exch = str(answer["serial"]).zfill(3)
            checks.add(group, "Not1MM: krijgt een volgnummer van Renfield", exch.isdigit(),
                       f"{where}: {exch}")
            (self.waits_lost if answer["lost"] else self.waits).append(answer["waited"])
        if qso.note:
            kind = "andere werkplek (via Renfield)" if elsewhere else "deze werkplek"
            checks.add(group, f"Dupe-melding, eerder gewerkt op {kind}", shown == "Dupe",
                       f"{where}: melding is {shown!r}")
        if hasty:
            self.check_sent(before, place, operator, qso.mode, True, "F2",
                            "Macro's tijdens QSO's, voor het volgnummer er is", qso.he.call, exch)
        for key in ("F3",) if hasty else ("F2", "F3"):
            self.press(place, operator, qso.mode, True, key, "Macro's tijdens QSO's", qso.he.call,
                       exch)
        answer = app.ask("log", received=qso.received)
        self.press(place, operator, qso.mode, True, "F4", "Macro's tijdens QSO's")
        row = answer["row"]
        place.log.append(qso)
        place.rows.append(row)
        place.operators.append(operator)
        names = ("Call", "Mode", "NR", "SentNr", "Operator", "NetBiosName")
        found = {name: row[name] for name in names}
        found["Band"] = float(row["Band"])
        expected = {
            "Call": qso.he.call, "Mode": qso.mode, "NR": qso.received, "SentNr": exch,
            "Operator": operator, "NetBiosName": place.name, "Band": float(qso.band),
        }
        found["NR"], found["SentNr"] = str(found["NR"]), str(found["SentNr"])
        checks.same(group, "Not1MM: goed opgeslagen", found, expected, where)
        own = self.plan.rules.judge(place.log, self.me)
        checks.same("Score", "Not1MM: score van de eigen werkplek na elk QSO",
                    (answer["qsos"], answer["mults"], answer["score"]),
                    (len(place.log), own.mults, own.score), where)

    # ---- controleren ----

    # ---- wat er mis kan gaan ----

    def one_more(self, place: Place, call: str, dxcc: str = "PA") -> Qso:
        """Nog een QSO op de band en in de mode waar deze werkplek staat.

        Een buitenlands station werkt Nederlanders: die geven hun provincie.
        """
        last = place.log[-1]
        he, received = replace(last.he, call=call, dxcc=dxcc), "1"
        if self.plan.serial:
            dutch = next(q for p in self.places for q in p.log if q.he.dxcc == "PA")
            he, received = replace(dutch.he, call=call), dutch.received
        return replace(last, he=he, received=received, note="")

    def keep(self, place: Place, qso: Qso, row: dict) -> None:
        place.log.append(qso)
        place.rows.append(row)
        place.operators.append(place.operators[-1])

    def in_renfield(self) -> dict[str, tuple]:
        """Roepnaam, land, punten en gegeven nummer per QSO-kenmerk."""
        with contextlib.closing(sqlite3.connect(self.database())) as database:
            rows = database.execute(
                "select ID, Call, CountryPrefix, Points, SentNr from DXLOG").fetchall()
        return {row[0]: row[1:] for row in rows}

    def correct_call(self) -> None:
        """Een verkeerd gehoorde roepnaam: het land en de multiplier moeten mee veranderen."""
        checks, group, place = self.checks, "Roepnaam wijzigen in het log", self.places[0]
        right, dxcc = ("PA3SUI", "PA") if self.plan.serial else ("3B8SUI", "3B8")
        qso = self.one_more(place, right, dxcc)
        place.app.ask("call", call="G4SUI", serial=self.plan.serial)
        row = place.app.ask("log", received=qso.received)["row"]
        self.keep(place, qso, row)
        now = place.app.ask("correct", unique_id=row["ID"], call=right)
        found = (now["Call"], now["CountryPrefix"], int(now["Points"]))
        checks.same(group, "Not1MM: land en punten van de nieuwe roepnaam", found, (right, dxcc, 1))
        until(lambda: self.in_renfield()[row["ID"]][:3] == found, 10)
        checks.same(group, "Renfield: neemt de wijziging over", self.in_renfield()[row["ID"]][:3],
                    found)
        own, state = self.plan.rules.judge(place.log, self.me), place.app.ask("state")
        checks.same(group, "Not1MM: score telt de nieuwe multiplier",
                    (state["mults"], state["score"]), (own.mults, own.score))
        self.compare("na het wijzigen van de roepnaam")

    def outage(self) -> None:
        """Renfield valt weg, er wordt gelogd en Not1MM wordt herstart. Niets mag wegraken."""
        checks, group = self.checks, "Renfield valt weg"
        self.close("renfield", self.renfield)
        places = [self.places[i] for i in sorted({0, 1 % len(self.places), len(self.places) - 1})]
        for number, place in enumerate(places, 1):
            self.log_alone(group, place, number)
        # De eerste zit op de multicast, de laatste belt in met TCP; wat ertussen zit blijft open.
        again = [place for place in places if place in (self.places[0], self.places[-1])]
        for place in again:
            self.close(place.name, place.app)
            place.app = Server(f"Not1MM {place.name}")

        def restart(place: Place) -> None:
            self.start_not1mm(place)
            place.app.ask("ready", timeout=120)

        with ThreadPoolExecutor(len(again)) as pool:
            list(pool.map(restart, again))
        self.renfield = Server("Renfield-plus")
        self.start_renfield()
        self.renfield.accept(60)
        begin = time.monotonic()
        due = {place.rows[-1]["ID"]: place for place in places}
        until(lambda: due.keys() <= self.in_renfield().keys(), 60)
        checks.fact("Gemiste QSO's nagestuurd",
                    f"{time.monotonic() - begin:.0f} s nadat Renfield weer draaide")
        found = self.in_renfield()
        for unique_id, place in due.items():
            how = "na herstart van Not1MM" if place in again else "Not1MM bleef open"
            checks.add(group, "Renfield: krijgt de gemiste QSO's vanzelf", unique_id in found,
                       f"{place.name}, {how}: niet aangekomen")
            if self.plan.serial and unique_id in found:
                checks.same(group, "Renfield: krijgt het zelf ingevulde nummer",
                            str(found[unique_id][3]), str(place.rows[-1]["SentNr"]), place.name)
        checks.same(group, "Renfield: aantal QSO's, niets dubbel", len(found),
                    len(self.everything()))
        for place in places:
            checks.same(group, "Not1MM: alles bevestigd", place.app.ask("waiting"), 0, place.name)
        self.compare("na de storing")

    def log_alone(self, group: str, place: Place, number: int) -> None:
        """Eén QSO zonder Renfield; het volgnummer vult de operator dan zelf in."""
        checks = self.checks
        call, dxcc = (f"PA{number}OFF", "PA") if self.plan.serial else (f"DL{number}OFF", "DL")
        qso = self.one_more(place, call, dxcc)
        place.app.ask("call", call=call)
        if self.plan.serial:
            answer = place.app.ask("refused", received=qso.received)
            checks.same(group, "Not1MM: logt niet zonder volgnummer", answer["logged"], False,
                        place.name)
            checks.add(group, "Not1MM: vraagt om zelf een nummer in te vullen",
                       "type your own number" in answer["message"] and answer["focus"],
                       f"{place.name}: {answer}")
            own = str(1001 + 1000 * number)
            place.app.ask("number", number=own)
            place.app.ask("run", run=True)
            self.press(place, place.operators[-1], qso.mode, True, "F3", group, call, own)
        row = place.app.ask("log", received=qso.received)["row"]
        if self.plan.serial:
            checks.same(group, "Not1MM: het eigen nummer staat in het log", str(row["SentNr"]), own,
                        place.name)
        self.keep(place, qso, row)

    def score(self) -> dict:
        return get_json(f"http://127.0.0.1:{self.monitor_port}/api/state")

    def everything(self) -> list[tuple[Qso, dict, str]]:
        """Alle QSO's van alle werkplekken op volgorde van tijd."""
        found = [item for p in self.places for item in zip(p.log, p.rows, p.operators, strict=True)]
        return sorted(found, key=lambda item: item[1]["TS"])

    def compare(self, moment: str) -> None:
        """De totaalscore van Renfield tegen het reglement."""
        log = [qso for qso, _row, _operator in self.everything()]
        due = self.plan.rules.judge(log, self.me)
        expected = {"qsos": len(log), "points": due.points, "mults": due.mults, "score": due.score}
        until(lambda: self.score()["score"] == expected, 8, 0.2)
        found = self.score()["score"]
        print(f"  {moment}: {found['qsos']} QSO's, {found['points']} punten, "
              f"{found['mults']} multipliers, score {found['score']} (reglement {due.score})")
        self.checks.same("Score", "Renfield: totaalscore na elke dienst", found, expected, moment)

    def finish(self) -> None:
        checks, group = self.checks, "Logboek"
        for place in self.places:
            checks.same(group, "Not1MM: alle QSO's door Renfield bevestigd",
                        place.app.ask("waiting"), 0, place.name)
        everything = self.everything()
        with contextlib.closing(sqlite3.connect(self.database())) as database:
            rows = database.execute(
                "select ID, Call, Mode, Band, NR, Operator, NetBiosName from DXLOG").fetchall()
        found = {row[0]: (row[1], row[2], float(row[3]), plain(row[4]), *row[5:]) for row in rows}
        expected = {
            row["ID"]: (qso.he.call, qso.mode, float(qso.band), plain(qso.received), operator,
                        self.places[qso.station].name)
            for qso, row, operator in everything
        }
        checks.same(group, "Renfield: aantal QSO's", len(rows), len(expected))
        for key, value in expected.items():
            checks.same(group, "Renfield: elk QSO klopt, met operator en werkplek", found.get(key),
                        value)
        if self.plan.serial:
            sent = [str(row["SentNr"]) for _qso, row, _operator in everything]
            twice = sorted({number for number in sent if sent.count(number) > 1})
            checks.add(group, "Volgnummers: geen nummer twee keer gegeven, over alle werkplekken",
                       not twice, f"dubbel: {twice}")
        self.check_files(group, everything)
        due = self.plan.rules.judge([qso for qso, _r, _o in everything], self.me)
        dupes = sum(verdict.dupe for verdict in due.verdicts)
        checks.fact("Eigen station", f"{self.me.call}, geeft "
                    + ("een volgnummer" if self.plan.serial else self.plan.exchange))
        checks.fact("Werkplekken", f"{len(self.places)}, multi-multi, één per band")
        checks.fact("Operators", f"{len(set(o for _q, _r, o in everything))} van "
                    f"{len(self.plan.operators)}, "
                    f"{sum(len(row) for row in self.plan.shifts)} wissels")
        cw = sum(qso.mode == "CW" for qso, _r, _o in everything)
        checks.fact("QSO's", f"{len(everything)} ({cw} CW, {len(everything) - cw} SSB, "
                    f"{dupes} dubbel)")
        checks.fact("Score volgens het reglement",
                    f"{due.points} punten x {due.mults} multipliers = {due.score}")
        checks.fact("Score in Renfield", self.score()["score"]["score"])
        for name, waits in (("Wachten op het volgnummer", self.waits),
                            ("Idem, na een verloren aanvraag", self.waits_lost)):
            if waits:
                checks.fact(name, f"{sorted(waits)[len(waits) // 2]:.2f} s (mediaan), "
                                  f"langst {max(waits):.2f} s, {len(waits)} keer")
        checks.note("De score in het venster van een Not1MM-werkplek gaat alleen over de eigen "
                    "QSO's. Het totaal van alle werkplekken staat in Renfield en de monitor.")
        checks.note("CW-macro's horen in Not1MM bij de contest, niet bij de operator: na een "
                    "wissel blijven ze gelijk. Alleen de spraakopnames wisselen mee.")
        self.pictures()

    def database(self) -> Path:
        return self.folder / "renfield" / "server_database.db"

    def check_files(self, group: str, everything) -> None:
        """De bestanden om in te sturen: ADIF per werkplek, Cabrillo van alles samen."""
        for place in self.places:
            files = place.app.ask("export", folder=str(self.folder))
            text = next(Path(f).read_text(encoding="utf-8") for f in files if f.endswith(".adi"))
            found = [part.split("<")[0].strip() for part in text.split("<OPERATOR:")[1:]]
            found = [part.split(">", 1)[1].strip() for part in found]
            self.checks.same(group, "ADIF van Not1MM: operator bij elk QSO", sorted(found),
                             sorted(place.operators), place.name)
        self.check_adif(group, everything)
        self.renfield.ask("cabrillo")
        path = until(lambda: next((self.folder / "renfield").glob("*PACC*.log"), None), 5)
        if not self.checks.add(group, "Cabrillo van Renfield: gemaakt", path, "geen bestand"):
            return
        lines = path.read_text(encoding="utf-8").splitlines()
        due = self.plan.rules.judge([qso for qso, _r, _o in everything], self.me)
        self.checks.same(group, "Cabrillo van Renfield: aantal QSO's",
                         sum(line.startswith("QSO:") for line in lines), len(everything))
        self.check_standard(group, lines, everything)
        claimed = [line.split(":")[1].strip() for line in lines if line.startswith("CLAIMED-SCORE")]
        self.checks.same(group, "Cabrillo van Renfield: score", claimed, [str(due.score)])

    def check_adif(self, group: str, everything) -> None:
        """De ADIF van Renfield: het log van alle werkplekken, met operator, computer en zender."""
        checks, name = self.checks, "ADIF van Renfield"
        self.renfield.ask("adif")
        path = until(lambda: next((self.folder / "renfield").glob("*PACC*.adi"), None), 5)
        if not checks.add(group, f"{name}: gemaakt", path, "geen bestand"):
            return
        found = read_adif(path.read_text(encoding="ascii"))
        checks.same(group, f"{name}: aantal QSO's", len(found), len(everything))
        expected = []
        for qso, row, operator in everything:
            rst = "599" if qso.mode == "CW" else "59"
            expected.append({
                "QSO_DATE": row["TS"][:10].replace("-", ""),
                "TIME_ON": row["TS"][11:].replace(":", ""),
                "CALL": qso.he.call, "STATION_CALLSIGN": self.me.call, "OPERATOR": operator,
                "FREQ": f"{KHZ[qso.band][qso.mode] / 1000:g}",
                "MODE": "CW" if qso.mode == "CW" else "SSB", "RST_SENT": rst, "RST_RCVD": rst,
                "STX_STRING": plain(row["SentNr"]), "SRX_STRING": plain(qso.received),
                "CONTEST_ID": "PACC", "APP_RENFIELD_COMPUTER": self.places[qso.station].name,
                "APP_RENFIELD_TRANSMITTER": str(qso.station),
            })
        # QSO's in dezelfde seconde hebben geen vaste volgorde.
        def order(record):
            return [record.get(tag, "") for tag in ("QSO_DATE", "TIME_ON", "CALL", "FREQ")]
        for record, due in zip(sorted(found, key=order), sorted(expected, key=order), strict=False):
            checks.same(group, f"{name}: elk QSO klopt", {tag: record.get(tag) for tag in due}, due)
        points = sum(int(record.get("APP_RENFIELD_POINTS", 0)) for record in found)
        checks.same(group, f"{name}: punten samen", points, self.score()["score"]["points"])

    def check_standard(self, group: str, lines: list[str], everything) -> None:
        """De Cabrillo-standaard (wwrof.org/cabrillo) en reglement 6.1 en 11 van de PACC."""
        checks, name = self.checks, "Cabrillo volgens standaard en PACC"
        header = [line for line in lines if not line.startswith("QSO:")]
        tags: dict[str, str] = {}
        for line in header:
            tag, _, value = line.partition(":")
            tags[tag] = f"{tags[tag]}, {value.strip()}" if tag in tags else value.strip()
            checks.add(group, f"{name}: kopregels hooguit 75 tekens", len(line) <= 75, line)
        checks.same(group, f"{name}: begin en eind", (lines[0], lines[-1]),
                    ("START-OF-LOG: 3.0", "END-OF-LOG:"))
        expected = {
            "CONTEST": "PACC", "CALLSIGN": self.me.call, "CATEGORY-OPERATOR": "MULTI-OP",
            "CATEGORY-TRANSMITTER": "UNLIMITED", "CATEGORY-BAND": "ALL", "CATEGORY-POWER": "HIGH",
            "CATEGORY-MODE": "MIXED", "LOCATION": "DX",
        }
        checks.same(group, f"{name}: categorie en station", {t: tags.get(t) for t in expected},
                    expected)
        for tag in ("NAME", "ADDRESS", "ADDRESS-CITY", "ADDRESS-POSTALCODE", "ADDRESS-COUNTRY"):
            checks.add(group, f"{name}: naam en adres", tags.get(tag), f"{tag} is leeg")
        checks.same(group, f"{name}: alle operators", sorted(tags["OPERATORS"].split(", ")),
                    sorted({operator for _q, _r, operator in everything}))
        found = [line.rstrip() for line in lines if line.startswith("QSO:")]
        times = [line[14:29] for line in found]
        checks.add(group, f"{name}: op volgorde van tijd", times == sorted(times),
                   "niet op volgorde")
        expected_lines = []
        for qso, row, _operator in everything:
            mode, rst = ("CW", "599") if qso.mode == "CW" else ("PH", "59")
            sent, received = (str(value).zfill(3) if str(value).isdigit() else str(value)
                              for value in (row["SentNr"], qso.received))
            moment = row["TS"]
            due = (f"QSO: {KHZ[qso.band][qso.mode]:>5} {mode} {moment[:10]} "
                   f"{moment[11:13]}{moment[14:16]} {self.me.call:<13} {rst:<3} {sent:<6} "
                   f"{qso.he.call:<13} {rst:<3} {received:<6}")
            if len(self.places) > 1:  # reglement 11.10: het nummer van de zender
                due += f" {qso.station}"
            expected_lines.append(due.rstrip())
        # QSO's in dezelfde seconde hebben geen vaste volgorde.
        for line, due in zip(sorted(found), sorted(expected_lines), strict=False):
            checks.same(group, f"{name}: elke QSO-regel", line, due)

    def pictures(self) -> None:
        with contextlib.suppress(AppError):
            for place in self.places:
                place.app.ask("picture", path=str(self.folder / f"{place.name}.png"))
            self.renfield.ask("picture", path=str(self.folder / "renfield.svg"))

    # ---- stoppen ----

    def stop_all(self) -> None:
        """Netjes afsluiten; wie niet luistert wordt beëindigd (alleen onze eigen processen)."""
        for app in (*[place.app for place in self.places], self.renfield):
            with contextlib.suppress(AppError):
                app.ask("stop", timeout=3)
        for name, process in self.processes.items():
            if name in ("boltcluster", "engine"):
                process.terminate()
        for name, process in self.processes.items():
            try:
                code = process.wait(8)
            except subprocess.TimeoutExpired:
                process.kill()
                code = "liep vast"
            if name not in ("boltcluster", "engine"):
                self.checks.same("Verloop", "Apps sluiten netjes af", code, 0, name)


def read_adif(text: str) -> list[dict[str, str]]:
    """De records uit een ADIF-bestand, gelezen met de lengtes die erin staan."""
    records, record, position = [], {}, text.upper().index("<EOH>") + 5
    while (start := text.find("<", position)) >= 0:
        end = text.index(">", start)
        tag, _, length = text[start + 1:end].partition(":")
        if tag.upper() == "EOR":
            records.append(record)
            record = {}
        position = end + 1 + int(length or 0)
        if length:
            record[tag.upper()] = text[end + 1:position]
    return records


def plain(received) -> str:
    """Een volgnummer zonder voorloopnullen: Renfield bewaart 084 als het getal 84."""
    return str(received).lstrip("0")


async def ask_modes(port: int, modes) -> list[list[str]]:
    """Zet een radio achtereenvolgens in deze modes; geeft wat hij terugmeldt."""
    answers = []
    async with ClientSession() as session, session.ws_connect(f"http://127.0.0.1:{port}/") as ws:

        async def listen(seconds: float) -> list[str]:
            found, end = [], time.monotonic() + seconds
            while (left := end - time.monotonic()) > 0:
                try:
                    message = await ws.receive(left)
                except TimeoutError:
                    break
                if isinstance(message.data, str):
                    found += message.data.split(";")
            return sorted({x for x in found if x.startswith("modulation:0")})

        await listen(0.8)
        for mode in modes:
            await ws.send_str(f"modulation:0,{mode};")
            answers.append(await listen(0.4))
    return answers
