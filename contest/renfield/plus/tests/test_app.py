"""Fase 2: ontvanger in een eigen thread, batches, ACK na commit, vertraagd verversen."""

import json
import socket
import time

from conftest import make_qso

from renfield_plus import app as appmod
from renfield_plus.app import LOG_LINES, MAX_PACKETS_PER_TICK, PlusApplication
from renfield_plus.dispatch import Outcome, PacketHandler


class FakeMsg:
    """Zoals upstream Msg: nieuwste regel vooraan."""

    def __init__(self):
        self.contents = [""]
        self.draws = 0

    def on_update(self, message):
        self.contents.insert(0, message)
        self.draws += 1

    def update(self, _text):
        self.draws += 1


class FakeSocket:
    def __init__(self):
        self.sent = []

    def sendto(self, data, _addr):
        self.sent.append(json.loads(data))


def bare_app(db=None):
    app = object.__new__(PlusApplication)
    d = app.__dict__
    d["server_msg"] = FakeMsg()
    d["network_socket"] = FakeSocket()
    d["MULTICAST_GROUP"], d["MULTICAST_PORT"] = "239.1.1.1", 2239
    d["database"] = db
    d["contest"] = None
    d["active_contest"] = ""
    d["station"] = {}
    d["contest_settings"] = {}
    d["operators_seen"] = {}
    d["refreshed"] = []
    for name in ("contest", "contacts", "scoring", "operators"):
        d[f"update_{name}_window"] = (lambda n=name: app.refreshed.append(n))
    app._setup_plus()
    d["handler"] = PacketHandler(app, load_plugin=lambda name: None)
    return app


def post(**extra):
    return json.dumps({"cmd": "POST", **make_qso(**extra)}).encode()


def acks(app, subject="POST"):
    return [p for p in app.network_socket.sent if p.get("subject") == subject]


def test_log_is_capped_and_drawn_once_per_tick():
    app = bare_app()
    for _ in range(LOG_LINES * 3):
        app.inbox.put(b"kapot")
    draws = app.server_msg.draws
    # Het log wordt hooguit af en toe getekend: op een trage pc staan er na het laatste pakket
    # nog regels klaar voor een volgende tik.
    while not app.inbox.empty() or app._log_buffer:
        app.server_message()
    assert len(app.server_msg.contents) == LOG_LINES
    # een paar tikken, niet 900 keer tekenen
    assert app.server_msg.draws - draws < 10


def test_batch_stores_all_and_acks_after_commit(db):
    app = bare_app(db)
    for i in range(150):
        app.inbox.put(post(call=f"PA{i}AA"))
    app.server_message()
    assert db.fetch_qso_count()["qsos"] == 150
    assert len(acks(app)) == 150


def test_at_most_one_batch_per_round(db, monkeypatch):
    monkeypatch.setattr(appmod, "TICK_BUDGET", 0.0)
    app = bare_app(db)
    for i in range(MAX_PACKETS_PER_TICK + 5):
        app.inbox.put(post(call=f"PB{i}AA"))
    app.server_message()
    assert len(acks(app)) == MAX_PACKETS_PER_TICK
    app.server_message()
    assert len(acks(app)) == MAX_PACKETS_PER_TICK + 5


def test_failed_commit_falls_back_to_one_by_one(db, monkeypatch):
    app = bare_app(db)
    real_batch = db.batch
    calls = []

    def broken_batch():
        calls.append(1)

        class Ctx:
            def __enter__(self_inner):
                self_inner.cm = real_batch()
                return self_inner.cm.__enter__()

            def __exit__(self_inner, *exc):
                # commit "mislukt": alles terugdraaien
                try:
                    raise RuntimeError("disk full")
                except RuntimeError as err:
                    self_inner.cm.__exit__(RuntimeError, err, err.__traceback__)
                    raise

        return Ctx()

    monkeypatch.setattr(db, "batch", broken_batch)
    for i in range(5):
        app.inbox.put(post(call=f"PC{i}AA"))
    app.server_message()
    assert calls == [1]
    # één voor één opnieuw: alles toch opgeslagen, elk precies één ACK
    assert db.fetch_qso_count()["qsos"] == 5
    assert len(acks(app)) == 5


def test_no_ack_when_write_fails(db, monkeypatch):
    app = bare_app(db)
    monkeypatch.setattr(db, "log_contact", lambda record: False)
    app.inbox.put(post())
    app.inbox.put(post())
    app.server_message()
    assert acks(app) == []


def test_refresh_is_debounced(db):
    app = bare_app(db)
    app.inbox.put(post(call="PD1AA"))
    app.server_message()
    first = list(app.refreshed)
    # statistieken en score samen (één achtergrondberekening) plus operators
    assert {"contacts", "operators"} <= set(first)
    for i in range(20):
        app.inbox.put(post(call=f"PE{i}AA"))
        app.server_message()
    # binnen 0,5 s geen nieuwe verversing; de wijziging blijft wel staan
    assert app.refreshed == first
    assert app._pending_refresh
    app._last_refresh -= 1
    app.server_message()
    assert len(app.refreshed) > len(first)


def test_refresh_error_does_not_break_tick(db):
    app = bare_app(db)

    def boom():
        raise ValueError("plug-in stuk")

    app.__dict__["update_contacts_window"] = boom
    app.inbox.put(post())
    app.server_message()
    assert len(acks(app)) == 1
    app._flush_log()  # in een tik met verversen wordt het log een tik later getekend
    assert any("plug-in stuk" in line for line in app.server_msg.contents)


def test_receiver_thread_reads_socket():
    app = bare_app()
    rx = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    rx.bind(("127.0.0.1", 0))
    rx.settimeout(0.1)
    app.__dict__["network_socket"] = rx
    app.start_receiver()
    tx = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        for i in range(500):
            tx.sendto(f"pakket {i}".encode(), rx.getsockname())
        deadline = time.monotonic() + 5
        while app.inbox.qsize() < 500 and time.monotonic() < deadline:
            time.sleep(0.01)
        assert app.inbox.qsize() == 500
    finally:
        app.on_unmount()
        app._receiver.join(1)
        tx.close()
        rx.close()
    assert not app._receiver.is_alive()


def test_bad_outcome_is_skipped():
    app = bare_app()

    class H:
        def handle(self, payload):
            return None if payload == b"x" else Outcome(messages=["ok"])

    app.__dict__["handler"] = H()
    app.inbox.put(b"x")
    app.inbox.put(b"y")
    app.server_message()
    assert any(line.endswith("ok") for line in app.server_msg.contents)


def test_get_sn_inside_batch(db):
    app = bare_app(db)
    for _ in range(3):
        app.inbox.put(json.dumps({"cmd": "GET_SN", "Operator": "PE5JW", "NetBiosName": "s"}).encode())
    app.server_message()
    assert [p["sn"] for p in acks(app, "GET_SN")] == [1, 2, 3]


class FakeTable:
    def __init__(self):
        self.value = None

    def on_update(self, value):
        self.value = value


class FakeContest:
    """Plug-in die zijn cijfers uit app.database haalt, zoals de echte."""

    def get_points(self, app):
        return app.database.fetch_points()["Points"]

    def show_mults(self, app):
        return app.database.fetch_country_count()["dxcc_count"]

    def calc_score(self, app):
        return self.get_points(app) * self.show_mults(app)


def scored_app(db):
    app = bare_app(db)
    d = app.__dict__
    for name in ("update_contacts_window", "update_scoring_window"):
        d.pop(name)
    d["contactsinfo"], d["scoringinfo"] = FakeTable(), FakeTable()
    d["contest"] = FakeContest()
    d["call_from_thread"] = lambda fn, *a: fn(*a)
    return app


def wait_idle(app):
    deadline = time.monotonic() + 5
    while app._scores_busy and time.monotonic() < deadline:
        time.sleep(0.01)
    assert not app._scores_busy


def test_scores_are_computed_in_background(db):
    app = scored_app(db)
    db.log_contact(make_qso(Points=2, CountryPrefix="PA"))
    db.log_contact(make_qso(call="DL1AA", Points=3, CountryPrefix="DL"))
    app.update_scoring_window()
    wait_idle(app)
    assert [tuple(r) for r in app.contactsinfo.value] == [(14.0, 2, 2, 0, 0, 5)]
    view = app.scoringinfo.value
    assert (view.contest.get_points(None), view.contest.show_mults(None),
            view.contest.calc_score(None)) == (5, 2, 10)


def test_scores_requested_while_busy_run_again(db):
    app = scored_app(db)
    app._scores_busy = True
    app.update_contacts_window()
    assert app._scores_again
    db.log_contact(make_qso(Points=4))
    app._scores_busy = False
    app._show_scores([], None, None)  # vorige berekening klaar: meteen opnieuw
    wait_idle(app)
    assert app.scoringinfo.value.contest.get_points(None) == 4


def test_score_error_is_logged_not_raised(db):
    app = scored_app(db)

    class Broken:
        def get_points(self, _app):
            raise ValueError("plug-in stuk")

    app.__dict__["contest"] = Broken()
    app.update_scoring_window()
    wait_idle(app)
    assert any("plug-in stuk" in line for line in app.server_msg.contents)


def test_no_contest_shows_zero(db):
    app = scored_app(db)
    app.__dict__["contest"] = None
    app.update_scoring_window()
    wait_idle(app)
    assert app.scoringinfo.value.contest is None
