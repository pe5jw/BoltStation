"""De analysepagina van de monitor (monitor/analysis.py)."""

import importlib
import json
from datetime import UTC, datetime, timedelta

import pytest
from conftest import make_qso
from contest_data import contest_log
from test_monitor import get, monitor_app

from renfield_plus import not1mm_contests, scoring
from renfield_plus.monitor.analysis import Analysis, _order, best_hour
from renfield_plus.monitor.data import MonitorData
from renfield_plus.monitor.server import MonitorServer

NOW = datetime(2026, 2, 14, 16, 0, tzinfo=UTC)


def choose(db, contest, call="PE5JW", **settings):
    module = scoring.load_contest(contest, lambda name: importlib.import_module(f"renfield.plugins.{name}"))
    db.current_contest = module.cabrillo_name
    db.dupe_type = getattr(module, "dupe_type", 4)
    db.dupe_scope = getattr(module, "dupe_scope", "")
    app = monitor_app(db, contest=module, active_contest=contest)
    app.station = {"Call": call}
    app.contest_settings = {"StartDate": "2026-02-14 12:00:00", **settings}
    return app


def log(db, *rows):
    for minute, call, band, station, operator, run, extra in rows:
        moment = datetime(2026, 2, 14, 12, 0, tzinfo=UTC) + timedelta(minutes=minute)
        assert db.log_contact({**make_qso(call, moment.strftime("%Y-%m-%d %H:%M:%S")), "ContestName": "PACC",
                               "Band": band, "NetBiosName": station, "Operator": operator, "IsRunQSO": run, **extra})


G = {"CountryPrefix": "G", "Continent": "EU"}
K = {"CountryPrefix": "K", "Continent": "NA", "WPXPrefix": "K1"}


@pytest.fixture
def pacc(db):
    app = choose(db, "pacc")
    log(
        db,
        (0, "G4AAA", 14, "run", "PE5JW", 1, G),
        (10, "G4BBB", 14, "run", "PE5JW", 1, G),
        (20, "G4AAA", 14, "mult", "pa1aa", 0, G),  # dupe van de andere werkplek, geen nieuwe mult
        (25, "K1AAA", 14, "mult", "pa1aa", 0, K),
        (90, "G4AAA", 7, "run", "PD0ZZZ", 1, G),  # na 80 minuten stilte, op een andere band
        (239, "G4CCC", 7, "run", "PD0ZZZ", 1, G),
    )
    return app


def report(app, **chosen):
    return Analysis(MonitorData(app)).report(chosen, real_now=NOW)


def test_operators_get_what_they_worked(pacc):
    found = {group["operator"]: group for group in report(pacc)["operators"]}
    assert set(found) == {"PE5JW", "PA1AA", "PD0ZZZ"}
    jw, aa, zz = found["PE5JW"], found["PA1AA"], found["PD0ZZZ"]
    assert (jw["qsos"], jw["points"], jw["mults"], jw["run"], jw["dupes"]) == (2, 2, 1, 2, 0)
    assert (aa["qsos"], aa["points"], aa["mults"], aa["run"], aa["dupes"]) == (2, 1, 1, 0, 1)
    assert (zz["mults"], zz["changes"], zz["active"], zz["last60"]) == (1, 1, 0, 1)
    assert jw["active"] == 10 and jw["rate"] is None  # te kort voor een gemiddelde


def test_totals_are_the_score(pacc):
    total = report(pacc)["total"]
    assert total["points"] == pacc.database.fetch_points()["Points"]
    assert total["mults"] == pacc.contest.show_mults(pacc) == 3


def test_every_hour_is_there(pacc):
    hours = report(pacc)["hours"]
    assert [(h["hour"][11:13], h["qsos"]) for h in hours] == [("12", 4), ("13", 1), ("14", 0), ("15", 1)]
    assert hours[0]["bands"] == {"20m": 4} and hours[1]["operators"] == {"PD0ZZZ": 1}


def test_pauses_with_who_came_after(pacc):
    now, long, first = report(pacc)["pauses"]
    assert (now["station"], now["to"], now["minutes"]) == ("mult", None, 215)
    assert (long["station"], long["minutes"]) == ("run", 149)
    assert (first["minutes"], first["before"], first["after"]) == (80, "PE5JW", "PD0ZZZ")
    # na de contest is niemand meer "nu stil"
    later = Analysis(MonitorData(pacc)).report({}, real_now=datetime(2026, 2, 15, 13, 0, tzinfo=UTC))
    assert all(pause["to"] for pause in later["pauses"])


def test_filters(pacc):
    mult = report(pacc, station="mult")
    assert mult["total"]["qsos"] == 2 and {p["station"] for p in mult["pauses"]} == {"mult"}
    assert mult["options"]["band"] == ["40m", "20m"]  # de keuzes blijven alle keuzes
    assert report(pacc, operator="PE5JW", band="40m")["total"]["qsos"] == 0
    assert report(pacc, station="x' OR 1=1 --")["hours"] == []


def test_new_qso_shows_up(pacc, monkeypatch):
    from renfield_plus.monitor import analysis

    monkeypatch.setattr(analysis, "KEEP", 0)
    monkeypatch.setattr(analysis, "KEEP_FACTOR", 0)
    page = Analysis(MonitorData(pacc))
    assert page.report({}, NOW)["total"]["qsos"] == 6
    log(pacc.database, (239.5, "G4DDD", 7, "run", "PD0ZZZ", 1, G))
    assert page.report({}, NOW)["total"]["qsos"] == 7


def test_best_hour_is_any_60_minutes():
    start = datetime(2026, 2, 14, 12, 0, tzinfo=UTC)
    times = [start + timedelta(minutes=m) for m in (0, 50, 55, 70, 109, 110)]
    assert best_hour(times) == (4, times[1])
    assert best_hour([]) == (0, None)


def test_bands_from_low_to_high():
    assert sorted(["10m", "70cm", "160m", "2m", "?"], key=_order)[:3] == ["160m", "10m", "2m"]


CONTESTS = sorted({name for name, rule in scoring.RULES.items() if rule.mults} | set(scoring.PLUGIN_MULTS)
                  | {name for name, contest in not1mm_contests.CONTESTS.items() if contest.mults})


@pytest.mark.parametrize("contest", CONTESTS)
@pytest.mark.parametrize("call", ["PE5JW", "K1ABC"])
def test_mults_add_up_to_the_score(db, contest, call):
    """Per QSO toegewezen of in één keer geteld: het aantal multipliers is hetzelfde."""
    app = choose(db, contest, call=call, SentExchange="GD")
    with db.batch():
        for i, qso in enumerate(contest_log(app.contest.cabrillo_name)):
            qso["Mode"] = "SSB" if qso["Mode"] in ("USB", "LSB") else qso["Mode"]
            if i % 3 == 0:  # ook letters als uitwisseling
                qso.update(NR=["GD", "JO22", "NM"][i % 9 // 3], Exchange1="JO22AB")
            assert db.log_contact(qso)
    found = scoring.new_mults(app)
    assert sum(found.values()) == app.contest.show_mults(app)


def test_contest_without_known_mults(db):
    app = choose(db, "stew_perry_topband")
    assert report(app)["has_mults"] is False and scoring.new_mults(app) == {}


def test_page_and_api(pacc):
    server = MonitorServer(pacc, "127.0.0.1", 0).start()
    url = f"http://127.0.0.1:{server.port}"
    try:
        status, kind, body = get(url + "/analyse")
        assert status == 200 and kind.startswith("text/html") and b"analyse.js" in body
        for name in ("analyse.js", "analyse.css"):
            assert get(f"{url}/static/{name}")[0] == 200
        found = json.loads(get(url + "/api/analysis?operator=PE5JW")[2])
        assert found["total"]["qsos"] == 2
        assert get(url + "/api/analysis", method="POST")[0] == 405
    finally:
        server.stop()
