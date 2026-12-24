"""Contests die alleen Not1MM heeft: laden, tellen over alle werkplekken, dupes en Cabrillo."""

import importlib.util
import json
from pathlib import Path

import pytest
from conftest import make_qso
from contest_data import FakeApp, contest_log

from renfield_plus import not1mm_contests
from renfield_plus.db import SafeDataBase
from renfield_plus.dispatch import PacketHandler
from renfield_plus.scoring import RULES, load_contest

RENFIELD_PLUGINS = {
    p.stem for p in (Path(importlib.util.find_spec("renfield").origin).parent / "plugins").glob("*.py")
}
# De plug-ins van Not1MM 26.12.22 (contest/not1mm): wat Not1MM in NEWDB kan sturen.
NOT1MM_ONLY = {
    "aadx_cw", "aadx_ssb", "agcw_qrp", "ari_dx", "cq_ww_vhf", "cqws", "darc_schwaben", "dxpedition",
    "ea_majestad_cw", "ea_majestad_ssb", "es_field_day", "es_ll_kv", "es_manual_key", "euhfc", "fd_srr", "hadx",
    "john_moyle_field_day", "na_sprint_cw", "na_sprint_rtty", "nac_vhf", "oceania_dx_cw", "oceania_dx_ssb",
    "randomgram", "rda_contest", "rdxc", "rsgb_80m_cc", "rsgb_commonwealth_beru", "ssa_mt_cw", "ssa_mt_ssb",
    "ta_vhf_uhf_contest", "trans_tasman", "ttc_spcwc", "vhf_tour", "wag", "wia_remembrance",
}


def renfield_plugin(name):
    return importlib.import_module(f"renfield.plugins.{name}")


def app_for(tmp_path, name, rows=(), **station):
    module = load_contest(name, renfield_plugin)
    db = SafeDataBase("t.db", str(tmp_path))
    db.current_contest = module.cabrillo_name
    db.dupe_type = module.dupe_type
    db.dupe_scope = getattr(module, "dupe_scope", "")
    app = FakeApp(db)
    app.station.update(station)
    with db.batch():
        for row in rows:
            assert db.log_contact({**row, "ContestName": module.cabrillo_name})
    return app, module


def q(call, ts, band="14", mode="CW", points=1, station="s1", **extra):
    return make_qso(call=call, ts=ts, Band=band, Mode=mode, Points=points, NetBiosName=station, **extra)


def test_every_not1mm_contest_loads():
    missing = sorted(n for n in NOT1MM_ONLY if n not in RENFIELD_PLUGINS and n not in RULES
                     and n not in not1mm_contests.CONTESTS)
    assert not missing


def test_dutch_contest_list_is_complete_for_not1mm():
    """Elke naam die Renfield nu niet kent, kan Renfield-plus laden."""
    for name in NOT1MM_ONLY - RENFIELD_PLUGINS:
        assert load_contest(name, renfield_plugin) is not None


@pytest.mark.parametrize("name", sorted(not1mm_contests.CONTESTS))
def test_each_contest_scores_and_writes_cabrillo(tmp_path, name):
    rows = contest_log("x", 60)
    app, module = app_for(tmp_path, name, rows)
    score, mults, pts = module.calc_score(app), module.show_mults(app), module.get_points(app)
    assert score >= 0 and mults >= 0 and pts >= 0
    assert module.show_qso(app) == 60
    definition = not1mm_contests.CONTESTS[name]
    if definition.qso_line is None:
        module.cabrillo(app, "utf-8")
        assert "geen Cabrillo" in app.log[-1]
        return
    lines = module.cabrillo_lines(app)
    assert lines[0] == "START-OF-LOG: 3.0" and lines[-1] == "END-OF-LOG:"
    assert f"CLAIMED-SCORE: {score}" in lines
    qso_lines = [line for line in lines if line.startswith("QSO: ")]
    assert len(qso_lines) == 60
    assert all(" 2026-11-28 " in line for line in qso_lines)
    if definition.dupe == 5:
        assert module.plus_check_dupe(app, {"Call": rows[0]["Call"], "Band": rows[0]["Band"],
                                            "Mode": rows[0]["Mode"], "TS": rows[0]["TS"],
                                            "SentNr": rows[0]["SentNr"]}) is True
        assert module.plus_check_dupe(app, {"Call": "ZZ9ZZZ", "Band": "14", "Mode": "CW"}) is False


def test_cabrillo_writes_file(tmp_path, monkeypatch):
    monkeypatch.setattr(Path, "home", lambda: tmp_path)
    app, module = app_for(tmp_path, "cqws", [q("PY2AA", "2026-11-28 10:00:00", NR="SP", points=1)])
    module.cabrillo(app, "utf-8")
    written = list(tmp_path.glob("PE5JW_CQWS_*.log"))
    assert len(written) == 1
    assert "QSO: 14030 CW 2026-11-28 1000" in written[0].read_text()


def test_cqws_score_is_points_times_one_plus_mults(tmp_path):
    rows = [q("PY2AA", "2026-11-28 10:00:00", NR="SP", points=1),
            q("PY2BB", "2026-11-28 10:01:00", NR="RJ", points=1, station="s2"),
            q("DL1AA", "2026-11-28 10:02:00", NR="DX", points=3, CountryPrefix="DL")]
    app, module = app_for(tmp_path, "cqws", rows)
    # UF per band: SP, RJ, DX = 3; landen: PA (conftest) en DL = 2
    assert module.show_mults(app) == 5
    assert module.calc_score(app) == 5 * (1 + 5)


def test_period_dupe_across_stations(tmp_path):
    """TTC: dezelfde call op dezelfde band in hetzelfde kwartier telt één keer, ook van twee werkplekken."""
    rows = [q("SP3A", "2026-11-28 19:31:00", band="3.5"),
            q("SP3A", "2026-11-28 19:40:00", band="3.5", station="s2"),  # dupe tussen werkplekken
            q("SP3A", "2026-11-28 19:46:00", band="3.5"),  # nieuw kwartier
            q("SP3A", "2026-11-28 19:47:00", band="7")]
    app, module = app_for(tmp_path, "ttc_spcwc", rows)
    assert module.get_points(app) == 3
    assert module.show_mults(app) == 1
    assert module.calc_score(app) == 3
    assert module.plus_check_dupe(app, {"Call": "sp3a", "Band": "3.5", "Mode": "CW", "TS": "2026-11-28 19:59:00"})
    assert not module.plus_check_dupe(app, {"Call": "SP3A", "Band": "3.5", "Mode": "CW", "TS": "2026-11-28 20:00:00"})


def test_wia_three_hour_rule(tmp_path):
    rows = [q("VK2AA", "2026-11-28 08:00:00", points=2), q("VK2AA", "2026-11-28 09:00:00", points=2, station="s2"),
            q("VK2AA", "2026-11-28 11:30:00", points=2), q("VK2AA", "2026-11-28 09:30:00", mode="USB", points=1)]
    app, module = app_for(tmp_path, "wia_remembrance", rows)
    assert module.calc_score(app) == 2 + 2 + 1
    assert module.plus_check_dupe(app, {"Call": "VK2AA", "Band": "14", "Mode": "CW", "TS": "2026-11-28 13:00:00"})
    assert not module.plus_check_dupe(app, {"Call": "VK2AA", "Band": "14", "Mode": "CW", "TS": "2026-11-28 14:31:00"})


def test_beru_bonus_counted_once_over_all_stations(tmp_path):
    # Elke werkplek gaf zijn eigen eerste drie QSO's de bonus (10 + 20); samen mogen het er drie zijn.
    rows = [q(f"VK2A{i}", f"2026-11-28 10:0{i}:00", points=30, station=f"s{i % 2}", IsMultiplier2=1) for i in range(5)]
    rows.append(q("VE3AA", "2026-11-28 10:09:00", points=10, station="s1"))
    app, module = app_for(tmp_path, "rsgb_commonwealth_beru", rows)
    assert module.calc_score(app) == 6 * 10 + 3 * 20


def test_trans_tasman_blocks(tmp_path):
    rows = [q("VK2AA", "2026-11-28 08:10:00", band="7", WPXPrefix="VK2"),
            q("ZL1AA", "2026-11-28 08:20:00", band="7", WPXPrefix="ZL1"),
            q("VK2BB", "2026-11-28 10:05:00", band="3.5", WPXPrefix="VK2"),
            q("DL1AA", "2026-11-28 10:06:00", band="3.5", WPXPrefix="DL1")]
    app, module = app_for(tmp_path, "trans_tasman", rows)
    assert module.calc_score(app) == 2 * 2 + 1 * 1


def test_agcw_member_multiplier(tmp_path):
    rows = [q("DL1AA", "2026-11-28 10:00:00", NR="001/QRP/1234"), q("DL2AA", "2026-11-28 10:01:00", NR="002/QRO/NM"),
            q("DL3AA", "2026-11-28 10:02:00", NR="003/MP/1234", station="s2"),
            q("DL3AA", "2026-11-28 10:03:00", band="7", NR="004/MP/1234")]
    app, module = app_for(tmp_path, "agcw_qrp", rows)
    assert module.show_mults(app) == 2  # 1234 op 20 m en op 40 m
    assert "001 QRP 1234" in module.cabrillo_lines(app)[-5]


def test_es_manual_key_own_points(tmp_path):
    rows = [q("ES1AA", "2026-11-28 10:00:00", CountryPrefix="ES", WPXPrefix="ES1", points=2),
            q("ES5BB", "2026-11-28 10:01:00", CountryPrefix="ES", WPXPrefix="ES5", points=2)]
    app, module = app_for(tmp_path, "es_manual_key", rows, Call="ES1XX", LicenseClass="25")
    assert module.show_mults(app) == 1  # ES1 is het eigen prefix
    assert module.calc_score(app) == (4 + 75) * 1


def test_cq_vhf_name_follows_mode_category(tmp_path):
    app, module = app_for(tmp_path, "cq_ww_vhf")
    assert "CONTEST: CQ-VHF-SSBCW" in module.cabrillo_lines(app)
    app.contest_settings["ModeCategory"] = "DIGITAL"
    assert "CONTEST: CQ-VHF-DIGI" in module.cabrillo_lines(app)


def test_newdb_packet_activates_not1mm_only_contest(tmp_path):
    db = SafeDataBase("t.db", str(tmp_path))
    app = FakeApp(db)
    app.contest, app.active_contest, app.operators_seen = None, "", {}
    handler = PacketHandler(app, load_plugin=lambda name: load_contest(name, renfield_plugin))
    out = handler.handle(json.dumps({"cmd": "NEWDB", "ContestName": "ttc_spcwc", "Station": app.station,
                                     "NetBiosName": "s1", "ID": "1"}).encode())
    assert app.contest.cabrillo_name == "TTC-SPCWC"
    assert db.dupe_type == 5 and "strftime" in db.dupe_scope
    assert any("Active contest set to ttc_spcwc" in m for m in out.messages)
    out = handler.handle(json.dumps({"cmd": "ISDUPE", "Call": "SP3A", "Band": "3.5", "Mode": "CW",
                                     "NetBiosName": "s1"}).encode())
    assert out.responses[-1]["isdupe"] is False
