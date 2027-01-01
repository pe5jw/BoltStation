"""Waarom een TCP-poort niet opengaat, in gewone taal.

Windows meldt bij een gereserveerde poort "toegang geweigerd" (WinError 10013). Dat klinkt als de
firewall, maar die houdt het openen van een poort niet tegen. Hyper-V, WSL en Docker reserveren
bij het opstarten reeksen poorten, elke keer andere.
"""

from __future__ import annotations

import csv
import errno
import re
import subprocess
import sys

_DENIED = {errno.EACCES, 10013}
_IN_USE = {errno.EADDRINUSE, 10048}


def explain(port: int, error: OSError) -> str:
    """De oorzaak en wat eraan te doen is; anders de melding van het systeem zelf."""
    codes = {error.errno, getattr(error, "winerror", None)}
    if not codes & (_DENIED | _IN_USE):
        return str(error)
    if sys.platform == "win32":
        program = _holder(port)
        if program:
            return f"{program} gebruikt deze poort al. Sluit dat programma en druk opnieuw op v."
        block = _reserved(port)
        if block:
            return (
                f"Windows heeft de poorten {block[0]}-{block[1]} gereserveerd, meestal voor Hyper-V, WSL of "
                "Docker. Het is niet de firewall. Oplossing: zie 'Poort 2239 is gereserveerd' in de handleiding."
            )
    if codes & _IN_USE:
        return "een ander programma gebruikt deze poort al. Draait Renfield-plus misschien twee keer?"
    return f"het systeem weigert deze poort ({error})"


def reserved_in(text: str, port: int) -> tuple[int, int] | None:
    """De reeks uit ``netsh … show excludedportrange`` waar de poort in valt (in elke taal)."""
    for first, last in re.findall(r"^\s*(\d+)\s+(\d+)\s*\*?\s*$", text, re.MULTILINE):
        if int(first) <= port <= int(last):
            return int(first), int(last)
    return None


def listener_in(text: str, port: int) -> int | None:
    """Het procesnummer uit ``netstat -ano`` dat op de poort luistert (in elke taal)."""
    for line in text.splitlines():
        parts = line.split()
        # een luisterende poort heeft poort 0 aan de andere kant
        if len(parts) >= 5 and parts[0] == "TCP" and parts[1].endswith(f":{port}") and parts[2].endswith(":0"):
            return int(parts[-1]) if parts[-1].isdigit() else None
    return None


def _reserved(port: int) -> tuple[int, int] | None:
    return reserved_in(_run("netsh", "int", "ipv4", "show", "excludedportrange", "protocol=tcp"), port)


def _holder(port: int) -> str | None:
    pid = listener_in(_run("netstat", "-ano", "-p", "TCP"), port)
    if pid is None:
        return None
    row = next(csv.reader(_run("tasklist", "/FI", f"PID eq {pid}", "/FO", "CSV", "/NH").splitlines()), [])
    return f"{row[0]} (proces {pid})" if len(row) > 1 else f"proces {pid}"


def _run(*command: str) -> str:
    try:
        return subprocess.run(
            command,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            errors="replace",
            timeout=5,
            check=False,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        ).stdout
    except (OSError, subprocess.SubprocessError):
        return ""
