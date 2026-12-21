"""Fase 3: Cabrillo-golden files.

Per geteste contest een vast log (contest_data) en de verwachte ``.log`` in
``tests/golden/``. Met SafeDataBase moet precies dezelfde Cabrillo uitkomen als met
het originele DataBase, en gelijk aan het golden file. Zo valt een latere ombouw
van de Cabrillo-code (fase 5) of een upstream-wijziging meteen op.

Golden files opnieuw maken (na nalopen van het verschil):
    UPDATE_GOLDEN=1 pytest tests/test_cabrillo.py
"""

import datetime as real_datetime
import importlib
import os
import pathlib
import re

import pytest
from test_plugins import both

GOLDEN = pathlib.Path(__file__).with_name("golden")
CONTESTS = ["cwt", "cq_ww_cw", "arrl_field_day"]
FIXED_NOW = real_datetime.datetime(2026, 11, 30, 12, 0, 0, tzinfo=real_datetime.UTC)


class _FixedDateTime(real_datetime.datetime):
    @classmethod
    def now(cls, tz=None):
        return FIXED_NOW if tz is None else FIXED_NOW.astimezone(tz)


class _FixedModule:
    datetime = _FixedDateTime
    timezone = real_datetime.timezone
    timedelta = real_datetime.timedelta
    date = real_datetime.date


def write_cabrillo(module, app, home, monkeypatch):
    home.mkdir()
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.setenv("USERPROFILE", str(home))
    monkeypatch.setattr(module, "datetime", _FixedModule)
    module.cabrillo(app, "ascii")
    files = list(home.glob("*.log"))
    assert len(files) == 1, (files, app.log)
    text = files[0].read_text(encoding="ascii")
    # versienummer van renfield hoort niet in de vergelijking
    return re.sub(r"(CREATED-BY: \S+ v)\S+", r"\1<versie>", text)


@pytest.mark.parametrize("name", CONTESTS)
def test_cabrillo_matches_original_and_golden(tmp_path, monkeypatch, name):
    module = importlib.import_module(f"renfield.plugins.{name}")
    old_app, new_app = both(tmp_path, module)
    old = write_cabrillo(module, old_app, tmp_path / "home_old", monkeypatch)
    new = write_cabrillo(module, new_app, tmp_path / "home_new", monkeypatch)
    assert new == old
    golden = GOLDEN / f"{name}.log"
    if os.environ.get("UPDATE_GOLDEN"):
        GOLDEN.mkdir(exist_ok=True)
        golden.write_text(new, encoding="ascii", newline="")
    assert new == golden.read_text(encoding="ascii"), f"Cabrillo van {name} wijkt af van {golden}"
    assert new.count("QSO:") == 120
