"""Herstart, oude QSO's, proef-QSO's en starten zonder netwerk."""

import random
import socket
import types
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest
from conftest import make_qso
from test_app import bare_app

from renfield_plus import n1mm, n1mm_sim, network
from renfield_plus.dispatch import PacketHandler
from renfield_plus.resume import Resume

NOW = datetime(2026, 12, 26, 12, 0, tzinfo=UTC)


def contest_app(db, folder):
    app = bare_app(db)
    module = SimpleNamespace(cabrillo_name="TEST", dupe_type=2, name="Test")
    app.handler = PacketHandler(app, load_plugin=lambda name: module)
    app.resume = Resume(app, str(folder))
    return app


def ago(**delta):
    return (datetime.now(UTC) - timedelta(**delta)).strftime("%Y-%m-%d %H:%M:%S")


def test_contest_is_back_after_restart(db, tmp_path):
    app = contest_app(db, tmp_path)
    db.current_contest = ""
    db.log_contact(make_qso(ts=ago(hours=3)))
    app.inbox.put(b'{"cmd": "CURRENT_CONTEST", "ContestName": "pacc"}')
    app.server_message()
    app.station = {"Call": "PA6D", "GridSquare": "JO22"}
    app.server_message()

    db.current_contest = ""
    fresh = contest_app(db, tmp_path)
    fresh.start_resume()
    assert db.current_contest == "TEST" and fresh.contest.name == "Test"
    assert fresh.station["GridSquare"] == "JO22"
    assert fresh.active_contest is None  # Renfield blijft de clients vragen welke contest het is
    fresh.server_message()
    assert fresh.resume.load()["plugin"] == "pacc"  # niet overschreven door de lege naam


def test_old_or_broken_contest_does_not_come_back(db, tmp_path):
    app = contest_app(db, tmp_path)
    assert app.resume.load() is None
    db.log_contact(make_qso(ts="2026-12-20 12:00:00"))
    app.active_contest = "pacc"
    app.resume.check(NOW)
    assert app.resume.load(NOW) is None
    assert app.resume.load(NOW - timedelta(days=5))["contest"] == "TEST"
    (tmp_path / "last_contest.json").write_text("{kapot")
    assert app.resume.load(NOW - timedelta(days=5)) is None


def test_warning_for_qsos_of_last_year(db, tmp_path):
    app = contest_app(db, tmp_path)
    app.active_contest = "pacc"
    db.log_contact(make_qso(ts="2026-12-26 11:00:00"))
    assert app.resume.check(NOW) == []
    app = contest_app(db, tmp_path)
    app.active_contest = "pacc"
    db.log_contact(make_qso(call="PA2AA", ts="2025-02-08 11:00:00"))
    (line,) = app.resume.check(NOW)
    assert "1 QSO's" in line and "2025-02-08" in line
    assert app.resume.check(NOW) == []  # één keer
    app = contest_app(db, tmp_path)
    app.active_contest = "general_logging"
    assert app.resume.check(NOW) == []


def test_test_contacts_go_when_the_real_n1mm_starts(db, tmp_path):
    app = contest_app(db, tmp_path)
    listener = n1mm.N1MMListener(app, feed=app.inbox.put_nowait)
    rnd = random.Random(1)

    def calls():
        app.server_message()
        return [r["Call"] for r in db._many("select Call from DXLOG;")]

    payload, fields = n1mm_sim.contactinfo(rnd, "RUN", "PE5JW", datetime.now(UTC), call="K1ABC")
    listener.handle(payload)
    assert calls() == ["K1ABC"]
    listener.handle(n1mm_sim._xml("contactdelete", {"app": n1mm.TEST_APP, "StationName": "RUN", "ID": fields["ID"]}))
    assert calls() == []
    listener.handle(payload)
    assert calls() == ["K1ABC"] and app.station == {"Call": "PA6D"}
    real = payload.replace(b"N1MM-TEST", b"N1MM").replace(b"K1ABC", b"W1AW").replace(b"PA6D", b"PI4AA")
    listener.handle(real)
    assert calls() == ["W1AW"] and app.station == {"Call": "PI4AA"}
    # en een proef die bleef staan gaat weg bij de volgende start
    listener.handle(payload)
    assert sorted(calls()) == ["K1ABC", "W1AW"]
    app.start_resume()
    assert calls() == ["W1AW"]


@pytest.fixture
def no_network(monkeypatch):
    """Een socketmodule als op een pc zonder netwerk."""
    state = SimpleNamespace(up=False, joined=[])

    class Offline(network.MulticastSocket):
        def _raw_setsockopt(self, level, option, value, *rest):
            if level == socket.IPPROTO_IP and option == socket.IP_ADD_MEMBERSHIP:
                if not state.up:
                    raise OSError(19, "No such device")
                state.joined.append(bytes(value))
                return
            if level == socket.IPPROTO_IP and option == socket.IP_MULTICAST_IF:
                return
            super()._raw_setsockopt(level, option, value, *rest)

    monkeypatch.setattr(network, "MulticastSocket", Offline)
    return state


def open_like_renfield(interface):
    module = types.ModuleType("m")
    module.socket = socket
    with network.tolerant_socket(module, interface):
        sock = module.socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.setsockopt(module.socket.SOL_SOCKET, module.socket.SO_REUSEADDR, 1)
        sock.setsockopt(
            module.socket.IPPROTO_IP, module.socket.IP_ADD_MEMBERSHIP,
            module.socket.inet_aton("239.1.1.1") + module.socket.inet_aton("0.0.0.0"),
        )
    assert module.socket is socket
    return sock


def test_start_without_network_and_join_later(no_network, db):
    sock = open_like_renfield("192.168.1.50")
    with sock:
        assert not sock.online and sock.sendto(b"x", ("239.1.1.1", 2239)) == 0
        app = bare_app(db)
        app.network_socket = sock
        app.INTERFACE_IP = "192.168.1.50"
        app.server_message()
        app._flush_log()
        assert "Geen netwerk op 192.168.1.50" in app.server_msg.contents[0]
        no_network.up = True
        assert sock.join()
        assert no_network.joined == [socket.inet_aton("239.1.1.1") + socket.inet_aton("192.168.1.50")]
        app.server_message()
        app._flush_log()
        assert "Netwerk gevonden" in app.server_msg.contents[0]


def test_interface_setting(monkeypatch):
    monkeypatch.delenv("RENFIELD_INTERFACE", raising=False)
    assert network.interface_ip() == "0.0.0.0"
    monkeypatch.setenv("RENFIELD_INTERFACE", "192.168.1.50")
    assert network.interface_ip() == "192.168.1.50"
    monkeypatch.setenv("RENFIELD_INTERFACE", "eth0")
    assert network.interface_ip() == "0.0.0.0"
