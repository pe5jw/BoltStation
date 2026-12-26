"""Meeluisteren op een N1MM Logger+-netwerk via de UDP-broadcast van N1MM ("Broadcast Data").

N1MM Logger+ kan elk contact als XML-pakket via UDP versturen (``contactinfo``, ``contactreplace``,
``contactdelete``) en de stand van de radio (``RadioInfo``). Deze ontvanger zet die pakketten om in de
JSON-pakketten die Not1MM naar Renfield stuurt en legt ze in dezelfde wachtrij. Zo komen de QSO's van
het N1MM-netwerk in de Renfield-database en werken de contest-monitor, de score, de Cabrillo- en de
ADIF-export zoals bij Not1MM.

Renfield luistert alleen: het stuurt niets terug naar N1MM. Elk contact heeft een uniek ID; komt
hetzelfde contact van meerdere pc's binnen, dan wordt het één keer opgeslagen.

Starten: ``renfield-plus --n1mm [host] [poort]`` (standaard 0.0.0.0 12060) of de omgevingsvariabele
``RENFIELD_N1MM="host:poort"``. De contest volgt de ``contestname`` van N1MM; lukt dat niet, dan kun je de
Renfield-plug-in opgeven met ``RENFIELD_N1MM_CONTEST`` (bijvoorbeeld ``cq_ww_cw``).
"""

from __future__ import annotations

import contextlib
import errno
import json
import logging
import os
import pkgutil
import re
import socket
import threading
import xml.etree.ElementTree as ET
from collections.abc import Callable

from renfield_plus.db import TEST_ID
from renfield_plus.own_station import from_master

log = logging.getLogger(__name__)

DEFAULT_PORT = 12060
TEST_APP = "N1MM-TEST"  # afzender van --n1mm-test

# XML-veld van N1MM -> kolom in DXLOG (de overige velden heten hetzelfde, op hoofdletters na).
_RENAME = {
    "timestamp": "TS",
    "rcvnr": "NR",
    "sntnr": "SentNr",
    "section": "Sect",
    "zone": "ZN",
    "contestnr": "ContestNR",
    "isclaimedqso": "CLAIMEDQSO",
    # Schrijfwijze van Not1MM: de verwerking leest deze velden ook buiten de database.
    "call": "Call",
    "operator": "Operator",
    "mode": "Mode",
    "band": "Band",
}
# Velden die niet als kolom worden overgenomen (apart verwerkt of zonder betekenis voor Renfield).
_SKIP = {"app", "contestname", "mycall", "rxfreq", "txfreq", "oldcall", "oldtimestamp", "stationname", "zn"}
_BOOL = {"true": 1, "false": 0}

# N1MM-contestnamen die niet vanzelf op een Renfield-plug-in uitkomen. De namen staan in
# https://n1mmwp.hamdocs.com/linkstosetupandsponsors/
ALIASES = {
    "ALLASIACW": "aadx_cw",
    "ALLASIASSB": "aadx_ssb",
    "ARIDX": "ari_dx",
    "KINGEACW": "ea_majestad_cw",
    "KINGEASSB": "ea_majestad_ssb",
    "OCEANIACW": "oceania_dx_cw",
    "OCEANIASSB": "oceania_dx_ssb",
    "RUSSIANDX": "rdxc",
    "UKEIDXCW": "ukeidx",
    "UKEIDXSSB": "ukeidx",
    "CWOPSOPEN": "cwo",
    "SPRINTCW": "na_sprint_cw",
    "SPRINTRTTY": "na_sprint_rtty",
    "RDAC": "rda_contest",
    "RSGBBERU": "rsgb_commonwealth_beru",
    "VHFNAC": "nac_vhf",
    "CQWWVHF": "cq_ww_vhf",
    "XMAS": "darc_xmas",
    "RAC": "canada_day",
    "IARU": "iaru_hf",
    "IARUHF": "iaru_hf",
    "FD": "arrl_field_day",
    "ARRLFD": "arrl_field_day",
    "ARRL10": "arrl_10m",
    "ARRL10M": "arrl_10m",
    "ARRL160": "arrl_160m",
    "ARRL160M": "arrl_160m",
    "SSCW": "arrl_ss_cw",
    "ARRLSSCW": "arrl_ss_cw",
    "SSSSB": "arrl_ss_phone",
    "ARRLSSSSB": "arrl_ss_phone",
    "ARRLSSPHONE": "arrl_ss_phone",
    "ARRLRTTY": "arrl_rtty_ru",
    "ARRLRTTYRU": "arrl_rtty_ru",
    "STEWPERRY": "stew_perry_topband",
    "JIDXSSB": "jidx_ph",
    "WFD": "winter_field_day",
    "IOTA": "rsgb_iota",
    "RSGBIOTA": "rsgb_iota",
    "CWOPS": "cwt",
    "SST": "k1usn_sst",
    "LZDX": "lz-dx",
}
# Eén N1MM-naam voor CW en SSB: de mode van het contact beslist.
BY_MODE = {"FDREG1": ("iaru_fieldday_r1_cw", "iaru_fieldday_r1_ssb")}


def _norm(text: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", str(text or "").upper())


def plugin_names() -> list[str]:
    """Alle contests die Renfield-plus kent (plug-ins van Renfield plus de Not1MM-contests)."""
    names: set[str] = set()
    try:
        import renfield.plugins as plugins  # pylint: disable=import-outside-toplevel

        # pkgutil werkt ook in de PyInstaller-build (daar staan geen .py-bestanden op schijf)
        names.update(m.name for m in pkgutil.iter_modules(plugins.__path__) if not m.name.startswith("_"))
    except ImportError:
        pass
    from renfield_plus import not1mm_contests, scoring  # pylint: disable=import-outside-toplevel

    names.update(not1mm_contests.CONTESTS)
    names.update(scoring.RULES)  # ook de contests met een sjabloon, zoals WAG
    return sorted(names)


def match_contest(n1mm_name: str, names: list[str] | None = None, mode: str = "") -> str | None:
    """De Renfield-plug-in voor een N1MM-contestnaam (``CQWWCW`` -> ``cq_ww_cw``), of None."""
    override = os.environ.get("RENFIELD_N1MM_CONTEST", "").strip()
    if override:
        return override
    key = _norm(n1mm_name)
    if not key:
        return None
    names = names if names is not None else plugin_names()
    if key in BY_MODE:
        return BY_MODE[key][0 if mode.upper() == "CW" else 1]
    if key in ALIASES and ALIASES[key] in names:
        return ALIASES[key]
    for name in names:
        if _norm(name) == key:
            return name
    return None


def _band(khz: float | None) -> str:
    """De bandnaam (``20m``) bij een frequentie, zoals Not1MM hem stuurt."""
    from renfield.lib.ham_utility import khz2banddef  # pylint: disable=import-outside-toplevel

    found = khz2banddef(khz) if khz else None
    return found.name if found else "Unknown"


def _khz(value) -> float | None:
    """N1MM geeft frequenties in eenheden van 10 Hz (1402500 = 14025,00 kHz)."""
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return round(number / 100, 2) if number else None


def parse(payload: bytes) -> tuple[str, dict]:
    """``(soort, velden)`` uit een N1MM-pakket; soort in kleine letters, ``""`` als het geen XML is."""
    text = payload.decode("utf-8", "replace").lstrip("\ufeff").strip()
    if not text.startswith("<"):
        return "", {}
    try:
        root = ET.fromstring(text)
    except ET.ParseError:
        return "", {}
    fields = {child.tag: (child.text or "").strip() for child in root if len(child) == 0}
    return root.tag.lower(), fields


def contact(fields: dict, contest_name: str) -> dict:
    """Een N1MM-contact als Not1MM-contact (de velden van DXLOG)."""
    record: dict = {}
    for tag, value in fields.items():
        low = tag.lower()
        if low in _SKIP:
            continue
        column = _RENAME.get(low, tag)
        record[column] = _BOOL.get(value.lower(), value) if isinstance(value, str) else value
    lower = {k.lower(): v for k, v in fields.items()}
    # NetBiosName is de pc waarop het contact gelogd is; StationName kan bij een doorgestuurd
    # contact (IsOriginal False) de doorsturende pc zijn.
    record["NetBiosName"] = lower.get("netbiosname") or lower.get("stationname") or ""
    record.pop("IsOriginal", None)  # zelfde contact van een andere pc: zelfde record
    record["ContestName"] = contest_name
    record["Freq"] = _khz(lower.get("rxfreq")) or 0
    tx = _khz(lower.get("txfreq"))
    record["QSXFreq"] = tx if tx and tx != record["Freq"] else 0
    # N1MM volgt de landinstelling van Windows: op een Nederlandse pc is 80 m "3,5".
    record["Band"] = str(record.get("Band", "")).replace(",", ".")
    if not record.get("ZN") and lower.get("zn"):
        record["ZN"] = lower["zn"]
    return record


class N1MMTranslator:
    """Zet N1MM-pakketten om in Renfield-pakketten en houdt de actieve contest bij."""

    def __init__(self, names: list[str] | None = None, resolve: Callable[[str], str | None] | None = None):
        self.names = names
        self.resolve = resolve  # plug-innaam -> ContestName in DXLOG (cabrillo_name)
        self.n1mm_contest = ""
        self.plugin: str | None = None
        self.contest_name = ""  # ContestName in DXLOG
        self.mycall = ""
        self.testing = False  # er zijn proefpakketten van --n1mm-test binnen
        self.messages: list[str] = []

    def _contest(self, fields: dict) -> list[dict]:
        """Bij een (nieuwe) contestnaam: de plug-in kiezen en een CURRENT_CONTEST-pakket maken."""
        name = next((v for k, v in fields.items() if k.lower() == "contestname"), "")
        if not name or name == self.n1mm_contest:
            return []
        self.n1mm_contest = name
        mode = next((v for k, v in fields.items() if k.lower() == "mode"), "")
        self.plugin = match_contest(name, self.names, mode)
        if self.plugin is None:
            self.contest_name = name
            self.messages.append(
                f"N1MM: geen Renfield-contest voor {name!r}; kaart en rates werken, de score niet. "
                "Zet RENFIELD_N1MM_CONTEST op de juiste plug-in."
            )
            return []
        self.contest_name = (self.resolve(self.plugin) if self.resolve else None) or ""
        self.messages.append(f"N1MM: contest {name} -> Renfield-plug-in {self.plugin}")
        return [{"cmd": "CURRENT_CONTEST", "ContestName": self.plugin}]

    def translate(self, kind: str, fields: dict, contest_name: str) -> list[dict]:
        """Renfield-pakketten voor één N1MM-pakket (soms een lege lijst)."""
        lower = {k.lower(): v for k, v in fields.items()}
        test = lower.get("app") == TEST_APP
        if test:
            self.testing = True
            if lower.get("id"):  # herkenbaar in de database, zodat ze weer weg kunnen
                fields = {k: TEST_ID + v if k.lower() == "id" else v for k, v in fields.items()}
                lower["id"] = TEST_ID + lower["id"]
        elif self.testing:
            self.testing = False
            return [{"cmd": "CLEAR_TEST"}, *self.translate(kind, fields, contest_name)]
        if kind in ("contactinfo", "contactreplace"):
            packets = self._contest(fields)
            if lower.get("mycall"):
                self.mycall = lower["mycall"].upper()
            record = contact(fields, self.contest_name or contest_name)
            if not record.get("Call"):
                return packets
            cmd = "POST" if kind == "contactinfo" else "CONTACTCHANGED"
            return [*packets, {"cmd": cmd, **record}]
        if kind == "contactdelete":
            unique_id = lower.get("id", "")
            if not unique_id:
                return []
            station = lower.get("stationname") or lower.get("netbiosname") or ""
            return [{"cmd": "DELETE", "unique_id": unique_id, "ID": unique_id, "station": station}]
        if kind == "radioinfo":
            operator = lower.get("opcall", "")
            station = lower.get("stationname") or lower.get("netbiosname") or ""
            if not operator or not station:
                return []
            radio, active = lower.get("radionr", ""), lower.get("activeradionr", "")
            if radio and active and radio != active:  # tweede radio (SO2R): niet waar de operator zit
                return []
            khz = _khz(lower.get("freq"))
            return [{"cmd": "STATION_STATE", "Operator": operator, "NetBiosName": station,
                     "Band": _band(khz), "Mode": lower.get("mode", "")}]
        return []


class N1MMListener:
    """Luistert op UDP naar N1MM en geeft de omgezette pakketten aan ``feed`` (als JSON-bytes)."""

    def __init__(self, app, host: str = "0.0.0.0", port: int = DEFAULT_PORT,
                 feed: Callable[[bytes], None] | None = None, stop: threading.Event | None = None):
        self.app, self.host, self.port = app, host, port
        self.feed = feed
        self.stop_event = stop or threading.Event()
        self.translator = N1MMTranslator(resolve=self._cabrillo_name)
        self.received = 0
        self.error: str | None = None
        self.sock: socket.socket | None = None
        self.thread: threading.Thread | None = None

    def start(self) -> N1MMListener:
        try:
            sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            # Nooit een poort delen: dan krijgt maar één van de twee programma's de pakketten,
            # zonder foutmelding. Windows deelt hem ook met een programma dat dat toestaat.
            exclusive = getattr(socket, "SO_EXCLUSIVEADDRUSE", None)
            if exclusive is not None:
                sock.setsockopt(socket.SOL_SOCKET, exclusive, 1)
            sock.bind((self.host, self.port))
            sock.settimeout(0.5)
            self.port = sock.getsockname()[1]
        except OSError as error:
            sock.close()
            self.error = self._cannot_open(error)
            return self
        self.sock = sock
        self.thread = threading.Thread(target=self._loop, name="n1mm-udp", daemon=True)
        self.thread.start()
        return self

    def _cannot_open(self, error: OSError) -> str:
        # Windows geeft WSAEACCES als het andere programma de poort voor zichzelf houdt
        if error.errno in (errno.EADDRINUSE, errno.EACCES, 10048, 10013):
            other = DEFAULT_PORT + 10 if self.port == DEFAULT_PORT else self.port + 1
            return (
                f"N1MM: poort {self.port} is al in gebruik door een ander programma op deze pc, dus er komt niets "
                f"binnen. Start Renfield-plus met --n1mm {other} en zet in N1MM (Broadcast Data) :{other} "
                "achter het adres van deze pc."
            )
        return f"N1MM-poort {self.host}:{self.port} niet te openen: {error}"

    def stop(self) -> None:
        self.stop_event.set()
        if self.thread is not None:
            self.thread.join(timeout=2)
        if self.sock is not None:
            self.sock.close()

    def _cabrillo_name(self, plugin: str) -> str | None:
        """ContestName waaronder Renfield de QSO's van deze plug-in bewaart."""
        handler = getattr(self.app, "handler", None)
        try:
            module = handler.load_plugin(plugin)
        except Exception:  # pylint: disable=broad-exception-caught
            return None
        return getattr(module, "cabrillo_name", None)

    def _note(self, message: str) -> None:
        log.info("%s", message)
        note = getattr(self.app, "log_info", None)
        if not callable(note):
            return
        with contextlib.suppress(Exception):  # het schermlog hoort bij de Textual-thread
            self.app.call_from_thread(note, message)

    def _current_contest(self) -> str:
        database = getattr(self.app, "database", None)
        return getattr(database, "current_contest", "") or ""

    def handle(self, payload: bytes) -> list[dict]:
        """Eén UDP-pakket verwerken (ook voor tests): omzetten en doorgeven."""
        kind, fields = parse(payload)
        if not kind:
            return []
        packets = self.translator.translate(kind, fields, self._current_contest())
        t = self.translator
        if t.plugin is None and t.contest_name and self.app is not None:
            # Geen plug-in: de QSO's staan onder de N1MM-naam, laat de monitor die tonen.
            self.app.database.current_contest = t.contest_name
        if t.mycall and self.app is not None:
            station = getattr(self.app, "station", None) or {}
            if station.get("Call") != t.mycall and not from_master(self.app):
                self.app.station = {**station, "Call": t.mycall}
        for message in t.messages:
            self._note(message)
        t.messages.clear()
        if self.feed is not None:
            for packet in packets:
                self.feed(json.dumps(packet).encode())
        self.received += 1
        return packets

    def _loop(self) -> None:
        while not self.stop_event.is_set():
            try:
                payload = self.sock.recv(65535)
            except (TimeoutError, BlockingIOError):
                continue
            except OSError as error:
                if self.stop_event.is_set():
                    return
                log.warning("N1MM recv: %s", error)
                self.stop_event.wait(0.1)
                continue
            try:
                self.handle(payload)
            except Exception:  # pylint: disable=broad-exception-caught
                log.exception("N1MM-pakket overgeslagen")
