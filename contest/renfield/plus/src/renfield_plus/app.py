"""PlusApplication: het originele renfield met veilige database en verwerking.

We erven alles van ``renfield.__main__.Application`` (scherm, widgets, pulse,
Cabrillo) en vervangen alleen de database en ``server_message``.
"""

from __future__ import annotations

import logging
from json import dumps

from renfield.__main__ import Application, doimp
from renfield.lib import fsutils

from renfield_plus.db import SafeDataBase
from renfield_plus.dispatch import Outcome, PacketHandler

log = logging.getLogger("renfield_plus.app")

_REFRESH = {
    "contest": "update_contest_window",
    "contacts": "update_contacts_window",
    "scoring": "update_scoring_window",
    "operators": "update_operators_window",
}


class PlusApplication(Application):
    """Renfield met geparametriseerde SQL en ACK-na-succes."""

    def __init__(self):
        super().__init__()
        self.database = SafeDataBase("server_database.db", fsutils.HOME_PATH)
        self.handler = PacketHandler(self, load_plugin=doimp)

    def _send(self, packet: dict) -> None:
        try:
            self.network_socket.sendto(
                bytes(dumps(packet), encoding="ascii"),
                (self.MULTICAST_GROUP, self.MULTICAST_PORT),
            )
        except OSError as error:
            self.log_info(f"OSError: {error}")

    def _apply(self, outcome: Outcome) -> None:
        for line in outcome.messages:
            self.log_info(line)
        for packet in outcome.responses:
            self._send(packet)
        for name in outcome.refresh:
            getattr(self, _REFRESH[name])()

    def server_message(self) -> None:
        """Lees één pakket en verwerk het; crasht nooit op slechte invoer."""
        try:
            payload = self.network_socket.recv(65535)
        except TimeoutError:
            return
        except OSError as error:
            self.log_info(f"OSError: {error}")
            return
        if not payload:
            return
        try:
            self._apply(self.handler.handle(payload))
        except Exception as error:  # pylint: disable=broad-exception-caught
            log.exception("server_message")
            self.log_info(f"Interne fout: {error!r}")
