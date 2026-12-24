"""Sjabloon-plug-in voor contests die Not1MM wel heeft en het originele Renfield niet.

``scoring.load_contest`` laadt per contest een eigen kopie van deze module en zet daarin naam,
dupe-regel, telling en de vorm van de Cabrillo-regels (zie ``not1mm_contests``). De functies
hebben dezelfde vorm als die van een Renfield-plug-in: ze krijgen de app mee.
"""

# pylint: disable=invalid-name

from __future__ import annotations

import datetime
from pathlib import Path

from renfield.lib.plugin_common import gen_adif, get_points  # noqa: F401 - Renfield roept get_points aan
from renfield.lib.version import __version__

name = ""
cabrillo_name = ""
mode = "BOTH"
dupe_type = 2
dupe_scope = ""  # bij dupe_type 5: SQL waarover een QSO maar één keer telt
# Door scoring._install gezet:
contest = None  # de definitie (not1mm_contests.Contest)


def show_qso(self):
    result = self.database.fetch_qso_count()
    return int((result or {}).get("qsos", 0) or 0)


def show_mults(self, rtc=None):
    return 0


def calc_score(self):
    return int((self.database.fetch_points() or {}).get("Points") or 0)


def just_points(self):
    return calc_score(self)


def plus_check_dupe(self, data: dict) -> bool:
    """ISDUPE bij dupe_type 5: de regel van de contest, over het log van alle werkplekken."""
    return bool(contest and contest.is_dupe(self, data))


def adif(self):
    gen_adif(self, cabrillo_name, cabrillo_name)


def output_cabrillo_line(line_to_output, ending, file_descriptor, file_encoding):
    print(line_to_output.encode(file_encoding, errors="ignore").decode(), end=ending, file=file_descriptor)


def _header(self) -> list[str]:
    """De kop zoals Not1MM hem voor deze contest schrijft."""
    station, settings = self.station or {}, self.contest_settings or {}
    style = contest.header if contest else "standard"
    lines = ["START-OF-LOG: 3.0", f"CREATED-BY: Not1MM v{__version__}",
             f"CONTEST: {contest.contest_name(self) if contest else cabrillo_name}"]
    if station.get("Club", ""):
        lines.append(f"CLUB: {station.get('Club', '').upper()}")
    lines.append(f"CALLSIGN: {station.get('Call', '')}")
    if style == "standard":
        lines.append(f"LOCATION: {contest.location(self) if contest else station.get('ARRLSection', '')}")
    lines += [
        f"CATEGORY-OPERATOR: {settings.get('OperatorCategory', '')}",
        f"CATEGORY-ASSISTED: {settings.get('AssistedCategory', '')}",
        f"CATEGORY-BAND: {settings.get('BandCategory', '')}",
        f"CATEGORY-MODE: {contest.category_mode(self) if contest else settings.get('ModeCategory', '')}",
    ]
    if style == "standard":
        lines.append(f"CATEGORY-TRANSMITTER: {settings.get('TransmitterCategory', '')}")
    if settings.get("OverlayCategory", "") != "N/A":
        lines.append(f"CATEGORY-OVERLAY: {settings.get('OverlayCategory', '')}")
    if not contest or contest.grid_line:
        lines.append(f"GRID-LOCATOR: {station.get('GridSquare', '')}")
    lines += [f"CATEGORY-POWER: {settings.get('PowerCategory', '')}", f"CLAIMED-SCORE: {calc_score(self)}"]
    ops = ""
    for op in self.database.get_ops():
        ops += f"{op.get('Operator', '')}, "
    if station.get("Call", "") not in ops:
        ops += f"@{station.get('Call', '')}"
    else:
        ops = ops.rstrip(", ")
    lines += [f"OPERATORS: {ops}", f"NAME: {station.get('Name', '')}"]
    if style == "standard":
        lines += [
            f"ADDRESS: {station.get('Street1', '')}",
            f"ADDRESS-CITY: {station.get('City', '')}",
            f"ADDRESS-STATE-PROVINCE: {station.get('State', '')}",
            f"ADDRESS-POSTALCODE: {station.get('Zip', '')}",
            f"ADDRESS-COUNTRY: {station.get('Country', '')}",
            f"EMAIL: {station.get('Email', '')}",
        ]
    else:  # RSGB en SSA: alles op ADDRESS-regels
        lines += [f"ADDRESS: {station.get(key, '')}" for key in ("Street1", "City", "Zip", "Country", "Email")]
    lines += [f"SOAPBOX: {line}" for line in str(settings.get("Soapbox", "") or "").splitlines()]
    return lines


def cabrillo_lines(self) -> list[str]:
    """Het hele Cabrillo-bestand als regels (los te testen)."""
    lines = _header(self)
    for qso in self.database.fetch_all_contacts_asc():
        lines.append(contest.qso_line(qso, self))
    lines.append("END-OF-LOG:")
    return lines


def cabrillo(self, file_encoding):
    if contest is None or contest.qso_line is None:
        self.log_info(f"{name}: deze contest heeft geen Cabrillo-log (ook niet in Not1MM).")
        return
    date_time = datetime.datetime.now().astimezone().strftime("%Y-%m-%d_%H-%M-%S")
    filename = f"{Path.home()}/{str((self.station or {}).get('Call', '')).upper()}_{cabrillo_name}_{date_time}.log"
    self.log_info(f"Saving log to:{filename}")
    try:
        with open(filename, "w", encoding=file_encoding, newline="") as file_descriptor:
            for line in cabrillo_lines(self):
                output_cabrillo_line(line, "\r\n", file_descriptor, file_encoding)
    except OSError as error:
        self.log_info(f"Error saving log: {error}")
