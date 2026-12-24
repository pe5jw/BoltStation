"""De simulator met de echte apps. Alleen contests waarvan zeker is dat de telling klopt."""

import pytest

pytest.importorskip("not1mm")
pytest.importorskip("renfield_plus")

from contestsim import links  # noqa: E402
from contestsim.compare import GOOD, run  # noqa: E402
from contestsim.not1mm_driver import lookup  # noqa: E402
from contestsim.rules import load_all  # noqa: E402

KNOWN = load_all()


@pytest.mark.parametrize("contest", ["cq_ww_cw", "cq_wpx_ssb", "pacc", "arrl_rtty_ru"])
def test_goede_contests_blijven_goed(contest):
    rules, info = KNOWN[contest]
    report = run(rules, info, "PA", "gewoon", count=200)
    assert [(r.app, r.status, r.message) for r in report.results if r.status != GOOD] == []


# Stew Perry: Not1MM meet de afstand vanaf de hoek van het vak, wij vanaf het midden.
MULTI = [name for name in KNOWN if name != "stew_perry_topband"]


@pytest.mark.parametrize("contest", MULTI)
def test_multi_telt_elke_contest_goed(contest):
    """Ook met dezelfde stations op meer werkplekken."""
    rules, info = KNOWN[contest]
    report = run(rules, info, rules.sides[0], "dubbel", count=150)
    assert (report.multi.status, report.multi.message) == (GOOD, "")


def test_een_fout_in_een_app_wordt_gevonden(monkeypatch):
    """Zou de vergelijking een verkeerde puntentelling echt zien?"""
    from not1mm.plugins import cq_ww_cw

    good = cq_ww_cw.Contest.points
    monkeypatch.setattr(
        cq_ww_cw.Contest, "points",
        lambda self, contact: good(self, contact) + (contact.get("CountryPrefix") == "DL"),
    )
    rules, info = KNOWN["cq_ww_cw"]
    report = run(rules, info, "PA", "gewoon", count=200)
    assert report.single.status != GOOD
    assert report.multi.status != GOOD
    assert "punten" in report.single.causes


def test_opzoeken_zoals_het_hoofdvenster():
    """De snelle landopzoeker geeft hetzelfde als die van Not1MM zelf."""
    from types import SimpleNamespace

    from not1mm.__main__ import MainWindow

    from contestsim import not1mm_driver

    lookup("PA3ABC")
    window = SimpleNamespace(ctyfile=not1mm_driver._CTY)
    for call in ("PA3ABC", "KH6LC", "4U1VIC", "UA9CAA", "LA/G3XYZ", "IG9ABC"):
        assert lookup(call) == MainWindow.cty_lookup(window, call), call


def test_koppeling_noemt_ontbrekende_contests():
    problems = {link.contest: link.problem for link in links.check()}
    assert problems["cq_ww_cw"] == ""
    assert len(problems) > 80
