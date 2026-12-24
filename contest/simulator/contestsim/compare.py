"""Speelt een simulatie af in beide apps en legt de uitkomst naast het reglement."""

from __future__ import annotations

import io
import logging
import os
import tempfile
from collections import Counter
from contextlib import redirect_stdout
from dataclasses import dataclass, field
from pathlib import Path

from .generate import Simulation, simulate
from .not1mm_driver import Not1mm, is_exception
from .renfield_driver import Renfield
from .rules import Rules, Score

GOOD, WRONG, FAILED = "goed", "fout", "werkt niet"
MAX_EXAMPLES = 6

# In het geheugen als dat kan: elke QSO is een eigen databasetransactie.
FAST_DISK = "/dev/shm" if os.path.isdir("/dev/shm") else None  # noqa: S108


@dataclass
class Result:
    """Wat een app van het log maakt."""

    app: str
    status: str = GOOD
    points: int | None = None
    mults: int | None = None
    score: int | None = None
    examples: list[str] = field(default_factory=list)  # QSO's waar het misgaat
    causes: dict[str, int] = field(default_factory=dict)  # soort afwijking -> aantal
    message: str = ""


@dataclass
class Report:
    """Eén contest, één kant, één scenario."""

    contest: str
    rules: Rules
    side: str
    scenario: str
    qsos: int
    dupes: int
    stations: int
    expected: Score
    single: Result  # Not1MM alleen, hele log op één werkplek
    rescored: Result  # idem, na herberekenen
    multi: Result  # Renfield, log verdeeld over de werkplekken

    @property
    def results(self) -> list[Result]:
        return [self.single, self.rescored, self.multi]


def run(
    rules: Rules, contest: dict, side: str, scenario: str,
    count: int = 400, stations: int = 3, seed: int = 1,
) -> Report:
    """Simuleer, speel af en vergelijk."""
    logging.getLogger("not1mm").setLevel(logging.CRITICAL)
    logging.getLogger("renfield").setLevel(logging.CRITICAL)
    logging.getLogger("renfield_plus").setLevel(logging.CRITICAL)
    sim = simulate(rules, contest, side, scenario, count, stations, seed, is_exception)
    expected = rules.judge(sim.log, sim.me, sim.power)
    with (
        redirect_stdout(io.StringIO()),  # de apps melden van alles op het scherm
        tempfile.TemporaryDirectory(dir=FAST_DISK, ignore_cleanup_errors=True) as folder,
    ):
        single, rescored = _single(sim, expected, Path(folder))
        multi = _multi(sim, expected, Path(folder))
    dupes = sum(v.dupe for v in expected.verdicts)
    return Report(
        contest["id"], rules, side, scenario, len(sim.log), dupes, stations, expected,
        single, rescored, multi,
    )


def _single(sim: Simulation, expected: Score, folder: Path) -> tuple[Result, Result]:
    result, again = Result("Not1MM"), Result("Not1MM na herberekenen")
    app = None
    try:
        app = Not1mm(sim, folder, "ALLEEN", multi=False)
        tracker = Tracker(sim, expected, result)
        for index, qso in enumerate(sim.log):
            contact = app.log(qso, index + 1)
            tracker.step(index, int(contact.get("Points") or 0), app.mults())
        _settle(result, app, expected)
        app.recalculate()
        _settle(again, app, expected)
    except Exception as err:  # noqa: BLE001 - een vastgelopen plug-in is een uitkomst
        for item in (result, again):
            if item.score is None:
                item.status, item.message = FAILED, f"{type(err).__name__}: {err}"
    if app is not None:
        app.window.database.conn.close()
    return result, again


def _multi(sim: Simulation, expected: Score, folder: Path) -> Result:
    result = Result("Renfield")
    server = Renfield(folder)
    apps: list[Not1mm] = []
    try:
        apps = [Not1mm(sim, folder, f"RIG{n + 1}", multi=True) for n in range(sim.stations)]
        if not server.receive(apps[0].newdb_packet()):
            result.status = FAILED
            result.message = "; ".join(server.messages) or "contest niet geladen"
            return result
        tracker = Tracker(sim, expected, result)
        broken = None
        for index, qso in enumerate(sim.log):
            app = apps[qso.station]
            contact = app.log(qso, index + 1)
            packet = app.channel.sent[-1]
            if not any(r.get("subject") == "POST" for r in server.receive(packet)):
                raise RuntimeError(f"QSO met {qso.he.call} niet door de server bevestigd")
            if broken is None:
                try:
                    tracker.step(index, int(contact.get("Points") or 0), server.mults())
                except Exception as err:  # noqa: BLE001
                    broken = err
        if broken is not None:
            raise broken
        _settle(result, server, expected)
    except Exception as err:  # noqa: BLE001
        result.status, result.message = FAILED, f"{type(err).__name__}: {err}"
    finally:
        for app in apps:
            app.window.database.conn.close()
        server.database.close()
    if result.status == WRONG and result.score == 0 and expected.score:
        result.message = _name_mismatch(apps[0], server)
    return result


def _name_mismatch(app: Not1mm, server: Renfield) -> str:
    theirs, ours = app.contest.cabrillo_name, server.contest.cabrillo_name
    if theirs == ours:
        return ""
    return f"Not1MM logt als '{theirs}', Renfield telt alleen '{ours}': score blijft 0"


def _settle(result: Result, app, expected: Score) -> None:
    result.points, result.mults, result.score = app.points(), app.mults(), app.score()
    same = result.points == expected.points and result.score == expected.score
    if expected.mult_names:
        same = same and result.mults == expected.mults
    result.status = GOOD if same else WRONG


class Tracker:
    """Zoekt per QSO waar de app van het reglement afwijkt."""

    def __init__(self, sim: Simulation, expected: Score, result: Result):
        self.sim, self.expected, self.result = sim, expected, result
        self.offset = 0
        self.total = 0
        self.causes: Counter[str] = Counter()

    def step(self, index: int, points: int, mults: int) -> None:
        qso, verdict = self.sim.log[index], self.expected.verdicts[index]
        if points != verdict.points:
            kind = "punten bij een dubbel QSO" if verdict.dupe else "punten"
            self._add(kind, qso, f"{points} punt(en), volgens de regels {verdict.points}")
        self.total += len(verdict.new_mults)
        offset = mults - self.total
        if self.expected.mult_names and offset != self.offset:
            step = offset - self.offset
            kind = "multiplier te veel" if step > 0 else "multiplier te weinig"
            due = ", ".join(verdict.new_mults) or "geen nieuwe"
            self._add(kind, qso, f"{step:+d} multiplier(s); volgens de regels {due}")
            self.offset = offset

    def _add(self, kind: str, qso, text: str) -> None:
        self.causes[kind] += 1
        self.result.causes = dict(self.causes)
        if self.causes[kind] <= MAX_EXAMPLES:
            note = f" ({qso.note})" if qso.note else ""
            self.result.examples.append(
                f"QSO {qso.nr} {qso.he.call} {qso.band:g} MHz {qso.mode} werkplek "
                f"{qso.station + 1}, ontvangen '{qso.received}'{note}: {text}"
            )
