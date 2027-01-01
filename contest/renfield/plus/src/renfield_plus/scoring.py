"""Scoretelling volgens het contestreglement, bovenop de plug-ins van het origineel.

Renfield krijgt van elke werkplek de punten per QSO, maar moet zelf over alle werkplekken
heen tellen: dubbele QSO's één keer en elke multiplier één keer. Een plug-in die dat via de
vlag ``IsMultiplier`` doet, telt te veel: elke werkplek zet die vlag voor zijn eigen eerste
QSO. Daarom staat hier per contest wat een multiplier is, als SQL over het gezamenlijke log.

``load_contest`` geeft een eigen kopie van de plug-in, met de naam, de dupe-regel en de
telling uit ``RULES``. Cabrillo en de rest blijven van het origineel. Een contest die niet in
``RULES`` staat, werkt ongewijzigd.

De regels zijn nagerekend door ``contest/simulator``; pas ze daar en hier samen aan.
"""

from __future__ import annotations

import importlib.util
import re
from collections.abc import Callable
from dataclasses import dataclass

from renfield_plus import cabrillo
from renfield_plus.db import MODE_GROUP as MODE

# ---------------------------------------------------------------- bouwstenen

_MM = "Call LIKE '%/MM'"
_TEXT = "typeof(NR) = 'text' AND trim(NR) <> ''"
_NR = "upper(trim(NR))"

# Landenlijsten. cty.dat geeft de WAE-landen een eigen prefix; de DXCC-lijst kent die niet.
DXCC_LIST = (
    f"CASE WHEN {_MM} THEN NULL "
    "WHEN Call LIKE '4U1V%' THEN 'OE' "
    "WHEN CountryPrefix IN ('IT9', 'IG9', 'IH9') THEN 'I' "
    "WHEN CountryPrefix = 'TA1' THEN 'TA' "
    "WHEN CountryPrefix = 'GM/s' THEN 'GM' "
    "WHEN CountryPrefix = 'JW/b' THEN 'JW' "
    "ELSE NULLIF(CountryPrefix, '') END"
)
# De CQ-contests: DXCC, WAE en IG9/IH9.
CQ_LIST = (
    f"CASE WHEN {_MM} THEN NULL "
    "WHEN Call LIKE '4U1V%' THEN '4U1V' "
    "WHEN Call LIKE 'IG9%' OR Call LIKE 'IH9%' THEN 'IG9' "
    "ELSE NULLIF(CountryPrefix, '') END"
)
# DXCC en WAE.
WAE_LIST = (
    f"CASE WHEN {_MM} THEN NULL "
    "WHEN Call LIKE '4U1V%' THEN '4U1V' "
    "WHEN CountryPrefix IN ('IG9', 'IH9') THEN 'I' "
    "ELSE NULLIF(CountryPrefix, '') END"
)
ZONE = "NULLIF(NULLIF(ZN, 0), '')"

_UKEI = "('G', 'GD', 'GI', 'GJ', 'GM', 'GM/s', 'GU', 'GW', 'EI')"
_WVE = "('K', 'VE')"
_WVE_ALL = "('K', 'VE', 'KL', 'KH6', 'KP4', 'KP2', 'KH2')"
_SPAIN = "('EA', 'EA6', 'EA8', 'EA9')"
_SCANDINAVIA = "('JW', 'JX', 'LA', 'OH', 'OH0', 'OJ0', 'OX', 'OY', 'OZ', 'SM', 'TF')"


def _when(condition: str, key: str) -> str:
    return f"CASE WHEN {condition} THEN {key} END"


def _received(countries: str) -> str:
    """De ontvangen letters (provincie, kanton, ...) van stations uit deze landen."""
    return _when(f"CountryPrefix IN {countries} AND {_TEXT}", _NR)


def _dxcc_except(countries: str) -> str:
    return _when(f"CountryPrefix NOT IN {countries}", DXCC_LIST)


# ------------------------------------------------------------- eigen station

_SIDES = {
    "DL": r"D[A-R]\d",
    "F": r"(F|T[HKMOPQVWX])\d",
    "JA": r"(J[A-S]|7[J-N]|8[J-N])\d",
    "LZ": r"LZ\d",
    "SP": r"(SP|SQ|SN|SO|SR|HF|3Z)\d",
    # zonder Alaska, Hawaii, Puerto Rico en andere eilanden
    "WVE": r"((A[A-K]|[KNW](?![HLP]\d)[A-Z]?)\d|(V[A-GOXY]|C[F-K]|C[YZ]|X[J-O])\d)",
    "US_ISLAND": r"[AKNW][HLP]\d",
    "SCANDINAVIA": r"(JW|JX|L[A-N]|O[F-J]|O[U-Z]|XP|5[PQ]|[78]S|S[A-M]|TF)\d",
}


def entrant_is(app, *sides: str) -> bool:
    """Zit het eigen station in een van deze gebieden? Op de roepnaam."""
    station = getattr(app, "station", None) or {}
    call = str(station.get("Call", "") or "").upper().strip()
    first, _, rest = call.partition("/")
    if rest and len(first) < len(rest) and len(first) <= 4:  # LA/G3XYZ zit in LA
        call = first if first[-1:].isdigit() else f"{first}0"
    return any(re.match(_SIDES[side], call) for side in sides)


# -------------------------------------------------------------------- regels


@dataclass(frozen=True)
class Mult:
    """Eén soort multiplier: ``key`` (SQL, NULL telt niet) telt één keer per ``per``."""

    key: str | Callable[[object], str]
    per: str = "band"  # "band", "band+mode", "mode" of "contest"


@dataclass(frozen=True)
class Rule:
    """Wat er voor een contest anders is dan in de plug-in van het origineel."""

    cabrillo: str = ""  # naam waaronder Not1MM de QSO's opslaat
    dupe: int = 0  # 1 per contest, 2 per band, 3 per band en mode
    mults: tuple[Mult, ...] = ()
    factor: Callable[[object], float] | None = None  # score = punten x factor, zonder mults
    template: str = ""  # plug-in die Renfield wel heeft, voor de Cabrillo
    title: str = ""
    mode: str = ""


def _arrl_dx(app) -> str:
    if entrant_is(app, "WVE"):
        return _when("Points > 0", _dxcc_except(_WVE))
    return _when(f"Points > 0 AND CountryPrefix IN {_WVE}", _NR)


def _arrl_160_country(app) -> str:
    if entrant_is(app, "WVE", "US_ISLAND"):
        return _dxcc_except(_WVE_ALL)
    return "NULL"


def _sac(app) -> str:
    if entrant_is(app, "SCANDINAVIA"):
        return _when("Points > 0", DXCC_LIST)
    # Het eerste cijfer van de prefix: OZ150A is OZ1; zonder cijfer is het 0.
    return _when(
        f"({DXCC_LIST}) IN {_SCANDINAVIA}",
        f"({DXCC_LIST}) || ':' || coalesce(nullif(substr(WPXPrefix, 3, 1), ''), '0')",
    )


def _spdx(app) -> str:
    return _dxcc_except("('SP')") if entrant_is(app, "SP") else _received("('SP')")


def _lz(app) -> str:
    return DXCC_LIST if entrant_is(app, "LZ") else _received("('LZ')")


def _wag(app) -> str:
    if entrant_is(app, "DL"):
        return CQ_LIST
    # De eerste letter, ook van een speciale DOK als 60CHILD; NM telt niet.
    return _when(
        f"CountryPrefix = 'DL' AND {_TEXT} AND {_NR} <> 'NM'",
        f"substr(ltrim({_NR}, '0123456789'), 1, 1)",
    )


def _ref_country(app) -> str:
    if entrant_is(app, "F"):
        return _when("CountryPrefix NOT LIKE 'F%' AND CountryPrefix <> 'TK'", DXCC_LIST)
    return "NULL"


_JAPAN = "('JA', 'JD/m', 'JD/o')"  # JD1 hoort bij Japan (regel 6)


def _jidx_country(app) -> str:
    return _dxcc_except(_JAPAN) if entrant_is(app, "JA") else "NULL"


def _jidx_other(app) -> str:
    if entrant_is(app, "JA"):
        # De ontvangen zone: die van de landenlijst klopt niet voor bv. N8BJQ/4.
        return _when(f"CountryPrefix NOT IN {_JAPAN} AND {_NR} <> ''", f"CAST({_NR} AS INTEGER)")
    return _when(f"CountryPrefix IN {_JAPAN} AND Points > 0", _NR)


def _aadx(app) -> str:
    """Azië telt landen, de rest Aziatische prefixen.

    Alleen een Aziatische deelnemer krijgt punten voor een station buiten Azië.
    """
    row = app.database.exec_sql(
        "select count(*) as n from dxlog where Points > 0 AND Continent <> 'AS' "  # noqa: S608
        f"AND ContestName = '{app.database.current_contest}' COLLATE NOCASE"
    )
    if (row or {}).get("n"):
        return _when("Points > 0", DXCC_LIST)
    return _when(f"Points > 0 AND NOT {_MM}", "nullif(WPXPrefix, '')")


def _stew_perry(app) -> float:
    power = str((app.contest_settings or {}).get("PowerCategory", "") or "").upper()
    return {"LOW": 1.5, "QRP": 3}.get(power, 1)


_CQ_WW = (Mult(ZONE), Mult(CQ_LIST))
_CQ_160 = (Mult(_when(f"CountryPrefix IN {_WVE}", _NR), "contest"),
           Mult(_when(f"CountryPrefix NOT IN {_WVE}", CQ_LIST), "contest"))
_ARRL_10M = (
    Mult(_when(f"{_TEXT} AND NOT {_MM}", _NR), "mode"),
    Mult(_when(_MM, "NR"), "mode"),  # de ITU-regio
    Mult(_when("typeof(NR) = 'integer'", DXCC_LIST), "mode"),
)
_ARRL_RTTY = (
    Mult(_when(_TEXT, _NR), "contest"),
    Mult(_when("typeof(NR) = 'integer'", DXCC_LIST), "contest"),
)
_JIDX = (Mult(_jidx_country), Mult(_jidx_other))
_SPANISH = (Mult(DXCC_LIST), Mult(_received(_SPAIN)))
_KING = (*_SPANISH, Mult(_when("Call LIKE 'EF0F%'", "'EF0F'")))
# Het eerste cijfer van de prefix is het district; ook Alaska, Hawaii enz. hebben er een.
_EA_AREA = _when(
    "CountryPrefix IN ('VE', 'JA', 'VK', 'K', 'KL') OR CountryPrefix GLOB 'K[HP][0-9]'",
    "CountryPrefix || ltrim(WPXPrefix, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ')",
)
_REF = (
    Mult(_when("(CountryPrefix LIKE 'F%' OR CountryPrefix = 'TK') AND NR <> ''", _NR)),
    Mult(_ref_country),
)
_FIELD_DAY = (Mult(WAE_LIST),)
# Punten zijn 0 buiten Oceanië, dus daar telt de prefix ook niet.
_OCEANIA = (Mult(_when("Points > 0", "nullif(WPXPrefix, '')")),)
_AADX = (Mult(_aadx),)

# De naam van een contest is die van de plug-in in Not1MM.
RULES: dict[str, Rule] = {
    "aadx_cw": Rule("AADX-CW", 2, _AADX, template="sac_cw", title="All Asian DX CW", mode="CW"),
    "aadx_ssb": Rule("AADX-SSB", 2, _AADX, template="sac_ssb", title="All Asian DX SSB", mode="SSB"),
    "ari_dx": Rule(
        "ARI-DX", 3, (Mult(_received("('I', 'IS', 'IT9', 'IG9')")), Mult(_dxcc_except("('I', 'IS', 'IT9', 'IG9')"))),
        template="sac_cw", title="ARI International DX", mode="BOTH",
    ),
    "arrl_10m": Rule(mults=_ARRL_10M),
    # De autocode van de provincie. Not1MM logt hem in NR, de plug-in van Renfield telt Exchange1.
    "ari_40_80": Rule(mults=(Mult(f"nullif({_NR}, '')", "band+mode"),)),
    "arrl_160m": Rule(mults=(
        Mult(_when("typeof(Exchange1) = 'text'", "nullif(upper(trim(Exchange1)), '')"), "contest"),
        Mult(_arrl_160_country, "contest"),
    )),
    "arrl_dx_cw": Rule(mults=(Mult(_arrl_dx),)),
    "arrl_dx_ssb": Rule(mults=(Mult(_arrl_dx),)),
    "arrl_rtty_ru": Rule(mults=_ARRL_RTTY),
    "cq_160_cw": Rule(mults=_CQ_160),
    "cq_160_ssb": Rule(mults=_CQ_160),
    "cq_ww_cw": Rule(mults=_CQ_WW),
    "cq_ww_ssb": Rule(mults=_CQ_WW),
    "cq_ww_rtty": Rule(mults=(
        *_CQ_WW,
        Mult(_when(
            f"CountryPrefix IN {_WVE} AND upper(trim(Exchange1)) NOT IN ('DX', 'AK', 'HI')",
            "nullif(upper(trim(Exchange1)), '')",
        )),
    )),
    "darc_xmas": Rule(mults=(
        Mult(_when(f"CountryPrefix = 'DL' AND {_TEXT} AND {_NR} <> 'NM'", _NR), "band+mode"),
        Mult("nullif(WPXPrefix, '')", "band+mode"),
    )),
    "ea_majestad_cw": Rule("EA-MAJESTAD-CW", 2, _KING, template="ea_majistad_cw"),
    "ea_majestad_ssb": Rule("EA-MAJESTAD-SSB", 2, _KING, template="ea_majistad_ssb"),
    "ea_rtty": Rule("EARTTY", 2, (*_SPANISH, Mult(_EA_AREA), Mult(_when("Call = 'EA4URE'", "'HQ'")))),
    "eudx": Rule(mults=(
        Mult(CQ_LIST), Mult(_when("NR GLOB '[A-Za-z][A-Za-z][0-9][0-9]'", _NR)),
    )),
    "euhfc": Rule(
        "EUHFC", 3, (Mult(_when("Continent = 'EU' AND NR <> ''", "NR")),),
        template="sac_cw", title="European HF Championship", mode="BOTH",
    ),
    "hadx": Rule(
        "HA-DX", 3, (Mult(_when("CountryPrefix <> 'HA'", WAE_LIST)), Mult(_received("('HA')"))),
        template="sac_cw", title="HA-DX", mode="BOTH",
    ),
    "helvetia": Rule(mults=(Mult(DXCC_LIST), Mult(_received("('HB')")))),
    "iaru_fieldday_r1_cw": Rule("FD CW", 2, _FIELD_DAY),
    "iaru_fieldday_r1_ssb": Rule("FD SSB", 2, _FIELD_DAY),
    "iaru_hf": Rule(mults=(
        Mult(_when("typeof(ZN) = 'integer'", ZONE)),
        Mult(_when("typeof(ZN) = 'text'", "nullif(upper(trim(ZN)), '')")),
    )),
    "jidx_cw": Rule(mults=_JIDX),
    "jidx_ph": Rule("JIDX-SSB", 2, _JIDX),
    "lz-dx": Rule(mults=(Mult(ZONE), Mult(_lz))),
    "oceania_dx_cw": Rule("OCEANIA-DX-CW", 2, _OCEANIA, template="sac_cw", title="Oceania DX CW", mode="CW"),
    "oceania_dx_ssb": Rule("OCEANIA-DX-SSB", 2, _OCEANIA, template="sac_ssb", title="Oceania DX SSB", mode="SSB"),
    "rdxc": Rule(
        # Alleen Russische stations sturen twee letters (hun oblast), de rest een nummer.
        "RDXC", 3, (Mult(WAE_LIST), Mult(_when(f"NOT {_MM} AND NR GLOB '[A-Za-z][A-Za-z]'", _NR))),
        template="sac_cw", title="Russian DX", mode="BOTH",
    ),
    "ref_cw": Rule(mults=_REF),
    "ref_ssb": Rule(mults=_REF),
    "rsgb_iota": Rule(mults=(
        Mult(_when("instr(NR, ' ') > 0", "substr(NR, instr(NR, ' ') + 1)"), "band+mode"),
    )),
    "sac_cw": Rule(mults=(Mult(_sac),)),
    "sac_ssb": Rule(mults=(Mult(_sac),)),
    "spdx": Rule(mults=(Mult(_spdx),)),
    "stew_perry_topband": Rule(factor=_stew_perry),
    "ukeidx": Rule(mults=(
        Mult(_dxcc_except(_UKEI)),
        # "123 LO" of "123LO": de laatste letters zijn het district
        Mult(_when(
            f"CountryPrefix IN {_UKEI} AND {_TEXT}", f"nullif(trim(ltrim({_NR}, '0123456789')), '')"
        )),
    )),
    "wag": Rule("WAG", 3, (Mult(_wag, "band+mode"),), template="sac_cw", title="WAG", mode="BOTH"),
    # Alleen de naam (en zo nodig de dupe-regel) verschilde van Not1MM: de score bleef 0.
    "10_10_fall_cw": Rule("10-10-SPRINT"),
    "10_10_spring_cw": Rule("10-10-SPRINT"),
    "10_10_summer_phone": Rule("10-10-SUMMER-PHONE"),
    "10_10_winter_phone": Rule("10-10-WINTER-PHONE"),
    "arrl_field_day": Rule("ARRL-FD"),
    "arrl_vhf_sep": Rule("ARRL-VHF-SEP"),
    "ca_qso_party": Rule("CA-QSO-PARTY"),
    "canada_day": Rule("CANADA-DAY", mults=(Mult(_when(_TEXT, _NR), "band+mode"),)),
    "cwt": Rule("CW-OPS"),
    "es_open": Rule("ES-OPEN-HF"),
    "labre_rs_digi": Rule("LABRE-RS-DIGI"),
    "winter_field_day": Rule("WFD"),
}


# ------------------------------------------------------------------- telling

_PER = {
    "contest": "''",
    "band": "Band",
    "mode": f"({MODE})",
    "band+mode": f"Band || ':' || ({MODE})",
}


def count_mults(app, rule: Rule) -> int:
    """Het aantal multipliers over alle werkplekken samen."""
    contest = app.database.current_contest  # vaste naam van een plug-in, geen invoer
    total = 0
    for mult in rule.mults:
        key = mult.key(app) if callable(mult.key) else mult.key
        row = app.database.exec_sql(
            f"select count(DISTINCT(({key}) || '|' || {_PER[mult.per]})) as n "  # noqa: S608
            f"from dxlog where ContestName = '{contest}' COLLATE NOCASE"
        )
        total += int((row or {}).get("n") or 0)
    return total


def _pacc(app) -> str:
    module = app.contest
    return module.DUTCH_MULT_SQL if module.im_dutch(app) else module.FOREIGN_MULT_SQL


_CALLS = (Mult("Call", "contest"),)
_PREFIXES = (Mult("WPXPrefix", "contest"),)
_SECTIONS = (Mult("Sect", "contest"),)
_SECTIONS_PER_BAND = (Mult(_when("Sect <> 'DX'", "Sect")),)
_GRIDS_PER_BAND = (Mult(_when("typeof(NR) = 'text'", "NR")),)
# Contests waarvan de plug-in zelf goed telt. Alleen de analyse gebruikt deze regels, om te weten
# welk QSO de multiplier gaf; test_analysis.py bewaakt dat het totaal gelijk is aan de score.
PLUGIN_MULTS: dict[str, tuple[Mult, ...]] = {
    "arrl_ss_cw": _SECTIONS,
    "arrl_ss_phone": _SECTIONS,
    "arrl_vhf_jan": _GRIDS_PER_BAND,
    "arrl_vhf_jun": _GRIDS_PER_BAND,
    "arrl_vhf_sep": _GRIDS_PER_BAND,
    "cq_wpx_cw": _PREFIXES,
    "cq_wpx_rtty": _PREFIXES,
    "cq_wpx_ssb": _PREFIXES,
    "cwo": _CALLS,
    "cwt": _CALLS,
    "icwc_mst": _CALLS,
    "k1usn_sst": _SECTIONS_PER_BAND,
    "labre_rs_digi": (Mult(_when("typeof(NR) = 'text'", "substr(NR, 1, 2)")),),
    "naqp_cw": _SECTIONS_PER_BAND,
    "naqp_rtty": _SECTIONS_PER_BAND,
    "naqp_ssb": _SECTIONS_PER_BAND,
    "pacc": (Mult(_pacc, "band+mode"),),
    "phone_weekly_test": _SECTIONS_PER_BAND,
    "vhf_sprint": _GRIDS_PER_BAND,
    "weekly_rtty": _CALLS,
}


def mults_of(app) -> tuple[Mult, ...]:
    """De multiplierregels van de gekozen contest; leeg als die er niet zijn."""
    module, name = getattr(app, "contest", None), getattr(app, "active_contest", "") or ""
    if module is None:
        return ()
    definition = getattr(module, "contest", None)  # zie not1mm_contests
    if definition is not None:
        return tuple(definition.mults)
    rule = RULES.get(name)
    return (rule.mults if rule else ()) or PLUGIN_MULTS.get(name, ())


def new_mults(app) -> dict[int, int]:
    """Per rowid hoeveel nieuwe multipliers dat QSO gaf, over alle werkplekken samen."""
    mults = mults_of(app)
    if not mults:
        return {}
    keys = ", ".join(
        f"(({mult.key(app) if callable(mult.key) else mult.key}) || '|' || {_PER[mult.per]}) as k{i}"
        for i, mult in enumerate(mults)
    )
    rows = app.database.exec_sql_mult(
        f"select rowid as r, {keys} from dxlog "  # noqa: S608
        f"where ContestName = '{app.database.current_contest}' COLLATE NOCASE order by TS, rowid"
    )
    seen: list[set] = [set() for _ in mults]
    found: dict[int, int] = {}
    for row in rows:
        for i, known in enumerate(seen):
            key = row[f"k{i}"]
            if key is not None and key not in known:
                known.add(key)
                found[row["r"]] = found.get(row["r"], 0) + 1
    return found


def _points(app) -> int:
    return int((app.database.fetch_points() or {}).get("Points") or 0)


def _install(module, rule: Rule) -> None:
    """Zet de regels in de plug-in; ``cabrillo`` gebruikt daarna vanzelf dezelfde telling."""
    if rule.cabrillo:
        module.cabrillo_name = rule.cabrillo
    if rule.dupe:
        module.dupe_type = rule.dupe
    if rule.title:
        module.name = rule.title
    if rule.mode:
        module.mode = rule.mode
    if rule.mults:
        module.show_mults = lambda app, rtc=None: count_mults(app, rule)
        module.calc_score = lambda app: _points(app) * count_mults(app, rule)
    if rule.factor:
        module.calc_score = lambda app: round(_points(app) * rule.factor(app))


def load_contest(name: str, load_plugin: Callable[[str], object]):
    """De plug-in voor ``name``, met de telling uit ``RULES`` als die er is.

    Een contest die het originele Renfield niet heeft, komt uit ``not1mm_contests``.
    """
    rule = RULES.get(name)
    if rule is None:
        from renfield_plus import not1mm_contests  # pylint: disable=import-outside-toplevel

        if name in not1mm_contests.CONTESTS:
            return not1mm_contests.load(name)
        return cabrillo.improve(load_plugin(name), name)
    original = load_plugin(rule.template or name)
    # Een eigen kopie: het origineel (en een contest met dezelfde sjabloon) blijft zoals het is.
    module = importlib.util.module_from_spec(original.__spec__)
    original.__spec__.loader.exec_module(module)
    _install(module, rule)
    return cabrillo.improve(module, name)
