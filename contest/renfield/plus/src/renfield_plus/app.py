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

# Het originele schermlog bewaart elke regel en tekent bij elke nieuwe regel de
# hele lijst opnieuw: na een paar uur contest kost dat veel CPU. Wij houden er
# zoveel (nieuwste bovenaan).
LOG_LINES = 300
# Pakketten per tik (elke 0,2 s) zonder te wachten: de interface blokkeert niet
# meer 0,5 s op een lege socket, en drukte wordt in één keer weggewerkt.
MAX_PACKETS_PER_TICK = 50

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
        self.network_socket.settimeout(0.0)

    def on_mount(self) -> None:
        """Titel "Renfield-plus" (Textual roept ook de on_mount van het origineel aan,
        die "renfield" zet; daarom pas na de eerste verversing)."""
        self.call_after_refresh(self._plus_title)

    def _plus_title(self) -> None:
        self.title = "Renfield-plus"

    def log_info(self, msg: str = "") -> None:
        super().log_info(msg)
        contents = getattr(self.server_msg, "contents", None)
        if isinstance(contents, list) and len(contents) > LOG_LINES:
            del contents[LOG_LINES:]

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
        """Verwerk wat er klaarstaat (zonder wachten); crasht nooit op slechte invoer."""
        for _ in range(MAX_PACKETS_PER_TICK):
            if not self._one_packet():
                return

    def _one_packet(self) -> bool:
        """Eén pakket lezen en verwerken; False als er niets (meer) is."""
        try:
            payload = self.network_socket.recv(65535)
        except (BlockingIOError, TimeoutError):
            return False
        except OSError as error:
            self.log_info(f"OSError: {error}")
            return False
        if not payload:
            return False
        try:
            self._apply(self.handler.handle(payload))
        except Exception as error:  # pylint: disable=broad-exception-caught
            log.exception("server_message")
            self.log_info(f"Interne fout: {error!r}")
        return True
