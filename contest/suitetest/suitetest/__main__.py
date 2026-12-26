"""Opdrachtregel: ``python -m suitetest``."""

from __future__ import annotations

import argparse
import shutil
import signal
import sys
import tempfile
from pathlib import Path

from . import plan


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="suitetest",
        description="Start alle apps van de BoltContestSuite, speelt een PACC multi-multi na en "
        "controleert macro's, spraakbestanden, log en score.",
    )
    parser.add_argument("--stations", type=int, default=6, choices=range(1, 7),
                        help="aantal werkplekken, één per band (standaard 6)")
    parser.add_argument("--diensten", type=int, default=4, help="operatorwissels per werkplek")
    parser.add_argument("--qso", type=int, default=288, help="aantal QSO's (standaard 288)")
    parser.add_argument("--zaad", type=int, default=1, help="ander getal geeft een ander log")
    parser.add_argument("--land", default="PA", choices=plan.SIDES,
                        help="land van het eigen station (standaard PA; bv. DL)")
    parser.add_argument("--vensters", action="store_true", help="laat de vensters van Not1MM zien")
    parser.add_argument("--engine", type=Path, help="pad naar StationEngine: test die ook")
    parser.add_argument("--rapport", type=Path, help="bewaar rapport, logs en schermafdrukken hier")
    args = parser.parse_args(argv)

    from .suite import Suite

    if args.engine and not args.engine.is_file():
        parser.error(f"{args.engine} bestaat niet")
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))  # ruim dan ook de apps op
    folder = Path(tempfile.mkdtemp(prefix="suitetest-"))
    try:
        script = plan.make(args.stations, args.diensten, args.qso, args.zaad, args.land)
        print(f"{args.stations} werkplekken, {script.qsos()} QSO's. De apps worden gestart...")
        engine = args.engine.resolve() if args.engine else None
        checks = Suite(script, folder, args.vensters, engine).run()
        print("\n" + checks.markdown())
        for path in sorted(folder.glob("*-app.txt")):
            text = path.read_text(encoding="utf-8", errors="replace")
            # van faulthandler: een harde crash, of een venster dat stilstaat
            found = [text.find(word) for word in ("Fatal", "fatal", "Timeout (0:")]
            if start := [place for place in found if place >= 0]:
                print(f"\n== {path.name} ==\n{text[min(start):][:12000]}")
        if args.rapport:
            args.rapport.mkdir(parents=True, exist_ok=True)
            checks.write(args.rapport)
            for pattern in ("*.png", "*.svg", "*.log", "*-app.txt", "*.adi", "renfield/*PACC*.log"):
                for path in folder.glob(pattern):
                    shutil.copy(path, args.rapport)
            print(f"Rapport: {args.rapport / 'rapport.md'}")
    finally:
        shutil.rmtree(folder, ignore_errors=True)
    return 1 if checks.wrong else 0


if __name__ == "__main__":
    sys.exit(main())
