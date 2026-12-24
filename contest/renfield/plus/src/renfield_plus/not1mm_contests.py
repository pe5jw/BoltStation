"""Contests die Not1MM wel heeft en het originele Renfield niet.

Overgenomen uit de plug-ins van Not1MM (``not1mm/plugins/<naam>.py``): dupe-regel, multipliers,
score en de Cabrillo-regels. De punten per QSO rekent Not1MM al uit en stuurt het mee; hier
staat wat Renfield over alle werkplekken samen moet tellen. Een multiplier is SQL over het
gezamenlijke log (zoals in ``scoring``), een dupe tussen werkplekken telt één keer.

Waar Not1MM per werkplek iets bijhoudt dat in multi niet klopt (een bonus voor de eerste
QSO's, een vlag ``IsMultiplier``), telt Renfield-plus het opnieuw over het hele log.
"""

from __future__ import annotations

import importlib
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime

from renfield.lib.ham_utility import calculate_wpx_prefix

from renfield_plus.scoring import Mult, count_mults

# ------------------------------------------------------------------ bouwstenen

# {t} is leeg voor een rij uit het log, of "n." voor het nieuwe QSO in een dupe-vraag.
_PH = "('SSB', 'USB', 'LSB', 'AM', 'FM', 'PH')"
_CW = "('CW', 'CW-R')"
MODE_PH_CW_DIGI = f"CASE WHEN {{t}}Mode IN {_PH} THEN 'PH' WHEN {{t}}Mode IN {_CW} THEN 'CW' ELSE 'DIGI' END"
# RSGB 80m CC: PSK, RTTY, telefonie en CW zijn elk een eigen mode
MODE_RSGB = (
    f"CASE WHEN {{t}}Mode IN {_PH} THEN 'PH' WHEN {{t}}Mode IN {_CW} THEN 'CW' "
    "WHEN {t}Mode LIKE 'PSK%' THEN 'PSK' WHEN {t}Mode IN ('RTTY', 'RTTY-R') THEN 'RTTY' ELSE {t}Mode END"
)
# WIA Remembrance: RTTY hoort bij CW
MODE_WIA = f"CASE WHEN {{t}}Mode IN {_PH} THEN 'PH' WHEN {{t}}Mode IN ('CW', 'CW-R', 'RTTY', 'RTTY-R') THEN 'CW' ELSE {{t}}Mode END"
MODE_NORMAL = f"CASE WHEN {{t}}Mode IN {_PH} THEN 'SSB' WHEN {{t}}Mode IN {_CW} THEN 'CW' ELSE {{t}}Mode END"


def period(minutes: int, hour: int = 0, minute: int = 0) -> str:
    """Het tijdvak van ``minutes`` minuten waarin het QSO valt, gerekend vanaf hour:minute UTC."""
    return f"CAST((strftime('%s', {{t}}TS) - {hour * 3600 + minute * 60}) / {minutes * 60} AS INTEGER)"


def _sql(template: str, prefix: str = "") -> str:
    return template.replace("{t}", prefix)


def _ts() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%d %H:%M:%S")


def own_wpx(app) -> str:
    return calculate_wpx_prefix(str((app.station or {}).get("Call", "") or "").upper()).upper()


def _quote(text: str) -> str:
    return "'" + str(text).replace("'", "''") + "'"


def _rows(app, columns: str) -> list:
    """Rijen van de actieve contest met ``P`` = de punten na dupes tussen werkplekken."""
    db = app.database
    return db.exec_sql_mult(
        f"select {columns}, {db._scoring_points()} as P from dxlog "  # noqa: S608 - vaste kolommen
        f"where ContestName = {_quote(db.current_contest)} COLLATE NOCASE order by TS, rowid;"
    )


def points(app) -> int:
    return int((app.database.fetch_points() or {}).get("Points") or 0)


# ------------------------------------------------------------- Cabrillo-regels

def cab_mode(mode, fm: str = "PH", digital: str = "DG") -> str:
    """Zoals ``default_cabrillo_mode`` in Not1MM; sommige contests schrijven FM of RY."""
    mode = str(mode or "").upper()
    if mode in ("SSB", "USB", "LSB", "AM", "PH"):
        return "PH"
    if mode == "FM":
        return fm
    if mode in ("CW", "CW-R"):
        return "CW"
    if mode in ("RTTY", "RTTY-R"):
        return "RY"
    if mode.startswith("PSK") and digital == "DG":
        return "PS"
    return digital if mode else ""


def head(qso: dict, mode: str, frequency: str | None = None) -> str:
    ts = str(qso.get("TS", ""))
    if frequency is None:
        frequency = str(round(float(qso.get("Freq", 0) or 0))).rjust(5)
    return f"QSO: {frequency} {mode} {ts[:10]} {ts[11:13]}{ts[14:16]} {str(qso.get('StationPrefix', '') or '').ljust(13)}"


def _s(qso: dict, key: str, default="") -> str:
    value = qso.get(key, default)
    return str(default if value is None else value)


def standard_line(qso: dict, _app=None, fm: str = "PH", digital: str = "DG") -> str:
    """De standaardregel van Not1MM: RST en volgnummer, verzonden en ontvangen."""
    return (f"{head(qso, cab_mode(qso.get('Mode'), fm, digital))} {_s(qso, 'SNT').ljust(3)} "
            f"{_s(qso, 'SentNr').ljust(6)} {_s(qso, 'Call').ljust(13)} {_s(qso, 'RCV').ljust(3)} "
            f"{_s(qso, 'NR').ljust(6)}")


def serial3_line(qso: dict, _app=None, digital: str = "DG", received_default: str = "0") -> str:
    """Volgnummers drie cijfers breed (TTC, Trans Tasman, John Moyle, WIA)."""
    return (f"{head(qso, cab_mode(qso.get('Mode'), digital=digital))} {_s(qso, 'SNT').ljust(3)} "
            f"{_s(qso, 'SentNr', '0').rjust(3, '0').ljust(6)} {_s(qso, 'Call').ljust(13)} "
            f"{_s(qso, 'RCV').ljust(3)} {_s(qso, 'NR', received_default).rjust(3, '0').ljust(6)}")


def agcw_line(qso: dict, app=None) -> str:
    number = _s(qso, "NR").ljust(6)
    line = standard_line(qso, app)
    return f"{line[: -len(number)]}{number.replace('/', ' ')}"


def cq_vhf_line(qso: dict, _app=None) -> str:
    frequency = str(round(float(qso.get("Freq", 0) or 0) / 1000)).rjust(4)
    return (f"{head(qso, cab_mode(qso.get('Mode'), fm='FM'), frequency)} {_s(qso, 'SentNr').ljust(6)} "
            f"{_s(qso, 'Call').ljust(13)} {_s(qso, 'NR').ljust(6)}")


def schwaben_line(qso: dict, _app=None) -> str:
    received = f"{_s(qso, 'NR').strip()} {_s(qso, 'Exchange1').strip()}".strip()
    return (f"{head(qso, cab_mode(qso.get('Mode')))} {_s(qso, 'SNT').ljust(3)} {_s(qso, 'SentNr').strip().ljust(12)} "
            f"{_s(qso, 'Call').ljust(13)} {_s(qso, 'RCV').ljust(3)} {received.ljust(12)}")


def square_line(qso: dict, _app=None) -> str:
    """FD-SRR, VHF-TOUR en NAC: met de ontvangen locator."""
    return (f"{head(qso, cab_mode(qso.get('Mode'), fm='FM'))} {_s(qso, 'SNT').ljust(3)} "
            f"{_s(qso, 'SentNr').upper().ljust(6)} {_s(qso, 'Call').ljust(13)} {_s(qso, 'RCV').ljust(3)} "
            f"{_s(qso, 'NR').ljust(6)} {_s(qso, 'Exchange1').ljust(6)}")


_JMMFD_FREQ = {
    "1.8": "1800", "3.5": "3500", "7.0": "7000", "14.0": "14000", "21.0": "21000", "28.0": "28000",
    "50.0": "50", "70.0": "70", "144.0": "144", "222.0": "222", "432.0": "432", "902.0": "902",
    "1296.0": "1.2G", "2300.0": "2.3G", "3300.0": "3.4G", "5650.0": "5.7G", "10000.0": "10G",
    "24000.0": "24G", "47000.0": "47G", "75500.0": "75G", "119980.0": "119G", "134000.0": "134G",
    "241000.0": "241G",
}


def jmmfd_line(qso: dict, app=None) -> str:
    try:
        band = str(float(qso.get("Band", 0) or 0))
    except (TypeError, ValueError):
        band = ""
    frequency = _JMMFD_FREQ.get(band, str(round(float(qso.get("Freq", 0) or 0))).rjust(5))
    line = serial3_line(qso, app)
    return head(qso, cab_mode(qso.get("Mode")), frequency) + line[len(head(qso, cab_mode(qso.get("Mode")))):]


def sprint_name_loc(app) -> tuple[str, str]:
    """Naam en plaats uit de verzonden uitwisseling (NA Sprint)."""
    settings, station = app.contest_settings or {}, app.station or {}
    tokens = [t for t in str(settings.get("SentExchange", "")).upper().split() if t.isalnum() and not t.isdigit()]
    name = tokens[0] if tokens else str(station.get("Name", "")).split(" ")[0].upper()
    loc = tokens[-1] if len(tokens) > 1 else str(station.get("State", "")).upper()
    aliases = {"NF": "NL", "LB": "NL", "NFL": "NL", "PQ": "QC", "QU": "QC", "PEI": "PE", "YU": "YT", "NWT": "NT"}
    return name, aliases.get(loc.strip(), loc.strip())


def sprint_line(qso: dict, app) -> str:
    name, loc = sprint_name_loc(app)
    return (f"{head(qso, cab_mode(qso.get('Mode')))} {_s(qso, 'SentNr').rjust(4)} {name.ljust(10)} {loc.ljust(3)} "
            f"{_s(qso, 'Call').ljust(13)} {_s(qso, 'NR').rjust(4)} {_s(qso, 'Name').upper().ljust(10)} "
            f"{_s(qso, 'Sect').upper().ljust(3)}").rstrip()


def ssa_line(qso: dict, _app=None) -> str:
    return (f"{head(qso, cab_mode(qso.get('Mode')))} {_s(qso, 'SNT').ljust(3)} {_s(qso, 'SentNr', '0').zfill(3)} "
            f"{_s(qso, 'GridSquare').ljust(6)} {_s(qso, 'Call').ljust(13)} {_s(qso, 'RCV').ljust(3)} "
            f"{_s(qso, 'NR', '0').zfill(3)} {_s(qso, 'Exchange1')}")


# ------------------------------------------------------------------- definitie

@dataclass(frozen=True)
class Contest:
    """Een contest uit Not1MM, zoals Renfield-plus hem telt."""

    title: str
    cabrillo: str
    mode: str = "BOTH"
    dupe: int = 2  # 1 contest, 2 band, 3 band+mode, 4 geen, 5 eigen regel (scope/window)
    mults: tuple[Mult, ...] = ()
    score: Callable[[object, int, int], int] | None = None  # (app, punten, mults); anders punten x mults
    scope: tuple[str, ...] = ()  # dupe 5: SQL-sjablonen met {t}; zelfde call en dezelfde waarden = dupe
    window_hours: float = 0  # dupe 5: binnen zoveel uur na een eerder QSO in de scope
    qso_line: Callable[[dict, object], str] | None = standard_line
    header: str = "standard"  # of "address" (RSGB, SSA)
    grid_line: bool = True
    name_for: Callable[[object], str] | None = None
    category_for: Callable[[object], str] | None = None
    location_for: Callable[[object], str] | None = None
    location_fallback: str = ""
    extra: dict = field(default_factory=dict)

    # ---------------------------------------------------- Cabrillo-kop

    def contest_name(self, app) -> str:
        return self.name_for(app) if self.name_for else self.cabrillo

    def category_mode(self, app) -> str:
        if self.category_for:
            return self.category_for(app)
        value = (app.contest_settings or {}).get("ModeCategory", "")
        return "MIXED" if value in ("SSB+CW", "SSB+CW+FM", "SSB+CW+DIGITAL", "BOTH") else value

    def location(self, app) -> str:
        if self.location_for:
            return self.location_for(app)
        return (app.station or {}).get("ARRLSection", "") or self.location_fallback

    # ---------------------------------------------------------- dupes

    def dupe_scope(self) -> str:
        return ", ".join(["upper(Call)", *(_sql(e) for e in self.scope)]) if self.scope else ""

    def is_dupe(self, app, data: dict) -> bool:
        """Het QSO uit een ISDUPE-pakket tegen het log van alle werkplekken."""
        call = str(data.get("Call", "") or "").upper()
        if not call:
            return False
        settings = app.contest_settings or {}
        new = (data.get("TS") or _ts(), call, data.get("Band", ""), data.get("Mode", ""),
               str(data.get("SentNr") or settings.get("SentExchange", "") or "").upper())
        same = " AND ".join(f"({_sql(e, 'd.')}) = ({_sql(e, 'n.')})" for e in self.scope) or "1"
        rows = app.database._many(
            "select max(d.TS) as last, count(*) as n from DXLOG d, "  # noqa: S608 - vaste sjablonen
            "(select ? as TS, ? as Call, ? as Band, ? as Mode, ? as SentNr) n "
            f"where d.ContestName = ? COLLATE NOCASE AND upper(d.Call) = n.Call AND {same};",
            (*new, app.database.current_contest),
        )
        row = rows[0] if rows else {}
        if not row or not row.get("n"):
            return False
        if self.window_hours:
            last = datetime.strptime(str(row["last"])[:19], "%Y-%m-%d %H:%M:%S")
            now = datetime.strptime(str(new[0])[:19], "%Y-%m-%d %H:%M:%S")
            return abs((now - last).total_seconds()) < self.window_hours * 3600
        return True

    # -------------------------------------------------------- telling

    def count_mults(self, app) -> int:
        return count_mults(app, self) if self.mults else 0

    def calc_score(self, app) -> int:
        pts, mults = points(app), self.count_mults(app)
        if self.score:
            return int(self.score(app, pts, mults))
        return pts * mults if self.mults else pts


# ------------------------------------------------------------ eigen tellingen

def _score_points(_app, pts, _mults):
    return pts


def _score_cqws(_app, pts, mults):
    return pts * (1 + mults)  # reglement: punten x (1 + multipliers)


def _score_es_manual_key(app, pts, mults):
    try:
        own = 3 * int(str((app.station or {}).get("LicenseClass", "")).strip()[:2])
    except ValueError:
        own = 3
    return (pts + own) * mults


_VK_ZL = "(WPXPrefix LIKE 'VK%' OR WPXPrefix LIKE 'ZL%' OR WPXPrefix LIKE 'ZK%' OR WPXPrefix LIKE 'ZM%')"


def _score_trans_tasman(app, _pts, _mults):
    """Per blok van twee uur: QSO's met VK/ZL x verschillende (band, prefix); opgeteld."""
    qsos: dict = {}
    mults: dict = {}
    block = _sql(period(120, 8))
    for row in _rows(app, f"Band, WPXPrefix, {block} as B, {_VK_ZL} as vkzl"):
        if not row.get("vkzl") or not row.get("P"):
            continue
        qsos[row["B"]] = qsos.get(row["B"], 0) + 1
        mults.setdefault(row["B"], set()).add((row.get("Band"), row.get("WPXPrefix")))
    return sum(qsos[b] * len(mults.get(b, ())) for b in qsos)


def _score_beru(app, _pts, _mults):
    """Not1MM geeft 20 bonuspunten aan de eerste drie geldige QSO's per band; per werkplek.

    Over alle werkplekken samen: de bonus van de werkplekken eraf, en opnieuw voor de eerste
    drie QSO's met punten per band in het hele log.
    """
    total, per_band = 0, {}
    for row in _rows(app, "Band, coalesce(IsMultiplier2, 0) as bonus"):
        pts = int(row.get("P") or 0)
        if pts and row.get("bonus"):
            pts -= 20
        if pts > 0:
            seen = per_band.get(row["Band"], 0)
            if seen < 3:
                pts += 20
            per_band[row["Band"]] = seen + 1
        total += max(pts, 0)
    return total


def _score_wia(app, _pts, _mults):
    """Zelfde call, band en mode telt opnieuw na drie uur (eigen dupe-regel)."""
    last: dict = {}
    total = 0
    mode = _sql(MODE_WIA)
    for row in _rows(app, f"upper(Call) as C, Band, {mode} as M, TS, Points"):
        pts = int(row.get("Points") or 0)
        if not pts:
            continue
        key = (row["C"], row["Band"], row["M"])
        when = datetime.strptime(str(row["TS"])[:19], "%Y-%m-%d %H:%M:%S")
        if key in last and (when - last[key]).total_seconds() < 3 * 3600:
            continue
        last[key] = when
        total += pts
    return total


# ------------------------------------------------------------------- multipliers

_AGCW_MEMBER = (
    "CASE WHEN NR LIKE '%/%/%' THEN "
    "substr(substr(NR, instr(NR, '/') + 1), instr(substr(NR, instr(NR, '/') + 1), '/') + 1) END"
)
_AGCW = (Mult(f"CASE WHEN ({_AGCW_MEMBER}) GLOB '[0-9]*' AND NOT ({_AGCW_MEMBER}) GLOB '*[^0-9]*' "
              f"THEN {_AGCW_MEMBER} END"),)
_ES_REGIONS = "('HM', 'HR', 'IV', 'JG', 'JR', 'LN', 'LV', 'PL', 'PU', 'RP', 'SR', 'TA', 'TL', 'VC', 'VO', 'VP')"
_SQUARES = (Mult("CASE WHEN length(Exchange1) >= 4 THEN upper(substr(Exchange1, 1, 4)) END", "contest"),)


def _es_digit(app) -> str:
    return f"CASE WHEN CountryPrefix = 'ES' AND WPXPrefix <> {_quote(own_wpx(app))} THEN substr(WPXPrefix, 3, 1) END"


def _am_russian(app) -> bool:
    return bool(re.match(r"^(R|U[A-I])", str((app.station or {}).get("Call", "") or "").upper()))


def _rda_country(app) -> str:
    return "CASE WHEN Call NOT LIKE '%/MM%' THEN CountryPrefix END" if _am_russian(app) else "NULL"


def _cq_vhf_name(app) -> str:
    return "CQ-VHF-DIGI" if (app.contest_settings or {}).get("ModeCategory", "") == "DIGITAL" else "CQ-VHF-SSBCW"


def _cq_vhf_category(app) -> str:
    mapping = {"MIXED": "MIXED", "CW": "CW", "PHONE": "SSB", "RTTY": "DG", "DIGITAL": "DG", "SSB": "SSB",
               "FM": "FM", "SSB+CW": "MIXED", "SSB+CW+DIGITAL": "MIXED", "PSK": "DG"}
    value = str((app.contest_settings or {}).get("ModeCategory", ""))
    return mapping.get(value.upper(), value)


_PERIOD_BAND_MODE = ("{t}Band", MODE_NORMAL)

# De naam is die van de plug-in in Not1MM (die stuurt hem in NEWDB/CURRENT_CONTEST).
CONTESTS: dict[str, Contest] = {
    "agcw_qrp": Contest("AGCW QRP", "AGCW-QRP", "CW", 2, _AGCW, qso_line=agcw_line),
    "cq_ww_vhf": Contest(
        "CQ WW VHF", "CQ-VHF-SSBCW", "BOTH", 5,
        (Mult("CASE WHEN typeof(NR) = 'text' THEN NR || ':' || SentNr END"),),
        scope=("{t}Band", "upper({t}SentNr)"), qso_line=cq_vhf_line, name_for=_cq_vhf_name,
        category_for=_cq_vhf_category, location_fallback="DX",
    ),
    "cqws": Contest(
        "CQ WORLD SCOUT", "CQWS", "BOTH", 2,
        (Mult("CASE WHEN Points > 0 THEN NR END"), Mult("CountryPrefix", "contest")), score=_score_cqws,
    ),
    "darc_schwaben": Contest("DARC SCHWABEN", "Schwaben Contest", "BOTH", 3, qso_line=schwaben_line),
    "dxpedition": Contest("DX-Pedition", "DX-Pedition", "BOTH", 4, qso_line=None),
    "es_field_day": Contest(
        "ES FIELD DAY", "ES-FIELD-DAY", "BOTH", 5,
        (Mult(f"CASE WHEN CountryPrefix = 'ES' AND NR GLOB '*[A-Z]*' AND substr(NR, -2) IN {_ES_REGIONS} "
              "THEN substr(NR, -2) END", "band+mode"),),
        scope=(*_PERIOD_BAND_MODE, period(30)),
    ),
    "es_ll_kv": Contest(
        "ES LL KV", "ES-LL-KV", "BOTH", 5, (Mult(_es_digit, "band+mode"),), score=_score_points,
        scope=(*_PERIOD_BAND_MODE, period(15)),
    ),
    "es_manual_key": Contest(
        "ES MANUAL KEY", "ES-MANUAL-KEY", "CW", 5, (Mult(_es_digit, "band+mode"),), score=_score_es_manual_key,
        scope=(*_PERIOD_BAND_MODE, period(15)),
    ),
    "fd_srr": Contest("FD-SRR", "FD-SRR", "BOTH", 2, _SQUARES, score=_score_points, qso_line=square_line),
    "john_moyle_field_day": Contest(
        "John Moyle Field Day", "WIA-JMMFD", "BOTH", 5,
        (Mult("CASE WHEN CountryPrefix IN ('VK', 'ZL', 'P2') AND WPXPrefix <> '' AND Mode IN ('SSB', 'USB', "
              "'LSB', 'AM', 'FM', 'CW') THEN WPXPrefix || ':' || CASE WHEN Mode IN ('SSB', 'USB', 'LSB', 'AM', "
              f"'FM') THEN 'PH' ELSE 'CW' END || ':' || {_sql(period(180, 1))} END"),),
        scope=("{t}Band", MODE_PH_CW_DIGI, period(180, 1)), qso_line=jmmfd_line,
    ),
    "na_sprint_cw": Contest(
        "NA SPRINT CW", "NA-SPRINT-CW", "CW", 2,
        (Mult("CASE WHEN Points > 0 AND Exchange1 <> '' THEN Exchange1 END", "contest"),),
        qso_line=sprint_line, location_for=lambda app: sprint_name_loc(app)[1], category_for=lambda _app: "CW",
    ),
    "na_sprint_rtty": Contest(
        "NA SPRINT RTTY", "NA-SPRINT-RTTY", "RTTY", 2,
        (Mult("CASE WHEN Points > 0 AND Exchange1 <> '' THEN Exchange1 END", "contest"),),
        qso_line=sprint_line, location_for=lambda app: sprint_name_loc(app)[1], category_for=lambda _app: "RTTY",
    ),
    "nac_vhf": Contest("NAC VHF", "NAC", "BOTH", 1, _SQUARES, score=_score_points, qso_line=square_line),
    "randomgram": Contest("RandomGram", "RANDOMGRAM", "CW", 4, qso_line=None),
    "rda_contest": Contest(
        "RDA Contest", "RDAC", "BOTH", 3,
        (Mult("CASE WHEN CountryPrefix IN ('UA', 'UA9', 'UA2') AND NR <> '' THEN NR END", "contest"),
         Mult(_rda_country)),
    ),
    "rsgb_80m_cc": Contest(
        "RSGB 80M CC", "RSGB-80M-CC", "CW", 5, scope=(MODE_RSGB,), header="address",
    ),
    "rsgb_commonwealth_beru": Contest(
        "RSGB Commonwealth BERU", "RSGB-COMMONWEALTH", "CW", 2, score=_score_beru, grid_line=False,
    ),
    "ssa_mt_cw": Contest(
        "SSA MT CW", "SSA-MT-CW", "CW", 2,
        (Mult("CASE WHEN typeof(Exchange1) = 'text' AND length(Exchange1) >= 4 THEN upper(substr(Exchange1, 1, 4)) END"),),
        qso_line=ssa_line, header="address", category_for=lambda app: (app.contest_settings or {}).get("ModeCategory", ""),
    ),
    "ssa_mt_ssb": Contest(
        "SSA MT SSB", "SSA-MT-SSB", "SSB", 2,
        (Mult("CASE WHEN typeof(Exchange1) = 'text' AND length(Exchange1) >= 4 THEN upper(substr(Exchange1, 1, 4)) END"),),
        qso_line=ssa_line, header="address", category_for=lambda app: (app.contest_settings or {}).get("ModeCategory", ""),
    ),
    "ta_vhf_uhf_contest": Contest(
        "TA VHF UHF", "TA-VHF-UHF", "BOTH", 3, qso_line=lambda qso, app: standard_line(qso, app, fm="FM"),
    ),
    "trans_tasman": Contest(
        "Trans Tasman", "WIA-TRANS TASMAN", "BOTH", 5,
        (Mult(f"CASE WHEN {_VK_ZL} THEN WPXPrefix || ':' || {_sql(period(120, 8))} END"),),
        score=_score_trans_tasman, scope=("{t}Band", MODE_PH_CW_DIGI, period(120, 8)), qso_line=serial3_line,
    ),
    "ttc_spcwc": Contest(
        "TTC - Tuesday's Telegraphy Contest", "TTC-SPCWC", "CW", 5, (Mult("upper(Call)", "contest"),),
        scope=(*_PERIOD_BAND_MODE, period(15)), qso_line=serial3_line,
    ),
    "vhf_tour": Contest(
        "VHF-TOUR", "VHF-TOUR", "BOTH", 5, _SQUARES, score=_score_points, scope=("{t}Band", period(60)),
        qso_line=square_line,
    ),
    "wia_remembrance": Contest(
        "WIA REMEMBRANCE", "WIA-REMEMBRANCE", "BOTH", 5, score=_score_wia, scope=("{t}Band", MODE_WIA),
        window_hours=3, qso_line=lambda qso, app: serial3_line(qso, app, digital="RY", received_default=""),
    ),
}


def load(name: str):
    """Een eigen kopie van ``plus_plugin`` met deze contest erin."""
    definition = CONTESTS[name]
    template = importlib.import_module("renfield_plus.plus_plugin")
    module = importlib.util.module_from_spec(template.__spec__)
    template.__spec__.loader.exec_module(module)
    module.contest = definition
    module.name = definition.title
    module.cabrillo_name = definition.cabrillo
    module.mode = definition.mode
    module.dupe_type = definition.dupe
    module.dupe_scope = definition.dupe_scope()
    module.show_mults = lambda app, rtc=None: definition.count_mults(app)
    module.calc_score = definition.calc_score
    module.get_points = points
    return module
