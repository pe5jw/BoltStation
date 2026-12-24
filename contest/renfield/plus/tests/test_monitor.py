"""Fase 4: de contest-monitor (webpagina) leest alleen en geeft de juiste cijfers."""

import importlib.util
import json
import os
import time
import urllib.error
import urllib.request
from datetime import UTC, datetime
from pathlib import Path

import pytest
from conftest import make_qso
from test_app import bare_app

from renfield_plus.monitor import geo
from renfield_plus.monitor.data import CONTEST_HOURS, MonitorData
from renfield_plus.monitor.server import MonitorServer

NOW = datetime(2026, 12, 17, 13, 0, tzinfo=UTC)


# ------------------------------------------------------------------------- geo

@pytest.mark.parametrize(
    ("call", "country", "continent"),
    [("PE5JW", "Netherlands", "EU"), ("K1ABC", "United States", "NA"), ("W6/G4ABC", "United States", "NA"),
     ("G4ABC/P", "England", "EU"), ("VK2ABC", "Australia", "OC"), ("ZS6AA", "South Africa", "AF")],
)
def test_lookup_country(call, country, continent):
    info = geo.lookup(call)
    assert info["country"] == country
    assert info["continent"] == continent


def test_lookup_exact_call_beats_prefix():
    assert geo.lookup("9M4SDX")["country"] == "Spratly Islands"


def test_lookup_unknown():
    assert geo.lookup("") is None
    assert geo.lookup("Q") is None


def test_grid_to_latlon():
    assert geo.grid_to_latlon("JO22") == (52.5, 5.0)
    lat, lon = geo.grid_to_latlon("jo22oc")
    assert (round(lat, 3), round(lon, 3)) == (52.104, 5.208)
    assert geo.grid_to_latlon("ZZ99") is None
    assert geo.grid_to_latlon("") is None


def test_position_prefers_grid():
    assert geo.position("K1ABC", "JO22") == (52.5, 5.0)
    lat, lon = geo.position("K1ABC", "")
    assert lon < -60


def test_west_is_negative_longitude():
    assert geo.lookup("JA1XYZ")["lon"] > 100
    assert geo.lookup("LU1AA")["lon"] < -40


# ------------------------------------------------------------------------ data

def monitor_app(db, **extra):
    app = bare_app(db)
    app.station = {"Call": "pe5jw", "GridSquare": "JO22"}
    app.contest_settings = {"StartDate": "2026-12-17 00:00:00"}
    app.__dict__.update(extra)
    return app


def fill(db, rows):
    with db.batch():
        for call, ts, band, station, op in rows:
            assert db.log_contact(make_qso(call=call, ts=ts, Band=band, NetBiosName=station, Operator=op))


def test_state_uses_app_scores_and_duration(db):
    fill(db, [("PA1AA", "2026-12-17 12:50:00", "14", "shack1", "PE5JW")])
    app = monitor_app(db, monitor_scores=(10, 4, 40))
    state = MonitorData(app).state(real_now=NOW)
    assert state["score"] == {"qsos": 1, "points": 10, "mults": 4, "score": 40}
    assert state["station"]["call"] == "PE5JW"
    assert state["station"]["lat"] == 52.5
    assert state["contest"]["start"] == "2026-12-17 00:00:00"
    assert state["contest"]["hours"] is None  # TEST staat niet in de tabel
    assert state["now"] == "2026-12-17 13:00:00"
    assert state["replay"] is False


def test_known_contest_has_duration(db, monkeypatch):
    monkeypatch.delenv("RENFIELD_MONITOR_HOURS", raising=False)
    db.current_contest = "CQ-WW-CW"
    assert MonitorData(monitor_app(db)).state(real_now=NOW)["contest"]["hours"] == 48
    monkeypatch.setenv("RENFIELD_MONITOR_HOURS", "6")
    assert MonitorData(monitor_app(db)).state(real_now=NOW)["contest"]["hours"] == 6.0


def test_duration_table_uses_plugin_cabrillo_names():
    plugins = Path(importlib.util.find_spec("renfield").origin).parent / "plugins"
    names = set()
    for path in plugins.glob("*.py"):
        for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
            if line.startswith("cabrillo_name"):
                names.add(line.split("=", 1)[1].strip().strip("\"'"))
    unknown = set(CONTEST_HOURS) - names
    assert not unknown, f"geen plug-in met cabrillo_name {unknown}"


def test_old_log_is_replay(db):
    fill(db, [("PA1AA", "2026-11-28 10:00:00", "14", "shack1", "PE5JW")])
    state = MonitorData(monitor_app(db)).state(real_now=NOW)
    assert state["replay"] is True
    assert state["now"] == "2026-11-28 10:00:00"


def test_qsos_incremental_with_position(db):
    fill(db, [("PA1AA", "2026-12-17 12:00:00", "14", "s1", "PE5JW"),
              ("K1ABC", "2026-12-17 12:01:00", "7", "s2", "PA1AA")])
    data = MonitorData(monitor_app(db))
    first = data.qsos()
    assert [r[2] for r in first["rows"]] == ["PA1AA", "K1ABC"]
    row = dict(zip(first["fields"], first["rows"][1], strict=True))
    assert row["country"] == "United States" and row["continent"] == "NA" and row["lon"] < -60
    assert row["station"] == "s2" and row["operator"] == "PA1AA"
    assert data.qsos(after=first["last"])["rows"] == []
    fill(db, [("DL1ABC", "2026-12-17 12:02:00", "14", "s1", "PE5JW")])
    assert [r[2] for r in data.qsos(after=first["last"])["rows"]] == ["DL1ABC"]
    assert data.qsos(limit=1)["more"] is True


def test_qsos_only_active_contest(db):
    fill(db, [("PA1AA", "2026-12-17 12:00:00", "14", "s1", "PE5JW")])
    db.log_contact(make_qso(call="G4XYZ", ContestName="OTHER"))
    assert [r[2] for r in MonitorData(monitor_app(db)).qsos()["rows"]] == ["PA1AA"]


def test_activity_rates_and_live_band(db):
    rows = [(f"DL{i}AA", f"2026-12-17 12:{i:02d}:00", "14", "run", "PE5JW") for i in range(55, 60)]
    rows += [(f"G{i}AA", f"2026-12-17 12:{i:02d}:00", "7", "mult", "PA1AA") for i in range(10, 40, 3)]
    fill(db, rows)
    app = monitor_app(db, operators_seen={"PE5JW": ["run", "20M", "CW"], "XX": "kapot"})
    act = MonitorData(app).activity(real_now=NOW)
    by = {s["station"]: s for s in act["stations"]}
    assert by["run"]["rate10"] == 30 and by["run"]["rate60"] == 5 and by["run"]["total"] == 5
    assert by["run"]["band"] == "20M"  # live van de werkplek
    assert by["run"]["last_call"] == "DL59AA"
    assert by["mult"]["rate10"] == 0 and by["mult"]["rate60"] == 10
    assert by["mult"]["band"] == 7.0  # uit het log
    assert sum(n for _, n in act["series"]["mult"]) == 10
    assert act["band_hours"]["14.0"] == [["2026-12-17 12:00:00", 5]]


def test_monitor_does_not_write(db):
    fill(db, [("PA1AA", "2026-12-17 12:00:00", "14", "s1", "PE5JW")])
    before = Path(db.database).stat().st_mtime_ns, os.path.getsize(db.database)
    data = MonitorData(monitor_app(db))
    data.state(real_now=NOW)
    data.qsos()
    data.activity(real_now=NOW)
    assert (Path(db.database).stat().st_mtime_ns, os.path.getsize(db.database)) == before


# ---------------------------------------------------------------------- server

@pytest.fixture
def server(db):
    fill(db, [("PA1AA", "2026-12-17 12:00:00", "14", "s1", "PE5JW")])
    srv = MonitorServer(monitor_app(db, monitor_scores=(1, 1, 1)), "127.0.0.1", 0).start()
    assert srv.error is None
    yield f"http://127.0.0.1:{srv.port}"
    srv.stop()


def get(url, method="GET"):
    req = urllib.request.Request(url, method=method)
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            return resp.status, resp.headers.get("Content-Type", ""), resp.read()
    except urllib.error.HTTPError as err:
        return err.code, "", b""


def test_server_pages_and_api(server):
    assert get(server + "/kaart")[0] == 200
    status, ctype, body = get(server + "/")
    assert status == 200 and ctype.startswith("text/html") and b"monitor.js" in body
    for name in ("monitor.js", "monitor.css", "world.json"):
        assert get(f"{server}/static/{name}")[0] == 200
    assert json.loads(get(server + "/api/state")[2])["score"]["qsos"] == 1
    assert len(json.loads(get(server + "/api/qsos?after=0")[2])["rows"]) == 1
    assert json.loads(get(server + "/api/qsos?after=x")[2])["last"] == 1
    assert json.loads(get(server + "/api/activity")[2])["stations"][0]["station"] == "s1"


def test_server_is_read_only(server):
    assert get(server + "/api/state", method="POST")[0] == 405
    assert get(server + "/api/state", method="DELETE")[0] == 405
    assert get(server + "/static/nope.js")[0] == 404
    assert get(server + "/static/..%2Fdata%2Fcty.json")[0] == 404


def test_port_in_use_is_reported(server, db):
    port = int(server.rsplit(":", 1)[1])
    other = MonitorServer(monitor_app(db), "127.0.0.1", port).start()
    assert other.error is not None


def test_app_starts_monitor_from_env(db, monkeypatch):
    app = monitor_app(db)
    app.log_info = lambda msg: app.server_msg.on_update(msg)
    app.monitor = None
    monkeypatch.setenv("RENFIELD_MONITOR", "127.0.0.1:0")
    app.start_monitor()
    try:
        assert app.monitor is not None
        assert "Contest-monitor: http://localhost:" in app.server_msg.contents[0]
    finally:
        app.monitor.stop()


def test_app_without_env_starts_nothing(db, monkeypatch):
    monkeypatch.delenv("RENFIELD_MONITOR", raising=False)
    app = monitor_app(db)
    app.start_monitor()
    assert app.monitor is None


# ------------------------------------------------------------------------ demo

def test_demo_history_and_live_packets(db):
    import threading

    from renfield_plus.monitor import demo

    now = datetime(2026, 12, 24, 18, 0, tzinfo=UTC)
    rows = demo.history(now)
    assert len(rows) > 2000
    assert {r["NetBiosName"] for r in rows} == set(demo.STATIONS)
    tent_last = max(r["TS"] for r in rows if r["NetBiosName"] == "tent")
    assert tent_last < "2026-12-24 13:00:00"  # de tent valt stil (melding op de pagina)
    assert all(r["Points"] == 1 and r["Continent"] for r in rows)
    assert {r["Mode"] for r in rows} >= {"CW", "USB", "LSB"}

    sent, stop = [], threading.Event()
    d = demo.Demo(lambda p: sent.append(json.loads(p)), stop, speed=5000)
    count = d.prepare(db, now)
    assert count == len(rows)
    assert db._one_uncached("select count(*) as n from DXLOG where ContestName = 'PACC'")["n"] == count
    assert sent[0]["cmd"] == "NEWDB" and sent[0]["ContestName"] == "pacc"
    assert d.prepare(db, now) == count  # opnieuw starten: geen dubbel log
    assert db._one_uncached("select count(*) as n from DXLOG where ContestName = 'PACC'")["n"] == count
    t = threading.Thread(target=d.run)
    t.start()
    time.sleep(0.6)
    stop.set()
    t.join(2)
    posts = [p for p in sent if p["cmd"] == "POST"]
    assert posts and {p["NetBiosName"] for p in posts} <= {"shack-run", "shack-mult"}


def test_toggle_monitor_key(db, monkeypatch):
    app = monitor_app(db)
    app.log_info = lambda msg: app.server_msg.on_update(msg)
    app.monitor = None
    monkeypatch.setenv("RENFIELD_MONITOR", "127.0.0.1:0")
    assert ("m", "toggle_monitor", "Monitor aan/uit") in type(app).BINDINGS
    app.action_toggle_monitor()
    assert app.monitor is not None
    port = app.monitor.port
    app.action_toggle_monitor()
    assert app.monitor is None and app.server_msg.contents[0].endswith("Contest-monitor gestopt.")
    monkeypatch.setenv("RENFIELD_MONITOR", f"127.0.0.1:{port}")
    app.action_toggle_monitor()  # dezelfde poort meteen weer vrij
    try:
        assert app.monitor is not None and app.monitor.port == port
    finally:
        app.monitor.stop()


def test_demo_has_operator_changes():
    from renfield_plus.monitor import demo
    assert demo.operator_at("shack-run", 0) == "PE5JW"
    assert demo.operator_at("shack-run", 7) == "PD1RUN"
    assert demo.operator_at("shack-mult", 12) == "PD1RUN"
    assert demo.operator_at("tent", 10) == "PD0ZZZ"
    ops = {(r["NetBiosName"], r["Operator"]) for r in demo.history(datetime.now(UTC))}
    assert ("shack-run", "PA2OPS") in ops and ("shack-mult", "PD1RUN") in ops


def test_operator_change_moves_to_end_of_operators_seen():
    """Na een operatorwissel staat de nieuwe operator achteraan, zodat de monitor hem kiest."""
    from renfield_plus.dispatch import PacketHandler

    class App:
        operators_seen = {}

    d = PacketHandler.__new__(PacketHandler)
    d.app = App()
    d._note_operator({"Operator": "PE5JW", "NetBiosName": "run", "Mode": "CW"}, "7")
    d._note_operator({"Operator": "PD1RUN", "NetBiosName": "run", "Mode": "CW"}, "7")
    d._note_operator({"Operator": "PE5JW", "NetBiosName": "run", "Mode": "CW"}, "7")
    assert list(App.operators_seen) == ["PD1RUN", "PE5JW"]
