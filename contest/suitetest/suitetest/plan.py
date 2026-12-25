"""Het draaiboek: wie zit wanneer op welke band, en welke stations worden er gewerkt."""

from __future__ import annotations

import random
import sys
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "simulator"))

from contestsim.rules import Qso, Rules, load_all  # noqa: E402
from contestsim.world import OWN, SPECIALS, Station, World, exact, own_station  # noqa: E402

BANDS = (1.8, 3.5, 7, 14, 21, 28)
METERS = {1.8: 160, 3.5: 80, 7: 40, 14: 20, 21: 15, 28: 10}
KHZ = {
    1.8: {"CW": 1820, "SSB": 1850}, 3.5: {"CW": 3520, "SSB": 3700}, 7: {"CW": 7020, "SSB": 7150},
    14: {"CW": 14030, "SSB": 14200}, 21: {"CW": 21030, "SSB": 21250},
    28: {"CW": 28030, "SSB": 28450},
}
SIDES = tuple(side for side in OWN if "/" not in side)  # landen voor het eigen station
FULL, PART, NONE, STATION = "alles", "deels", "geen", "stationscall"

# Roepnaam en welke eigen opnames iemand heeft. Leeg is de roepnaam van het station zelf.
OPERATORS = {
    "PA1AAA": FULL, "PA2BBB": FULL, "PA3CCC": PART, "PA4DDD": FULL, "PE1EEE": NONE,
    "PD5FFF/P": FULL,
    "PA5GGG": FULL, "PA7HHH": FULL, "": STATION, "PA8JJJ": FULL, "PE2KKK": FULL,
    "PA9LLL": FULL,
}
PART_KEYS = ("F1", "F3")  # wat de operator met PART zelf heeft ingesproken

# De macro's in SSB: spraakgeheugens uit BoltStation, zoals in LEES-MIJ.md.
SSB_MACROS = """\
R|F1|Run CQ|[f1]
R|F2|HisCall|{HISCALL} [f2]
R|F3|Run Exch|[f3] {SNT} {EXCH}
R|F4|Run TU|[f4]
R|F5|MyCall|[f5] {MYCALL}
R|F6|QRZ|[f6]
R|F7|Again|[f7]
R|F8|73|[f8]
S|F1|MyCall|{MYCALL}
S|F2|Exch|{SNT} {EXCH}
S|F3|TU|[f4]
S|F4|73|[f8]
S|F5|Again|[f7]
S|F6|QRZ|[f6]
S|F7|MyCall 2|[f5]
S|F8|CQ|[f1]
"""
# Wat er bij elke toets de lucht in moet. CW: de standaardmacro's van Not1MM; SSB: hierboven.
ON_AIR = {
    ("CW", True): {
        "F1": "CQ TEST {me} {me} TEST", "F2": "{he}", "F3": "5NN {exch}", "F4": "TU {me} QRZ",
        "F5": "{me}", "F7": "?", "F8": "RR",
    },
    ("CW", False): {
        "F1": "CQ TEST {me} {me} TEST", "F2": "{he}", "F3": "5NN {exch}", "F5": "{me}", "F6": "?",
        "F7": "RR", "F8": "73",
    },
    ("SSB", True): {
        "F1": "[f1]", "F2": "{he} [f2]", "F3": "[f3] 59 {exch}", "F4": "[f4]", "F5": "[f5] {me}",
        "F6": "[f6]", "F7": "[f7]", "F8": "[f8]",
    },
    ("SSB", False): {
        "F1": "{me}", "F2": "59 {exch}", "F3": "[f4]", "F4": "[f8]", "F5": "[f7]", "F6": "[f6]",
        "F7": "[f5]", "F8": "[f1]",
    },
}


def operators_of(me: Station) -> dict[str, str]:
    """De ploeg van dit station; buiten Nederland met roepnamen uit het eigen land."""
    team = {}
    for call, has in OPERATORS.items():
        if call and me.dxcc != "PA":
            call = me.wpx.rstrip("0123456789") + call[2:]
        team[call or me.call] = has
    return team


def on_air(me: str, mode: str, run: bool, key: str, he: str = "", exch: str = "") -> str:
    """De tekst (of voor SSB: de spraakbestanden) die bij een toets hoort."""
    if mode == "CW" and exch.isdigit():
        exch = exch.lstrip("0").rjust(3, "T")  # Not1MM seint voorloopnullen als T
    return ON_AIR[mode, run][key].format(me=me, he=he, exch=exch)


@dataclass
class Half:
    """Een stuk van een dienst in één mode."""

    mode: str
    qsos: list[Qso] = field(default_factory=list)


@dataclass
class Shift:
    """Een dienst: één operator op één werkplek, op één band."""

    operator: str
    band: float
    halves: list[Half] = field(default_factory=list)


@dataclass
class Plan:
    """``shifts[dienst][werkplek]``; diensten beginnen op alle werkplekken tegelijk."""

    rules: Rules
    shifts: list[list[Shift]]
    stations: int
    me: Station
    operators: dict[str, str]

    @property
    def exchange(self) -> str:
        """Wat dit station geeft: de provincie, of ``#`` voor een volgnummer."""
        return self.rules.exchange_of(self.me, "#")

    @property
    def serial(self) -> bool:
        return self.exchange == "#"

    def qsos(self) -> int:
        return sum(len(h.qsos) for row in self.shifts for s in row for h in s.halves)


def make(stations: int = 6, shifts: int = 4, qsos: int = 288, seed: int = 1,
         side: str = "PA") -> Plan:
    """Een herhaalbaar draaiboek. In de laatste dienst ruilen de eerste en laatste werkplek van
    band, zodat dubbele QSO's en multipliers ook tussen werkplekken voorkomen.
    """
    from contestsim.not1mm_driver import is_exception

    rules, _info = load_all()["pacc"]
    rnd = random.Random(seed)
    world = World(rnd, is_exception, rules.skip)
    specials = [s for s in exact(SPECIALS, rnd) if s.call not in rules.skip]
    me = own_station(side)
    team = operators_of(me)
    operators = list(team)
    worked: dict[tuple[float, str], list[tuple[Station, int, str]]] = {}
    known: list[Station] = []
    each = max(4, round(qsos / (stations * shifts * 2)))
    plan = Plan(rules, [], stations, me, team)
    number = 0
    for turn in range(shifts):
        row = []
        for place in range(stations):
            seat = place
            if turn == shifts - 1 and shifts > 1 and stations > 1:
                seat = {0: stations - 1, stations - 1: 0}.get(place, place)
            band = BANDS[seat]
            # Twee ploegen; iedereen zit elke keer op een andere werkplek.
            crew = operators[:6] if turn % 2 == 0 else operators[6:]
            shift = Shift(crew[(place + turn) % 6], band)
            modes = ("CW", "SSB") if (place + turn) % 2 == 0 else ("SSB", "CW")
            for mode in modes:
                half = Half(mode)
                log = worked.setdefault((band, mode), [])
                theirs = [w for w in log if w[1] != place]
                mine = [w for w in log if w[1] == place]
                for index in range(each):
                    note, old = "", None
                    if index in (1, 3) and theirs:
                        old, note = rnd.choice(theirs), "dubbel, andere werkplek"
                        theirs.remove(old)
                    elif index == 2 and mine:
                        old, note = rnd.choice(mine), "dubbel, zelfde werkplek"
                    if old:
                        he, _place, received = old
                    else:
                        calls = {w[0].call for w in log}
                        he = _choose(rnd, world, specials, known, calls, me.dxcc != "PA")
                        received = rules.exchange_of(he, rnd.randint(1, 999))
                        log.append((he, place, received))
                    number += 1
                    half.qsos.append(
                        Qso(number, datetime(2026, 2, 14), he, band, mode, place, received, note)
                    )
                shift.halves.append(half)
            row.append(shift)
        plan.shifts.append(row)
    return plan


def _choose(rnd, world, specials, known, calls, abroad: bool) -> Station:
    """Een station dat op deze band en mode nog niet gewerkt is.

    Buiten Nederland tellen alleen Nederlandse stations. Een enkel ander station (0 punten) zit
    er dan ook bij, want ook dat moet goed in het log komen.
    """
    while True:
        chance = rnd.random()
        if abroad:
            if chance < 0.08:
                he = world.make()
            elif chance < 0.45 and known:
                he = rnd.choice(known)
            else:
                he = world.make({"PA"})
                known.append(he)
        elif chance < 0.12:
            he = rnd.choice(specials)
        elif chance < 0.45 and known:
            he = rnd.choice(known)
        else:
            he = world.make({"PA"} if chance > 0.85 else None)
            known.append(he)
        if he.call not in calls:
            return he
