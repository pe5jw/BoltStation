"""Renfield als server: krijgt de echte pakketten van de Not1MM-werkplekken."""

from __future__ import annotations

import importlib
import json
from pathlib import Path


class Renfield:
    """De pakketverwerking, database en scoretelling van Renfield-plus, zonder scherm.

    Heeft precies de gegevens die de echte app een contest-plug-in geeft. Die app heeft geen
    ``cty_lookup``; plug-ins die erom vragen, lopen hier dus net zo vast als in de shack.
    """

    def __init__(self, folder: Path):
        from renfield_plus.db import SafeDataBase
        from renfield_plus.dispatch import PacketHandler

        self.database = SafeDataBase("renfield.db", str(folder))
        self.contest = None
        self.active_contest = None
        self.station: dict = {}
        self.contest_settings: dict = {}
        self.operators_seen: dict = {}
        self.messages: list[str] = []
        self.handler = PacketHandler(self, load_plugin=_plugin)

    def log_info(self, text=""):
        self.messages.append(str(text))

    def receive(self, packet: dict) -> list[dict]:
        """Verwerk een pakket precies zoals het over het netwerk komt."""
        outcome = self.handler.handle(json.dumps(packet, default=str).encode())
        self.messages += [m for m in outcome.messages if "CMD:" not in m]
        return outcome.responses

    def points(self) -> int:
        return int((self.database.fetch_points() or {}).get("Points") or 0)

    def mults(self) -> int:
        return int(self.contest.show_mults(self) or 0)

    def score(self) -> int:
        return int(self.contest.calc_score(self) or 0)


def _plugin(name: str):
    """De plug-in zoals Renfield-plus hem laadt, met de eigen telregels."""
    from renfield_plus.scoring import load_contest

    return load_contest(name, lambda file: importlib.import_module(f"renfield.plugins.{file}"))
