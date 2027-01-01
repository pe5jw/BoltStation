"""BoltCluster als telnet-cluster: dezelfde gefilterde spots als op de radio, voor loggers (Not1MM, N1MM, …).

Gedraagt zich als een eenvoudig DX-cluster:
  login: → roepnaam → "Hello CALL, …" → spotregels "DX de SPOTTER:  14025.0  DL1XYZ  commentaar  1234Z".
Een eigen spot van de logger ("dx CALL freq", in Not1MM Ctrl+S) gaat naar alle verbonden stations.
Andere commando's (set/dx, sh/wwv, filters) worden beleefd beantwoord maar niet uitgevoerd:
het filteren doet BoltCluster zelf. Alleen op het eigen adres (127.0.0.1) tenzij de gebruiker het LAN aanzet.
"""

from __future__ import annotations

import asyncio
import logging
import time

from . import __version__
from .cty import clean_call
from .spots import Spot

log = logging.getLogger("boltcluster.telnet")

PROMPT_LOGIN = b"\r\nBoltCluster " + __version__.encode() + b"\r\nlogin: "


def format_spot(spot: Spot) -> str:
    """DX-cluster-regel in het gangbare formaat (zoals DXSpider), 75 tekens + tijd."""
    spotter = (spot.spotter or "?").rstrip(":") + ":"  # niet inkorten: anders valt "-#" (skimmer) weg
    utc = spot.utc or time.strftime("%H%M", time.gmtime(spot.received))
    comment = (spot.comment or "").replace("\r", " ").replace("\n", " ")
    return f"DX de {spotter:<10}{spot.khz:>8.1f}  {spot.dx[:12]:<12} {comment[:30]:<30} {utc[:4]}Z"


class _Client:
    def __init__(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        self.reader = reader
        self.writer = writer
        self.call = ""
        self.ready = False
        peer = writer.get_extra_info("peername") or ("?", 0)
        self.peer = f"{peer[0]}:{peer[1]}"
        self.since = time.time()

    def write(self, text: str) -> None:
        try:
            self.writer.write(text.encode("ascii", "replace"))
        except Exception:  # noqa: BLE001
            pass


class TelnetServer:
    def __init__(self, app) -> None:
        self.app = app
        self.clients: set[_Client] = set()
        self.server: asyncio.base_events.Server | None = None
        self.host = ""
        self.port = 0
        self.last_error = ""
        self.sent = 0

    @property
    def running(self) -> bool:
        return self.server is not None

    async def start(self, host: str, port: int) -> None:
        await self.stop()
        self.host, self.port = host, port
        try:
            self.server = await asyncio.start_server(self._client, host, port)
            self.last_error = ""
            log.info("telnet-cluster op %s:%s", host, port)
        except OSError as e:
            self.server = None
            self.last_error = str(e)[:120]
            log.warning("telnet-cluster %s:%s niet gestart: %s", host, port, e)

    async def stop(self) -> None:
        for c in list(self.clients):
            try:
                c.writer.close()
            except Exception:  # noqa: BLE001
                pass
        self.clients.clear()
        if self.server:
            self.server.close()
            try:
                await asyncio.wait_for(self.server.wait_closed(), 2)
            except Exception:  # noqa: BLE001
                pass
            self.server = None

    def broadcast(self, spot: Spot) -> None:
        if not self.clients:
            return
        line = format_spot(spot) + "\r\n"
        for c in list(self.clients):
            if c.ready:
                c.write(line)
                self.sent += 1

    async def _client(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        c = _Client(reader, writer)
        self.clients.add(c)
        log.info("telnet: %s verbonden", c.peer)
        try:
            writer.write(PROMPT_LOGIN)
            await writer.drain()
            raw = await asyncio.wait_for(reader.readline(), 120)
            if not raw:
                return
            c.call = clean_call(_text(raw)) or "NOCALL"
            mycall = self.app.cfg.get("mycall") or "BOLTCLUSTER"
            c.write(f"Hello {c.call}, this is BoltCluster {__version__} at {mycall}\r\n")
            c.write("Spots are filtered by BoltCluster (same spots as on the radio).\r\n")
            c.write(f"{c.call} de BOLTCLUSTER >\r\n")
            # wat nu op de radio staat, oudste eerst (zoals sh/dx)
            for spot, _t in sorted(self.app.live.values(), key=lambda x: x[1]):
                c.write(format_spot(spot) + "\r\n")
            c.ready = True
            await writer.drain()
            while True:
                raw = await reader.readline()
                if not raw:
                    break
                cmd = _text(raw).strip()
                if not cmd:
                    continue
                low = cmd.lower()
                if low in ("bye", "quit", "exit", "b", "q"):
                    c.write("73\r\n")
                    break
                if low.startswith(("sh/dx", "show/dx", "sh dx", "show dx")):
                    for spot, _t in sorted(self.app.live.values(), key=lambda x: x[1]):
                        c.write(format_spot(spot) + "\r\n")
                elif low.startswith("dx ") and not self.app.own_spot(cmd, c.call):
                    c.write("Spot not understood. Use: dx 14025.0 CALL comment\r\n")
                c.write(f"{c.call} de BOLTCLUSTER >\r\n")
                await writer.drain()
        except (asyncio.TimeoutError, ConnectionError, asyncio.IncompleteReadError):
            pass
        except Exception as e:  # noqa: BLE001
            log.warning("telnet %s: %s", c.peer, e)
        finally:
            self.clients.discard(c)
            log.info("telnet: %s (%s) weg", c.peer, c.call or "-")
            try:
                writer.close()
            except Exception:  # noqa: BLE001
                pass

    def state(self) -> dict:
        now = time.time()
        return {
            "running": self.running, "host": self.host, "port": self.port, "error": self.last_error,
            "sent": self.sent,
            "clients": [{"call": c.call, "peer": c.peer, "since": int(now - c.since)} for c in self.clients if c.ready],
        }


def _text(raw: bytes) -> str:
    # telnet-onderhandeling (IAC …) en stuurtekens eruit
    out = []
    skip = 0
    for b in raw:
        if skip:
            skip -= 1
            continue
        if b == 255:
            skip = 2
            continue
        if b >= 32 and b < 127:
            out.append(chr(b))
    return "".join(out)
