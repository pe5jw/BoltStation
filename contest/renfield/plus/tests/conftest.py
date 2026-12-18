import uuid

import pytest

from renfield_plus.db import SafeDataBase


def make_qso(call="PA1AAA", ts="2026-12-17 12:00:00", **extra):
    """Een QSO zoals Not1MM het in een POST stuurt (een deel van de velden)."""
    qso = {
        "TS": ts,
        "Call": call,
        "Freq": 14030.0,
        "Mode": "CW",
        "ContestName": "TEST",
        "SNT": "599",
        "RCV": "599",
        "CountryPrefix": "PA",
        "Points": 1,
        "Band": "14",
        "Operator": "PE5JW",
        "NetBiosName": "shack1",
        "Run1Run2": 0,
        "ID": uuid.uuid4().hex,
    }
    qso.update(extra)
    return qso


@pytest.fixture
def db(tmp_path):
    database = SafeDataBase("test.db", str(tmp_path))
    database.current_contest = "TEST"
    return database
