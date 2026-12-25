"""De Cabrillo zoals de standaard en de PACC hem vragen (cabrillo.py)."""

import importlib
import io
from pathlib import Path

import pytest
from contest_data import FakeApp

from renfield_plus.cabrillo import operator_lines
from renfield_plus.scoring import load_contest


def contest(name):
    return load_contest(name, lambda name: importlib.import_module(f"renfield.plugins.{name}"))


@pytest.mark.parametrize("name", ["cq_160_ssb", "cq_ww_ssb"])
def test_cabrillo_writes_ssb_as_ph(name):
    """Not1MM stuurt mode SSB; een Cabrillo-robot verwacht PH."""
    out = io.StringIO()
    module = contest(name)
    for line in ("QSO: 14200 SSB 2026-02-14 1200 PA0SIM", "QSO:  7020 CW 2026-02-14 1200 PA0SSB",
                 "NAME: SSB "):
        module.output_cabrillo_line(line, "\n", out, "ascii")
    assert out.getvalue().splitlines() == [
        "QSO: 14200 PH 2026-02-14 1200 PA0SIM", "QSO:  7020 CW 2026-02-14 1200 PA0SSB", "NAME: SSB ",
    ]


def test_long_operator_list_is_split():
    calls = [f"PA{n}ABC" for n in range(10)] * 2
    lines = operator_lines("OPERATORS: " + ", ".join(calls))
    assert len(lines) > 1 and all(len(line) <= 75 for line in lines)
    assert ", ".join(line.removeprefix("OPERATORS: ") for line in lines).split(", ") == calls


def qso(call, place, mode, sent, received, minute):
    return {
        "TS": f"2026-02-14 12:{minute:02}:00", "Call": call, "Freq": 14200.0, "Mode": mode,
        "StationPrefix": "DL1SIM", "SNT": "59", "SentNr": sent, "RCV": "59", "NR": received,
        "NetBiosName": place, "Operator": "DL1ABC", "Points": 1,
    }


def pacc_log(tmp_path, monkeypatch, log):
    from renfield_plus.db import SafeDataBase

    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("USERPROFILE", str(tmp_path))
    app = FakeApp(SafeDataBase("test.db", str(tmp_path)))
    app.station["ARRLSection"] = ""
    monkeypatch.setattr(app.database, "fetch_all_contacts_asc", lambda: log)
    monkeypatch.setattr(app.database, "get_ops", lambda: [{"Operator": "DL1ABC"}])
    module = contest("pacc")
    monkeypatch.setattr(module, "calc_score", lambda app: 1)
    module.cabrillo(app, "ascii")
    [path] = Path(tmp_path).glob("*.log")
    return path.read_text(encoding="ascii").splitlines()


def test_pacc_multi_op_names_the_transmitter(tmp_path, monkeypatch):
    log = [qso("PA3ABC", "STN2", "SSB", 7, "GD", 1), qso("ON4AB", "STN1", "CW", 8, 12, 2)]
    lines = pacc_log(tmp_path, monkeypatch, log)
    assert "LOCATION: DX" in lines
    assert [line for line in lines if line.startswith("QSO:")] == [
        "QSO: 14200 PH 2026-02-14 1201 DL1SIM        59  007    PA3ABC        59  GD     1",
        "QSO: 14200 CW 2026-02-14 1202 DL1SIM        59  008    ON4AB         59  012    0",
    ]


def test_pacc_single_transmitter_has_no_number(tmp_path, monkeypatch):
    lines = pacc_log(tmp_path, monkeypatch, [qso("PA3ABC", "STN1", "SSB", 7, "GD", 1)])
    assert lines[-2].endswith("59  GD")
