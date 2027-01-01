"""Speelt een log af in Not1MM, zonder vensters maar met de echte code.

Elke werkplek krijgt een eigen database. Een QSO gaat door de echte
``LogEntry.save_contact``: dezelfde punten, dezelfde multipliervlaggen en hetzelfde pakket
naar de server als in een echte contest. Alleen de vensters en de netwerkverbinding zijn
vervangen door stand-ins.
"""

from __future__ import annotations

import os
import time
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace

from .generate import Simulation
from .rules import Qso
from .world import Station

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")

FREQUENCY = {
    1.8: {"CW": 1820, "SSB": 1850, "RTTY": 1838},
    3.5: {"CW": 3520, "SSB": 3700, "RTTY": 3585},
    7: {"CW": 7020, "SSB": 7150, "RTTY": 7045},
    14: {"CW": 14030, "SSB": 14200, "RTTY": 14085},
    21: {"CW": 21030, "SSB": 21250, "RTTY": 21085},
    28: {"CW": 28030, "SSB": 28450, "RTTY": 28085},
    50: {"CW": 50090, "SSB": 50150, "FM": 51510},
    144: {"CW": 144050, "SSB": 144300, "FM": 145500},
    432: {"CW": 432050, "SSB": 432200, "FM": 433500},
    1296: {"CW": 1296050, "SSB": 1296200, "FM": 1297500},
    5760: {"CW": 5760050, "SSB": 5760200, "FM": 5760500},
    10368: {"CW": 10368050, "SSB": 10368200, "FM": 10368500},
    24000: {"CW": 24048050, "SSB": 24048200, "FM": 24048500},
}
REPORT_BOXES = ("SNTText", "RCVText")


class Stub:
    """Stand-in voor een venster of knop: alles mag, niets gebeurt, en het is 'uit'."""

    def __getattr__(self, name):
        if name.startswith("__"):
            raise AttributeError(name)
        return Stub()

    def __call__(self, *args, **kwargs):
        return Stub()

    def __bool__(self):
        return False


class Edit:
    """Stand-in voor een invoerveld."""

    def __init__(self, text="", upper=False):
        self._text, self._upper = text, upper

    def text(self):
        return self._text.upper() if self._upper else self._text

    def setText(self, text):  # noqa: N802
        self._text = str(text)

    def __getattr__(self, name):
        if name.startswith("__"):
            raise AttributeError(name)
        return lambda *args, **kwargs: None


class Box:
    """Een invoerveld met zijn beschrijving, zoals Not1MM het in ``Fields`` bewaart."""

    def __init__(self, box):
        self.box, self.spec, self.name = box, box.spec, box.spec.name
        self.edit = Edit(upper=box.spec.upper)
        self.label = Edit()
        self.frame = Stub()
        self.user_filled = False

    def set_label(self, text): ...

    def set_accessible(self, name): ...


class Boxes:
    """De invoervelden die de contest zelf aanvraagt."""

    def __init__(self, callsign):
        self.callsign = callsign
        self.boxes: dict[str, Box] = {}

    def configure(self, boxes):
        self.boxes = {box.spec.name: Box(box) for box in boxes}
        return False

    def __getattr__(self, name):
        if name in ("CallSignText",):
            return self.callsign
        boxes = self.__dict__.get("boxes", {})
        if name in boxes:
            return boxes[name].edit
        raise AttributeError(name)

    def __iter__(self):
        return iter(self.boxes.values())

    def field(self, name):
        return self.boxes.get(name)

    def edit(self, name, default=None):
        return self.boxes[name].edit if name in self.boxes else default

    def names(self):
        return tuple(self.boxes)

    all_names = names

    def display_order(self):
        return (self.callsign, *(box.edit for box in self.boxes.values()))

    all_order = display_order

    def report_edits(self):
        return tuple(self.boxes[n].edit for n in REPORT_BOXES if n in self.boxes)

    def by_column(self, column):
        return next((b for b in self.boxes.values() if b.spec.column == column), None)

    def last_field(self):
        return next(reversed(self.boxes.values()), None)

    def last_edit(self):
        return self.last_field().edit if self.boxes else self.callsign

    def apply_font(self, *args): ...

    def apply_palette(self, *args): ...

    def apply_upper(self): ...


class Channel:
    """Vangt op wat Not1MM naar de multicast-server stuurt."""

    def __init__(self):
        self.sent: list[dict] = []

    def send_as_json(self, packet):
        self.sent.append(dict(packet))


def station_row(me: Station, locator: int = 4) -> dict:
    """De stationsgegevens zoals de gebruiker ze in Not1MM invult."""
    grid = me.loc if locator == 6 else me.grid
    return {
        "Call": me.call, "Name": "Simulator", "Street1": "", "Street2": "", "City": "",
        "State": me.state, "Zip": "", "Country": "", "GridSquare": grid, "LicenseClass": "",
        "Latitude": 52.0, "Longitude": 5.0, "PacketNode": "", "ARRLSection": me.sect or "DX",
        "Club": "", "IARUZone": me.itu, "CQZone": me.cq, "STXeq": "", "SPowe": "", "SAnte": "",
        "SAntH1": "", "SAntH2": "", "RoverQTH": "", "email": "",
    }


def contest_settings(sim: Simulation, multi: bool) -> dict:
    """De contestinstellingen; ``multi`` is multi-operator met meer zenders."""
    modes = sim.contest["modes"]
    return {
        "ContestName": sim.contest["id"], "StartDate": "2026-01-10 00:00:00",
        "OperatorCategory": "MULTI-OP" if multi else "SINGLE-OP", "BandCategory": "ALL",
        "PowerCategory": sim.power, "ModeCategory": modes[0] if len(modes) == 1 else "MIXED",
        "OverlayCategory": "N/A", "StationCategory": "FIXED",
        "TransmitterCategory": "UNLIMITED" if multi else "ONE", "AssistedCategory": "ASSISTED",
        "SentExchange": sim.sent, "Operators": "", "ContestNR": 1,
    }


class Not1mm:
    """Eén werkplek met Not1MM."""

    def __init__(self, sim: Simulation, folder: Path, name: str, multi: bool):
        import not1mm
        from not1mm import logentry as app
        from not1mm.lib import contact_info
        from not1mm.lib.contest import load_contest
        from not1mm.lib.database import DataBase

        _set_clock_zone(sim.me.tz or "UTC")
        self._app, self.sim, self.name = app, sim, name
        self.channel = Channel()
        database = DataBase(
            str(folder / f"{name}.db"), Path(not1mm.__file__).parent / "data", current_contest=1
        )
        database.conn.execute("PRAGMA synchronous=OFF")
        database.conn.execute("PRAGMA journal_mode=MEMORY")
        callsign = Edit(upper=True)
        self.window = window = Window()
        window.__dict__.update(
            pref={"contest": 1, "run_state": True, "useserver": multi, "current_op": f"OP{name}"},
            database=database, station=station_row(sim.me, sim.rules.locator),
            contest_settings=contest_settings(sim, multi), _active_vfo=lambda: None,
            RoverLocation="", radio_state={"vfoa": 0, "mode": ""}, server_commands=[],
            server_channel=self.channel, n1mm=None, current_mode="CW",
            cty_lookup=lookup, show_message_box=self._message, messages=[], contest=None,
        )
        window.log_entry = self.entry = entry = app.LogEntry(window)
        entry.bind_view(Window())
        entry.callsign, entry.fields = callsign, Boxes(callsign)
        entry.contact = database.empty_contact.copy()
        entry.after_fields_rebuilt = entry.clearinputs = lambda: None
        window.station_info = contact_info.station_facts(lookup, window.station)
        window.contest = load_contest(sim.contest["id"], window)
        if window.contest is None:
            raise LookupError(f"Not1MM heeft geen plug-in {sim.contest['id']}")
        window.contest.init_contest(entry)
        self.contest = window.contest
        self.boxes = [n for n in entry.fields.names() if n not in REPORT_BOXES]

    def _message(self, text):
        self.window.messages.append(text)

    def log(self, qso: Qso, serial: int) -> dict:
        """Voer een QSO in zoals de operator, en geef de opgeslagen regel terug."""
        window, entry = self.window, self.entry
        plan = FREQUENCY[qso.band]
        frequency = plan.get(qso.mode, plan["SSB"])
        mode = {"SSB": "LSB" if qso.band < 10 else "USB"}.get(qso.mode, qso.mode)
        window.radio_state = {"vfoa": frequency * 1000, "mode": mode}
        window.current_mode = qso.mode
        entry.current_sn = serial
        entry.contact = window.database.empty_contact.copy()
        entry.contact["Band"] = float(qso.band)
        entry.contact["Mode"] = mode
        entry.callsign.setText(qso.he.call)
        report = "59" if qso.mode == "SSB" else "599"
        for edit in entry.fields.report_edits():
            edit.setText(report)
        self._fill(qso, f"{serial:03d}")
        self._app.datetime = Clock(qso.time)
        self._app.socket = SimpleNamespace(gethostname=lambda: self.name)
        before = entry.contact
        entry.save_contact()
        return dict(before)

    def _fill(self, qso: Qso, serial: str) -> None:
        """Zet de ontvangen uitwisseling in de velden: het laatste veld krijgt de rest."""
        fields, boxes = self.entry.fields, list(self.boxes)
        if "SntNrText" in boxes:
            boxes.remove("SntNrText")
            fields.SntNrText.setText(self.sim.sent.replace("#", serial))
        if not boxes:
            return
        parts = qso.received.split(" ", len(boxes) - 1)
        for index, name in enumerate(boxes):
            getattr(fields, name).setText(parts[index] if index < len(parts) else "")

    def points(self) -> int:
        return int((self.window.database.fetch_points() or {}).get("Points") or 0)

    def mults(self) -> int:
        return int(self.contest.show_mults() or 0)

    def score(self) -> int:
        return int(self.contest.calc_score() or 0)

    def recalculate(self) -> None:
        """Wat Not1MM doet na een wijziging in het log."""
        self.contest.recalculate_mults()

    def newdb_packet(self) -> dict:
        """Het pakket waarmee de hoofdwerkplek de contest aan de server meldt."""
        return {
            **self.window.contest_settings, "cmd": "NEWDB", "NetBiosName": self.name,
            "Operator": self.window.pref["current_op"], "ID": "newdb", "expire": "",
            "Station": self.window.station,
        }


def _set_clock_zone(name: str) -> None:
    """De pc staat op de tijd van de deelnemer (WIA Remembrance telt 's nachts driedubbel)."""
    if hasattr(time, "tzset"):
        os.environ["TZ"] = name
        time.tzset()


class Window:
    """Het hoofdvenster, voor zover ``save_contact`` en de contest het gebruiken."""

    def __getattr__(self, name):
        if name.startswith("__"):
            raise AttributeError(name)
        value = Stub()
        self.__dict__[name] = value
        return value

    def clearinputs(self): ...


class Clock:
    """``datetime``-module met een vaste tijd: het log krijgt de tijd van de simulatie."""

    UTC = UTC

    def __init__(self, now: datetime):
        from datetime import timedelta

        fixed = now.replace(tzinfo=UTC)
        self.timedelta = timedelta

        class Fixed(datetime):
            @classmethod
            def now(cls, tz=None):
                return fixed

        self.datetime = Fixed


_CTY: dict = {}


def _countries() -> dict:
    if not _CTY:
        import json

        import not1mm

        path = Path(not1mm.__file__).parent / "data" / "cty.json"
        _CTY.update(json.loads(path.read_text(encoding="utf-8")))
    return _CTY


def is_exception(call: str) -> bool:
    """Een bestaande roepnaam met een eigen regel in het landenbestand (bv. een verhuisde
    Amerikaan). Een verzonnen station mag daar niet toevallig op lijken.
    """
    return bool(_countries().get(call, {}).get("exact_match"))


def lookup(call: str) -> dict | None:
    """Land opzoeken in het cty-bestand van Not1MM; zelfde uitkomst als het hoofdvenster."""
    countries = _countries()
    call = call.upper()
    for end in range(len(call), 0, -1):
        item = countries.get(call[:end])
        if item and (not item.get("exact_match") or end == len(call)):
            return {call[:end]: item}
    return None
