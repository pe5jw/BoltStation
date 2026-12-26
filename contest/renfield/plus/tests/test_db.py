import sqlite3

import pytest
from conftest import make_qso
from renfield.lib.database import DataBase

from renfield_plus.db import SafeDataBase


def count(db):
    return db.fetch_qso_count()["qsos"]


def test_log_and_upsert(db):
    qso = make_qso()
    assert db.log_contact(qso) is True
    assert count(db) == 1
    qso["Points"] = 5
    assert db.log_contact(qso) is True  # zelfde ID: update, geen dubbel
    assert count(db) == 1
    assert db.fetch_points()["Points"] == 5


def test_same_ts_and_call_different_id_both_stored(db):
    assert db.log_contact(make_qso(call="PA1X", ts="2026-12-17 12:00:00"))
    assert db.log_contact(make_qso(call="PA1X", ts="2026-12-17 12:00:00"))
    assert count(db) == 2


def test_unknown_fields_are_ignored(db):
    qso = make_qso(onbekend="x", station="shack1", cmd="POST")
    assert db.log_contact(qso) is True
    assert count(db) == 1


def test_missing_id_gets_generated(db):
    qso = make_qso()
    qso.pop("ID")
    assert db.log_contact(qso) is True
    assert count(db) == 1


def test_apostrophe_in_comment(db):
    qso = make_qso()
    assert db.log_contact(qso)
    qso["Comment"] = "it's \"quoted\""
    assert db.change_contact(qso) is True
    assert db.fetch_contact_by_uuid(qso["ID"])["Comment"] == "it's \"quoted\""


def test_change_unknown_contact_adds_it(db):
    assert db.change_contact(make_qso()) is True
    assert count(db) == 1


def test_change_without_id_fails(db):
    qso = make_qso()
    qso.pop("ID")
    assert db.change_contact(qso) is False


def test_delete_injection_does_nothing(db):
    for i in range(3):
        assert db.log_contact(make_qso(call=f"PA{i}X"))
    assert db.delete_contact("x' OR '1'='1") is True
    assert count(db) == 3


def test_injection_in_reads_is_harmless(db):
    assert db.log_contact(make_qso())
    evil = "x' OR '1'='1"
    assert db.check_dupe(evil)["isdupe"] == 0
    assert db.check_dupe_on_band(evil, evil)["isdupe"] == 0
    assert db.fetch_call_exists(evil)["call_count"] == 0
    assert db.fetch_contact_by_uuid(evil) is None
    assert db.get_next_sn("A'; DROP TABLE SN;--") == 1
    assert db.get_next_sn("PE5JW") == 2
    assert count(db) == 1


def test_delete_removes_and_is_idempotent(db):
    qso = make_qso()
    db.log_contact(qso)
    assert db.delete_contact(qso["ID"]) is True
    assert db.delete_contact(qso["ID"]) is True
    assert count(db) == 0
    assert db.delete_contact("") is False


def test_failed_write_returns_false(db, tmp_path):
    db.database = str(tmp_path)  # een map is geen database
    assert db.log_contact(make_qso()) is False
    assert db.change_contact(make_qso()) is False
    assert db.delete_contact("abc") is False


def test_serial_numbers_count_up_per_call(db):
    assert db.get_next_sn("PE5JW") == 1
    assert db.get_next_sn("PA1AAA") == 2
    assert db.get_next_sn("PE5JW") == 3
    assert db.get_next_sn("") is None
    assert db.get_next_sn(None) is None


def test_repeated_serial_request_survives_rollback_and_reset(db):
    with pytest.raises(RuntimeError), db.batch():
        assert db.get_next_sn("PE5JW", "a") == 1
        raise RuntimeError
    assert db.get_next_sn("PA1AAA", "b") == 1  # nummer 1 was niet echt gegeven
    assert db.get_next_sn("PE5JW", "a") == 2
    assert db.get_next_sn("PE5JW", "a") == 2
    db.reset_database()
    assert db.get_next_sn("PE5JW", "a") == 1


def test_reset_database(db):
    db.log_contact(make_qso())
    db.reset_database()
    assert count(db) == 0
    assert db.log_contact(make_qso()) is True


def test_indexes_and_wal(db):
    conn = sqlite3.connect(db.database)
    assert conn.execute("pragma journal_mode").fetchone()[0] == "wal"
    names = {r[0] for r in conn.execute("select name from sqlite_master where type='index'")}
    assert {"idx_dxlog_contest_call", "idx_dxlog_contest_ts"} <= names
    conn.close()


def test_migration_from_legacy_database(tmp_path, capsys):
    legacy = DataBase("legacy.db", str(tmp_path))
    legacy.current_contest = "TEST"
    first = make_qso(call="PA1A", ts="2026-12-17 10:00:00")
    second = make_qso(call="PA1B", ts="2026-12-17 10:01:00")
    legacy.log_contact(first)
    legacy.log_contact(second)
    conn = sqlite3.connect(legacy.database)
    # twee oude rijen zonder echt ID (standaardwaarde met nullen)
    conn.execute("insert into dxlog (TS, Call, ContestName, Run1Run2) values ('2026-12-17 10:02:00','PA1C','TEST',0)")
    conn.execute("insert into dxlog (TS, Call, ContestName, Run1Run2) values ('2026-12-17 10:03:00','PA1D','TEST',0)")
    conn.commit()
    conn.close()

    migrated = SafeDataBase("legacy.db", str(tmp_path))
    migrated.current_contest = "TEST"
    assert migrated.fetch_qso_count()["qsos"] == 4
    assert migrated.fetch_contact_by_uuid(first["ID"])["Call"] == "PA1A"
    assert (tmp_path / "legacy.db.pre-plus.bak").exists()
    # nieuw schema: twee QSO's met dezelfde (TS, Call) kunnen nu naast elkaar
    assert migrated.log_contact(make_qso(call="PA1A", ts="2026-12-17 10:00:00"))
    assert migrated.fetch_qso_count()["qsos"] == 5
    # tweede start doet niets meer
    again = SafeDataBase("legacy.db", str(tmp_path))
    again.current_contest = "TEST"
    assert again.fetch_qso_count()["qsos"] == 5


def _fill(database, rows):
    for row in rows:
        assert database.log_contact(row) is not False


def test_reads_match_original_renfield(tmp_path):
    """Dezelfde data, dezelfde antwoorden als het originele DataBase."""
    rows = [
        make_qso("PA1A", "2026-12-17 10:00:00", Mode="CW", Band="14", NR=5, ZN=14, Sect="NH",
                 WPXPrefix="PA1", CountryPrefix="PA", Exchange1="A", Points=2, IsMultiplier1=1, SentNr=1),
        make_qso("DL1B", "2026-12-17 10:05:00", Mode="SSB", Band="7", NR=7, ZN=14, Sect="DX",
                 WPXPrefix="DL1", CountryPrefix="DL", Exchange1="B", Points=3, IsMultiplier1=1, SentNr=2),
        make_qso("PA1A", "2026-12-17 10:10:00", Mode="FT8", Band="7", NR=5, ZN=15, Sect="NH",
                 WPXPrefix="PA1", CountryPrefix="PA", Exchange1="A", Points=0, SentNr=3),
        make_qso("K1C", "2026-12-17 11:00:00", Mode="CW", Band="14", NR=9, ZN=5, Sect="CT",
                 WPXPrefix="K1", CountryPrefix="K", Exchange1="", Points=3, IsMultiplier2=1, SentNr=4),
        make_qso("XX1Z", "2026-12-17 11:30:00", Mode="CW", Band="14", ContestName="ANDERS", Points=9),
    ]
    old_dir, new_dir = tmp_path / "old", tmp_path / "new"
    old_dir.mkdir()
    new_dir.mkdir()
    old = DataBase("o.db", str(old_dir))
    new = SafeDataBase("n.db", str(new_dir))
    old.current_contest = new.current_contest = "TEST"
    _fill(old, rows)
    _fill(new, rows)

    no_args = [
        "fetch_zn_band_count", "fetch_zn_band_mode_count", "fetch_country_band_count",
        "fetch_country_count", "fetch_exchange1_unique_count", "fetch_arrldx_country_band_count",
        "fetch_arrldx_state_prov_count", "fetch_nr_count", "fetch_call_count", "fetch_wpx_count",
        "fetch_section_band_count", "fetch_section_band_count_nodx", "fetch_points",
        "fetch_qso_count", "get_unique_band_and_mode", "get_serial",
    ]
    for name in no_args:
        assert getattr(new, name)() == getattr(old, name)(), name

    with_args = [
        ("fetch_cqzn_exists", (14,)), ("fetch_nr_exists", (5,)), ("fetch_call_exists", ("PA1A",)),
        ("fetch_nr_exists_before_me", (5, "2026-12-17 10:30:00")),
        ("fetch_dxcc_exists", ("PA",)), ("fetch_dxcc_exists_before_me", ("PA", "2026-12-17 10:05:00")),
        ("fetch_wpx_exists", ("PA1",)), ("fetch_wpx_exists_before_me", ("PA1", "2026-12-17 10:30:00")),
        ("fetch_sect_band_exists", ("NH", "14")), ("fetch_sect_exists", ("NH",)),
        ("fetch_sect_exists_before_me", ("NH", "2026-12-17 10:30:00")),
        ("check_dupe", ("PA1A",)), ("check_dupe_on_band", ("PA1A", "7")),
        ("check_dupe_on_band_mode", ("PA1A", "7", "FT8")),
        ("fetch_mult_count", (1,)), ("fetch_mult_count", (2,)),
        ("check_dupe_on_period_1_mode", ("PA1A", "14", "CW", "2026-12-17 09:00:00", "2026-12-17 10:30:00")),
        ("check_dupe_on_period_2_mode", ("PA1A", "7", "FT8", "x", "2026-12-17 10:05:00", "2026-12-17 10:30:00")),
        ("check_dupe_on_period_3_mode", ("K1C", "14", "CW", "x", "2026-12-17 10:30:00", "2026-12-17 12:00:00")),
    ]
    for name, args in with_args:
        assert getattr(new, name)(*args) == getattr(old, name)(*args), (name, args)

    def strip(rows):
        return [{k: v for k, v in r.items() if k not in ("Dirty",)} for r in rows]
    assert strip(new.fetch_all_contacts_asc()) == strip(old.fetch_all_contacts_asc())
    assert strip(new.fetch_all_contacts_desc()) == strip(old.fetch_all_contacts_desc())
    assert strip(new.fetch_like_calls("A1")) == strip(old.fetch_like_calls("A1"))
    assert new.get_statistics() == old.get_statistics()
    assert new.get_ops() == old.get_ops()
    assert new.get_calls_and_bands() == old.get_calls_and_bands()
    assert new.get_like_calls_and_bands("A") == old.get_like_calls_and_bands("A")


def test_cache_is_cleared_by_writes(db):
    assert count(db) == 0
    db.log_contact(make_qso())
    assert count(db) == 1
    stats = db.get_statistics()
    db.log_contact(make_qso(call="PA9ZZZ"))
    assert db.get_statistics() != stats
    assert db.exec_sql("select count(*) as n from dxlog")["n"] == 2
    db.delete_contact("nope")
    db.reset_database()
    assert db.exec_sql("select count(*) as n from dxlog")["n"] == 0


def test_cached_results_are_copies(db):
    db.log_contact(make_qso())
    first = db.fetch_qso_count()
    first["qsos"] = 999
    assert db.fetch_qso_count()["qsos"] == 1


def test_batch_commits_once_and_rolls_back_on_error(db):
    with db.batch():
        for i in range(10):
            assert db.log_contact(make_qso(call=f"PA{i}B"))
    assert count(db) == 10
    with pytest.raises(RuntimeError), db.batch():
        db.log_contact(make_qso(call="PX1X"))
        raise RuntimeError("stop")
    assert count(db) == 10
    # na een mislukte batch werkt alles gewoon weer
    assert db.log_contact(make_qso(call="PX2X"))
    assert count(db) == 11
