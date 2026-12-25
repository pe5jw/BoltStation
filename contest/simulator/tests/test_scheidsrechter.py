"""De scheidsrechter zelf: met de hand uitgerekende logs, zonder Not1MM of Renfield."""

import random
from dataclasses import replace
from datetime import datetime, timedelta

import pytest

from contestsim import report, rulecheck
from contestsim.generate import SCENARIOS, simulate
from contestsim.rules import Qso, RuleError, distance, load_all, started_km
from contestsim.world import SPECIALS, World, exact, own_station

KNOWN = load_all()


def station(call):
    return next(s for s in exact(SPECIALS, random.Random(1)) if s.call == call)


def ordinary(country, *groups, **attrs):
    world = World(random.Random(5), groups=groups)
    while True:
        found = world.make({country})
        if all(getattr(found, key) == value for key, value in attrs.items()):
            return found


def judge(contest, me, *contacts):
    rules, _ = KNOWN[contest]
    log = [
        Qso(n + 1, datetime(2026, 1, 10, 12, n), he, band, mode, 0, "")
        for n, (he, band, mode) in enumerate(contacts)
    ]
    return rules.judge(log, own_station(me))


def judge_at(contest, me, *contacts):
    """Zoals ``judge``, met per QSO het aantal minuten na het begin van de contest."""
    rules, _ = KNOWN[contest]
    hour, minute = map(int, rules.start.split(":"))
    begin = datetime(2026, 1, 10, hour, minute)
    log = [
        Qso(n + 1, begin + timedelta(minutes=at), he, band, mode, 0, "")
        for n, (at, he, band, mode) in enumerate(contacts)
    ]
    return rules.judge(log, own_station(me))


def points(score):
    return [verdict.points for verdict in score.verdicts]


def test_begonnen_kilometers():
    # Het voorbeeld uit het reglement van de TA VHF UHF-contest.
    assert started_km("KN90UX", "KN81DG") == 289


def test_john_moyle_telt_hf_en_vhf_apart():
    zl, vk = ordinary("ZL"), ordinary("VK")
    score = judge("john_moyle_field_day", "PA", (zl, 7, "CW"), (vk, 7, "CW"), (zl, 144, "SSB"))
    assert points(score) == [2, 2, 1]
    assert score.score == 4 * 2 + 1 * 1


def test_ta_vhf_telt_de_beste_mode():
    he = ordinary("DL")
    score = judge("ta_vhf_uhf_contest", "TA", (he, 144, "FM"), (he, 144, "CW"), (he, 144, "SSB"))
    fm, cw, ssb = points(score)
    assert (cw, ssb) == (2 * fm, 0)  # CW telt drie keer FM; het verschil komt erbij


def test_commonwealth_bonus_voor_drie_per_call_area():
    zl3 = ordinary("ZL", "gemenebest", cca="ZL3")
    he = [replace(zl3, call=f"ZL3A{letter}") for letter in "ABCD"]
    score = judge("rsgb_commonwealth_beru", "G", *((s, 14, "CW") for s in he), (he[3], 7, "CW"))
    assert points(score) == [30, 30, 30, 10, 30]


def test_remembrance_na_drie_uur_opnieuw():
    zl = ordinary("ZL")
    score = judge_at(
        "wia_remembrance", "VK",
        (0, zl, 7, "CW"), (60, zl, 7, "RTTY"), (70, zl, 7, "SSB"), (180, zl, 7, "CW"),
    )
    assert [v.dupe for v in score.verdicts] == [False, True, False, False]


def test_cq_ww_met_de_hand():
    dl, k = ordinary("DL"), ordinary("K", state="CT")
    pa = ordinary("PA")
    score = judge(
        "cq_ww_cw", "PA",
        (dl, 14, "CW"),  # 1 punt; zone 14, DL
        (k, 14, "CW"),  # 3 punten; zone 5, K
        (pa, 14, "CW"),  # 0 punten; PA (zone 14 was er al)
        (k, 14, "CW"),  # dubbel
        (k, 7, "CW"),  # 3 punten; zone 5 en K op een nieuwe band
    )
    assert (score.points, score.mults, score.score) == (7, 7, 49)
    assert [v.dupe for v in score.verdicts] == [False, False, False, True, False]


def test_pacc_telt_call_areas_per_band_en_mode():
    k1, w6, dl = ordinary("K", state="CT"), ordinary("K", state="CA"), ordinary("DL")
    score = judge(
        "pacc", "PA", (k1, 14, "CW"), (w6, 14, "CW"), (dl, 14, "CW"), (dl, 14, "SSB")
    )
    assert (score.points, score.mults, score.score) == (4, 4, 16)


def test_mm_en_ig9_in_cq_ww():
    score = judge("cq_ww_cw", "PA", (station("PY5XYZ/MM"), 14, "CW"), (station("IG9ABC"), 14, "CW"))
    assert score.mult_names == {"zone": 2, "land": 1}


def test_wag_speciale_dok_en_nm():
    special, member = ordinary("DL", dok="60CHILD"), ordinary("DL", dok="C08")
    none = ordinary("DL", dok="NM")
    score = judge("wag", "PA", (special, 7, "CW"), (member, 7, "CW"), (none, 7, "CW"))
    assert (score.points, score.mults) == (9, 1)


def test_afstand():
    assert distance("JO22", "JO22") == pytest.approx(0, abs=0.1)
    assert distance("JO22", "JO23") == pytest.approx(111.2, abs=0.1)  # één breedtegraad
    # cos d = sin 52,5 sin 41,5 + cos 52,5 cos 41,5 cos 78 = 0,6205, dus 51,65 graden
    assert distance("JO22", "FN31") == pytest.approx(5743, abs=2)


@pytest.mark.parametrize("contest", KNOWN)
def test_elk_reglement_kan_elk_log_aan(contest):
    rules, info = KNOWN[contest]
    for side in rules.sides:
        for scenario in SCENARIOS:
            sim = simulate(rules, info, side, scenario, count=150)
            score = rules.judge(sim.log, sim.me, sim.power)
            assert score.points > 0
            assert score.score > 0
            assert len({q.station for q in sim.log}) == 3


def test_zelfde_zaad_zelfde_log():
    rules, info = KNOWN["pacc"]
    one, two = (simulate(rules, info, "PA", count=80, seed=4) for _ in range(2))
    assert [(q.he.call, q.band, q.received) for q in one.log] == [
        (q.he.call, q.band, q.received) for q in two.log
    ]


def test_dubbel_scenario_heeft_dubbele_tussen_werkplekken():
    rules, info = KNOWN["cq_ww_cw"]
    assert not any("andere" in q.note for q in simulate(rules, info, "PA", "gewoon").log)
    assert any("andere" in q.note for q in simulate(rules, info, "PA", "dubbel").log)


def test_fout_in_een_reglement_valt_op():
    rules, _ = KNOWN["pacc"]
    with pytest.raises(RuleError):
        rules._eval("he.bestaatniet", he=own_station("PA"))


def test_citaten_vergelijken():
    text = "Each  zone\ncounts “once” per band."
    assert rulecheck.missing(text, ['each zone counts "once" per band']) == []
    assert rulecheck.missing(text, ["per mode"]) == ["per mode"]


def test_passages_over_de_telling():
    text = "Welkom\nDatum\nQSO points\n\n3 per verbinding\nPrijzen\nContact"
    assert rulecheck.passages(text) == ["Datum", "QSO points", "3 per verbinding"]


def test_wachtpagina_is_geen_gewijzigd_reglement(monkeypatch, capsys):
    rules = load_all()["cq_ww_cw"][0]
    monkeypatch.setattr(rulecheck, "fetch", lambda url: "Checking your browser")
    assert rulecheck.check([rules]) == 0
    assert "NIET BEREIKBAAR" in capsys.readouterr().out
    monkeypatch.setattr(rulecheck, "fetch", lambda url: "Two points per QSO")
    assert rulecheck.check([rules]) == 1


@pytest.mark.parametrize("contest", KNOWN)
def test_elk_reglement_is_te_lezen(contest):
    rules, _ = KNOWN[contest]
    text = report.rules_text(rules)
    assert rules.source in text
    assert text.count("Multiplier ") == len(rules.mults)
