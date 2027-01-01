"""Telnet-bron: DX-cluster, RBN of een lokale skimmer. Logt in met de roepnaam en levert regels."""

from __future__ import annotations

import asyncio
import logging
import re
import socket
import time

log = logging.getLogger("boltcluster.source")

PROMPT_RE = re.compile(r"(login|call(sign)?|enter your call|please enter)[^\n]*[:>]\s*$", re.I)

# De centrale BoltCluster staat op het eigen netwerk: kort wachten, want zonder centrale zijn er geen spots.
CENTRAL_RETRY_S = 5


def _keepalive(writer: asyncio.StreamWriter) -> None:
    """Merk binnen een halve minuut dat de andere pc zonder afscheid weg is (stroom, netwerkkabel)."""
    sock = writer.get_extra_info("socket")
    try:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_KEEPALIVE, 1)
        for name, value in (("TCP_KEEPIDLE", 15), ("TCP_KEEPINTVL", 5), ("TCP_KEEPCNT", 3)):
            if hasattr(socket, name):
                sock.setsockopt(socket.IPPROTO_TCP, getattr(socket, name), value)
    except (OSError, AttributeError):
        pass


class TelnetSource:
    def __init__(self, cfg: dict, mycall: str, on_line) -> None:
        self.cfg = cfg
        self.mycall = mycall
        self.on_line = on_line
        self.state = "uit"
        self.last_error = ""
        self.lines = 0
        self.spots = 0
        self.connected_since: float | None = None
        self._task: asyncio.Task | None = None
        self._writer: asyncio.StreamWriter | None = None

    @property
    def name(self) -> str:
        return self.cfg.get("name") or f"{self.cfg.get('host')}:{self.cfg.get('port')}"

    @property
    def central(self) -> bool:
        return self.cfg.get("type") == "central"

    def send(self, line: str) -> bool:
        """Een regel naar deze bron sturen; alleen als er ingelogd is."""
        if self.state != "verbonden" or self._writer is None:
            return False
        try:
            self._writer.write((line + "\r\n").encode("ascii", "replace"))
            return True
        except Exception:  # noqa: BLE001
            return False

    def start(self) -> None:
        if self._task is None or self._task.done():
            self._task = asyncio.ensure_future(self._run())

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except (asyncio.CancelledError, Exception):  # noqa: BLE001
                pass
        self._task = None
        self.state = "uit"
        self.connected_since = None

    async def _run(self) -> None:
        delay = 10
        while True:
            host = (self.cfg.get("host") or "").strip()
            port = int(self.cfg.get("port") or 23)
            login = (self.cfg.get("login") or self.mycall or ("STATION" if self.central else "")).strip()
            if not host or not login:
                self.state = "geen host of roepnaam"
                return
            self.state = "verbinden"
            try:
                reader, writer = await asyncio.wait_for(asyncio.open_connection(host, port), 15)
                self._writer = writer
                if self.central:
                    _keepalive(writer)
                self.state = "inloggen"
                self.last_error = ""
                await self._session(reader, writer, login)
                self.last_error = "verbinding gesloten"
            except asyncio.CancelledError:
                raise
            except Exception as e:  # noqa: BLE001
                self.last_error = str(e) or e.__class__.__name__
            finally:
                if self._writer:
                    self._writer.close()
                    self._writer = None
            # Was de verbinding goed, dan begint het wachten weer kort.
            if self.central:
                delay = CENTRAL_RETRY_S
            elif self.connected_since and time.time() - self.connected_since > 60:
                delay = 10
            self.state = f"wacht {delay} s"
            self.connected_since = None
            await asyncio.sleep(delay)
            delay = min(delay * 2, 300)

    async def _session(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter, login: str) -> None:
        buf = b""
        logged_in = False
        login_deadline = time.time() + 20
        while True:
            try:
                chunk = await asyncio.wait_for(reader.read(4096), 300 if logged_in else 5)
            except asyncio.TimeoutError:
                if not logged_in:
                    # geen prompt gezien: gewoon de roepnaam sturen
                    if time.time() > login_deadline:
                        raise ConnectionError("geen loginprompt") from None
                    logged_in = await self._login(writer, login)
                    continue
                # 5 minuten stil: even porren
                writer.write(b"\r\n")
                await writer.drain()
                continue
            if not chunk:
                return
            buf += _strip_telnet(chunk, writer)
            while b"\n" in buf:
                raw, buf = buf.split(b"\n", 1)
                line = raw.decode("latin-1").rstrip("\r")
                self.lines += 1
                if self.on_line(self, line):
                    self.spots += 1
            if not logged_in and PROMPT_RE.search(buf.decode("latin-1")):
                buf = b""
                logged_in = await self._login(writer, login)

    async def _login(self, writer: asyncio.StreamWriter, login: str) -> bool:
        writer.write((login + "\r\n").encode())
        await writer.drain()
        await asyncio.sleep(1.0)
        for cmd in self.cfg.get("commands") or []:
            cmd = cmd.strip()
            if cmd:
                writer.write((cmd + "\r\n").encode())
                await writer.drain()
                await asyncio.sleep(0.3)
        self.state = "verbonden"
        self.connected_since = time.time()
        log.info("%s: ingelogd als %s", self.name, login)
        return True


def _strip_telnet(data: bytes, writer: asyncio.StreamWriter) -> bytes:
    """Telnet-onderhandeling (IAC …) weghalen en alles weigeren."""
    out = bytearray()
    i = 0
    while i < len(data):
        b = data[i]
        if b == 255 and i + 1 < len(data):
            cmd = data[i + 1]
            if cmd in (251, 252, 253, 254) and i + 2 < len(data):  # WILL WONT DO DONT
                opt = data[i + 2]
                if cmd in (251, 253):  # op WILL: DONT, op DO: WONT
                    try:
                        writer.write(bytes([255, 254 if cmd == 251 else 252, opt]))
                    except Exception:  # noqa: BLE001
                        pass
                i += 3
                continue
            if cmd == 255:
                out.append(255)
            i += 2
            continue
        out.append(b)
        i += 1
    return bytes(out)
