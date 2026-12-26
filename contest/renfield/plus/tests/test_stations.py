"""Stations op afstand (TCP) naast de multicast: aanmelden, antwoorden, chat, wegvallen."""

import json
import queue
import socket
import time

import pytest
from conftest import make_qso
from test_app import bare_app

from renfield_plus import stations
from renfield_plus.stations import StationServer


def until(condition, timeout=3.0):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if result := condition():
            return result
        time.sleep(0.01)
    return condition()


class Remote:
    """Een Not1MM-plus die inbelt."""

    def __init__(self, server, name="ver", hello=True, instance="a", **extra):
        self.sock = socket.create_connection(("127.0.0.1", server.port), 3)
        self.sock.settimeout(3)
        self.lines = self.sock.makefile("rb")
        if hello:
            self.send({"cmd": "HELLO", "NetBiosName": name, "Operator": "PE5JW", "instance": instance, **extra})
            assert self.read() == {"cmd": "PING", "host": "server"}

    def send(self, packet):
        self.sock.sendall(packet if isinstance(packet, bytes) else json.dumps(packet).encode() + b"\n")

    def read(self):
        """Het volgende pakket, of None als de verbinding dicht is."""
        try:
            line = self.lines.readline()
        except ConnectionError:
            return None
        return json.loads(line) if line else None

    def quiet(self, seconds=0.2):
        self.sock.settimeout(seconds)
        try:
            return self.sock.recv(1000) == b""
        except TimeoutError:
            return True
        finally:
            self.sock.settimeout(3)

    def close(self):
        self.lines.close()
        self.sock.close()


@pytest.fixture
def server():
    fed, lan, told = queue.Queue(), [], []
    server = StationServer(0, "127.0.0.1", feed=fed.put, to_lan=lan.append, tell=told.append).start()
    assert server.error is None
    server.fed, server.lan, server.told = fed, lan, told
    yield server
    server.stop()


def test_only_own_networks():
    for address in ("127.0.0.1", "192.168.8.20", "10.0.0.1", "100.101.102.103", "::1", "fd7a:115c:a1e0::1"):
        assert stations.allowed(address)
    for address in ("8.8.8.8", "100.128.0.1", "2a00:1450::1", "?"):
        assert not stations.allowed(address)


def test_station_signs_in_and_out(server):
    remote = Remote(server, "VER[1]", ip="100.64.0.7")
    assert server.names() == ["VER1"]  # geen opmaakcodes op het scherm
    assert server.told == ["Station VER1 (PE5JW) verbonden: 100.64.0.7 via 127.0.0.1."]
    remote.close()
    assert until(lambda: not server.names())
    assert until(lambda: len(server.told) == 2) and "niet meer verbonden" in server.told[1]


def test_answers_go_only_to_who_asked(server):
    one, two = Remote(server, "een"), Remote(server, "twee")
    server.send({"cmd": "RESPONSE", "recipient": "twee", "subject": "GET_SN", "sn": 5})
    assert two.read()["sn"] == 5
    assert one.quiet()
    server.send({"cmd": "PING", "host": "server"})
    assert one.read()["cmd"] == two.read()["cmd"] == "PING"
    one.close(), two.close()


def test_packets_reach_the_app_whole_and_in_order(server):
    remote = Remote(server)
    data = b"".join(json.dumps({"cmd": "POST", "n": n, "vul": "x" * 900}).encode() + b"\n" for n in range(300))
    for start in range(0, len(data), 7001):
        remote.send(data[start:start + 7001])
    assert [json.loads(server.fed.get(timeout=3))["n"] for _ in range(300)] == list(range(300))
    remote.send({"cmd": "ALIVE"})
    remote.send(b"geen json\n[1]\n")
    remote.send({"cmd": "LOG"})
    assert json.loads(server.fed.get(timeout=3)) == {"cmd": "LOG"}  # de rest is overgeslagen
    remote.close()


def test_chat_goes_both_ways_once(server):
    one, two = Remote(server, "een"), Remote(server, "twee")
    one.send({"cmd": "CHAT", "sender": "A", "message": "hoi"})
    assert one.read()["message"] == two.read()["message"] == "hoi"
    assert until(lambda: len(server.lan) == 1)
    server.from_lan(server.lan[0])  # onze eigen multicast, die terugkomt
    assert one.quiet() and server.fed.empty()
    server.from_lan(json.dumps({"cmd": "CHAT", "sender": "B", "message": "van het LAN"}).encode())
    assert one.read()["message"] == two.read()["message"] == "van het LAN"
    server.from_lan(b'{"cmd": "POST", "Call": "CHAT"}')
    assert one.quiet()
    one.close(), two.close()


def test_strangers_are_refused(server):
    for first in (b"GET / HTTP/1.1\r\n", b'{"cmd": "POST"}\n', b'{"cmd": "HELLO"}\n'):
        remote = Remote(server, hello=False)
        remote.send(first)
        assert remote.read() is None
        remote.close()
    Remote(server, hello=False).close()  # Bolttunnel kijkt of de poort open is
    assert server.names() == [] and server.told == [] and server.fed.empty()


def test_address_from_the_internet_is_refused(server, monkeypatch):
    monkeypatch.setattr(stations, "allowed", lambda _address: False)
    remote = Remote(server, hello=False)
    assert remote.read() is None
    assert "geweigerd" in server.told[0]
    remote.close()


def test_same_station_calls_again(server):
    old = Remote(server, "ver")
    new = Remote(server, "ver")  # de oude verbinding is nog niet als dood gezien
    assert old.read() is None
    assert server.names() == ["ver"] and "opnieuw verbonden" in server.told[-1]
    server.send({"cmd": "PING", "host": "server"})
    assert new.read()["cmd"] == "PING"
    old.close(), new.close()


def test_two_computers_with_one_name_are_reported(server):
    one, two = Remote(server, "pc", instance="a"), Remote(server, "pc", instance="b")
    assert any("twee stations heten pc" in line for line in server.told)
    assert server.names() == ["pc", "pc"]
    one.close(), two.close()


def test_silent_station_is_dropped(server, monkeypatch):
    monkeypatch.setattr(stations, "SILENCE", 0.1)
    remote = Remote(server)
    assert remote.read() is None and until(lambda: not server.names())
    remote.close()


def test_station_that_takes_nothing_is_dropped(server, monkeypatch):
    monkeypatch.setattr(stations, "MAX_WAITING", 100_000)
    remote = Remote(server)
    for _ in range(400):
        server.send({"cmd": "PING", "vul": "x" * 50_000})
    assert until(lambda: not server.names())
    remote.close()


def test_port_in_use(server):
    other = StationServer(server.port, "127.0.0.1", feed=print).start()
    assert other.error
    other.stop()


def test_choice_is_remembered(tmp_path):
    folder = str(tmp_path)
    assert stations.saved(folder) == 0
    stations.save(folder, 2239)
    assert stations.saved(folder) == 2239
    for wrong in ("kapot", "[]", '{"port": "x"}', '{"port": 99999}'):
        (tmp_path / stations.FILE).write_text(wrong)
        assert stations.saved(folder) == 0


def test_app_serves_lan_and_remote_together(db, monkeypatch, tmp_path):
    """Een QSO via TCP: opgeslagen, bevestigd aan de afzender, en ook op de multicast."""
    from renfield_plus import app as appmod  # pylint: disable=import-outside-toplevel

    monkeypatch.setattr(appmod.fsutils, "HOME_PATH", tmp_path)
    monkeypatch.delenv("RENFIELD_VPN", raising=False)
    app = bare_app(db)
    app.start_stations()
    assert app.stations is None  # staat uit tot iemand erom vraagt
    probe = socket.create_server(("127.0.0.1", 0))
    port = probe.getsockname()[1]
    probe.close()
    monkeypatch.setattr(stations, "DEFAULT_PORT", port)
    app.action_toggle_stations()
    assert stations.saved(str(tmp_path)) == port
    remote = Remote(app.stations, "ver")
    qso = make_qso("DL1ABC", NetBiosName="ver")
    remote.send({"cmd": "POST", **qso})
    assert until(lambda: not app.inbox.empty())
    app._apply(app._handle_all(app._take())[0])
    assert remote.read()["unique_id"] == qso["ID"]
    assert app.network_socket.sent[-1]["unique_id"] == qso["ID"]
    assert db.fetch_contact_by_uuid(qso["ID"])["Call"] == "DL1ABC"
    app.send_pulse()
    assert remote.read() == {"cmd": "PING", "host": "server"}
    app.send_contest_request()
    assert remote.read()["cmd"] == "CONTEST_REQUEST"
    remote.send({"cmd": "CHAT", "sender": "PE5JW", "message": "hoi"})
    assert until(lambda: app.network_socket.sent[-1].get("message") == "hoi")
    app.action_toggle_stations()
    assert app.stations is None and stations.saved(str(tmp_path)) == 0
    remote.close()
