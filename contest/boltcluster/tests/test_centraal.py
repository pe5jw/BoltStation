"""Meer stations: een centrale BoltCluster en per station een eigen, gekoppeld via telnet."""

import asyncio
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from boltcluster import app as app_module  # noqa: E402
from boltcluster import source as source_module  # noqa: E402
from boltcluster.app import BoltCluster  # noqa: E402
from boltcluster.spots import parse_command  # noqa: E402

CW = "DX de DL9GTB-#:  14025.0  JA1AAA       CW 22 dB 25 WPM CQ             1234Z"
CW_40 = "DX de DL9GTB-#:   7015.0  JA1AAA       CW 22 dB 25 WPM CQ             1234Z"


class Radio:
    """Onthoudt wat er via TCI naar de radio gaat; zoals de engine: één spot per call."""

    def __init__(self):
        self.spots, self.sent = {}, 0

    async def spot(self, call, _mode, hz, _argb, _comment):
        self.spots[call] = hz
        self.sent += 1

    async def delete(self, call):
        self.spots.pop(call, None)


async def until(check, seconds=5.0):
    for _ in range(int(seconds / 0.02)):
        if check():
            return True
        await asyncio.sleep(0.02)
    return False


class Base(unittest.IsolatedAsyncioTestCase):
    def new_app(self, **cfg):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        with mock.patch.dict("os.environ", {"BOLTCLUSTER_HOME": folder.name}):
            app = BoltCluster()
        # geen echte radio en geen vaste poort 7373
        app.cfg.update({"mycall": "PE5JW", "tci": {"url": "", "enabled": False}, "telnet": {"enabled": False}, **cfg})
        app.radio = Radio()
        self.connect_radio(app)
        return app

    def connect_radio(self, app):
        app.tci.spot, app.tci.delete = app.radio.spot, app.radio.delete

    async def handle(self, app, line):
        app.inject(line)
        await app.handle(app.queue.get_nowait())


class Spots(Base):
    async def test_repeated_spot_is_passed_on_again(self):
        app = self.new_app()
        now = [1000.0]
        with mock.patch.object(app_module.time, "time", lambda: now[0]):
            for _ in range(13):  # elke 10 s dezelfde spot, twee minuten lang
                await self.handle(app, CW)
                now[0] += 10
        self.assertEqual(app.radio.sent, 3)  # na 0, 60 en 120 s

    async def test_same_call_on_two_bands(self):
        app = self.new_app()
        app.filter.radio_band = "20m"
        await self.handle(app, CW)
        await self.handle(app, CW_40)
        self.assertEqual(set(app.live), {("JA1AAA", "20m"), ("JA1AAA", "40m")})
        self.assertEqual(app.radio.spots, {"JA1AAA": 14025000})  # de band van de radio gaat voor
        app._on_vfo(7010.0)
        self.assertTrue(await until(lambda: app.radio.spots == {"JA1AAA": 7015000}))
        await app._drop([("JA1AAA", "40m")])
        self.assertEqual(app.radio.spots, {"JA1AAA": 14025000})  # de andere band staat er nog
        await app._drop([("JA1AAA", "20m")])
        self.assertEqual(app.radio.spots, {})

    def test_spot_command(self):
        for line in ("dx DL1XYZ 14025.04", "DX 14025.0 dl1xyz cq test"):
            spot = parse_command(line, "pa1abc")
            self.assertEqual((spot.dx, spot.khz, spot.band, spot.spotter), ("DL1XYZ", 14025.0, "20m", "PA1ABC"))
        self.assertEqual(parse_command("dx 7010 3A2MW", "PA1ABC").dx, "3A2MW")
        for line in ("dx DL1XYZ", "dx 14025.0", "dx DL1XYZ 13000", "dx 14025 14030", "dx HALLO 14025"):
            self.assertIsNone(parse_command(line, "PA1ABC"), line)


class Central(Base):
    async def start(self, *apps):
        for app in apps:
            await app.start()
            self.connect_radio(app)  # start() maakt een nieuwe TCI-verbinding
            self.addAsyncCleanup(self.stop, app)

    async def stop(self, app):
        for src in app.sources:
            await src.stop()
        await app.telnet.stop()

    async def asyncSetUp(self):
        self.central = self.new_app(sources=[])
        await self.start(self.central)
        await self.central.telnet.start("127.0.0.1", 0)
        self.port = self.central.telnet.server.sockets[0].getsockname()[1]
        link = {"name": "centraal", "type": "central", "enabled": True, "host": "127.0.0.1", "port": self.port}
        self.stations = [self.new_app(mycall=call, sources=[link]) for call in ("PE5JW", "")]
        await self.start(*self.stations)
        self.assertTrue(await until(lambda: self.linked() == 2))

    def linked(self):
        return sum(s.sources[0].state == "verbonden" for s in self.stations)

    async def test_spot_reaches_every_station(self):
        self.central.inject(CW)
        self.assertTrue(await until(lambda: all("JA1AAA" in s.radio.spots for s in self.stations)))

    async def test_own_spot_goes_to_all_stations(self):
        one, two = self.stations
        internet = mock.Mock(cfg={"type": "cluster"})
        one.sources.append(internet)
        self.assertTrue(one.own_spot("dx DL1XYZ 14025.0", "PA1ABC"))
        self.assertTrue(await until(lambda: "DL1XYZ" in two.radio.spots and "DL1XYZ" in one.radio.spots))
        internet.send.assert_not_called()
        one.sources.pop()

    async def test_own_spot_is_shared_even_if_filtered_here(self):
        one, two = self.stations
        one.filter.f["bands"] = ["40m"]
        one.own_spot("dx DL1XYZ 14025.0", "PA1ABC")
        self.assertTrue(await until(lambda: "DL1XYZ" in two.radio.spots))
        self.assertEqual(one.radio.spots, {})

    async def test_reconnects_quickly_every_time(self):
        with mock.patch.object(source_module, "CENTRAL_RETRY_S", 0.05):
            for _ in range(3):
                await self.central.telnet.stop()
                self.assertTrue(await until(lambda: self.linked() == 0))
                self.assertIn("0.05", self.stations[0].sources[0].state)
                await self.central.telnet.start("127.0.0.1", self.port)
                self.assertTrue(await until(lambda: self.linked() == 2))


if __name__ == "__main__":
    unittest.main()
