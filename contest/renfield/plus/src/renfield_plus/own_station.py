"""Eigen locator en vermogen (toets s), voor als er geen Not1MM-plus is die ze vertelt.

N1MM stuurt alleen de eigen call mee. De locator bepaalt waar je op de kaart staat en in welke
richting en op welke afstand de QSO's liggen; het vermogen telt in sommige contests mee in de score.
"""

from __future__ import annotations

import json
import logging
import os
import re

log = logging.getLogger("renfield_plus.own_station")

FILE = "station.json"
POWERS = ("HIGH", "LOW", "QRP")
_GRID = re.compile(r"[A-R]{2}\d\d([A-X]{2})?", re.IGNORECASE)


def valid(grid: str, power: str) -> str:
    """Wat er niet klopt, of leeg. Beide velden mogen leeg blijven."""
    if grid and not _GRID.fullmatch(grid):
        return "Een locator is bijvoorbeeld JO22 of JO22NC."
    if power and power not in POWERS:
        return "Vermogen: HIGH, LOW of QRP."
    return ""


def load(folder: str) -> dict:
    try:
        with open(os.path.join(folder, FILE), encoding="utf-8") as file:
            saved = json.load(file)
        grid, power = str(saved.get("grid") or ""), str(saved.get("power") or "")
    except (OSError, ValueError, AttributeError):
        return {"grid": "", "power": ""}
    return {"grid": "", "power": ""} if valid(grid, power) else {"grid": grid, "power": power}


def save(folder: str, grid: str, power: str) -> None:
    path = os.path.join(folder, FILE)
    with open(path + ".tmp", "w", encoding="utf-8") as file:
        json.dump({"grid": grid, "power": power}, file)
    os.replace(path + ".tmp", path)


def from_master(app) -> bool:
    """Komen de gegevens van een Not1MM-master? Dan gelden die."""
    return (app.contest_settings or {}).get("cmd") == "NEWDB"


def apply(app, own: dict, clear: bool = False) -> None:
    """Zet de eigen gegevens in ``app``, tenzij Not1MM ze al verteld heeft.

    Met ``clear`` haalt een leeg veld de oude waarde weg.
    """
    if from_master(app):
        return
    station, settings = dict(app.station or {}), dict(app.contest_settings or {})
    for target, name, value in ((station, "GridSquare", own["grid"]), (settings, "PowerCategory", own["power"])):
        if value:
            target[name] = value
        elif clear:
            target.pop(name, None)
    app.station, app.contest_settings = station, settings
