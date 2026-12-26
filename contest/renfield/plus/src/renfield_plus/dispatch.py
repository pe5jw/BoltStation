"""Verwerking van UDP-pakketten, los van Textual en van de socket.

``PacketHandler.handle(payload)`` krijgt de ruwe bytes en geeft een ``Outcome``
terug: de antwoordpakketten die verstuurd moeten worden, regels voor het
UDP-log en welke widgets ververst moeten worden. Een ACK (``RESPONSE``) wordt
alleen teruggegeven als de bijbehorende databasewijziging echt gelukt is, zodat
de client het QSO bij een mislukte write opnieuw aanbiedt.

Het gedrag per commando volgt het originele renfield (versie 26.10.4); de
verschillen staan in UPSTREAM.md.
"""

from __future__ import annotations

import logging
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from json import JSONDecodeError, loads

log = logging.getLogger("renfield_plus.dispatch")

# Alleen veilige plug-innamen uit het netwerk: letters, cijfers, _ en -.
_PLUGIN_NAME = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


@dataclass
class Outcome:
    """Resultaat van het verwerken van één pakket."""

    responses: list[dict] = field(default_factory=list)
    messages: list[str] = field(default_factory=list)
    refresh: set[str] = field(default_factory=set)


def _log_mode(mode) -> object:
    """De mode zoals hij in het log staat. ISDUPE geeft de stand van de radio (LSB, USB, CW-U)."""
    text = str(mode or "").strip().upper()
    if text in ("LSB", "USB"):
        return "SSB"
    return "CW" if text.startswith("CW") else mode


def _mhz_to_band(value) -> object:
    try:
        from renfield.lib.ham_utility import mhz_to_band  # pylint: disable=import-outside-toplevel

        return mhz_to_band(float(value))
    except (TypeError, ValueError):
        return "Unknown"


class PacketHandler:
    """Verwerkt pakketten voor een renfield-achtige ``app``.

    ``app`` moet deze attributen hebben: ``database``, ``contest``,
    ``active_contest``, ``station``, ``contest_settings`` en ``operators_seen``.
    """

    def __init__(self, app, load_plugin: Callable[[str], object]):
        self.app = app
        self.load_plugin = load_plugin
        self._commands = {
            "POST": self._post,
            "STATION_STATE": self._station_state,
            "GET_SN": self._get_sn,
            "LOG": self._log,
            "ISDUPE": self._isdupe,
            "DELETE": self._delete,
            "CONTACTCHANGED": self._contact_changed,
            "NEWDB": self._newdb,
            "CURRENT_CONTEST": self._current_contest,
            "CLEAR_TEST": self._clear_test,
        }

    # ------------------------------------------------------------- toegang

    def handle(self, payload: bytes) -> Outcome:
        """Verwerk één pakket; gooit nooit een uitzondering."""
        out = Outcome()
        try:
            data = loads(payload.decode())
        except (UnicodeDecodeError, JSONDecodeError, RecursionError) as err:
            out.messages.append(f"Ongeldig pakket genegeerd: {err}")
            return out
        if not isinstance(data, dict):
            out.messages.append("Pakket genegeerd: geen JSON-object")
            return out
        command = self._commands.get(data.get("cmd"))
        if command is None:
            return out
        try:
            command(data, out)
        except Exception as err:  # pylint: disable=broad-exception-caught
            log.exception("Fout bij %s", data.get("cmd"))
            out.messages.append(f"Fout bij {data.get('cmd')}: {err!r}")
        return out

    # ----------------------------------------------------------- hulpjes

    @staticmethod
    def _ack(out: Outcome, subject: str, recipient, unique_id) -> None:
        out.responses.append(
            {
                "cmd": "RESPONSE",
                "recipient": recipient,
                "subject": subject,
                "unique_id": unique_id,
            }
        )

    def _note_operator(self, data: dict, band) -> None:
        # Opnieuw invoegen zodat de laatst geziene operator achteraan staat: na een operatorwissel
        # (Ctrl+O / OPON) is dat de operator die nu op de werkplek zit.
        operator = data.get("Operator", "Unknown")
        self.app.operators_seen.pop(operator, None)
        self.app.operators_seen[operator] = [
            data.get("NetBiosName", "Unknown"),
            band,
            data.get("Mode", "Unknown"),
        ]

    # ------------------------------------------------------- commando's

    def _post(self, data: dict, out: Outcome) -> None:
        out.messages.append(
            f"CMD:POST:{data.get('Call', '')} "
            f"From:{data.get('NetBiosName', '')}:{data.get('Operator', '')}"
        )
        record = {k: v for k, v in data.items() if k not in ("cmd", "expire")}
        if not self.app.database.log_contact(record):
            out.messages.append(
                f"POST NIET opgeslagen, geen ACK: {data.get('Call', '')} {data.get('ID', '')}"
            )
            return
        self._ack(out, "POST", data.get("NetBiosName"), data.get("ID"))
        self._note_operator(data, _mhz_to_band(data.get("Band", "0.0")))
        out.refresh |= {"contacts", "operators", "scoring"}

    def _station_state(self, data: dict, out: Outcome) -> None:
        self._note_operator(data, data.get("Band", "Unknown"))
        out.refresh.add("operators")

    def _get_sn(self, data: dict, out: Outcome) -> None:
        request = data.get("ID")
        request = request if isinstance(request, str) else None
        response = {
            "cmd": "RESPONSE",
            "recipient": data.get("NetBiosName"),
            "subject": "GET_SN",
            "sn": self.app.database.get_next_sn(data.get("Operator"), request),
        }
        if request:  # Not1MM-plus herhaalt een aanvraag en herkent zo zijn antwoord
            response["unique_id"] = request
        out.responses.append(response)

    def _log(self, data: dict, out: Outcome) -> None:
        out.messages.append(f"Got LOG from {data.get('station', '')}")

    def _isdupe(self, data: dict, out: Outcome) -> None:
        data = {**data, "Mode": _log_mode(data.get("Mode"))}
        contest = self.app.contest
        call, band, mode = data.get("Call"), data.get("Band"), data.get("Mode")
        isdupe = False
        if contest is not None and call:
            database = self.app.database
            dupe_type = getattr(contest, "dupe_type", 4)
            result: dict | None = {}
            if dupe_type == 1:
                result = database.check_dupe(call)
            elif dupe_type == 2:
                result = database.check_dupe_on_band(call, band)
            elif dupe_type == 3:
                result = database.check_dupe_on_band_mode(call, band, mode)
            elif dupe_type == 5 and hasattr(contest, "plus_check_dupe"):
                result = {"isdupe": contest.plus_check_dupe(self.app, data)}
            elif dupe_type == 5:
                specific = getattr(contest, "specific_contest_check_dupe", None)
                if specific is not None and not hasattr(contest, "check_dupe"):
                    result = specific(self.app, call)
            isdupe = bool((result or {}).get("isdupe", False))
        out.responses.append(
            {
                "cmd": "RESPONSE",
                "recipient": data.get("NetBiosName"),
                "subject": "ISDUPE",
                "isdupe": isdupe,
            }
        )

    def _delete(self, data: dict, out: Outcome) -> None:
        unique_id = data.get("unique_id", "")
        out.messages.append(
            f"CMD:DELETE From:{data.get('station', '')} ID:{data.get('ID', unique_id)}"
        )
        if not self.app.database.delete_contact(unique_id):
            out.messages.append(f"DELETE NIET uitgevoerd, geen ACK: {unique_id}")
            return
        self._ack(out, "DELETE", data.get("station"), unique_id)
        out.refresh |= {"contacts", "scoring"}

    def _contact_changed(self, data: dict, out: Outcome) -> None:
        out.messages.append(
            f"CMD:CONTACTCHANGED From:{data.get('NetBiosName', '')} "
            f"OP:{data.get('Operator', '')} ID:{data.get('ID', '')}"
        )
        record = {
            k: v
            for k, v in data.items()
            if k not in ("cmd", "station", "expire", "unique_id")
        }
        if not self.app.database.change_contact(record):
            out.messages.append(f"CONTACTCHANGED NIET opgeslagen, geen ACK: {data.get('ID', '')}")
            return
        self._ack(out, "CONTACTCHANGED", data.get("NetBiosName"), data.get("ID"))
        out.refresh |= {"contacts", "scoring"}

    def _activate_contest(self, name, out: Outcome):
        """Laad de plug-in voor ``name``; None als dat niet lukt."""
        if not isinstance(name, str) or not _PLUGIN_NAME.match(name):
            out.messages.append(f"Ongeldige contestnaam genegeerd: {name!r}")
            return None
        try:
            return self.load_plugin(name)
        except Exception as err:  # pylint: disable=broad-exception-caught
            out.messages.append(f"No plugin found for {name} {err}")
            return None

    def _newdb(self, data: dict, out: Outcome) -> None:
        out.messages.append(
            f"CMD:NEWDB From:{data.get('NetBiosName', '')} OP:{data.get('Operator', '')}"
        )
        name = data.get("ContestName", "")
        self.app.active_contest = name
        module = self._activate_contest(name, out)
        if module is None:
            return
        self.app.contest = module
        self.app.database.current_contest = module.cabrillo_name
        self.app.database.dupe_type = getattr(module, "dupe_type", 4)
        self.app.database.dupe_scope = getattr(module, "dupe_scope", "")
        self.app.station = data.get("Station", {}) or {}
        self.app.contest_settings = data
        out.refresh |= {"contest", "contacts", "scoring"}
        out.messages.append(f"Active contest set to {name}")
        self._ack(out, "NEWDB", data.get("NetBiosName"), data.get("ID"))

    def _clear_test(self, _data: dict, out: Outcome) -> None:
        """De echte N1MM begint: weg met de proef-QSO's."""
        self.app.database.delete_test_contacts()
        self.app.operators_seen.clear()
        out.refresh |= {"contacts", "scoring", "operators"}
        out.messages.append("N1MM: de proef-QSO's zijn gewist.")

    def _current_contest(self, data: dict, out: Outcome) -> None:
        name = data.get("ContestName", "")
        self.app.active_contest = name
        module = self._activate_contest(name, out)
        if module is None:
            return
        self.app.contest = module
        self.app.database.current_contest = module.cabrillo_name
        self.app.database.dupe_type = getattr(module, "dupe_type", 4)
        self.app.database.dupe_scope = getattr(module, "dupe_scope", "")
        out.refresh |= {"contest", "contacts", "scoring"}
        out.messages.append(f"Active contest set to {name}")
