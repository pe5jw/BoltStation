"""BoltCluster: bronnen → filters → TCI. Instellingen en logboek in de data-map naast het programma."""

from __future__ import annotations

import asyncio
import copy
import json
import logging
import os
import sys
import time
from collections import deque
from pathlib import Path

from . import __version__
from .clusterlist import ClusterList
from .cty import Cty, clean_call
from .filters import DEFAULT_FILTERS, SpotFilter
from .server import TelnetServer
from .source import TelnetSource
from .spots import Spot, band_of, parse_command, parse_line, tci_mode
from .tci import TciLink

log = logging.getLogger("boltcluster")

# Blijft een station gespot worden, dan gaat de spot hooguit zo vaak (s) opnieuw naar radio en telnet.
# Nodig: loggers en andere BoltClusters laten een spot anders verlopen terwijl hij hier blijft staan.
REPEAT_S = 60

DEFAULT_CONFIG: dict = {
    "mycall": "",
    "locator": "",
    "language": "nl",
    "http": {"host": "127.0.0.1", "port": 8075},
    "tci": {"enabled": True, "url": "ws://127.0.0.1:40001"},
    # BoltCluster als telnet-cluster voor loggers (Not1MM e.d.): standaard alleen op deze pc.
    "telnet": {"enabled": True, "port": 7373, "lan": False},
    # Niets staat aan: zelf een host invullen en aanzetten (dit is het enige dat naar internet kan gaan).
    "sources": [
        {"name": "DX-cluster", "type": "cluster", "enabled": False, "host": "", "port": 7300, "login": "",
         "commands": []},
        {"name": "RBN CW/RTTY", "type": "rbn", "enabled": False, "host": "telnet.reversebeacon.net", "port": 7000,
         "login": "", "commands": []},
        {"name": "RBN FT8/FT4", "type": "rbn", "enabled": False, "host": "telnet.reversebeacon.net", "port": 7001,
         "login": "", "commands": []},
        {"name": "Skimmer (LAN)", "type": "lan", "enabled": False, "host": "", "port": 7300, "login": "",
         "commands": []},
        # Meer stations: de BoltCluster die de spots voor iedereen ophaalt (type "central").
        {"name": "Centrale BoltCluster", "type": "central", "enabled": False, "host": "", "port": 7373, "login": "",
         "commands": []},
    ],
    "filters": copy.deepcopy(DEFAULT_FILTERS),
    "colors": {"CW": "#ffd54a", "SSB": "#7ee787", "RTTY": "#4fd1ff", "FT8": "#c3a6ff", "FT4": "#c3a6ff",
               "PSK": "#4fd1ff", "DIGI": "#4fd1ff", "default": "#e6edf3", "mycall": "#ff7ab6"},
}


def app_dir() -> Path:
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent.parent


def data_dir() -> Path:
    d = Path(os.environ.get("BOLTCLUSTER_HOME") or (app_dir() / "data"))
    d.mkdir(parents=True, exist_ok=True)
    return d


def _merge(base: dict, over: dict) -> dict:
    out = copy.deepcopy(base)
    for k, v in (over or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _merge(out[k], v)
        else:
            out[k] = v
    return out


class BoltCluster:
    def __init__(self) -> None:
        self.dir = data_dir()
        self.cfg_path = self.dir / "boltcluster.json"
        self.cfg = self.load_config()
        here = app_dir()
        self.cty = Cty.load(
            self.dir / "cty.dat",
            self.dir / "cty.json",
            here / "cty.json",
            Path(__file__).resolve().parent / "cty.json",
        )
        self.clusters = ClusterList(self.dir, self.cty)
        self.filter = self._make_filter()
        self.sources: list[TelnetSource] = []
        self.tci = TciLink(self.cfg["tci"]["url"])
        self.tci.on_connect = self.resend_all
        self.tci.on_vfo = self._on_vfo
        self._tci_task: asyncio.Task | None = None
        self.telnet = TelnetServer(self)
        # op de radio: (call, band) → (spot, laatst gezien)
        self.live: dict[tuple[str, str | None], tuple[Spot, float]] = {}
        self.sent_at: dict[tuple[str, str | None], float] = {}  # laatst doorgegeven
        self.shared: dict[tuple[str, float], float] = {}  # eigen spots die net naar de centrale gingen
        self.recent: deque[dict] = deque(maxlen=300)
        self.counts = {"in": 0, "ok": 0, "weg": 0}
        self.started = time.time()
        self.queue: asyncio.Queue[Spot] = asyncio.Queue(maxsize=5000)

    # ---- instellingen ----
    def load_config(self) -> dict:
        try:
            raw = json.loads(self.cfg_path.read_text(encoding="utf-8"))
        except FileNotFoundError:
            raw = {}
        except Exception as e:  # noqa: BLE001
            log.warning("instellingen onleesbaar (%s); standaard gebruikt", e)
            raw = {}
        cfg = _merge(DEFAULT_CONFIG, raw)
        if "sources" in raw:
            cfg["sources"] = raw["sources"]
        if not self.cfg_path.exists():
            self.cfg_path.write_text(json.dumps(cfg, indent=2, ensure_ascii=False), encoding="utf-8")
        return cfg

    def save_config(self, new: dict) -> None:
        cfg = _merge(DEFAULT_CONFIG, new)
        if "sources" in new:
            cfg["sources"] = new["sources"]
        self.cfg_path.write_text(json.dumps(cfg, indent=2, ensure_ascii=False), encoding="utf-8")
        old = self.cfg
        self.cfg = cfg
        self.filter = self._make_filter()
        if self.tci.radio_khz:
            self.filter.radio_band = band_of(self.tci.radio_khz)
        asyncio.ensure_future(self.apply(old))

    def _make_filter(self) -> SpotFilter:
        return SpotFilter(self.cfg.get("filters") or {}, self.cty, self.cfg.get("mycall", ""), self.cfg.get("locator", ""))

    # ---- starten en wijzigen ----
    async def start(self) -> None:
        await self.apply(None)
        asyncio.ensure_future(self._worker())
        asyncio.ensure_future(self._expire_loop())

    async def apply(self, old: dict | None) -> None:
        # TCI
        if old is None or old["tci"] != self.cfg["tci"]:
            if self._tci_task:
                self.tci.stop()
                self._tci_task.cancel()
                self._tci_task = None
            self.tci = TciLink(self.cfg["tci"]["url"])
            self.tci.on_connect = self.resend_all
            self.tci.on_vfo = self._on_vfo
            if self.cfg["tci"].get("enabled", True):
                self._tci_task = asyncio.ensure_future(self.tci.run())
        # telnet-cluster voor loggers
        if old is None or old.get("telnet") != self.cfg.get("telnet"):
            tc = self.cfg.get("telnet") or {}
            if tc.get("enabled", True):
                await self.telnet.start("0.0.0.0" if tc.get("lan") else "127.0.0.1", int(tc.get("port") or 7373))
            else:
                await self.telnet.stop()
        # bronnen: alles opnieuw opzetten als er iets veranderde
        if old is None or old["sources"] != self.cfg["sources"] or old.get("mycall") != self.cfg.get("mycall"):
            for s in self.sources:
                await s.stop()
            self.sources = [TelnetSource(c, self.cfg.get("mycall", ""), self._on_line) for c in self.cfg["sources"]]
            for s in self.sources:
                if s.cfg.get("enabled"):
                    s.start()
        # filter of kleuren anders: wat er op de radio staat opnieuw beoordelen
        if old is not None and (old.get("filters") != self.cfg.get("filters") or old.get("colors") != self.cfg.get("colors")):
            await self._drop(k for k, (spot, _t) in list(self.live.items()) if not self.filter.check(spot).ok)
            await self.resend_all()

    def _on_vfo(self, khz: float | None) -> None:
        band = band_of(khz) if khz else None
        if band != self.filter.radio_band:
            self.filter.radio_band = band
            asyncio.ensure_future(self._radio_band_changed())

    async def _radio_band_changed(self) -> None:
        if self.filter.f.get("radioBandOnly"):
            await self._drop(k for k, (spot, _t) in list(self.live.items()) if not self.filter.check(spot).ok)
        # calls die op meer banden staan: nu die van de nieuwe band tonen
        for (call, band) in list(self.live):
            if band == self.filter.radio_band and sum(c == call for c, _b in self.live) > 1:
                await self._show(call)

    # ---- spots ----
    def _on_line(self, src: TelnetSource, line: str) -> bool:
        spot = parse_line(line, src.name)
        if not spot:
            return False
        try:
            self.queue.put_nowait(spot)
        except asyncio.QueueFull:
            pass
        return True

    def inject(self, line: str, source: str = "test") -> bool:
        spot = parse_line(line, source)
        if spot:
            self.queue.put_nowait(spot)
        return spot is not None

    def own_spot(self, line: str, spotter: str) -> bool:
        """Spot van een logger of een ander station ("dx CALL freq"). Gaat als elke spot door het filter en
        bovendien naar de centrale BoltCluster, nooit naar een DX-cluster op internet."""
        spot = parse_command(line, spotter)
        if not spot:
            return False
        try:
            self.queue.put_nowait(spot)
        except asyncio.QueueFull:
            return False
        # Kijken twee BoltClusters naar elkaar, dan blijft een spot zo niet rondgaan.
        key, now = (clean_call(spot.dx), spot.khz), time.time()
        self.shared = {k: t for k, t in self.shared.items() if now - t < 30}
        if key not in self.shared:
            self.shared[key] = now
            for s in self.sources:
                if s.cfg.get("type") == "central":
                    s.send(f"dx {spot.khz:.1f} {spot.dx} {spot.comment}".strip())
        return True

    async def _worker(self) -> None:
        while True:
            spot = await self.queue.get()
            try:
                await self.handle(spot)
            except Exception as e:  # noqa: BLE001
                log.warning("spot %s: %s", spot.dx, e)

    async def handle(self, spot: Spot) -> None:
        self.counts["in"] += 1
        v = self.filter.check(spot)
        ent = self.cty.lookup(spot.dx)
        entry = {
            "t": time.strftime("%H:%M:%S"),
            "dx": spot.dx, "khz": spot.khz, "mode": spot.mode, "band": spot.band,
            "spotter": spot.spotter, "comment": spot.comment, "source": spot.source,
            "country": ent.name if ent else "", "ok": v.ok, "reason": v.reason,
        }
        self.recent.appendleft(entry)
        if not v.ok:
            self.counts["weg"] += 1
            return
        self.counts["ok"] += 1
        key, now = (clean_call(spot.dx), spot.band), time.time()
        prev = self.live.get(key)
        self.live[key] = (spot, now)
        # zelfde call, zelfde plek, kort geleden al gestuurd: alleen de tijd bijwerken
        if (prev and abs(prev[0].khz - spot.khz) < 0.5 and prev[0].mode == spot.mode
                and now - self.sent_at.get(key, 0) < REPEAT_S):
            return
        self.sent_at[key] = now
        self.telnet.broadcast(spot)
        await self._show(key[0])

    def color(self, spot: Spot) -> int:
        cols = self.cfg.get("colors") or {}
        mine = self.filter.mycall and clean_call(spot.dx) == self.filter.mycall
        hexcol = cols.get("mycall") if mine else cols.get(spot.mode) or cols.get("default") or "#e6edf3"
        try:
            rgb = int(hexcol.lstrip("#"), 16)
        except ValueError:
            rgb = 0xE6EDF3
        return (0xFF << 24) | rgb

    async def send_spot(self, spot: Spot) -> None:
        parts = [f"de {clean_call(spot.spotter)}"]
        if spot.comment:
            parts.append(spot.comment)
        await self.tci.spot(clean_call(spot.dx), tci_mode(spot), spot.hz, self.color(spot), " ".join(parts))

    async def _show(self, call: str) -> None:
        """TCI kent per call één spot: die van de band van de radio, anders de nieuwste."""
        mine = [(spot.band == self.filter.radio_band, t, spot) for (c, _b), (spot, t) in self.live.items() if c == call]
        if mine:
            await self.send_spot(max(mine, key=lambda x: x[:2])[2])

    async def _drop(self, keys) -> None:
        for key in list(keys):
            self.live.pop(key, None)
            self.sent_at.pop(key, None)
            await self.tci.delete(key[0])
            await self._show(key[0])  # staat hij nog op een andere band?

    async def resend_all(self) -> None:
        for call in dict.fromkeys(c for c, _b in list(self.live)):
            await self._show(call)

    async def _expire_loop(self) -> None:
        while True:
            await asyncio.sleep(20)
            max_age = float(self.filter.f.get("maxAgeMin") or 15) * 60
            now = time.time()
            await self._drop(k for k, (_spot, t) in list(self.live.items()) if now - t > max_age)

    async def clear_radio(self) -> None:
        for call in {c for c, _b in self.live}:
            await self.tci.delete(call)
        self.live.clear()
        self.sent_at.clear()

    # ---- toestand voor de webpagina ----
    def state(self) -> dict:
        now = time.time()
        return {
            "version": __version__,
            "dataDir": str(self.dir),
            "cty": self.cty.source or "",
            "tci": {"url": self.tci.url, "connected": self.tci.connected, "error": self.tci.last_error,
                    "radioBand": self.filter.radio_band, "sent": self.tci.sent},
            "telnet": self.telnet.state(),
            "sources": [
                {"name": s.name, "enabled": bool(s.cfg.get("enabled")), "state": s.state, "error": s.last_error,
                 "lines": s.lines, "spots": s.spots,
                 "since": int(now - s.connected_since) if s.connected_since else None}
                for s in self.sources
            ],
            "counts": self.counts,
            "live": sorted(
                ({"dx": sp.dx, "khz": sp.khz, "mode": sp.mode, "band": sp.band, "spotter": sp.spotter,
                  "comment": sp.comment, "age": int(now - t)} for sp, t in self.live.values()),
                key=lambda x: x["khz"],
            ),
            "recent": list(self.recent)[:150],
            "config": self.cfg,
        }
