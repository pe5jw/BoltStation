"""ADIF van N1MM inlezen (toets i) en eigen locator en vermogen (toets s)."""

import asyncio
import json
from types import SimpleNamespace

import pytest
from conftest import make_qso
from test_app import bare_app

from renfield_plus import adif_import, own_station
from renfield_plus.adif_import import AdifError
from renfield_plus.dispatch import PacketHandler
from renfield_plus.n1mm import N1MMListener

# Opmaak van een echte export van N1MM Logger+ 1.0.9450.
HEADER = """ADIF Export from N1MMLogger.net - Version 1.0.9450.0
Built: 2/15/2022 7:43:56 AM
PA6D logs generated @ 2022-02-21 12:53:09Z
Contest Name: CQWWCW - 2022-02-19
<EOH>
"""


def tag(name, value):
    return f"<{name}:{len(str(value).encode())}>{value} "


def rec(call="OK7PN", time="130716", band="20M", freq="14.09080", mode="CW", unique="a" * 32, **extra):
    fields = {
        "CALL": call, "QSO_DATE": "20220219", "TIME_ON": time, "TIME_OFF": time, "BAND": band,
        "STATION_CALLSIGN": "PA6D", "FREQ": freq, "CONTEST_ID": "CQ-WW-CW", "MODE": mode,
        "RST_RCVD": "599", "RST_SENT": "599", "OPERATOR": "PE5JW", "CQZ": "15", "STX": "1",
        "APP_N1MM_POINTS": "3", "APP_N1MM_RADIO_NR": "1", "APP_N1MM_CONTINENT": "EU",
        "APP_N1MM_RUN1RUN2": "1", "APP_N1MM_NETBIOSNAME": "RUN", "APP_N1MM_ISRUNQSO": "1",
        "PFX": "OK7", "APP_N1MM_MULT1": "1", "APP_N1MM_ID": unique, **extra,
    }
    return " " + "".join(tag(k, v) for k, v in fields.items() if v is not None) + "<EOR>\n"


def n1mm_app(db, current=""):
    app = bare_app(db)
    db.current_contest = current
    module = SimpleNamespace(cabrillo_name="CQ-WW-CW", dupe_type=2, name="CQ WW CW")
    app.handler = PacketHandler(app, load_plugin=lambda name: module)
    if current:
        app.contest = module
    return app


def write(tmp_path, *records, header=HEADER):
    path = tmp_path / "log van N1MM.adi"
    path.write_text(header + "".join(records), encoding="utf-8")
    return path


def shown(app):
    app._flush_log()
    return "\n".join(app.server_msg.contents)


def test_import_fills_only_what_is_missing(db, tmp_path):
    app = n1mm_app(db, "CQ-WW-CW")
    # al binnen via N1MM (zelfde ID), en één zonder N1MM-ID maar binnen een minuut
    db.log_contact(make_qso("OK7PN", "2022-02-19 13:07:16", ContestName="CQ-WW-CW", ID="A" * 32, Name="eigen"))
    db.log_contact(make_qso("LY4G", "2022-02-19 13:08:45", ContestName="CQ-WW-CW"))
    path = write(
        tmp_path,
        rec(),
        rec("LY4G", "130900", unique="b" * 32),
        rec("LY4G", "131500", unique="c" * 32),  # later nog eens: een echte dupe
        rec("LY4G", "130845", "40M", "7,01530", unique="d" * 32),  # Nederlandse komma
        rec("IU1ABC", "131800", unique=None, COMMENT="Forlì"),
        rec("KAPOT", None, unique="e" * 32),
    )
    app.import_adif(f'"{path}"')
    assert "3 QSO's toegevoegd, 2 waren er al. 1 niet leesbaar." in shown(app)
    rows = {(r["Call"], str(r["TS"])): r for r in db.fetch_all_contacts_asc()}
    assert db.fetch_qso_count()["qsos"] == 5
    assert rows["OK7PN", "2022-02-19 13:07:16"]["Name"] == "eigen"
    italy = rows["IU1ABC", "2022-02-19 13:18:00"]
    assert italy["Comment"] == "Forlì" and italy["CountryPrefix"] == "I" and italy["Points"] == 3
    assert italy["NetBiosName"] == "RUN" and italy["IsRunQSO"] == 1 and float(italy["Band"]) == 14
    assert {float(r["Freq"]) for r in db.fetch_all_contacts_asc() if float(r["Band"]) == 7} == {7015.3}
    app.import_adif(str(path))
    assert "0 QSO's toegevoegd, 5 waren er al." in shown(app)


def test_import_starts_the_contest(db, tmp_path):
    app = n1mm_app(db)
    app.import_adif(str(write(tmp_path, rec())))
    assert db.current_contest == "CQ-WW-CW" and app.active_contest == "cq_ww_cw"
    assert db.fetch_qso_count()["qsos"] == 1


def test_import_refuses_another_contest_and_bad_files(db, tmp_path):
    app = n1mm_app(db, "PACC")
    app.import_adif(str(write(tmp_path, rec())))
    assert "dit bestand is van CQ-WW-CW, maar nu loopt PACC" in shown(app)
    app.import_adif(str(write(tmp_path, rec(), header="Contest Name: ONBEKEND - 2022-02-19\n<EOH>")))
    assert "dit bestand is van ONBEKEND, maar nu loopt PACC" in shown(app)
    app.import_adif(str(tmp_path / "bestaat niet.adi"))
    app.import_adif(str(write(tmp_path)))
    assert "er staan geen QSO's in" in shown(app)
    assert db.fetch_qso_count()["qsos"] == 0


def test_import_of_a_contest_without_plugin(db, tmp_path):
    app = n1mm_app(db)
    app.import_adif(str(write(tmp_path, rec(), header="Contest Name: ONBEKEND - 2022-02-19\n<EOH>")))
    assert db.current_contest == "ONBEKEND" and db.fetch_qso_count()["qsos"] == 1
    db.current_contest = ""
    nameless = rec().replace(tag("CONTEST_ID", "CQ-WW-CW"), "")
    with pytest.raises(AdifError, match="welke contest"):
        adif_import.load(app, str(write(tmp_path, nameless, header="<EOH>")))


def test_modes_and_state():
    record = {"CALL": "K1ABC", "QSO_DATE": "20220219", "TIME_ON": "1307", "BAND": "20m", "MODE": "MFSK",
              "SUBMODE": "FT4", "STATE": "MA"}
    qso = adif_import.contact(record, "cq_ww_rtty")
    assert qso["Mode"] == "FT4" and qso["Exchange1"] == qso["Sect"] == "MA"
    assert qso["TS"] == "2022-02-19 13:07:00" and qso["CountryPrefix"] == "K" and qso["WPXPrefix"] == "K1"


def test_newest_n1mm_file_is_suggested(tmp_path):
    assert adif_import.newest(tmp_path / "weg") == ""
    (tmp_path / "eigen.adi").write_text("BoltContestSuite")
    assert adif_import.newest(tmp_path) == ""
    path = write(tmp_path, rec())
    assert adif_import.newest(tmp_path) == str(path)
    assert adif_import.clean_path(f"& '{path}'") == str(path)


def test_own_station_until_not1mm_tells(db, tmp_path, monkeypatch):
    monkeypatch.setattr("renfield_plus.app.fsutils.HOME_PATH", str(tmp_path))
    app = n1mm_app(db, "CQ-WW-CW")
    app.set_own_station("JO22NC", "LOW")
    assert own_station.load(str(tmp_path)) == {"grid": "JO22NC", "power": "LOW"}
    listener = N1MMListener(app)
    listener.translator.mycall = "PA6D"
    listener.handle(b"<contactinfo><mycall>PA6D</mycall></contactinfo>")
    assert app.station == {"Call": "PA6D", "GridSquare": "JO22NC"}
    assert app.contest_settings["PowerCategory"] == "LOW"
    app.set_own_station("", "")
    assert app.station == {"Call": "PA6D"} and "PowerCategory" not in app.contest_settings

    app.handler.handle(json.dumps({
        "cmd": "NEWDB", "ContestName": "cq_ww_cw", "PowerCategory": "HIGH",
        "Station": {"Call": "PA6D", "GridSquare": "JO21"},
    }).encode())
    app.set_own_station("JO22", "QRP")
    assert app.station["GridSquare"] == "JO21" and app.contest_settings["PowerCategory"] == "HIGH"
    assert "Not1MM-plus" in shown(app)


def test_own_station_check_and_broken_file(tmp_path):
    assert own_station.valid("", "") == own_station.valid("jo22", "QRP") == ""
    assert "JO22" in own_station.valid("PA6D", "")
    assert "HIGH" in own_station.valid("JO22", "100")
    (tmp_path / own_station.FILE).write_text("[]")
    assert own_station.load(str(tmp_path)) == {"grid": "", "power": ""}


def test_windows_on_screen(tmp_path, monkeypatch):
    """Toets s en i in de echte app: invullen, een fout verbeteren, Esc, en inlezen."""
    from textual.widgets import Input, Label

    from renfield_plus.app import PlusApplication
    from renfield_plus.db import SafeDataBase
    from renfield_plus.screens import ImportScreen, StationScreen

    monkeypatch.setattr("renfield_plus.app.fsutils.HOME_PATH", str(tmp_path))
    monkeypatch.setattr("renfield_plus.app.Path.home", lambda: tmp_path)
    write(tmp_path, rec())

    async def scenario():
        app = PlusApplication()
        app.database = SafeDataBase("ui.db", str(tmp_path))
        async with app.run_test(size=(100, 40)) as pilot:
            await pilot.press("s")
            assert isinstance(app.screen, StationScreen)
            await pilot.press(*"fout", "enter")
            assert "JO22" in str(app.screen.query_one("#fout", Label).render())
            app.screen.query_one("#grid", Input).value = "jo22"
            await pilot.press("tab", *"low", "enter")
            await pilot.pause()
            assert app.station["GridSquare"] == "JO22" and app.own["power"] == "LOW"
            await pilot.press("i")
            assert isinstance(app.screen, ImportScreen)
            await pilot.press("escape", "i")
            await pilot.pause()
            assert app.screen.query_one("#pad", Input).value.endswith("N1MM.adi")
            await pilot.press("enter")
            await pilot.pause()
            assert app.database.fetch_qso_count()["qsos"] == 1
            assert app.database.current_contest == "CQ-WW-CW"

    asyncio.run(scenario())
