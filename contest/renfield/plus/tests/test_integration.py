"""Fase 3: integratietest met de echte app (zonder scherm) en echte UDP-multicast.

Een Renfield-plus-instantie met een tijdelijke database, aangestuurd zoals Not1MM
het doet: NEWDB, POST, ISDUPE, CONTACTCHANGED, GET_SN, DELETE, plus kapotte en
kwaadaardige pakketten. Wordt overgeslagen als multicast op deze machine niet werkt.
"""

import asyncio
import json
import socket
import time

import pytest
from conftest import make_qso

from renfield_plus.db import SafeDataBase

GROUP, PORT = "239.1.1.1", 2239


def _sender():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
    s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 0)
    s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_LOOP, 1)
    return s


def _listener():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    s.bind(("", PORT))
    s.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP,
                 socket.inet_aton(GROUP) + socket.inet_aton("0.0.0.0"))
    s.setblocking(False)
    return s


def _multicast_works() -> bool:
    try:
        rx, tx = _listener(), _sender()
    except OSError:
        return False
    try:
        tx.sendto(b'{"cmd":"PROBE"}', (GROUP, PORT))
        deadline = time.monotonic() + 1
        while time.monotonic() < deadline:
            try:
                if rx.recv(2048):
                    return True
            except BlockingIOError:
                time.sleep(0.02)
        return False
    finally:
        rx.close()
        tx.close()


pytestmark = pytest.mark.skipif(not _multicast_works(), reason="geen multicast op deze machine")


class Client:
    """Een Not1MM-achtige client: stuurt pakketten en wacht op het antwoord."""

    def __init__(self):
        self.tx, self.rx = _sender(), _listener()
        self.seen = []

    def close(self):
        self.tx.close()
        self.rx.close()

    def send(self, packet):
        data = packet if isinstance(packet, bytes) else json.dumps(packet).encode()
        self.tx.sendto(data, (GROUP, PORT))

    def _drain(self):
        while True:
            try:
                data = self.rx.recv(65535)
            except BlockingIOError:
                return
            try:
                msg = json.loads(data)
            except ValueError:
                continue
            if isinstance(msg, dict) and msg.get("cmd") == "RESPONSE":
                self.seen.append(msg)

    async def reply(self, timeout=3.0, **match):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            self._drain()
            for msg in self.seen:
                if all(msg.get(k) == v for k, v in match.items()):
                    self.seen.remove(msg)
                    return msg
            await asyncio.sleep(0.05)
        return None

    async def quiet(self, seconds=0.6, **match):
        """True als er binnen ``seconds`` géén passend antwoord komt."""
        return await self.reply(timeout=seconds, **match) is None


def test_full_session(tmp_path):
    from renfield_plus.app import PlusApplication  # pylint: disable=import-outside-toplevel

    async def scenario():
        app = PlusApplication()
        app.database = SafeDataBase("it.db", str(tmp_path))
        client = Client()
        try:
            async with app.run_test(headless=True, size=(160, 50)):
                db = app.database
                # contest kiezen
                client.send({"cmd": "NEWDB", "ContestName": "cq_ww_cw", "NetBiosName": "shack1",
                             "Operator": "PE5JW", "Station": {"Call": "PE5JW"}, "ID": "n1"})
                assert await client.reply(subject="NEWDB", unique_id="n1")
                assert db.current_contest == "CQ-WW-CW"

                # QSO loggen: ACK en in de database
                qso = make_qso("DL1ABC", ContestName="CQ-WW-CW", Band="14", ZN=14, CountryPrefix="DL")
                client.send({"cmd": "POST", **qso})
                assert await client.reply(subject="POST", unique_id=qso["ID"])
                assert db.fetch_contact_by_uuid(qso["ID"])["Call"] == "DL1ABC"

                # dupe-check (CQ WW: per band)
                client.send({"cmd": "ISDUPE", "Call": "DL1ABC", "Band": "14", "Mode": "CW",
                             "NetBiosName": "shack2"})
                assert (await client.reply(subject="ISDUPE", recipient="shack2"))["isdupe"] is True
                client.send({"cmd": "ISDUPE", "Call": "DL1ABC", "Band": "7", "Mode": "CW",
                             "NetBiosName": "shack2"})
                assert (await client.reply(subject="ISDUPE", recipient="shack2"))["isdupe"] is False

                # wijzigen, met een apostrof
                client.send({"cmd": "CONTACTCHANGED", **qso, "Comment": "it's 5NN"})
                assert await client.reply(subject="CONTACTCHANGED", unique_id=qso["ID"])
                assert db.fetch_contact_by_uuid(qso["ID"])["Comment"] == "it's 5NN"

                # serienummers
                sns = []
                for _ in range(2):
                    client.send({"cmd": "GET_SN", "Operator": "PE5JW", "NetBiosName": "shack1"})
                    sns.append((await client.reply(subject="GET_SN"))["sn"])
                assert sns == [1, 2]

                # kapot en kwaadaardig: geen crash, niets gewist
                client.send(b"{kapot")
                client.send(b"[1, 2, 3]")
                client.send({"cmd": "DELETE", "unique_id": "x' OR '1'='1", "station": "evil"})
                await asyncio.sleep(0.5)
                assert db.fetch_qso_count()["qsos"] == 1

                # wissen
                client.send({"cmd": "DELETE", "unique_id": qso["ID"], "station": "shack1"})
                assert await client.reply(subject="DELETE", unique_id=qso["ID"])
                assert db.fetch_qso_count()["qsos"] == 0

                # een mislukte write geeft geen ACK
                app.database.log_contact = lambda record: False
                bad = make_qso("PA9ZZZ", ContestName="CQ-WW-CW")
                client.send({"cmd": "POST", **bad})
                assert await client.quiet(subject="POST", unique_id=bad["ID"])

                # het scherm is ververst (score uit de achtergrond-thread)
                await asyncio.sleep(0.8)
                assert app.is_running
                assert not app._scores_busy
        finally:
            client.close()

    asyncio.run(scenario())
