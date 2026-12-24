"""Opdrachtregel van de contestsimulator."""

from __future__ import annotations

import argparse
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from . import links, report, rulecheck
from .compare import GOOD, run
from .generate import SCENARIOS
from .rules import load_all


def _job(job):
    contest, side, scenario, options = job
    rules, info = load_all()[contest]
    return run(rules, info, side, scenario, **options)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="contestsim",
        description="Speelt een contest met meerdere werkplekken na in Not1MM-plus en "
        "Renfield-plus en controleert de score tegen het reglement.",
    )
    parser.add_argument("contest", nargs="*", help="een of meer contests, of 'alles'")
    parser.add_argument("--lijst", action="store_true", help="toon de contests met reglement")
    parser.add_argument("--regels", action="store_true", help="toon het reglement dat geldt")
    parser.add_argument(
        "--controleer-regels", action="store_true",
        help="haal de regelpagina's op en kijk of de geciteerde zinnen er nog staan",
    )
    parser.add_argument("--kant", help="land van de eigen deelnemer, bv. PA of DL")
    parser.add_argument("--scenario", choices=SCENARIOS, help="standaard alle drie")
    parser.add_argument("--qso", type=int, default=400, help="aantal QSO's (standaard 400)")
    parser.add_argument("--werkplekken", type=int, default=3, help="aantal werkplekken")
    parser.add_argument("--zaad", type=int, default=1, help="ander getal geeft een ander log")
    parser.add_argument("--rapport", type=Path, help="schrijf het rapport naar deze map")
    parser.add_argument("--taken", type=int, default=None, help="aantal processen tegelijk")
    parser.add_argument("--streng", action="store_true", help="foutcode 1 bij een afwijking")
    args = parser.parse_args(argv)
    known = load_all()

    if args.lijst:
        for name, (rules, info) in known.items():
            modes, sides = "/".join(info["modes"]), ", ".join(rules.sides)
            print(f"{name:22} {rules.name} ({modes}); kant {sides}")
        return 0
    names = list(known) if not args.contest or "alles" in args.contest else args.contest
    unknown = [name for name in names if name not in known]
    if unknown:
        parser.error(f"geen reglement voor {', '.join(unknown)}; zie --lijst")
    if args.regels:
        print("\n\n".join(report.rules_text(known[name][0]) for name in names))
        return 0
    if args.controleer_regels:
        return rulecheck.check([known[name][0] for name in names], args.rapport)

    options = {"count": args.qso, "stations": args.werkplekken, "seed": args.zaad}
    jobs = [
        (name, side, scenario, options)
        for name in names
        for side in ([args.kant] if args.kant else known[name][0].sides)
        for scenario in ([args.scenario] if args.scenario else SCENARIOS)
    ]
    if len(jobs) == 1 or args.taken == 1:
        reports = [_job(job) for job in jobs]
    else:
        with ProcessPoolExecutor(args.taken) as pool:
            reports = list(pool.map(_job, jobs))
    print(report.as_text(reports, detail=len(names) <= 3))
    if args.rapport:
        everything = len(names) == len(known)
        for path in report.write(reports, args.rapport, links.check() if everything else []):
            print(f"Rapport: {path}")
    wrong = any(result.status != GOOD for item in reports for result in item.results)
    return 1 if args.streng and wrong else 0


if __name__ == "__main__":
    sys.exit(main())
