"""Golden Cabrillo van de contests die in Nederland het meest gedaan worden.

Anders dan test_cabrillo.py (is het gelijk aan het origineel?) gaat het hier om wat je instuurt:
het log zoals Renfield-plus het schrijft, met de eigen telling, PH voor spraak en het zendernummer.
Elk log heeft een paar QSO's van twee werkplekken die met de hand na te rekenen zijn; ``mults`` en
``points`` hieronder komen uit het reglement, niet uit het programma.

Golden files opnieuw maken (daarna het verschil nalopen):
    UPDATE_GOLDEN=1 pytest tests/test_cabrillo_golden.py
"""

import importlib
import os
import re
import uuid
from dataclasses import dataclass, field
from pathlib import Path

import pytest
from contest_data import FakeApp
from test_cabrillo import _FixedModule

from renfield_plus.db import SafeDataBase
from renfield_plus.scoring import load_contest

GOLDEN = Path(__file__).with_name("golden")
FREQ = {"1.8": 1825.0, "3.5": 3520.0, "7": 7020.0, "14": 14030.0, "21": 21030.0, "28": 28030.0}
# land, continent, CQ-zone, WPX-prefix
WHERE = {
    "PA3ABC": ("PA", "EU", 14, "PA3"), "PI4TUE": ("PA", "EU", 14, "PI4"), "PA0SIM": ("PA", "EU", 14, "PA0"),
    "DL1ABC": ("DL", "EU", 14, "DL1"), "DK5XY": ("DL", "EU", 14, "DK5"), "G4XYZ": ("G", "EU", 14, "G4"),
    "OZ1AA": ("OZ", "EU", 14, "OZ1"), "SM5AA": ("SM", "EU", 14, "SM5"), "SP5AA": ("SP", "EU", 15, "SP5"),
    "K1ABC": ("K", "NA", 5, "K1"), "W6XYZ": ("K", "NA", 3, "W6"), "VE3ABC": ("VE", "NA", 4, "VE3"),
    "JA1XYZ": ("JA", "AS", 25, "JA1"),
    "I0AAA": ("I", "EU", 15, "I0"), "I2BBB": ("I", "EU", 15, "I2"),
}


@dataclass(frozen=True)
class Case:
    contest: str
    sent: str  # wat wij geven; "#" = volgnummer
    log: tuple  # (roepnaam, band, mode, werkplek, ontvangen, punten)
    points: int
    mults: int
    call: str = "PI4TUE"
    received: str = "NR"  # veld waarin Not1MM het ontvangene zet
    settings: dict = field(default_factory=dict)


CASES = {
    # 1 punt per QSO. PA: provincies tellen voor ons niet, landen per band en mode; JA is een
    # call-gebied. 14 CW: DL, JA1; 14 PH: DL; 7 CW: PA, DL.
    "pacc_nl": Case("pacc", "NB", (
        ("DL1ABC", "14", "CW", "STN1", 1, 1), ("DK5XY", "14", "CW", "STN1", 12, 1),
        ("JA1XYZ", "14", "CW", "STN1", 3, 1), ("DL1ABC", "14", "SSB", "STN1", 4, 1),
        ("PA3ABC", "7", "CW", "STN2", "GD", 1), ("DL1ABC", "7", "CW", "STN2", 5, 1),
    ), 6, 5),
    # Buitenland: provincies per band en mode. 14 CW: GD, NB; 14 PH: GD; 7 CW: GD.
    "pacc_dl": Case("pacc", "#", (
        ("PA3ABC", "14", "CW", "STN1", "GD", 1), ("PI4TUE", "14", "CW", "STN1", "NB", 1),
        ("PA0SIM", "14", "CW", "STN1", "GD", 1), ("PA3ABC", "14", "SSB", "STN1", "GD", 1),
        ("PA3ABC", "7", "CW", "STN2", "GD", 1),
    ), 5, 4, call="DL1SIM"),
    # Zones per band: 14: 14, 5, 25; 7: 14. Landen per band: 14: DL, K, JA; 7: G.
    "cq_ww_cw_multi_two": Case("cq_ww_cw", "14", (
        ("DL1ABC", "14", "CW", "STN1", 14, 1), ("K1ABC", "14", "CW", "STN1", 5, 3),
        ("JA1XYZ", "14", "CW", "STN1", 25, 3), ("G4XYZ", "7", "CW", "STN2", 14, 1),
    ), 8, 8, received="ZN", settings={"TransmitterCategory": "TWO"}),
    "cq_ww_ssb_multi_one": Case("cq_ww_ssb", "14", (
        ("DL1ABC", "14", "SSB", "STN1", 14, 1), ("K1ABC", "14", "SSB", "STN1", 5, 3),
        ("JA1XYZ", "14", "SSB", "STN1", 25, 3), ("G4XYZ", "7", "SSB", "STN2", 14, 1),
    ), 8, 8, received="ZN", settings={"TransmitterCategory": "ONE"}),
    # Prefixen één keer voor de hele contest: DL1, K1, JA1.
    "cq_wpx_cw": Case("cq_wpx_cw", "#", (
        ("DL1ABC", "14", "CW", "STN1", 21, 1), ("K1ABC", "14", "CW", "STN1", 305, 3),
        ("JA1XYZ", "14", "CW", "STN1", 7, 3), ("DL1ABC", "7", "CW", "STN2", 99, 2),
    ), 9, 3),
    "cq_wpx_ssb": Case("cq_wpx_ssb", "#", (
        ("DL1ABC", "14", "SSB", "STN1", 21, 1), ("K1ABC", "14", "SSB", "STN1", 305, 3),
        ("DL1ABC", "7", "SSB", "STN2", 99, 2),
    ), 6, 2),
    # Landen plus staten en provincies: DL, G; MA, ON. K en VE tellen zelf niet.
    "cq_160_cw": Case("cq_160_cw", "14", (
        ("DL1ABC", "1.8", "CW", "STN1", "14", 5), ("G4XYZ", "1.8", "CW", "STN1", "14", 5),
        ("K1ABC", "1.8", "CW", "STN1", "MA", 10), ("VE3ABC", "1.8", "CW", "STN1", "ON", 10),
        ("DK5XY", "1.8", "CW", "STN1", "14", 5),
    ), 35, 4),
    # Autocode per band en mode: 7 CW: RM, MI; 7 PH: RM; 3.5 CW: RM.
    "ari_40_80": Case("ari_40_80", "BO", (
        ("I0AAA", "7", "CW", "STN1", "RM", 1), ("I2BBB", "7", "CW", "STN1", "MI", 1),
        ("I0AAA", "7", "SSB", "STN1", "RM", 1), ("I0AAA", "3.5", "CW", "STN2", "RM", 1),
    ), 4, 4, call="IK4SIM"),
    # Geen multipliers; het vermogen (HIGH) telt 1x.
    "stew_perry_topband": Case("stew_perry_topband", "JO21", (
        ("DL1ABC", "1.8", "CW", "STN1", "JN58", 2), ("K1ABC", "1.8", "CW", "STN1", "FN42", 12),
    ), 14, 0),
    # Buiten de VS en Canada: staten en provincies per band. 14: CT, ON; 7: CT.
    "arrl_dx_cw": Case("arrl_dx_cw", "400", (
        ("K1ABC", "14", "CW", "STN1", "CT", 3), ("VE3ABC", "14", "CW", "STN1", "ON", 3),
        ("K1ABC", "7", "CW", "STN2", "CT", 3),
    ), 9, 3),
    # Zones en verenigingen per band: 14: 28, 8, DARC; 7: 28.
    "iaru_hf": Case("iaru_hf", "27", (
        ("DL1ABC", "14", "CW", "STN1", 28, 1), ("K1ABC", "14", "SSB", "STN1", 8, 3),
        ("DK5XY", "14", "CW", "STN1", "DARC", 1), ("SP5AA", "7", "CW", "STN2", 28, 1),
    ), 6, 4, received="ZN"),
    # Scandinavische call-gebieden per band: 14: OZ1, SM5; 7: OZ1.
    "sac_cw": Case("sac_cw", "#", (
        ("OZ1AA", "14", "CW", "STN1", 4, 1), ("SM5AA", "14", "CW", "STN1", 18, 1),
        ("OZ1AA", "7", "CW", "STN2", 5, 1),
    ), 3, 3),
    # Buiten DL: eerste letter van de DOK per band en mode. 14 CW: B, H; 14 PH: B; 7 CW: B. NM telt niet.
    "wag": Case("wag", "#", (
        ("DL1ABC", "14", "CW", "STN1", "B25", 3), ("DK5XY", "14", "CW", "STN1", "H12", 3),
        ("DL1ABC", "14", "SSB", "STN1", "B25", 3), ("DL1ABC", "7", "CW", "STN2", "B25", 3),
        ("DK5XY", "7", "CW", "STN2", "NM", 3),
    ), 15, 4),
    # Landen per band: 14: DL, G; 7: DL.
    "iaru_fieldday_r1_cw": Case("iaru_fieldday_r1_cw", "#", (
        ("DL1ABC", "14", "CW", "STN1", 3, 2), ("G4XYZ", "14", "CW", "STN1", 44, 2),
        ("DL1ABC", "7", "CW", "STN2", 9, 2),
    ), 6, 3),
    # Poolse provincies per band: 14: R; 7: R.
    "spdx": Case("spdx", "#", (
        ("SP5AA", "14", "CW", "STN1", "R", 3), ("SP5AA", "14", "SSB", "STN1", "R", 3),
        ("SP5AA", "7", "CW", "STN2", "R", 3),
    ), 9, 2),
}


@pytest.fixture(params=CASES.values(), ids=CASES)
def written(request, tmp_path, monkeypatch):
    """(naam, case, app, Cabrillo) voor één contest."""
    case = request.param
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("USERPROFILE", str(tmp_path))
    module = load_contest(case.contest, lambda name: importlib.import_module(f"renfield.plugins.{name}"))
    monkeypatch.setattr(module, "datetime", _FixedModule)
    app = FakeApp(SafeDataBase("t.db", str(tmp_path)))
    app.contest, app.active_contest = module, case.contest
    app.station |= {"Call": case.call, "ARRLSection": "", "Country": "Netherlands", "Email": "pi4tue@example.nl"}
    app.contest_settings |= {"OperatorCategory": "MULTI-OP", "TransmitterCategory": "UNLIMITED",
                             "SentExchange": case.sent, **case.settings}
    app.database.current_contest, app.database.dupe_type = module.cabrillo_name, module.dupe_type
    for i, (call, band, mode, place, received, points) in enumerate(case.log):
        country, continent, zone, prefix = WHERE[call]
        rst = "59" if mode == "SSB" else "599"
        assert app.database.log_contact({
            "TS": f"2026-11-28 12:{i:02}:00", "Call": call, "Freq": FREQ[band], "Band": band,
            "Mode": mode, "ContestName": module.cabrillo_name, "StationPrefix": case.call,
            "SNT": rst, "RCV": rst, "SentNr": i + 1 if case.sent == "#" else case.sent, "ZN": zone,
            "CountryPrefix": country, "Continent": continent, "WPXPrefix": prefix, "Points": points,
            "NetBiosName": place, "Operator": "PE5JW" if place == "STN1" else "PA0SIM",
            "IsRunQSO": int(place == "STN1"), "ID": uuid.UUID(int=i + 1).hex, case.received: received,
        })
    module.cabrillo(app, "ascii")
    [path] = tmp_path.glob("*.log")
    text = re.sub(r"(CREATED-BY: \S+ v)\S+", r"\1<versie>", path.read_text(encoding="ascii"))
    return request.node.callspec.id, case, app, text


def compare(path: Path, text: str) -> None:
    if os.environ.get("UPDATE_GOLDEN"):
        path.write_text(text, encoding="utf-8", newline="")
    assert text == path.read_text(encoding="utf-8"), f"wijkt af van {path}"


def test_golden_cabrillo(written):
    name, _, _, text = written
    compare(GOLDEN / f"plus_{name}.log", text)


def test_score_is_the_one_from_the_rules(written):
    _, case, app, text = written
    score = case.points * case.mults if case.mults else case.points
    assert app.contest.calc_score(app) == score
    if case.mults:
        assert app.contest.show_mults(app) == case.mults
    assert f"CLAIMED-SCORE: {score}\n" in text


def test_every_line_fits_the_standard(written):
    """Kop en slot, bekende modes, geen te lange regel, en elk QSO precies één keer."""
    _, case, _, text = written
    lines = text.splitlines()
    assert lines[0] == "START-OF-LOG: 3.0" and lines[-1] == "END-OF-LOG:"
    qsos = [line for line in lines if line.startswith("QSO:")]
    assert len(qsos) == len(case.log)
    for line, (call, _, mode, _, received, _) in zip(qsos, case.log, strict=True):
        assert re.match(rf"QSO: +\d+ {'PH' if mode == 'SSB' else 'CW'} 2026-11-28 12\d\d {case.call} ", line)
        assert f" {call} " in line and len(line) <= 81
        # Ook het ontvangene staat erin, achter het rapport.
        assert re.search(rf" {call} +(5\d\d? +)?0*{received}( |$)", line), line
