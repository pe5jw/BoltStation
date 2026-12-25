"""Maakt de Cabrillo van de originele plug-ins zoals de standaard en de contest hem vragen.

De plug-ins schrijven regel voor regel met ``output_cabrillo_line``; daar zit deze laag tussen.
Standaard: https://wwrof.org/cabrillo/ ; PACC: reglement 6.1 (nummers vanaf 001) en 11.10 (bij
multi-op het nummer van de zender die het QSO maakte).
"""

from __future__ import annotations

import re

WIDTH = 75  # langste kopregel volgens de standaard


def transmitters(log: list[dict]) -> dict[str, int]:
    """Zendernummer per werkplek: 0, 1, ... op volgorde van naam."""
    names = sorted({str(contact.get("NetBiosName") or "") for contact in log})
    return {name: number for number, name in enumerate(names)}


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


def improve(module, pacc: bool = False):
    """Zet deze laag in een plug-in (één keer)."""
    write = getattr(module, "output_cabrillo_line", None)
    if write is None or getattr(write, "improved", False):
        return module
    lines: list[str] = []  # de QSO-regels van de PACC die nog geschreven moeten worden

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
        write(re.sub(r"^(QSO: +\S+ )SSB ", r"\1PH ", line), *args)

    output_cabrillo_line.improved = True
    module.output_cabrillo_line = output_cabrillo_line
    if pacc:
        original = module.cabrillo

        def cabrillo(app, file_encoding):
            log = app.database.fetch_all_contacts_asc()
            numbers = transmitters(log)
            multi = len(numbers) > 1
            lines[:] = [
                pacc_line(c, numbers[str(c.get("NetBiosName") or "")] if multi else None)
                for c in log
            ]
            original(app, file_encoding)

        module.cabrillo = cabrillo
    return module
