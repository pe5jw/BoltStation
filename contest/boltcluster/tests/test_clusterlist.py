"""Clusterlijst: inlezen, samenvoegen, zelf meten. Zonder internet: ophalen en testen zijn nagebootst.

Draaien vanuit contest/boltcluster: python -m unittest discover -s tests
"""

import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from boltcluster import clusterlist as cl  # noqa: E402
from boltcluster.cty import Cty  # noqa: E402

CSV = """2026-12-26 00:00:00 UTC
Index,Node,Address,Port,Active,Grid,City,State,Software,Skimmer,Name,Email
1,pi1tst,cluster.example.nl,8000,Yes,JO22,Utrecht,,DXSpider,No,Jan,jan@example.nl
2,DL1TST,dl.example.de,7300,Yes,JO62,Berlin,,CC Cluster,Also,,
3,W1TST,us.example.com,7373,Yes,FN42,Boston,MA,AR-Cluster,No,,
4,OLD1,weg.example.com,7300,No,FN42,,,,No,,
5,BAD1,slecht.example.com,abc,Yes,FN42,,,,No,,
6,N4XX,TELNET.reversebeacon.net,7000,Yes,FN42,,,,Only,,
"""


class ClusterListTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        self.cty = Cty.load(ROOT / "boltcluster" / "cty.json")

    def make(self):
        return cl.ClusterList(self.dir, self.cty)

    async def fetched(self):
        c = self.make()
        with mock.patch.object(c, "_download", lambda: cl.parse_nodes(CSV)):
            self.assertEqual((await c.update())["count"], 5)
        return c

    def test_no_bundled_list(self):
        self.assertFalse((ROOT / "boltcluster" / "clusters.json").exists())
        view = self.make().view("JO22", "PE5JW")
        self.assertIsNone(view["updated"])
        self.assertEqual({c["type"] for c in view["clusters"]}, {"rbn"})

    async def test_fetch_active_nodes_without_personal_data(self):
        c = await self.fetched()
        self.assertEqual([n["call"] for n in c.data["clusters"]],
                         ["RBN CW/RTTY", "RBN FT8/FT4", "PI1TST", "DL1TST", "W1TST"])
        saved = (self.dir / "clusters.json").read_text(encoding="utf-8")
        self.assertNotIn("jan@", saved)
        self.assertNotIn("Jan", saved)
        self.assertEqual(self.make().data, c.data)

    async def test_check_nearest_and_recommend(self):
        c = await self.fetched()
        asked = []

        async def probe(host, port, timeout=8.0):
            asked.append(host)
            return {"ok": host != "dl.example.de", "ms": 20}

        with mock.patch.object(cl, "probe", probe), mock.patch.object(cl, "NEAREST", 2):
            self.assertEqual(await c.check("JO22", "PE5JW"), {"ok": True, "tested": 4, "working": 3})
        self.assertNotIn("us.example.com", asked)
        nodes = {n["call"]: n for n in c.view("JO22", "PE5JW")["clusters"]}
        self.assertTrue(nodes["PI1TST"]["recommended"])
        self.assertEqual((nodes["DL1TST"]["stability"], nodes["W1TST"]["stability"]), (0, None))
        # de eigen metingen blijven bij opnieuw ophalen
        with mock.patch.object(c, "_download", lambda: cl.parse_nodes(CSV)):
            await c.update()
        self.assertEqual({n["call"]: n["hist"] for n in c.data["clusters"]}["DL1TST"], "0")

    async def test_offline_is_not_counted(self):
        c = await self.fetched()
        with mock.patch.object(cl, "probe", mock.AsyncMock(return_value={"ok": False, "error": "x"})):
            self.assertFalse((await c.check("JO22", "PE5JW"))["ok"])
        self.assertEqual({n["hist"] for n in c.data["clusters"]}, {""})

    async def test_single_test_counts(self):
        c = await self.fetched()
        with mock.patch.object(cl, "probe", mock.AsyncMock(return_value={"ok": True, "ms": 5})):
            await c.test("Cluster.Example.nl", 8000)
            await c.test("onbekend.example.nl", 1)
        self.assertEqual({n["call"]: n["hist"] for n in self.make().data["clusters"]}["PI1TST"], "1")

    async def test_bad_answer_keeps_list(self):
        c = await self.fetched()
        before = json.dumps(c.data)
        answer = mock.MagicMock()
        answer.__enter__.return_value.read.return_value = b"<html>storing</html>"
        with mock.patch.object(cl.urllib.request, "urlopen", return_value=answer), self.assertRaises(ValueError):
            await c.update()
        self.assertEqual(json.dumps(c.data), before)


if __name__ == "__main__":
    unittest.main()
