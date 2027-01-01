"""Stations die via een VPN of een ander netwerk inbellen, met TCP naast de multicast.

Multicast (239.1.1.1) blijft op het eigen netwerk. Een Not1MM-plus op afstand krijgt daarom het
adres van deze pc en belt zelf in; hier is geen lijst met adressen nodig. Het protocol is
hetzelfde JSON als via multicast, één pakket per regel. De eerste regel is de aanmelding:

    {"cmd": "HELLO", "NetBiosName": "SHACK2", "Operator": "PE5JW", "ip": "100.64.0.7", "instance": "…"}

Daarna stuurt het station minstens elke 10 seconden iets (``ALIVE`` als er niets te melden is).
Stations worden herkend op computernaam, niet op IP-adres: een router ertussen (zoals een subnet
router van Tailscale) laat alle verkeer van zijn eigen adres komen.
"""

from __future__ import annotations

import asyncio
import contextlib
import ipaddress
import json
import logging
import os
import threading
from collections.abc import Callable
from dataclasses import dataclass, field

from renfield_plus.port_check import explain

log = logging.getLogger("renfield_plus.stations")

DEFAULT_PORT = 2239
FILE = "stations.json"
HELLO_TIMEOUT = 10.0
SILENCE = 35.0  # s zonder teken van leven: de verbinding is weg
MAX_LINE = 256 * 1024
MAX_WAITING = 4 * 1024 * 1024  # bytes die een traag station niet afneemt
MAX_STATIONS = 50
_TAILNET = ipaddress.ip_network("100.64.0.0/10")
_PING = b'{"cmd": "PING", "host": "server"}\n'


def allowed(address: str) -> bool:
    """Alleen adressen van een eigen netwerk of VPN, nooit van het open internet."""
    try:
        ip = ipaddress.ip_address(address)
    except ValueError:
        return False
    return ip.is_private or (ip.version == 4 and ip in _TAILNET)


def saved(folder: str) -> int:
    """De poort als stations op afstand aan stonden, anders 0."""
    try:
        with open(os.path.join(folder, FILE), encoding="utf-8") as file:
            port = json.load(file)["port"]
    except (OSError, ValueError, KeyError, TypeError):
        return 0
    return port if isinstance(port, int) and 0 < port < 65536 else 0


def save(folder: str, port: int) -> None:
    path = os.path.join(folder, FILE)
    with open(path + ".tmp", "w", encoding="utf-8") as file:
        json.dump({"port": port}, file)
    os.replace(path + ".tmp", path)


def _text(value, limit: int = 40) -> str:
    """Tekst van een ander, geschikt voor het scherm."""
    return "".join(c for c in str(value or "") if c.isprintable() and c not in "[]\\")[:limit]


@dataclass(eq=False)
class Station:
    """Eén verbonden Not1MM-plus."""

    writer: asyncio.StreamWriter
    address: str  # waar de verbinding vandaan lijkt te komen
    raw_name: str = ""
    name: str = ""
    operator: str = ""
    own_ip: str = ""  # het adres dat het station zelf noemt
    instance: str = ""
    replaced: bool = field(default=False)

    def where(self) -> str:
        if self.own_ip and self.own_ip != self.address:
            return f"{self.own_ip} via {self.address}"
        return self.address


class StationServer:
    """TCP-server in een eigen thread. ``feed`` krijgt elk pakket, ``to_lan`` chat voor het LAN."""

    def __init__(
        self,
        port: int = DEFAULT_PORT,
        host: str = "0.0.0.0",
        *,
        feed: Callable[[bytes], None],
        to_lan: Callable[[bytes], None] = lambda _packet: None,
        tell: Callable[[str], None] = lambda _line: None,
    ):
        self.host, self.port = host, port
        self.feed, self.to_lan, self.tell = feed, to_lan, tell
        self.error: str | None = None
        self._stations: list[Station] = []
        self._loop = asyncio.new_event_loop()
        self._ready = threading.Event()
        self._thread = threading.Thread(target=self._run, name="renfield-plus-tcp", daemon=True)

    # ---------------------------------------------------- vanuit elke thread

    def start(self) -> StationServer:
        self._thread.start()
        self._ready.wait(5)
        return self

    def stop(self) -> None:
        with contextlib.suppress(RuntimeError):  # de lus is al dicht
            self._loop.call_soon_threadsafe(self._loop.stop)
        self._thread.join(3)

    def names(self) -> list[str]:
        """Computernamen van de verbonden stations."""
        return [station.name for station in list(self._stations)]

    def send(self, packet: dict) -> None:
        """Naar alle stations; een antwoord alleen naar het station dat het vroeg."""
        if not self._stations:
            return
        data = json.dumps(packet).encode("ascii") + b"\n"
        recipient = packet.get("recipient") if packet.get("cmd") == "RESPONSE" else None
        self._from_outside(data, recipient)

    def from_lan(self, payload: bytes) -> None:
        """Een pakket van de multicast: chat gaat door naar de stations op afstand."""
        if not self._stations or b"CHAT" not in payload:
            return
        packet = _packet(payload)
        # Wat wij zelf op het LAN zetten, horen we ook terug.
        if packet and packet.get("cmd") == "CHAT" and packet.get("via") != "tcp":
            self._from_outside(json.dumps(packet).encode("ascii") + b"\n", None)

    def _from_outside(self, data: bytes, recipient) -> None:
        with contextlib.suppress(RuntimeError):
            self._loop.call_soon_threadsafe(self._write, data, recipient)

    # ------------------------------------------------------ in de eigen thread

    def _run(self) -> None:
        loop = self._loop
        asyncio.set_event_loop(loop)
        server = None
        try:
            server = loop.run_until_complete(
                asyncio.start_server(self._serve, self.host, self.port, limit=MAX_LINE)
            )
            self.port = server.sockets[0].getsockname()[1]
            self._ready.set()
            loop.run_forever()
        except OSError as error:
            self.error = explain(self.port, error)
        finally:
            self._ready.set()
            if server is not None:
                server.close()
            tasks = asyncio.all_tasks(loop)
            for task in tasks:
                task.cancel()
            loop.run_until_complete(asyncio.gather(*tasks, return_exceptions=True))
            loop.close()

    def _write(self, data: bytes, recipient=None) -> None:
        for station in list(self._stations):
            if recipient is not None and station.raw_name != recipient:
                continue
            transport = station.writer.transport
            if transport.get_write_buffer_size() > MAX_WAITING:
                log.warning("%s neemt niets meer af", station.name)
                transport.abort()
            elif not transport.is_closing():
                station.writer.write(data)

    async def _serve(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        address = (writer.get_extra_info("peername") or ("?",))[0]
        station = Station(writer, address)
        try:
            if not allowed(address):
                self.tell(f"Station geweigerd: {address} is geen adres van een eigen netwerk of VPN.")
                return
            if len(self._stations) >= MAX_STATIONS or not await self._hello(reader, station):
                return
            self._enter(station)
            await self._listen(reader, station)
        except (OSError, ValueError, TimeoutError) as error:  # ValueError: regel te lang
            log.info("%s %s: %r", address, station.name, error)
        finally:
            writer.transport.abort() if station.replaced else writer.close()
            if station in self._stations:
                self._stations.remove(station)
                if not station.replaced:
                    self.tell(f"Station {station.name} is niet meer verbonden.")

    async def _hello(self, reader: asyncio.StreamReader, station: Station) -> bool:
        line = await asyncio.wait_for(reader.readline(), HELLO_TIMEOUT)
        if not line:  # Bolttunnel kijkt zo elke paar seconden of de poort open is
            return False
        packet = _packet(line)
        if not packet or packet.get("cmd") != "HELLO" or not packet.get("NetBiosName"):
            log.info("%s meldt zich niet aan als station", station.address)
            return False
        station.raw_name = str(packet["NetBiosName"])
        station.name = _text(station.raw_name)
        station.operator = _text(packet.get("Operator"))
        station.own_ip = _text(packet.get("ip"))
        station.instance = _text(packet.get("instance"), 64)
        return True

    def _enter(self, station: Station) -> None:
        again = False
        for other in list(self._stations):
            if other.raw_name != station.raw_name:
                continue
            if other.instance == station.instance:  # opnieuw ingebeld; de oude lijn was dood
                again = other.replaced = True
                self._stations.remove(other)
                other.writer.transport.abort()
            else:
                self.tell(
                    f"Let op: twee stations heten {station.name} ({other.where()} en {station.where()}). "
                    "Geef elke pc een eigen computernaam."
                )
        self._stations.append(station)
        operator = f" ({station.operator})" if station.operator else ""
        self.tell(f"Station {station.name}{operator} {'opnieuw ' if again else ''}verbonden: {station.where()}.")
        station.writer.write(_PING)  # het servericoon wordt meteen groen

    async def _listen(self, reader: asyncio.StreamReader, station: Station) -> None:
        while line := await asyncio.wait_for(reader.readline(), SILENCE):
            packet = _packet(line)
            command = packet.get("cmd") if packet else None
            if command == "CHAT":
                packet["via"] = "tcp"
                data = json.dumps(packet).encode("ascii")
                self._write(data + b"\n")  # ook terug naar de afzender, zoals multicast doet
                self.to_lan(data)
            elif command not in (None, "ALIVE", "HELLO"):
                self.feed(line.rstrip(b"\r\n"))


def _packet(line: bytes) -> dict | None:
    try:
        packet = json.loads(line)
    except (ValueError, RecursionError):
        return None
    return packet if isinstance(packet, dict) else None
