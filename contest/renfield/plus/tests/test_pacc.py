"""PACC-multipliers (patch R2): zelfde regels als Not1MM-plus N8."""

import sqlite3
from types import SimpleNamespace

from renfield.plugins import pacc

# Call, CountryPrefix, WPXPrefix, band
QSOS = [
    ("W1AW", "K", "W1", "14"),
    ("K6GTE", "K", "K6", "14"),
    ("W1XYZ", "K", "W1", "14"),  # zelfde call-gebied: geen nieuwe mult
    ("W1AW", "K", "W1", "7"),  # andere band: wel
    ("JA1ABC", "JA", "JA1", "14"),
    ("DL1ABC", "DL", "DL1", "14"),
    ("PA2DEF", "PA", "PA2", "14"),  # PA telt mee
    ("UA9ABC", "UA9", "UA9", "14"),
    ("R0AA", "UA9", "R0", "14"),
    ("KH6ABC", "KH6", "KH6", "14"),  # Hawaii: eigen land, geen call-gebied
    ("VE1ABC", "VE", "VE1", "14"),
    ("VO1ABC", "VE", "VO1", "14"),  # patch R5: VO en VY zijn eigen districten
    ("VY1ABC", "VE", "VY1", "14"),
    ("IT9ABC", "IT9", "IT9", "14"),  # niet op de DXCC-lijst: Italië
    ("I2ABC", "I", "I2", "14"),
]


class _Db:
    current_contest = "PACC"

    def __init__(self):
        self.conn = sqlite3.connect(":memory:")
        self.conn.row_factory = sqlite3.Row
        self.conn.execute(
            "create table dxlog (ContestName, Call, CountryPrefix, WPXPrefix, Band, Mode, NR, Points)"
        )

    def add(self, call, country, wpx, band, nr=""):
        self.conn.execute(
            "insert into dxlog values ('PACC', ?, ?, ?, ?, 'CW', ?, 1)",
            (call, country, wpx, band, nr),
        )

    def exec_sql(self, query):
        row = self.conn.execute(query).fetchone()
        return dict(row) if row else {}

    def fetch_points(self):
        return self.exec_sql("select sum(Points) as Points from dxlog")


def _app(sent, call):
    return SimpleNamespace(
        database=_Db(), contest_settings={"SentExchange": sent}, station={"Call": call}
    )


def test_dutch_entrant_counts_countries_and_call_areas():
    app = _app("GD", "PE5JW")
    for qso in QSOS:
        app.database.add(*qso)
    # K-1 (14), K-6, K-1 (7), JA-1, DL, PA, UA9-9, UA9-0, KH6, VE-1, VE-VO1, VE-VY1, I
    assert pacc.show_mults(app) == 13
    assert pacc.calc_score(app) == 15 * 13


def test_foreign_entrant_counts_provinces():
    app = _app("001", "DL1ABC")
    app.database.add("PA2DEF", "PA", "PA2", "14", "GD")
    app.database.add("PA3ABC", "PA", "PA3", "14", "GD")
    app.database.add("PA4ABC", "PA", "PA4", "7", "GD")
    app.database.add("PA5ABC", "PA", "PA5", "14", "123")
    assert pacc.show_mults(app) == 2


def test_dutch_side_from_exchange_or_call():
    assert pacc.im_dutch(_app("GD", "DL1ABC"))
    assert pacc.im_dutch(_app("599 GD", "DL1ABC"))
    assert pacc.im_dutch(_app("", "PE5JW"))
    assert not pacc.im_dutch(_app("001", "PE5JW"))
    assert not pacc.im_dutch(_app("", "DL1ABC"))
