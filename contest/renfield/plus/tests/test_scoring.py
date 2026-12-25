"""De eigen telregels (scoring.py): over alle werkplekken heen, volgens het reglement."""

import importlib
import io
import re
from types import SimpleNamespace

import pytest
from contest_data import FakeApp

from renfield_plus.db import SafeDataBase
from renfield_plus.scoring import RULES, count_mults, entrant_is, load_contest


def plugin(name):
    return importlib.import_module(f"renfield.plugins.{name}")


def contest(name):
    return load_contest(name, plugin)


@pytest.fixture
def app(tmp_path):
    return FakeApp(SafeDataBase("t.db", str(tmp_path)))


def activate(app, name, call="PE5JW"):
    module = contest(name)
    app.contest = module
    app.station["Call"] = call
    app.database.current_contest = module.cabrillo_name
    app.database.dupe_type = module.dupe_type
    return module


def log(app, call, country, band="14", mode="CW", points=1, desk="a", minute=None, **fields):
    app.count = getattr(app, "count", 0) + 1
    minute = app.count if minute is None else minute
    row = {
        "TS": f"2026-11-28 12:{minute:02d}:00", "Call": call, "CountryPrefix": country,
        "Band": band, "Mode": mode, "Points": points, "NetBiosName": desk,
        "ContestName": app.database.current_contest, "ID": f"{app.count:032d}",
        "IsMultiplier1": 1, "Freq": 14000.0, "StationPrefix": app.station["Call"], **fields,
    }
    assert app.database.log_contact(row)
    return row["ID"]


def score(app):
    module = app.contest
    points = int(app.database.fetch_points()["Points"] or 0)
    return points, module.show_mults(app), module.calc_score(app)


@pytest.mark.parametrize("name", sorted(RULES))
def test_every_rule_loads_and_counts(app, name):
    module = activate(app, name)
    assert module.name and module.cabrillo_name and module.dupe_type in (1, 2, 3, 5)
    log(app, "DL1ABC", "DL", NR="B12", ZN=14, WPXPrefix="DL1", Continent="EU", Exchange1="DX")
    points, mults, total = score(app)
    assert points == 1
    assert isinstance(mults, int)
    assert isinstance(total, int)


def test_original_plugin_is_not_changed():
    before = plugin("sac_cw")
    name, calc = before.cabrillo_name, before.calc_score
    first, second = contest("wag"), contest("rdxc")
    assert (first.cabrillo_name, second.cabrillo_name) == ("WAG", "RDXC")
    assert plugin("sac_cw") is before
    assert (before.cabrillo_name, before.calc_score) == (name, calc)


def test_contest_without_rule_is_the_original():
    assert contest("naqp_cw") is plugin("naqp_cw")


# -------------------------------------------------- dupes tussen werkplekken


def test_dupe_at_another_desk_scores_once(app):
    activate(app, "cq_ww_cw")
    first = log(app, "K1ABC", "K", points=3, ZN=5, desk="a")
    log(app, "K1ABC", "K", points=3, ZN=5, desk="b")
    log(app, "K1ABC", "K", points=3, ZN=5, desk="b", band="7")
    assert app.database.fetch_points()["Points"] == 6
    assert sum(row[5] for row in app.database.get_statistics()) == 6
    # verdwijnt het eerste, dan telt het tweede
    app.database.delete_contact(first)
    assert app.database.fetch_points()["Points"] == 6


def test_dupe_keeps_the_first_scoring_contact(app):
    """Een ongeldig QSO met 0 punten telt niet als eerste; daarna gaat de tijd voor."""
    activate(app, "ukeidx")
    log(app, "G4AAA", "G", points=0)
    log(app, "G4AAA", "G", points=2)
    log(app, "G4AAA", "G", points=4)
    assert app.database.fetch_points()["Points"] == 2


@pytest.mark.parametrize("name, expected", [("cq_160_cw", 1), ("cq_ww_cw", 2), ("iaru_hf", 3)])
def test_dupe_scope_per_contest_band_or_mode(app, name, expected):
    activate(app, name)
    log(app, "DL1ABC", "DL", band="14", mode="CW")
    log(app, "DL1ABC", "DL", band="14", mode="USB")
    log(app, "DL1ABC", "DL", band="14", mode="LSB")  # zelfde mode als USB
    log(app, "DL1ABC", "DL", band="7", mode="CW")
    assert app.database.fetch_points()["Points"] == expected


def test_reader_uses_the_same_dupe_rule(app):
    activate(app, "cq_ww_cw")
    log(app, "DL1ABC", "DL")
    log(app, "DL1ABC", "DL", desk="b")
    reader = app.database.reader()
    try:
        assert reader.fetch_points()["Points"] == 1
    finally:
        reader.close()


def test_dispatch_sets_the_dupe_rule(app):
    import json

    from renfield_plus.dispatch import PacketHandler

    app.contest, app.active_contest, app.operators_seen = None, None, {}
    handler = PacketHandler(app, load_plugin=contest)
    handler.handle(json.dumps({"cmd": "NEWDB", "ContestName": "wag"}).encode())
    assert (app.database.current_contest, app.database.dupe_type) == ("WAG", 3)


# ------------------------------------------------------------- multipliers


def test_new_mult_at_two_desks_counts_once(app):
    activate(app, "cq_160_cw")
    log(app, "DL1ABC", "DL", desk="a", points=5, NR="14")
    log(app, "DL2ABC", "DL", desk="b", points=5, NR="14")
    log(app, "K1ABC", "K", points=10, NR="CT")
    log(app, "K2ABC", "K", points=10, NR="NY")
    log(app, "PY5XYZ/MM", "PY", points=5, NR="14")
    assert score(app) == (35, 3, 105)


def test_iaru_zone_once_per_band_not_per_mode(app):
    activate(app, "iaru_hf")
    log(app, "DL1ABC", "DL", ZN="28")
    log(app, "DL1ABC", "DL", ZN="28", mode="USB")
    log(app, "DA0HQ", "DL", ZN="DARC")
    log(app, "SP1ABC", "SP", ZN="28", band="7")
    assert score(app)[1] == 3


def test_wag_from_outside_and_from_germany(app):
    activate(app, "wag")
    log(app, "DL1ABC", "DL", points=3, NR="C08")
    log(app, "DL0XYZ", "DL", points=3, NR="60CHILD")  # ook C
    log(app, "DL2ABC", "DL", points=3, NR="NM")
    log(app, "DL3ABC", "DL", points=3, NR="C08", mode="USB")
    log(app, "SP1ABC", "SP", points=0, NR="12")
    assert score(app) == (12, 2, 24)
    app.station["Call"] = "DL1SIM"
    assert app.contest.show_mults(app) == 3  # DL in CW en SSB, SP


def test_sac_both_sides(app):
    activate(app, "sac_cw")
    log(app, "SM3ABC", "SM", WPXPrefix="SM3")
    log(app, "SK3XYZ", "SM", WPXPrefix="SK3")
    log(app, "OZ150A", "OZ", WPXPrefix="OZ150")
    log(app, "OZ1ABC", "OZ", WPXPrefix="OZ1")
    log(app, "DL1ABC", "DL", WPXPrefix="DL1", points=0)
    assert app.contest.show_mults(app) == 2
    app.station["Call"] = "OH2BH"
    assert app.contest.show_mults(app) == 2  # landen met punten: SM en OZ


def test_aadx_side_follows_from_the_points(app):
    activate(app, "aadx_cw")
    log(app, "JA1ABC", "JA", WPXPrefix="JA1", Continent="AS")
    log(app, "JA2ABC", "JA", WPXPrefix="JA2", Continent="AS")
    assert app.contest.show_mults(app) == 2  # prefixen
    log(app, "DL1ABC", "DL", WPXPrefix="DL1", Continent="EU", points=3)
    assert app.contest.show_mults(app) == 2  # landen: JA en DL


def test_dxcc_wae_and_cq_country_lists(app):
    rows = [("I2ABC", "I"), ("IT9ABC", "IT9"), ("IG9ABC", "IG9"), ("OE1ABC", "OE"),
            ("4U1VIC", "OE"), ("TA1ABC", "TA1"), ("TA3ABC", "TA"), ("PY5XYZ/MM", "PY")]
    for name, expected in (("helvetia", 3), ("iaru_fieldday_r1_cw", 6), ("cq_ww_cw", 7)):
        activate(app, name)
        for call, country in rows:
            log(app, call, country)
        assert app.contest.show_mults(app) == expected, name


def test_jidx_jd1_is_on_the_japanese_side(app):
    activate(app, "jidx_cw")
    log(app, "JA1ABC", "JA", NR=10)
    log(app, "JD1BMH", "JD/o", NR=48)
    assert app.contest.show_mults(app) == 2
    app.station["Call"] = "JA1SIM"
    log(app, "DL1ABC", "DL", ZN=14, NR=14)
    assert app.contest.show_mults(app) == 2  # land DL en zone 14


def test_stew_perry_power_factor(app):
    activate(app, "stew_perry_topband")
    log(app, "K1ABC", "K", points=13)
    totals = []
    for power in ("HIGH", "LOW", "QRP", None):
        app.contest_settings["PowerCategory"] = power
        totals.append(app.contest.calc_score(app))
    assert totals == [13, 20, 39, 13]


def test_empty_log_is_zero(app):
    for name in RULES:
        activate(app, name)
        assert app.contest.calc_score(app) == 0
        assert count_mults(app, RULES[name]) == 0


@pytest.mark.parametrize(
    "call, sides",
    [
        ("PE5JW", []), ("DL1ABC", ["DL"]), ("DP0GVN", ["DL"]), ("JA1ABC", ["JA"]),
        ("7K4ABC", ["JA"]), ("JW5XY", ["SCANDINAVIA"]), ("OH2BH", ["SCANDINAVIA"]),
        ("OK1ABC", []), ("W1AW", ["WVE"]), ("KA1ABC", ["WVE"]), ("AA1A", ["WVE"]),
        ("NH6XX", ["US_ISLAND"]), ("KH6LC", ["US_ISLAND"]), ("KL7RA", ["US_ISLAND"]),
        ("KP4AA", ["US_ISLAND"]), ("K1L", ["WVE"]), ("VE3ABC", ["WVE"]), ("VO1AB", ["WVE"]),
        ("VK2ABC", []), ("SP5ABC", ["SP"]), ("HF1ABC", ["SP"]), ("3Z1A", ["SP"]), ("LZ1ABC", ["LZ"]),
        ("F5ABC", ["F"]), ("TM5A", ["F"]), ("TF3ABC", ["SCANDINAVIA"]), ("LA/G3XYZ", ["SCANDINAVIA"]),
        ("DL/PE5JW", ["DL"]), ("PE5JW/P", []), ("", []),
    ],
)
def test_entrant_side(call, sides):
    app = SimpleNamespace(station={"Call": call})
    every = ["DL", "F", "JA", "LZ", "SP", "WVE", "US_ISLAND", "SCANDINAVIA"]
    assert [side for side in every if entrant_is(app, side)] == sides


# ---------------------------------------------------------------- Cabrillo


@pytest.mark.parametrize("name", ["wag", "euhfc", "ea_majestad_cw", "cwt", "sac_cw"])
def test_cabrillo_has_the_right_name_and_score(app, tmp_path, monkeypatch, name):
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("USERPROFILE", str(tmp_path))
    module = activate(app, name)
    log(app, "DL1ABC", "DL", NR="C08", SNT="599", RCV="599", SentNr=1, Name="JAN",
        Continent="EU", desk="a")
    log(app, "DL1ABC", "DL", NR="C08", SNT="599", RCV="599", SentNr=2, Name="JAN",
        Continent="EU", desk="b")
    module.cabrillo(app, "ascii")
    files = list(tmp_path.glob("*.log"))
    assert len(files) == 1, app.log
    text = files[0].read_text(encoding="ascii")
    assert f"CONTEST: {module.cabrillo_name}" in text
    assert f"CLAIMED-SCORE: {module.calc_score(app)}\n" in text.replace("\r", "")
    lines = re.findall(r"^QSO:.*DL1ABC.*$", text, re.M)
    assert len(lines) == 2  # dupes blijven in het log staan
    if name != "sac_cw":
        assert "C08" in lines[0]


@pytest.mark.parametrize("name", ["pacc", "cq_ww_ssb"])
def test_cabrillo_writes_ssb_as_ph(name):
    """Not1MM stuurt mode SSB; een Cabrillo-robot verwacht PH."""
    out = io.StringIO()
    module = contest(name)
    for line in ("QSO: 14200 SSB 2026-02-14 1200 PA0SIM", "QSO:  7020 CW 2026-02-14 1200 PA0SSB",
                 "NAME: SSB "):
        module.output_cabrillo_line(line, "\n", out, "ascii")
    assert out.getvalue().splitlines() == [
        "QSO: 14200 PH 2026-02-14 1200 PA0SIM", "QSO:  7020 CW 2026-02-14 1200 PA0SSB", "NAME: SSB ",
    ]
