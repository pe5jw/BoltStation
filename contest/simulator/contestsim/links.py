"""Past elke contest van Not1MM op Renfield? Vergelijkt de plug-ins, zonder iets te simuleren."""

from __future__ import annotations

import importlib
import io
from contextlib import redirect_stdout
from dataclasses import dataclass


@dataclass
class Link:
    """De koppeling van één contest tussen de twee apps."""

    contest: str
    problem: str  # leeg als het klopt


def check() -> list[Link]:
    """Alle contests van Not1MM, met wat er in multi misgaat."""
    from not1mm.lib.contest import available_contests, load_contest

    result = []
    for info in available_contests():
        name = info.basename
        with redirect_stdout(io.StringIO()):
            contest = load_contest(name, None)
            try:
                server = importlib.import_module(f"renfield.plugins.{name}")
            except ImportError:
                server = None
        result.append(Link(name, _problem(contest, server)))
    return sorted(result, key=lambda link: link.contest)


def _problem(contest, server) -> str:
    if server is None:
        return "niet in Renfield: geen score in multi"
    if contest.cabrillo_name != server.cabrillo_name:
        return (
            f"naam verschilt (Not1MM '{contest.cabrillo_name}', Renfield "
            f"'{server.cabrillo_name}'): score blijft 0"
        )
    if contest.DupeType != server.dupe_type:
        return f"dupe-regel verschilt (Not1MM {contest.DupeType}, Renfield {server.dupe_type})"
    return ""
