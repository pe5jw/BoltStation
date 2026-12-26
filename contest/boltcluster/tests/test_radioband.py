"""De band van de radio volgen: alleen zolang TCI verbonden is."""

import asyncio
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import websockets

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from boltcluster.app import BoltCluster  # noqa: E402


class RadioBand(unittest.IsolatedAsyncioTestCase):
    async def test_band_is_unknown_after_disconnect(self):
        async def radio(ws):
            await ws.send("vfo:0,0,14025000;")
            await asyncio.sleep(0.3)

        with tempfile.TemporaryDirectory() as folder, mock.patch.dict("os.environ", {"BOLTCLUSTER_HOME": folder}):
            app = BoltCluster()
            async with websockets.serve(radio, "127.0.0.1", 0) as server:
                app.tci.url = f"ws://127.0.0.1:{server.sockets[0].getsockname()[1]}"
                task = asyncio.ensure_future(app.tci.run())
                seen = set()
                for _ in range(60):
                    seen.add(app.filter.radio_band)
                    if "20m" in seen and app.filter.radio_band is None:
                        break
                    await asyncio.sleep(0.02)
                app.tci.stop()
                task.cancel()
        self.assertEqual(seen, {None, "20m"})
        self.assertIsNone(app.tci.radio_khz)
