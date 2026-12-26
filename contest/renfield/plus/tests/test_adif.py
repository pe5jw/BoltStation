"""De ADIF-export van het gezamenlijke log (adif.py)."""

import importlib
from pathlib import Path

import pytest
from conftest import make_qso
from test_app import bare_app

from renfield_plus import adif
from renfield_plus.app import PlusApplication
from renfield_plus.monitor.geo import country_name
from renfield_plus.scoring import load_contest


def read(text):
    """Records uit een ADIF-tekst, gelezen met de lengtes die erin staan."""
    records, current, position = [], {}, 0
    while (start := text.find("<", position)) >= 0:
        end = text.index(">", start)
        name, _, length = text[start + 1:end].partition(":")
        if name in ("EOH", "EOR"):
            records.append(current)
            current = {}
        position = end + 1 + int(length or 0)
        if length:
            current[name] = text[end + 1:position]
    return records


@pytest.fixture
def app(db, tmp_path, monkeypatch):
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("USERPROFILE", str(tmp_path))
    app = bare_app(db)

    def choose(contest, *log, **settings):
        app.active_contest = contest
        app.contest = load_contest(contest, lambda name: importlib.import_module(f"renfield.plugins.{name}"))
        app.station = {"Call": "PI4TEST"}
        app.contest_settings = {"OperatorCategory": "MULTI-OP", "TransmitterCategory": "UNLIMITED", **settings}
        db.current_contest = app.contest.cabrillo_name
        db.dupe_type = app.contest.dupe_type
        for qso in log:
            assert db.log_contact({"ContestName": app.contest.cabrillo_name, "StationPrefix": "PI4TEST", **qso})

    app.__dict__["choose"] = choose
    return app


def qso(call="DL1ABC", **extra):
    return {**make_qso(call), "ContestName": "PACC", "StationPrefix": "PI4TEST", **extra}


def exported(app):
    app.action_save_adif()
    [path] = Path.home().glob("*.adi")
    header, *records = read(path.read_bytes().decode("ascii"))
    return header, records


def test_every_field_of_a_multi_op_log(app):
    app.choose(
        "pacc",
        qso("VE3ABC", ts="2026-02-14 12:03:09", Mode="LSB", Freq=3775.5, Band="3.5", SNT="59", RCV="59",
            SentNr="GD", NR=12, CountryPrefix="VE", Continent="NA", ZN=4, WPXPrefix="VE3",
            Operator="PA1AA", NetBiosName="mult", IsRunQSO=False),
        qso(ts="2026-02-14 12:01:00", SentNr="GD", NR=7, CountryPrefix="DL", NetBiosName="run", IsRunQSO=True),
    )
    header, [first, second] = exported(app)
    assert header["ADIF_VER"] == "3.1.6" and header["PROGRAMID"] == "RENFIELD"
    assert second == {
        "QSO_DATE": "20260214", "TIME_ON": "120309", "CALL": "VE3ABC", "STATION_CALLSIGN": "PI4TEST",
        "OPERATOR": "PA1AA", "BAND": "80m", "FREQ": "3.7755", "MODE": "SSB", "SUBMODE": "LSB",
        "RST_SENT": "59", "RST_RCVD": "59", "STX_STRING": "GD", "SRX_STRING": "12", "CONTEST_ID": "PACC",
        "COUNTRY": "Canada", "CONT": "NA", "CQZ": "4", "PFX": "VE3", "APP_RENFIELD_COMPUTER": "mult",
        "APP_RENFIELD_TRANSMITTER": "0", "APP_RENFIELD_RUN": "S&P", "APP_RENFIELD_POINTS": "1",
    }
    assert (first["CALL"], first["OPERATOR"], first["BAND"], first["FREQ"]) == ("DL1ABC", "PE5JW", "20m", "14.03")
    assert (first["APP_RENFIELD_TRANSMITTER"], first["APP_RENFIELD_RUN"]) == ("1", "RUN")


def test_dupe_between_stations_has_no_points(app):
    app.choose(
        "pacc",
        qso(ts="2026-02-14 12:01:00", NetBiosName="a"),
        qso(ts="2026-02-14 12:09:00", NetBiosName="b"),
    )
    _header, records = exported(app)
    assert [r["APP_RENFIELD_POINTS"] for r in records] == ["1", "0"]
    assert sum(int(r["APP_RENFIELD_POINTS"]) for r in records) == app.database.fetch_points()["Points"]


@pytest.mark.parametrize("contest, columns, settings, sent, received", [
    ("cq_ww_cw", {"SentNr": 14, "ZN": 5, "NR": 5}, {}, "14", "05"),
    ("cq_ww_rtty", {"SentNr": "14 DX", "ZN": 5, "Exchange1": "CT"}, {}, "14 DX", "05 CT"),
    ("arrl_field_day", {"Exchange1": "3A", "Sect": "CT"}, {"SentExchange": "1D DX"}, "1D DX", "3A CT"),
    ("icwc_mst", {"SentNr": 9, "Name": "Joe", "NR": 21}, {"SentExchange": "JOERI"}, "JOERI 9", "JOE 21"),
    ("arrl_ss_cw", {"SentNr": 9, "NR": 21, "Prec": "A", "CK": 71, "Sect": "CT"},
     {"SentExchange": "# B 85 DX"}, "9 B 85 DX", "21 A 71 CT"),
    ("pacc", {"SentNr": 0, "NR": 0}, {}, None, None),
])
def test_exchange_per_contest(app, contest, columns, settings, sent, received):
    app.choose(contest, {k: v for k, v in qso(**columns).items() if k != "ContestName"}, **settings)
    _header, [record] = exported(app)
    assert (record.get("STX_STRING"), record.get("SRX_STRING")) == (sent, received)


def record(contest, **columns):
    app = type("App", (), {"station": {"Call": "PI4TEST"}, "contest_settings": {}})()
    [found] = read(adif.record(qso(**columns), contest, "X", app, {}))
    return found


def test_grid_is_that_of_the_other_station():
    assert record("nac_vhf", NR=7, Exchange1="jo22ab")["GRIDSQUARE"] == "JO22AB"
    assert record("stew_perry_topband", NR="FN31")["GRIDSQUARE"] == "FN31"
    own = record("ssa_mt_cw", SentNr=3, NR=7, GridSquare="JO32", Exchange1="JO65AA")
    assert (own["GRIDSQUARE"], own["STX_STRING"]) == ("JO65AA", "3 JO32")
    assert "GRIDSQUARE" not in record("eudx", NR="PA05")  # een EU-regio, geen locator


def test_modes_zones_and_missing_radio():
    assert record("cq_ww_rtty", Mode="LSB")["MODE"] == "RTTY"
    assert record("cwt", Mode="CW-R")["MODE"] == "CW"
    assert (record("x", Mode="FT4")["MODE"], record("x", Mode="FT4")["SUBMODE"]) == ("MFSK", "FT4")
    assert record("iaru_hf", ZN=28)["ITUZ"] == "28"
    assert not {"ITUZ", "CQZ"} & set(record("iaru_hf", ZN="VERON"))
    offline = record("pacc", Freq=0.0, Band=7.0)
    assert offline["BAND"] == "40m" and "FREQ" not in offline


def test_text_is_ascii_and_lengths_match():
    found = record("general_logging", Name="José", Comment="<EOR> regel 1\nregel 2")
    assert found["NAME"] == "Jose" and found["COMMENT"] == "<EOR> regel 1 regel 2"


def test_country_is_on_the_dxcc_list():
    assert country_name("IT9") == "Italy" and country_name("PA") == "Netherlands"
    assert country_name("") == country_name(None) == ""


def test_no_contest_empty_log_and_write_error(app, monkeypatch):
    app.action_save_adif()
    assert "Nog geen contest" in app.server_msg.contents[0]
    app.choose("pacc")
    app.action_save_adif()
    assert "Geen QSO's" in app.server_msg.contents[0]
    app.choose("pacc", qso())
    app.station = {"Call": "PA/DL1ABC"}  # een / mag niet in een bestandsnaam
    [path] = [adif.save(app)]
    assert path.name.startswith("PA-DL1ABC_PACC_")
    monkeypatch.setattr(Path, "home", lambda: Path("/bestaat/niet"))
    assert adif.save(app) is None and "niet opgeslagen" in app.server_msg.contents[0]


def test_key_a_is_in_the_footer():
    assert ("a", "save_adif", "Save ADIF") in PlusApplication.BINDINGS


def test_received_columns_name_known_contests():
    from renfield_plus import not1mm_contests, scoring

    known = {p.stem for p in Path(importlib.import_module("renfield.plugins").__path__[0]).glob("*.py")}
    known |= set(not1mm_contests.CONTESTS) | set(scoring.RULES)
    named = set(adif.RECEIVED) | adif.GRID_IN_NR | adif.OWN_GRID | adif.SENT_NR_TEXT | adif.SENT_TEXT_NR
    assert not named - known
