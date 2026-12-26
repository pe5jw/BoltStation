"""TCI-verbinding met de radio: spots sturen (spot:/spot_delete:) en de band van de radio volgen."""

from __future__ import annotations

import asyncio
import logging
import re

import websockets

log = logging.getLogger("boltcluster.tci")


def _clean(s: str, n: int = 60) -> str:
    # TCI scheidt met , ; : — die mogen niet in de velden staan
    return re.sub(r"[,;:]", " ", s or "").strip()[:n]


class TciLink:
    def __init__(self, url: str) -> None:
        self.url = url
        self.ws = None
        self.connected = False
        self.last_error = ""
        self.radio_khz: float | None = None
        self.on_connect = None  # callback: alles opnieuw sturen
        self.on_vfo = None
        self._stop = False
        self.sent = 0

    async def run(self) -> None:
        delay = 2
        while not self._stop:
            try:
                async with websockets.connect(self.url, max_size=None, open_timeout=5, ping_interval=20) as ws:
                    self.ws = ws
                    self.connected = True
                    self.last_error = ""
                    delay = 2
                    log.info("TCI verbonden met %s", self.url)
                    if self.on_connect:
                        await self.on_connect()
                    async for msg in ws:
                        if isinstance(msg, str):
                            self._handle(msg)
            except Exception as e:  # noqa: BLE001
                self.last_error = str(e) or e.__class__.__name__
            self.connected = False
            self.ws = None
            self.radio_khz = None  # de band van de radio is nu onbekend
            if self.on_vfo:
                self.on_vfo(None)
            if self._stop:
                break
            await asyncio.sleep(delay)
            delay = min(delay * 2, 30)

    def stop(self) -> None:
        self._stop = True
        if self.ws is not None:
            asyncio.ensure_future(self.ws.close())

    def _handle(self, msg: str) -> None:
        for cmd in msg.split(";"):
            cmd = cmd.strip()
            if not cmd:
                continue
            name, _, args = cmd.partition(":")
            if name.lower() == "vfo":
                a = args.split(",")
                # vfo:rx,kanaal,frequentie — alleen ontvanger 0, VFO A
                if len(a) >= 3 and a[0] == "0" and a[1] == "0":
                    try:
                        self.radio_khz = float(a[2]) / 1000.0
                        if self.on_vfo:
                            self.on_vfo(self.radio_khz)
                    except ValueError:
                        pass

    async def send(self, text: str) -> bool:
        ws = self.ws
        if ws is None or not self.connected:
            return False
        try:
            await ws.send(text)
            self.sent += 1
            return True
        except Exception as e:  # noqa: BLE001
            self.last_error = str(e)
            return False

    async def spot(self, call: str, mode: str, hz: int, argb: int, comment: str) -> bool:
        return await self.send(f"spot:{_clean(call, 20)},{_clean(mode, 10)},{hz},{argb},{_clean(comment)};")

    async def delete(self, call: str) -> bool:
        return await self.send(f"spot_delete:{_clean(call, 20)};")

    async def clear(self) -> bool:
        return await self.send("spot_clear;")
