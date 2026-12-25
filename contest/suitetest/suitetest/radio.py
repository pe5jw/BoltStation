"""Nagebootste BoltStation: een radio met TCI, plus het stukje engine-API dat Not1MM opvraagt.

Zonder echte radio weigert de engine te zenden, dus voor het zenden is een stand-in nodig. Die
gedraagt zich op TCI als de engine (``--engine`` controleert dat): modes heten CWL en CWU, een
onbekende mode wordt stil genegeerd. Wat er wordt uitgezonden, komt in ``sent`` te staan.
"""

from __future__ import annotations

import asyncio
import contextlib
import struct
import threading
import time
from dataclasses import dataclass, field

import numpy as np
from aiohttp import WSMsgType, web

# Zoals de engine: Station.Engine.Hosting/Tci/TciProtocol.cs.
MODES = ("AM", "SAM", "DSB", "LSB", "USB", "CWL", "CWU", "FM", "DIGL", "DIGU", "SPEC", "DRM")
ACCEPTED = set(MODES[:10]) | {"NFM"}
HEADER = 64
FLOAT32, TX_AUDIO, TX_CHRONO = 3, 2, 3
BLOCK = 2048  # samples per blok, twee kanalen


@dataclass
class Transmission:
    """Eén uitzending: CW-tekst of geluid (int16, mono, 48 kHz)."""

    kind: str  # "cw" of "spraak"
    text: str = ""
    audio: np.ndarray = field(default_factory=lambda: np.zeros(0, np.int16))
    mode: str = ""
    freq: int = 0


class Radio:
    """Een radio voor één werkplek. Alles is vanuit elke thread te gebruiken."""

    def __init__(self, name: str, tci_port: int, http_port: int, freq: int):
        self.name, self.tci_port, self.http_port = name, tci_port, http_port
        self.freq, self.mode, self.ptt = freq, "USB", False
        self.sent: list[Transmission] = []
        self.spots: list[str] = []
        self.refused_modes: list[str] = []
        self.changed = threading.Condition()
        self._clients: set[web.WebSocketResponse] = set()
        self._audio: list[np.ndarray] = []

    # ---- voor de test ----

    def wait_sent(self, count: int, timeout: float = 3.0) -> bool:
        """Wacht tot er ``count`` uitzendingen zijn geweest."""
        with self.changed:
            return self.changed.wait_for(lambda: len(self.sent) >= count, timeout)

    # ---- de server ----

    async def start(self) -> None:
        tci, api = web.Application(), web.Application()
        tci.router.add_get("/", self._tci)
        api.router.add_get("/api/tci/status", self._status)
        for app, port in ((tci, self.tci_port), (api, self.http_port)):
            runner = web.AppRunner(app, access_log=None)
            await runner.setup()
            await web.TCPSite(runner, "127.0.0.1", port).start()

    async def _status(self, _request) -> web.Response:
        return web.json_response(
            {"currentlyEnabled": True, "currentPort": self.tci_port, "pendingPort": self.tci_port,
             "currentBindAddress": "127.0.0.1", "requiresRestart": False}
        )

    async def _tell(self, text: str) -> None:
        for ws in list(self._clients):
            with contextlib.suppress(ConnectionError, RuntimeError):
                await ws.send_str(text)

    async def _tci(self, request) -> web.WebSocketResponse:
        ws = web.WebSocketResponse(max_msg_size=0)
        await ws.prepare(request)
        for line in (
            "protocol:ExpertSDR3,2.0;", "device:Zeus;", "trx_count:2;",
            f"modulations_list:{','.join(MODES)};", "audio_samplerate:48000;",
            f"vfo:0,0,{self.freq};", f"modulation:0,{self.mode};", "rx_filter_band:0,100,2850;",
            "trx:0,false;", "start;", "ready;",
        ):
            await ws.send_str(line)
        self._clients.add(ws)
        try:
            async for message in ws:
                if message.type is WSMsgType.TEXT:
                    for command in message.data.split(";"):
                        if command.strip():
                            await self._command(ws, command.strip())
                elif message.type is WSMsgType.BINARY:
                    await self._samples(ws, message.data)
        finally:
            self._clients.discard(ws)
        return ws

    async def _command(self, ws, command: str) -> None:
        name, _, rest = command.partition(":")
        args = rest.split(",")
        if name == "vfo" and args[:2] == ["0", "0"] and len(args) > 2:
            self.freq = int(args[2])
            await self._tell(f"modulation:0,{self.mode};vfo:0,0,{self.freq};")
        elif name == "modulation" and args[0] == "0" and len(args) > 1:
            mode = args[1].upper()
            if mode not in ACCEPTED:
                self.refused_modes.append(args[1])
                return
            self.mode = mode
            await self._tell(f"modulation:0,{self.mode};")
        elif name == "cw_macros":
            self._add(Transmission("cw", text=rest.partition(",")[2].strip()))
        elif name == "trx" and args[0] == "0":
            await self._key(ws, args[1:])
        elif name == "spot":
            with self.changed:
                self.spots.append(rest)
                self.changed.notify_all()

    async def _key(self, ws, args: list[str]) -> None:
        on = args[0].lower() == "true"
        was, self.ptt = self.ptt, on
        await self._tell(f"trx:0,{'true' if on else 'false'};")
        if on:
            self._audio = []
            await self._chrono(ws)
        elif was:
            samples = np.concatenate(self._audio) if self._audio else np.zeros(0, np.float32)
            self._add(Transmission("spraak", audio=np.round(samples * 32768).astype(np.int16)))

    async def _chrono(self, ws) -> None:
        """Vraag het volgende blok geluid. Een echte radio doet dat op de klok, deze meteen."""
        header = bytearray(HEADER)
        struct.pack_into("<IIII", header, 0, 0, 48000, FLOAT32, 0)
        struct.pack_into("<III", header, 20, BLOCK, TX_CHRONO, 2)
        await ws.send_bytes(bytes(header))

    async def _samples(self, ws, frame: bytes) -> None:
        length, stream, channels = struct.unpack_from("<III", frame, 20)
        if stream != TX_AUDIO or not self.ptt:
            return
        samples = np.frombuffer(frame, "<f4", count=length, offset=HEADER)
        self._audio.append(samples[::channels].copy())
        await self._chrono(ws)

    def _add(self, transmission: Transmission) -> None:
        transmission.mode, transmission.freq = self.mode, self.freq
        with self.changed:
            self.sent.append(transmission)
            self.changed.notify_all()


class ClusterFeed:
    """Een nagebootst DX-cluster (telnet) waar BoltCluster zijn spots vandaan haalt."""

    def __init__(self, port: int):
        self.port = port
        self._writers: list[asyncio.StreamWriter] = []

    @property
    def connected(self) -> bool:
        return bool(self._writers)

    async def start(self) -> None:
        await asyncio.start_server(self._client, "127.0.0.1", self.port)

    async def _client(self, reader, writer) -> None:
        writer.write(b"login: ")
        call = (await reader.readline()).decode(errors="replace").strip()
        writer.write(f"Hello {call}, this is SUITETEST\r\n{call} de SUITETEST >\r\n".encode())
        self._writers.append(writer)
        while await reader.readline():
            pass
        self._writers.remove(writer)

    async def spot(self, call: str, khz: float, comment: str) -> None:
        utc = time.strftime("%H%M", time.gmtime())
        line = f"DX de PA1SPT:{'':<4}{khz:>8.1f}  {call:<12} {comment:<30} {utc}Z\r\n"
        for writer in self._writers:
            writer.write(line.encode())


class Loop:
    """Eigen thread met een asyncio-lus voor de radio's en het cluster."""

    def __init__(self):
        self.loop = asyncio.new_event_loop()
        threading.Thread(target=self.loop.run_forever, name="radios", daemon=True).start()

    def run(self, coroutine):
        return asyncio.run_coroutine_threadsafe(coroutine, self.loop).result(15)
