"""Fase 3: de plug-ins van het origineel rekenen met SafeDataBase precies zoals met DataBase.

Voor elke plug-in: hetzelfde contestlog in de originele database en in de onze, en
dan punten, mults en score vergelijken. Voor CWT, CQ WW CW en ARRL Field Day staan
de uitkomsten ook vast, zodat een fout in een plug-in-score opvalt.
"""

import importlib
import pkgutil

import pytest
import renfield.plugins
from contest_data import FakeApp, contest_log
from renfield.lib.database import DataBase

from renfield_plus.db import SafeDataBase

PLUGINS = sorted(m.name for m in pkgutil.iter_modules(renfield.plugins.__path__))

# Plug-ins die stuk zijn (ook in het origineel). Leeg sinds patch R3, die ES Open, EU DX,
# Helvetia en Weekly RTTY laat laden. strict: een reparatie upstream valt op.
BROKEN_UPSTREAM: dict[str, str] = {}


def load(name):
    return importlib.import_module(f"renfield.plugins.{name}")


def fill(db, rows):
    for row in rows:
        db.log_contact(dict(row))


def score(module, app):
    """(punten, mults, score) zoals ScoringInfo ze toont; een uitzondering telt als uitkomst."""
    out = []
    for fn in ("get_points", "show_mults", "calc_score"):
        try:
            out.append(getattr(module, fn)(app))
        except Exception as err:  # pylint: disable=broad-exception-caught
            out.append(type(err).__name__)
    return tuple(out)


def both(tmp_path, module):
    name = getattr(module, "cabrillo_name", "TEST")
    rows = contest_log(name)
    (tmp_path / "o").mkdir()
    (tmp_path / "n").mkdir()
    old = DataBase("o.db", str(tmp_path / "o"))
    new = SafeDataBase("n.db", str(tmp_path / "n"))
    old.current_contest = new.current_contest = name
    fill(old, rows)
    fill(new, rows)
    assert old.fetch_qso_count()["qsos"] == new.fetch_qso_count()["qsos"] == len(rows)
    return FakeApp(old), FakeApp(new)


def test_there_are_many_plugins():
    assert len(PLUGINS) >= 60


@pytest.mark.parametrize(
    "name",
    [
        pytest.param(n, marks=pytest.mark.xfail(reason=BROKEN_UPSTREAM[n], strict=True))
        if n in BROKEN_UPSTREAM
        else n
        for n in PLUGINS
    ],
)
def test_plugin_scores_match_original(tmp_path, name):
    module = load(name)
    old_app, new_app = both(tmp_path, module)
    assert score(module, new_app) == score(module, old_app)


# Vaste uitkomsten (punten, mults, score) op contest_data.contest_log: 120 QSO's,
# punten 1-2-3 om en om (samen 240), 15 calls, 11 zones en 13 landen, elk op 6 banden.
EXPECTED = {
    # mults = verschillende calls
    "cwt": (240, 15, 240 * 15),
    # mults = zones per band (11 x 6) + landen per band (13 x 6)
    "cq_ww_cw": (240, 66 + 78, 240 * 144),
    # R4: punten x vermenigvuldiger voor zendvermogen (FakeApp: HIGH = 1)
    "arrl_field_day": (240, 1, 240),
}


@pytest.mark.parametrize("name", sorted(EXPECTED))
def test_known_scores(tmp_path, name):
    module = load(name)
    _, app = both(tmp_path, module)
    assert score(module, app) == EXPECTED[name]


@pytest.mark.parametrize("category, mult", [("HIGH", 1), ("LOW", 2), ("QRP", 2), ("", 1), (None, 1)])
def test_field_day_power_multiplier(tmp_path, category, mult):
    """ARRL Field Day regel 7.2: >100 W x1, 100 W of minder x2 (x5 alleen QRP op batterij/zon)."""
    module = load("arrl_field_day")
    _, app = both(tmp_path, module)
    app.contest_settings["PowerCategory"] = category
    assert score(module, app) == (240, mult, 240 * mult)


@pytest.mark.parametrize("name", ["es_open", "eudx", "helvetia", "weekly_rtty"])
def test_r3_plugins_load_and_score(tmp_path, name):
    module = load(name)
    _, app = both(tmp_path, module)
    points, mults, total = score(module, app)
    assert points == 240
    assert isinstance(mults, int)
    assert isinstance(total, int)
