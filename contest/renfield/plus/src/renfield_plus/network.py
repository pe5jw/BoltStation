"""De multicast-socket van Renfield, die ook zonder netwerk opent.

Het origineel stopt met een foutmelding als de pc geen netwerk heeft (of nog niet, vlak na het
opstarten), en kiest zelf een netwerkkaart. Wij laten het programma gewoon starten, proberen het
later opnieuw, en nemen de kaart die in ``RENFIELD_INTERFACE`` (of ``--interface``) staat.
"""

from __future__ import annotations

import contextlib
import ipaddress
import logging
import os
import socket

log = logging.getLogger("renfield_plus.network")

ANY = "0.0.0.0"


def interface_ip() -> str:
    """Het IP-adres van de gekozen netwerkkaart, of 0.0.0.0 (het systeem kiest)."""
    value = os.environ.get("RENFIELD_INTERFACE", "").strip()
    try:
        return str(ipaddress.IPv4Address(value)) if value else ANY
    except ValueError:
        log.warning("RENFIELD_INTERFACE is geen IPv4-adres: %r", value)
        return ANY


class MulticastSocket(socket.socket):
    """Een UDP-socket die onthoudt of hij lid kon worden van de multicastgroep."""

    interface = ANY
    group: bytes | None = None
    online = True

    def setsockopt(self, level, option, value, *rest):
        if level == socket.IPPROTO_IP and option == socket.IP_ADD_MEMBERSHIP:
            self.group = bytes(value)[:4]
            self.join()
            return None
        return self._raw_setsockopt(level, option, value, *rest)

    def _raw_setsockopt(self, *args):
        return super().setsockopt(*args)

    def join(self) -> bool:
        """Lid worden van de groep; False als er geen (geschikt) netwerk is."""
        address = socket.inet_aton(self.interface)
        try:
            if self.interface != ANY:
                self._raw_setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, address)
            self._raw_setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, self.group + address)
            self.online = True
        except OSError as error:
            if self.online:
                log.warning("Geen multicast op %s: %s", self.interface, error)
            self.online = False
        return self.online

    def sendto(self, data, *args):
        """Zonder netwerk is er niemand om iets aan te sturen."""
        return super().sendto(data, *args) if self.online else 0


class _SocketModule:
    """De module ``socket`` met onze socket erin."""

    def __init__(self, interface: str):
        self.socket = type("Socket", (MulticastSocket,), {"interface": interface})

    def __getattr__(self, name):
        return getattr(socket, name)


@contextlib.contextmanager
def tolerant_socket(module, interface: str):
    """Laat ``module`` (renfield.__main__) zijn socket met :class:`MulticastSocket` maken."""
    original = module.socket
    module.socket = _SocketModule(interface)
    try:
        yield
    finally:
        module.socket = original
