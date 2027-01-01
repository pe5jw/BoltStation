"""Maakt de Cabrillo van de originele plug-ins zoals de standaard en de contest hem vragen.

De plug-ins schrijven regel voor regel met ``output_cabrillo_line``; daar zit deze laag tussen.
Standaard: https://wwrof.org/cabrillo/ ; PACC: reglement 6.1 (nummers vanaf 001) en 11.10 (bij
multi-op het nummer van de zender die het QSO maakte); CQ WW: https://cqww.com/cabrillo.htm
(alleen bij multi-one en multi-two, altijd 0 of 1).
"""

from __future__ import annotations

import re
from collections import Counter

WIDTH = 75  # langste kopregel volgens de standaard
COLUMN = 80  # daarachter staat het zendernummer
# Not1MM logt het ontvangene hier in NR, maar deze plug-ins van Renfield schrijven Exchange1 in de
# Cabrillo: het log had dan een lege ontvangen uitwisseling.
RECEIVED_IN_NR = ("ari_40_80", "cq_160_cw", "cq_160_ssb", "stew_perry_topband")
CQ_WW = ("cq_ww_cw", "cq_ww_ssb", "cq_ww_rtty")


def _place(contact: dict) -> str:
    return str(contact.get("NetBiosName") or "")


def transmitters(log: list[dict], category: str = "") -> dict[str, int]:
    """Zendernummer per werkplek: 0, 1, ... op volgorde van naam.

    Bij multi-one is 0 het run-station en 1 het multiplier-station. Dat laatste mag geen CQ geven,
    dus de werkplek met de meeste QSO's in Run is het run-station.
    """
    names = sorted({_place(contact) for contact in log})
    if category == "ONE":
        runs = Counter(_place(c) for c in log if str(c.get("IsRunQSO")) in ("1", "True"))
        names.sort(key=lambda name: -runs[name])
    last = 1 if category in ("ONE", "TWO") else len(names)
    return {name: min(number, last) for number, name in enumerate(names)}


def numbers_for(contest: str, app, log: list[dict]) -> dict[str, int]:
    """De zendernummers die in dit log moeten komen; leeg als de contest ze niet vraagt."""
    settings = app.contest_settings or {}
    category = settings.get("TransmitterCategory", "")
    numbers = transmitters(log, category)
    if contest == "pacc":
        wanted = len(numbers) > 1
    else:
        wanted = settings.get("OperatorCategory") == "MULTI-OP" and category in ("ONE", "TWO")
    if not wanted:
        return {}
    app.log_info("Zendernummers in Cabrillo: "
                 + ", ".join(f"{name} = {number}" for name, number in numbers.items()))
    if category in ("ONE", "TWO") and len(numbers) > 2:
        app.log_info(f"LET OP: {len(numbers)} werkplekken bij multi-{category.lower()}; "
                     "controleer de zendernummers.")
    return numbers


def operator_lines(line: str) -> list[str]:
    """Een lange OPERATORS-regel wordt er meer; dat mag volgens de standaard."""
    lines = [""]
    for call in re.split(r"[,\s]+", line.partition(":")[2].strip()):
        longer = f"{lines[-1]}, {call}" if lines[-1] else call
        if len(f"OPERATORS: {longer}") > WIDTH:
            lines.append(call)
        else:
            lines[-1] = longer
    return [f"OPERATORS: {calls}" for calls in lines]


def _number(value) -> str:
    """Renfield bewaart volgnummers als getal; gegeven is 001."""
    text = str(value or "").strip()
    return text.zfill(3) if text.isdigit() else text


def pacc_line(contact: dict, transmitter: int | None) -> str:
    """Een QSO-regel van de PACC, met kolommen op de plaats uit de standaard."""
    mode, time = str(contact.get("Mode") or "").upper(), str(contact.get("TS") or "")
    line = (
        f"QSO: {round(float(contact.get('Freq') or 0)):>5} {'CW' if mode.startswith('CW') else 'PH'} "
        f"{time[:10]} {time[11:13]}{time[14:16]} "
        f"{contact.get('StationPrefix') or '':<13} {contact.get('SNT') or '':<3} "
        f"{_number(contact.get('SentNr')):<6} "
        f"{contact.get('Call') or '':<13} {contact.get('RCV') or '':<3} "
        f"{_number(contact.get('NR')):<6}"
    )
    return line.rstrip() if transmitter is None else f"{line} {transmitter}"


def _received_from_nr(module) -> None:
    """Laat de plug-in voor Exchange1 het veld NR lezen als Exchange1 leeg is."""
    original = module.cabrillo

    def cabrillo(app, file_encoding):
        log = [
            contact if contact.get("Exchange1") else {**contact, "Exchange1": contact.get("NR") or ""}
            for contact in app.database.fetch_all_contacts_asc()
        ]
        app.database.fetch_all_contacts_asc = lambda: log
        try:
            original(app, file_encoding)
        finally:
            del app.database.fetch_all_contacts_asc  # weer de gewone methode

    module.cabrillo = cabrillo


def improve(module, contest: str = ""):
    """Zet deze laag in een plug-in (één keer)."""
    write = getattr(module, "output_cabrillo_line", None)
    if write is None or getattr(write, "improved", False):
        return module
    pacc, cq_ww = contest == "pacc", contest in CQ_WW
    lines: list[str] = []  # de QSO-regels van de PACC die nog geschreven moeten worden
    numbers: list[int] = []  # en voor CQ WW de zendernummers van die regels

    def output_cabrillo_line(line, *args):
        if line.startswith("OPERATORS:"):
            for part in operator_lines(line):
                write(part, *args)
            return
        if pacc and line.startswith("QSO:") and lines:
            line = lines.pop(0)
        if pacc and line.strip() == "LOCATION:":
            line = "LOCATION: DX"  # buiten de VS en Canada
        # Cabrillo kent voor spraak alleen PH, maar Not1MM logt SSB.
        line = re.sub(r"^(QSO: +\S+ )SSB ", r"\1PH ", line)
        if cq_ww and line.startswith("QSO:"):
            if contest == "cq_ww_rtty":  # de plug-in schrijft zone en staat aan elkaar
                line = re.sub(r" (\d\d)([A-Za-z]+ *)$", r" \1 \2", line)
            if numbers:
                line = f"{line:<{COLUMN - 1}} {numbers.pop(0)}"
        write(line, *args)

    output_cabrillo_line.improved = True
    module.output_cabrillo_line = output_cabrillo_line
    if contest in RECEIVED_IN_NR:
        _received_from_nr(module)
    if pacc or cq_ww:
        original = module.cabrillo

        def cabrillo(app, file_encoding):
            log = app.database.fetch_all_contacts_asc()
            places = numbers_for(contest, app, log)
            if pacc:
                lines[:] = [pacc_line(c, places.get(_place(c))) for c in log]
            elif places:
                numbers[:] = [places[_place(c)] for c in log]
            original(app, file_encoding)

        module.cabrillo = cabrillo
    return module
