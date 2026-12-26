"""ADIF van N1MM Logger+ inlezen (toets i): vult de QSO's aan die Renfield-plus gemist heeft.

N1MM stuurt een contact één keer. Startte Renfield-plus later of viel het netwerk weg, dan ontbreken
er QSO's; die staan wel in de ADIF-export van N1MM. Wat er al is blijft zoals het is: hetzelfde
N1MM-ID, of dezelfde call, band en mode binnen een minuut.
"""

from __future__ import annotations

import json
import re
import uuid
from datetime import datetime
from pathlib import Path

from renfield.lib.ham_utility import band2banddef, calculate_wpx_prefix, khz2banddef

from renfield_plus.adif import RECEIVED
from renfield_plus.monitor.geo import lookup
from renfield_plus.n1mm import match_contest

SAME_QSO = 60  # s
MAX_BYTES = 200 * 1024 * 1024
_TAG = re.compile(r"<\s*(EOH|EOR|([A-Z0-9_]+)\s*:\s*(\d+)(?:\s*:[^>]*)?)\s*>", re.IGNORECASE)
_CONTEST = re.compile(r"^Contest Name:\s*(.+?)(?:\s+-\s+\d{4}-\d\d-\d\d)?\s*$", re.IGNORECASE | re.MULTILINE)
# Kolom in DXLOG -> ADIF-velden waar hij in kan staan (de eerste die gevuld is)
_COLUMNS = {
    "SNT": ("RST_SENT",),
    "RCV": ("RST_RCVD",),
    "StationPrefix": ("STATION_CALLSIGN",),
    "Operator": ("OPERATOR", "STATION_CALLSIGN"),
    "QTH": ("QTH",),
    "Name": ("NAME",),
    "Comment": ("COMMENT",),
    "NR": ("SRX", "SRX_STRING"),
    "SentNr": ("STX", "STX_STRING"),
    "Sect": ("ARRL_SECT", "STATE"),
    "Prec": ("PRECEDENCE",),
    "CK": ("CHECK",),
    "ZN": ("CQZ", "ITUZ"),
    "Points": ("APP_N1MM_POINTS", "APP_RENFIELD_POINTS"),
    "IsMultiplier1": ("APP_N1MM_MULT1",),
    "IsMultiplier2": ("APP_N1MM_MULT2",),
    "isMultiplier3": ("APP_N1MM_MULT3",),
    "Power": ("RX_PWR",),
    "WPXPrefix": ("PFX",),
    "Exchange1": ("APP_N1MM_EXCHANGE1", "CLASS"),
    "RadioNR": ("APP_N1MM_RADIO_NR",),
    "Run1Run2": ("APP_N1MM_RUN1RUN2",),
    "IsRunQSO": ("APP_N1MM_ISRUNQSO",),
    "GridSquare": ("GRIDSQUARE",),
    "Continent": ("APP_N1MM_CONTINENT", "CONT"),
    "NetBiosName": ("APP_N1MM_NETBIOSNAME", "APP_RENFIELD_COMPUTER"),
    "CLAIMEDQSO": ("APP_N1MM_CLAIMEDQSO",),
}


class AdifError(ValueError):
    """Het bestand kan niet ingelezen worden; de tekst is voor de gebruiker."""


def _decode(value: str) -> str:
    raw = value.encode("latin-1")
    try:
        return raw.decode("utf-8").strip()
    except UnicodeDecodeError:
        return raw.decode("cp1252", "replace").strip()


def parse(data: bytes) -> tuple[str, list[dict]]:
    """``(contestnaam, records)``; de naam komt uit de kop van N1MM of uit ``CONTEST_ID``."""
    text = data.decode("latin-1")  # lengtes in ADIF tellen bytes
    header, records, record, pos = "", [], {}, 0
    while match := _TAG.search(text, pos):
        pos = match.end()
        kind = match.group(1).upper()
        if kind == "EOH":
            header, records, record = text[: match.start()], [], {}
        elif kind == "EOR":
            if record:
                records.append(record)
            record = {}
        else:
            length = int(match.group(3))
            value = _decode(text[pos : pos + length])
            if value:
                record[match.group(2).upper()] = value
            pos += length
    named = _CONTEST.search(header)
    contest = named.group(1) if named else next((r["CONTEST_ID"] for r in records if "CONTEST_ID" in r), "")
    return contest, records


def _khz(value: str) -> float:
    try:
        return round(float(value.replace(",", ".")) * 1000, 2)  # landinstelling: 14,025
    except ValueError:
        return 0.0


def _mode(record: dict) -> str:
    mode, submode = record.get("MODE", "").upper(), record.get("SUBMODE", "").upper()
    return submode if submode and mode in ("MFSK", "PSK", "DATA", "DIGITALVOICE") else mode


def contact(record: dict, plugin: str) -> dict | None:
    """Een ADIF-record als DXLOG-contact; None als call, tijd, band of mode ontbreekt."""
    call = record.get("CALL", "").upper()
    try:
        clock = record.get("TIME_ON", "")
        moment = datetime.strptime(record.get("QSO_DATE", "") + clock.ljust(6, "0")[:6], "%Y%m%d%H%M%S")
    except ValueError:
        return None
    khz = _khz(record.get("FREQ", ""))
    band = band2banddef(record.get("BAND", "").lower()) or (khz2banddef(khz) if khz else None)
    mode = _mode(record)
    if not call or not clock or band is None or not mode:
        return None
    qso = {column: value for column, names in _COLUMNS.items()
           if (value := next((record[n] for n in names if n in record), None)) is not None}
    if "APP_RENFIELD_RUN" in record:
        qso["IsRunQSO"] = int(record["APP_RENFIELD_RUN"] == "RUN")
    if "Exchange1" in RECEIVED.get(plugin, ()) and "Exchange1" not in qso and "Sect" in qso:
        qso["Exchange1"] = qso["Sect"]
    place = lookup(call) or {}
    qso["CountryPrefix"] = place.get("prefix", "")
    qso.setdefault("Continent", place.get("continent", ""))
    qso.setdefault("ZN", place.get("cq", 0))
    qso.setdefault("WPXPrefix", calculate_wpx_prefix(call))
    stamp = moment.strftime("%Y-%m-%d %H:%M:%S")
    band_mhz = f"{band.band_mhz:g}"
    unique = record.get("APP_N1MM_ID") or uuid.uuid5(uuid.NAMESPACE_OID, f"{stamp} {call} {band_mhz} {mode}").hex
    return {**qso, "TS": stamp, "Call": call, "Freq": khz, "Band": band_mhz, "Mode": mode, "ID": unique}


def _key(contact_: dict) -> tuple:
    mode = str(contact_.get("Mode") or "").upper()
    if mode in ("LSB", "USB", "PH"):
        mode = "SSB"
    elif mode.startswith("CW"):
        mode = "CW"
    try:
        band = float(contact_.get("Band") or 0)
    except ValueError:
        band = 0.0
    return str(contact_.get("Call") or "").upper(), band, mode


def _seconds(stamp) -> float | None:
    try:
        return datetime.fromisoformat(str(stamp)[:19]).timestamp()
    except ValueError:
        return None


def missing(database, contacts: list[dict]) -> list[dict]:
    """De contacten die nog niet in het log van de huidige contest staan."""
    ids, times = set(), {}
    for row in database.fetch_all_contacts_asc():
        ids.add(str(row["ID"]).lower())
        times.setdefault(_key(row), []).append(_seconds(row["TS"]))
    new = []
    for qso in contacts:
        when, same = _seconds(qso["TS"]), times.setdefault(_key(qso), [])
        if qso["ID"].lower() in ids or any(t is not None and abs(t - when) <= SAME_QSO for t in same):
            continue
        ids.add(qso["ID"].lower())
        same.append(when)
        new.append(qso)
    return new


def _choose_contest(app, name: str, records: list[dict]) -> str:
    """De plug-in voor het bestand; zet de contest als er nog geen loopt."""
    plugin = match_contest(name, mode=records[0].get("MODE", "")) or ""
    current = app.database.current_contest
    if not plugin:
        if current and current.upper() != name.upper():
            raise AdifError(f"dit bestand is van {name or 'een onbekende contest'}, maar nu loopt {current}")
        if not name:
            raise AdifError("in dit bestand staat niet welke contest het is")
        app.database.current_contest = name
        return ""
    try:
        wanted = app.handler.load_plugin(plugin).cabrillo_name
    except Exception as error:  # pylint: disable=broad-exception-caught
        raise AdifError(f"contest {plugin} laadt niet ({error})") from error
    if current and current.upper() != wanted.upper():
        raise AdifError(f"dit bestand is van {wanted}, maar nu loopt {current}")
    if not current or app.contest is None:
        app._apply(app.handler.handle(json.dumps({"cmd": "CURRENT_CONTEST", "ContestName": plugin}).encode()))
    return plugin


def load(app, filename: str) -> str:
    """Lees het bestand in en vul het log aan. Geeft de regel voor het schermlog."""
    path = Path(clean_path(filename)).expanduser()
    try:
        if path.stat().st_size > MAX_BYTES:
            raise AdifError("het bestand is te groot")
        name, records = parse(path.read_bytes())
    except OSError as error:
        raise AdifError(error.strerror or str(error)) from error
    if not records:
        raise AdifError("er staan geen QSO's in")
    plugin = _choose_contest(app, name, records)
    contacts = [qso for record in records if (qso := contact(record, plugin)) is not None]
    new = missing(app.database, contacts)
    contest = app.database.current_contest
    with app.database.batch():
        stored = sum(app.database.log_contact({**qso, "ContestName": contest}) for qso in new)
    text = f"{path.name}: {stored} QSO's toegevoegd, {len(contacts) - len(new)} waren er al."
    skipped = len(records) - len(contacts) + len(new) - stored
    return text + (f" {skipped} niet leesbaar." if skipped else "")


def clean_path(filename: str) -> str:
    """Een pad zoals Windows het plakt: met aanhalingstekens, of als ``& 'pad'`` in PowerShell."""
    return filename.strip().removeprefix("& ").strip().strip("\"'").strip()


def newest(folder: Path) -> str:
    """Het nieuwste ADIF-bestand van N1MM in ``folder``, als voorstel; anders leeg."""
    found = []
    try:
        for path in folder.iterdir():
            if path.suffix.lower() == ".adi" and path.is_file():
                with path.open("rb") as file:
                    if b"N1MM" in file.read(300):
                        found.append((path.stat().st_mtime, str(path)))
    except OSError:
        return ""
    return max(found)[1] if found else ""
