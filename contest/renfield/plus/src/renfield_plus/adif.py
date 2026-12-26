"""ADIF-export van het gezamenlijke log (toets a): de bron voor analyse en andere logprogramma's.

Het originele Renfield heeft ook een ADIF-functie, maar die zit niet onder een toets en laat de
operator weg. Standaard: https://www.adif.org/316/ADIF_316.htm . Waar ADIF geen veld voor heeft,
komt in een eigen ``APP_RENFIELD_``-veld: computernaam, zendernummer (hetzelfde als in de Cabrillo),
Run of S&P en de punten (0 voor een dupe tussen werkplekken).
"""

from __future__ import annotations

import re
import unicodedata
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation
from functools import lru_cache
from pathlib import Path

from renfield.lib.ham_utility import get_adif_band, mhz_to_band

from renfield_plus import __version__
from renfield_plus.cabrillo import transmitters
from renfield_plus.monitor.geo import country_name

ADIF_VERSION = "3.1.6"
PROGRAM = "RENFIELD"

_NR = ("NR",)
_NAME_SECT = ("Name", "Sect")
_CLASS_SECT = ("Exchange1", "Sect")
_NR_EXCHANGE = ("NR", "Exchange1")
_SPRINT = ("NR", "Name", "Sect")
_SWEEPSTAKES = ("NR", "Prec", "CK", "Sect")
# In welke kolommen Not1MM de ontvangen uitwisseling zet, per plug-in; anders alleen NR.
RECEIVED: dict[str, tuple[str, ...]] = {
    "arrl_160m": ("Exchange1",),
    "arrl_field_day": _CLASS_SECT,
    "arrl_ss_cw": _SWEEPSTAKES,
    "arrl_ss_phone": _SWEEPSTAKES,
    "ca_qso_party": _NR_EXCHANGE,
    "cq_ww_cw": ("ZN",),
    "cq_ww_rtty": ("ZN", "Exchange1"),
    "cq_ww_ssb": ("ZN",),
    "cwo": ("NR", "Name"),
    "cwt": ("Name", "NR"),
    "darc_schwaben": _NR_EXCHANGE,
    "darc_vhf": _NR_EXCHANGE,
    "fd_srr": _NR_EXCHANGE,
    "general_logging": (),
    "iaru_hf": ("ZN",),
    "icwc_mst": ("Name", "NR"),
    "k1usn_sst": _NAME_SECT,
    "na_sprint_cw": _SPRINT,
    "na_sprint_rtty": _SPRINT,
    "nac_vhf": _NR_EXCHANGE,
    "naqp_cw": _NAME_SECT,
    "naqp_rtty": _NAME_SECT,
    "naqp_ssb": _NAME_SECT,
    "phone_weekly_test": _NAME_SECT,
    "qso_party_rst": ("Exchange1",),
    "qso_party_sn": _NR_EXCHANGE,
    "raem": _NR_EXCHANGE,
    "ssa_mt_cw": _NR_EXCHANGE,
    "ssa_mt_ssb": _NR_EXCHANGE,
    "ta_vhf_uhf_contest": _NR_EXCHANGE,
    "vhf_tour": _NR_EXCHANGE,
    "weekly_rtty": _NAME_SECT,
    "winter_field_day": _CLASS_SECT,
}
# Contests met een locator als enige uitwisseling, in NR. (Elders kan NR er toevallig op lijken: PA05.)
GRID_IN_NR = {
    "arrl_vhf_jan", "arrl_vhf_jun", "arrl_vhf_sep", "cq_ww_vhf", "labre_rs_digi",
    "stew_perry_topband", "vhf_sprint",
}
# Hier zet Not1MM de eigen locator in GridSquare; die van het tegenstation staat in Exchange1.
OWN_GRID = {"ssa_mt_cw", "ssa_mt_ssb"}
# Volgnummer uit het log plus de vaste tekst uit de contestinstellingen.
SENT_NR_TEXT = {"arrl_ss_cw", "arrl_ss_phone", "ca_qso_party", "raem"}
SENT_TEXT_NR = {"icwc_mst"}
# De kolom ZN is hier een ITU-zone.
ITU_ZONE = {"iaru_hf", "lz-dx"}

_GRID = re.compile(r"[A-R]{2}\d\d([A-X]{2})?", re.IGNORECASE)
_SUBMODES = {"LSB": "SSB", "USB": "SSB", "FT4": "MFSK", "PSK31": "PSK", "PSK63": "PSK"}
_MODES = {"CWR": "CW", "CW-R": "CW", "CW-U": "CW", "CW-L": "CW", "PH": "SSB", "RTTY-R": "RTTY"}


def _text(value) -> str:
    """Tekst voor een .adi-bestand: alleen gewone ASCII-tekens, op één regel."""
    plain = unicodedata.normalize("NFKD", str(value if value is not None else ""))
    plain = plain.encode("ascii", "ignore").decode()
    return " ".join("".join(c if c.isprintable() else " " for c in plain).split())


def field(name: str, value) -> str:
    """``<NAAM:lengte>waarde``, of niets als er geen waarde is."""
    text = _text(value)
    return f"<{name}:{len(text)}>{text}" if text else ""


def _number(value) -> Decimal:
    try:
        return Decimal(str(value or 0))
    except InvalidOperation:
        return Decimal(0)


def _received(contest: str, contact: dict) -> str:
    parts = []
    for column in RECEIVED.get(contest, _NR):
        text = _text(contact.get(column)).upper()
        if column == "ZN" and text.isdigit():
            text = text.zfill(2)
        # 0 is de standaardwaarde van deze kolommen: niets ingevuld
        if text and not (column in ("NR", "CK", "ZN") and not text.strip("0")):
            parts.append(text)
    return " ".join(parts)


def _sent(contest: str, contact: dict, settings: dict) -> str:
    number = _text(contact.get("SentNr")).upper()
    number = "" if number == "0" else number
    fixed = _text(settings.get("SentExchange")).upper().strip("# ")
    if contest in OWN_GRID:
        return _text(f"{number} {contact.get('GridSquare') or ''}").upper()
    if contest == "ca_qso_party":
        fixed = _text(contact.get("RoverLocation")).upper() or fixed
    if contest in SENT_NR_TEXT:
        return f"{number} {fixed}".strip()
    if contest in SENT_TEXT_NR:
        return f"{fixed} {number}".strip()
    return number or fixed


def _grid(contest: str, contact: dict) -> str:
    """De locator van het tegenstation, als die er is."""
    columns = [column for column in RECEIVED.get(contest, _NR) if column == "Exchange1"]
    if contest in GRID_IN_NR:
        columns.append("NR")
    if contest not in OWN_GRID:
        columns.append("GridSquare")
    for column in columns:
        text = _text(contact.get(column)).upper()
        if _GRID.fullmatch(text):
            return text
    return ""


def _mode(contest: str, contact: dict) -> tuple[str, str]:
    """MODE en SUBMODE zoals ADIF ze kent."""
    mode = _text(contact.get("Mode")).upper()
    if "rtty" in contest and mode in ("LSB", "USB", "SSB", "DIGI", "PKTLSB", "PKTUSB"):
        return "RTTY", ""  # de set staat op LSB of data en de contest is RTTY
    if mode in _SUBMODES:
        return _SUBMODES[mode], mode
    return _MODES.get(mode, mode), ""


@lru_cache(maxsize=1000)
def _band(freq: Decimal, band: Decimal) -> str:
    return (get_adif_band(freq / 1000) if freq else "") or mhz_to_band(float(band)) or ""


def _zone(contest: str, contact: dict) -> str:
    text = _text(contact.get("ZN"))
    itu = contest in ITU_ZONE
    if not text.isdigit() or not 1 <= int(text) <= (90 if itu else 40):
        return ""
    return field("ITUZ" if itu else "CQZ", int(text))


def record(contact: dict, contest: str, contest_id: str, app, places: dict[str, int]) -> str:
    """Eén QSO als ADIF-record."""
    station, settings = app.station or {}, app.contest_settings or {}
    moment = _text(contact.get("TS"))
    freq = _number(contact.get("Freq"))
    mode, submode = _mode(contest, contact)
    place = str(contact.get("NetBiosName") or "")
    fields = [
        field("QSO_DATE", moment[:10].replace("-", "")),
        field("TIME_ON", moment[11:19].replace(":", "")),
        field("CALL", str(contact.get("Call") or "").upper()),
        field("STATION_CALLSIGN", str(contact.get("StationPrefix") or station.get("Call") or "").upper()),
        field("OPERATOR", str(contact.get("Operator") or "").upper()),
        field("BAND", _band(freq, _number(contact.get("Band")))),
        field("FREQ", f"{(freq / 1000).normalize():f}" if freq else ""),
        field("MODE", mode),
        field("SUBMODE", submode),
        field("RST_SENT", contact.get("SNT")),
        field("RST_RCVD", contact.get("RCV")),
        field("STX_STRING", _sent(contest, contact, settings)),
        field("SRX_STRING", _received(contest, contact)),
        field("CONTEST_ID", contest_id),
        field("COUNTRY", country_name(contact.get("CountryPrefix"))),
        field("CONT", contact.get("Continent")),
        _zone(contest, contact),
        field("PFX", contact.get("WPXPrefix")),
        field("GRIDSQUARE", _grid(contest, contact)),
        field("NAME", contact.get("Name")),
        field("COMMENT", contact.get("Comment")),
        field(f"APP_{PROGRAM}_COMPUTER", place),
        field(f"APP_{PROGRAM}_TRANSMITTER", places.get(place, "")),
        field(f"APP_{PROGRAM}_RUN", "RUN" if str(contact.get("IsRunQSO")) in ("1", "True") else "S&P"),
        field(f"APP_{PROGRAM}_POINTS", contact.get("Scored", contact.get("Points"))),
    ]
    return "\r\n".join([*filter(None, fields), "<EOR>"])


def document(app) -> tuple[str, int]:
    """Het hele ADIF-bestand voor de gekozen contest, en het aantal QSO's."""
    log = app.database.fetch_all_contacts_scored()
    contest, contest_id = str(app.active_contest or ""), app.contest.cabrillo_name
    places = transmitters(log, (app.contest_settings or {}).get("TransmitterCategory", ""))
    header = "\r\n".join([
        "BoltContestSuite: gezamenlijk contestlog uit Renfield-plus",
        field("ADIF_VER", ADIF_VERSION),
        field("PROGRAMID", PROGRAM),
        field("PROGRAMVERSION", f"plus {__version__}"),
        field("CREATED_TIMESTAMP", datetime.now(UTC).strftime("%Y%m%d %H%M%S")),
        "<EOH>",
    ])
    records = [record(contact, contest, contest_id, app, places) for contact in log]
    return "\r\n\r\n".join([header, *records]) + "\r\n", len(log)


def save(app) -> Path | None:
    """Schrijf het ADIF-bestand naast de Cabrillo (thuismap); None als dat niet lukt."""
    if app.contest is None:
        app.log_info("Nog geen contest: open eerst de contest in Not1MM, dan kan de ADIF gemaakt worden.")
        return None
    text, count = document(app)
    if not count:
        app.log_info("Geen QSO's in deze contest; geen ADIF gemaakt.")
        return None
    call = str((app.station or {}).get("Call") or "").upper()
    stamp = datetime.now().strftime("%Y-%m-%d_%H-%M-%S")
    # PA/DL1ABC en spaties horen niet in een bestandsnaam
    name = re.sub(r"[^A-Za-z0-9_-]+", "-", f"{call}_{app.contest.cabrillo_name}_{stamp}".strip("_"))
    path = Path.home() / f"{name}.adi"
    try:
        path.write_text(text, encoding="ascii", newline="")
    except OSError as error:
        app.log_info(f"ADIF niet opgeslagen: {error}")
        return None
    app.log_info(f"ADIF met {count} QSO's opgeslagen: {path}")
    return path
