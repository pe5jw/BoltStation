"""Maakt een contestlog: meerdere werkplekken, terugkerende multipliers en dubbele QSO's."""

from __future__ import annotations

import random
from dataclasses import dataclass
from datetime import datetime, timedelta

from .rules import Qso, Rules
from .world import HQ, PORTABLE, SPECIALS, Station, World, exact, own_station

# Wat in het eerste scenario al misgaat, is een fout in de gewone telling.
SCENARIOS = {
    "gewoon": "gewone stations, dubbele QSO's alleen op dezelfde werkplek",
    "bijzonder": "met /MM, IG9, IT9, KH6, OH0, LA/G3XYZ, OZ150A, ... en QSO's die niet meetellen",
    "dubbel": "gewone stations, met dubbele QSO's tussen de werkplekken",
}
START = datetime(2026, 1, 10, 22, 0, 0)  # loopt door de nacht (UKEI telt 0100-0459 dubbel)


@dataclass
class Simulation:
    """Een log met alles wat nodig is om het opnieuw af te spelen."""

    rules: Rules
    contest: dict
    me: Station
    power: str
    stations: int
    log: list[Qso]
    sent: str  # de eigen vaste uitwisseling, '#' voor een volgnummer
    scenario: str


def simulate(
    rules: Rules,
    contest: dict,
    side: str,
    scenario: str = "gewoon",
    count: int = 400,
    stations: int = 3,
    seed: int = 1,
    avoid=None,
) -> Simulation:
    """Een herhaalbaar log voor één contest, één kant en één scenario."""
    rnd = random.Random(f"{contest['id']}/{side}/{scenario}/{seed}")
    side, _, power = side.partition(":")
    me = own_station(side)
    world = World(rnd, avoid, rules.skip)
    abroad = set(rules.focus) - {me.dxcc}
    specials: list[Station] = []
    if scenario == "bijzonder":
        specials += [s for s in exact(SPECIALS, rnd) if s.call not in rules.skip]
    if "hq" in rules.extra:
        specials += exact(HQ, rnd)
    if "portable" in rules.extra:
        specials += exact(PORTABLE, rnd)

    log: list[Qso] = []
    used: set[tuple] = set()
    known: list[Station] = []
    clock = START
    last = {}
    while len(log) < count:
        clock += timedelta(seconds=rnd.randint(15, 60))
        station = rnd.randrange(stations)
        again = None
        chance = rnd.random()
        if chance < 0.03:
            again = [q for q in log if q.station == station and not q.note]
            note = "dubbel, zelfde werkplek"
        elif chance < 0.07 and scenario == "dubbel":
            again = [q for q in log if q.station != station and not q.note]
            note = "dubbel, andere werkplek"
        if again:
            old = rnd.choice(again)
            log.append(
                Qso(len(log) + 1, clock, old.he, old.band, old.mode, station, old.received, note)
            )
            continue
        # Een werkplek blijft meestal een tijdje op dezelfde band.
        if station not in last or rnd.random() < 0.1:
            last[station] = (rnd.choice(rules.bands), rnd.choice(contest["modes"]))
        band, mode = last[station]
        if specials and rnd.random() < 0.15:
            he = rnd.choice(specials)
        elif known and rnd.random() < 0.35 and rules.dupe != "contest":
            he = rnd.choice(known)
        else:
            he = world.make(abroad if abroad and rnd.random() < 0.55 else None)
        qso = Qso(len(log) + 1, clock, he, band, mode, station, "")
        key = rules.dupe_key(qso)
        if key in used:
            continue
        counts = rules.judge([qso], me).verdicts[0]
        if scenario != "bijzonder" and not counts.points and not counts.new_mults:
            continue  # zou een operator hier niet werken
        if he not in specials and he not in known:
            known.append(he)
        used.add(key)
        qso.received = rules.exchange_of(he, rnd.randint(1, 999))
        log.append(qso)
    return Simulation(
        rules, contest, me, power or "HIGH", stations, log, rules.exchange_of(me, "#"), scenario
    )
