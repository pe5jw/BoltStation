"""Verder waar je was: de laatste contest onthouden, en waarschuwen voor oude QSO's.

Renfield weet na een herstart pas weer welke contest loopt als een client het vertelt. Tot die
tijd zijn score en monitor leeg, en bij N1MM duurt dat tot het volgende QSO.
"""

from __future__ import annotations

import json
import logging
import os
from datetime import UTC, datetime, timedelta

log = logging.getLogger("renfield_plus.resume")

FILE = "last_contest.json"
FRESH = timedelta(days=4)  # is het laatste QSO ouder, dan is die contest voorbij
OLD = timedelta(days=7)  # QSO's van vóór deze tijd horen bij een vorige keer
# Logboeken zonder begin en eind: daar horen oude QSO's in.
NO_CONTEST = ("general_logging", "dxpedition")


class Resume:
    """Bewaart de contest van ``app`` in de datamap en zet hem bij het starten terug."""

    def __init__(self, app, folder: str):
        self.app = app
        self.path = os.path.join(folder, FILE)
        self._saved: dict | None = None
        self._checked = ""

    def _now(self) -> dict:
        app = self.app
        return {
            "plugin": app.active_contest or "",
            "contest": app.database.current_contest or "",
            "station": app.station or {},
            "settings": app.contest_settings or {},
        }

    def _span(self, contest: str, before: str = "9999-12-31") -> dict:
        reader = self.app.database.reader()
        try:
            return reader._one_uncached(
                "select count(*) as n, min(TS) as first, max(TS) as last from DXLOG where ContestName = ? and TS < ?;",
                (contest, before),
            ) or {}
        finally:
            reader.close()

    def check(self, now: datetime | None = None) -> list[str]:
        """Elke tik: bewaar wat er veranderd is. Geeft regels voor het schermlog."""
        current = self._now()
        if not current["contest"]:
            return []
        # Na een herstart is de plug-innaam leeg tot een client antwoordt: dan niets overschrijven.
        known = self._saved is not None and self._saved["contest"] == current["contest"]
        if current != self._saved and (current["plugin"] or not known):
            self._saved = json.loads(json.dumps(current, default=str))
            try:
                with open(self.path + ".tmp", "w", encoding="utf-8") as file:
                    json.dump(self._saved, file)
                os.replace(self.path + ".tmp", self.path)
            except OSError as error:
                log.warning("%s: %s", self.path, error)
        if current["contest"] == self._checked or current["plugin"] in NO_CONTEST:
            return []
        self._checked = current["contest"]
        limit = ((now or datetime.now(UTC)) - OLD).strftime("%Y-%m-%d %H:%M:%S")
        old = self._span(current["contest"], limit)
        if not old.get("n"):
            return []
        return [
            f"LET OP: {old['n']} QSO's van een vorige keer ({old['first'][:10]} t/m {old['last'][:10]}) tellen mee "
            "in de score. Begin je opnieuw? Bewaar het log (c en a) en maak de database leeg (R)."
        ]

    def recheck(self) -> None:
        """Er zijn oude QSO's bij gekomen: kijk opnieuw of er een vorige keer bij zit."""
        self._checked = ""

    def load(self, now: datetime | None = None) -> dict | None:
        """De bewaarde contest, als het laatste QSO daarvan nog vers is."""
        try:
            with open(self.path, encoding="utf-8") as file:
                saved = json.load(file)
            last = self._span(saved["contest"]).get("last")
            when = datetime.strptime(str(last)[:19], "%Y-%m-%d %H:%M:%S").replace(tzinfo=UTC)
        except (OSError, ValueError, KeyError, TypeError):
            return None
        if (now or datetime.now(UTC)) - when >= FRESH:
            return None
        self._saved = saved
        return saved
