"""Meeluisteren op een N1MM Logger+-netwerk (UDP-broadcast van N1MM)."""

import socket
import time
from types import SimpleNamespace

from test_app import bare_app

from renfield_plus import n1mm, n1mm_sim, scoring
from renfield_plus.dispatch import PacketHandler

# Een echt N1MM-pakket (uit de testdata van Not1MM, opgenomen van N1MM Logger+).
REAL = (
    b'<?xml version="1.0" encoding="utf-8"?>\r\n<contactinfo>\r\n\t<app>N1MM</app>\r\n\t<contestname>CQWPXCW</contestname>'
    b"\r\n\t<contestnr>1</contestnr>\r\n\t<timestamp>2023-05-22 03:27:31</timestamp>\r\n\t<mycall>K6GTE</mycall>\r\n\t"
    b"<band>14</band>\r\n\t<rxfreq>1402500</rxfreq>\r\n\t<txfreq>1402500</txfreq>\r\n\t<operator>K6GTE</operator>\r\n\t"
    b"<mode>CW</mode>\r\n\t<call>W2AW</call>\r\n\t<countryprefix>K</countryprefix>\r\n\t<wpxprefix>W2</wpxprefix>\r\n\t"
    b"<stationprefix>K6GTE</stationprefix>\r\n\t<continent>NA</continent>\r\n\t<snt>599</snt>\r\n\t<sntnr>2</sntnr>\r\n\t"
    b"<rcv>599</rcv>\r\n\t<rcvnr>43</rcvnr>\r\n\t<gridsquare></gridsquare>\r\n\t<exchange1></exchange1>\r\n\t"
    b"<section></section>\r\n\t<comment></comment>\r\n\t<qth></qth>\r\n\t<name></name>\r\n\t<power></power>\r\n\t"
    b"<misctext></misctext>\r\n\t<zone>5</zone>\r\n\t<prec></prec>\r\n\t<ck>0</ck>\r\n\t<ismultiplier1>1</ismultiplier1>"
    b"\r\n\t<ismultiplier2>0</ismultiplier2>\r\n\t<ismultiplier3>0</ismultiplier3>\r\n\t<points>1</points>\r\n\t"
    b"<radionr>1</radionr>\r\n\t<run1run2>1</run1run2>\r\n\t<RoverLocation></RoverLocation>\r\n\t"
    b"<RadioInterfaced>0</RadioInterfaced>\r\n\t<NetworkedCompNr>0</NetworkedCompNr>\r\n\t<IsOriginal>True</IsOriginal>"
    b"\r\n\t<NetBiosName>DESKTOP-EGCUFGO</NetBiosName>\r\n\t<IsRunQSO>0</IsRunQSO>\r\n\t"
    b"<StationName>DESKTOP-EGCUFGO</StationName>\r\n\t<ID>36ad91ae258d48119534c442e7876156</ID>\r\n\t"
    b"<IsClaimedQso>1</IsClaimedQso>\r\n\t<oldtimestamp>2023-05-22 03:27:31</oldtimestamp>\r\n\t"
    b"<oldcall>W2AW</oldcall>\r\n</contactinfo>"
)


def test_parse_real_packet():
    kind, fields = n1mm.parse(REAL)
    assert kind == "contactinfo"
    assert fields["call"] == "W2AW" and fields["contestname"] == "CQWPXCW"
    assert n1mm.parse(b"not xml") == ("", {})
    assert n1mm.parse(b"<broken") == ("", {})


def test_contest_names_map_to_plugins():
    names = n1mm.plugin_names()
    assert "cq_ww_cw" in names and "pacc" in names
    assert n1mm.match_contest("CQWWCW", names) == "cq_ww_cw"
    assert n1mm.match_contest("CQWPXSSB", names) == "cq_wpx_ssb"
    assert n1mm.match_contest("PACC", names) == "pacc"
    assert n1mm.match_contest("IARU", names) == "iaru_hf"
    assert n1mm.match_contest("NOSUCHCONTEST", names) is None


def test_override_contest(monkeypatch):
    monkeypatch.setenv("RENFIELD_N1MM_CONTEST", "pacc")
    assert n1mm.match_contest("WHATEVER", []) == "pacc"


def test_translate_contact_fields():
    t = n1mm.N1MMTranslator(names=["cq_wpx_cw"], resolve=lambda name: "CQ-WPX-CW")
    kind, fields = n1mm.parse(REAL)
    current, post = t.translate(kind, fields, "")
    assert current == {"cmd": "CURRENT_CONTEST", "ContestName": "cq_wpx_cw"}
    assert post["cmd"] == "POST" and post["ContestName"] == "CQ-WPX-CW"
    assert post["Call"] == "W2AW" and post["Operator"] == "K6GTE" and post["Mode"] == "CW" and post["Band"] == "14"
    assert post["Freq"] == 14025.0 and post["QSXFreq"] == 0
    assert post["NR"] == "43" and post["SentNr"] == "2" and post["ZN"] == "5"
    assert post["NetBiosName"] == "DESKTOP-EGCUFGO" and "IsOriginal" not in post
    assert post["TS"] == "2023-05-22 03:27:31" and post["ID"] == "36ad91ae258d48119534c442e7876156"
    assert "mycall" not in post and "rxfreq" not in post
    assert t.mycall == "K6GTE"
    # tweede contact in dezelfde contest: geen nieuw CURRENT_CONTEST
    assert [p["cmd"] for p in t.translate(kind, fields, "CQ-WPX-CW")] == ["POST"]


def test_translate_replace_delete_radio():
    t = n1mm.N1MMTranslator(names=["cq_wpx_cw"], resolve=lambda name: "CQ-WPX-CW")
    kind, fields = n1mm.parse(REAL.replace(b"contactinfo>", b"contactreplace>"))
    assert t.translate(kind, fields, "")[-1]["cmd"] == "CONTACTCHANGED"
    kind, fields = n1mm.parse(b"<contactdelete><app>N1MM</app><call>W2AW</call><StationName>RUN</StationName>"
                              b"<ID>abc</ID></contactdelete>")
    assert t.translate(kind, fields, "") == [{"cmd": "DELETE", "unique_id": "abc", "ID": "abc", "station": "RUN"}]
    kind, fields = n1mm.parse(n1mm_sim.radioinfo("RUN", "PD1RUN"))
    (state,) = t.translate(kind, fields, "")
    assert state["cmd"] == "STATION_STATE" and state["Operator"] == "PD1RUN" and state["NetBiosName"] == "RUN"
    assert state["Mode"] == "CW" and state["Band"] == "20m"


def test_official_contest_names_find_a_plugin():
    for name, plugin in {
        "WAG": "wag", "HADX": "hadx", "EUHFC": "euhfc", "ALLASIACW": "aadx_cw", "ALLASIASSB": "aadx_ssb",
        "ARIDX": "ari_dx", "KINGEACW": "ea_majestad_cw", "KINGEASSB": "ea_majestad_ssb",
        "OCEANIACW": "oceania_dx_cw", "OCEANIASSB": "oceania_dx_ssb", "RUSSIANDX": "rdxc",
        "UKEIDXCW": "ukeidx", "CWOPSOPEN": "cwo", "XMAS": "darc_xmas", "RAC": "canada_day",
    }.items():
        assert n1mm.match_contest(name) == plugin
    known = set(n1mm.plugin_names())
    assert set(n1mm.ALIASES.values()) | {p for pair in n1mm.BY_MODE.values() for p in pair} <= known
    assert set(scoring.RULES) <= known
    assert n1mm.match_contest("FDREG1", mode="CW") == "iaru_fieldday_r1_cw"
    assert n1mm.match_contest("FDREG1", mode="USB") == "iaru_fieldday_r1_ssb"


def test_radioinfo_band_and_second_radio():
    t = n1mm.N1MMTranslator(names=[])

    def state(**fields):
        return t.translate("radioinfo", {"OpCall": "PE5JW", "StationName": "RUN", "Mode": "CW", **fields}, "")

    assert state(Freq="352345")[0]["Band"] == "80m"
    assert state(Freq="1409999")[0]["Band"] == "20m"
    assert state(Freq="0")[0]["Band"] == "Unknown"
    assert state(Freq="352345", RadioNr="2", ActiveRadioNr="1") == []
    assert len(state(Freq="352345", RadioNr="2", ActiveRadioNr="2")) == 1


def test_decimal_comma_and_operator_after_qso(db):
    """Een Nederlandse Windows stuurt band 3,5; na een QSO blijft de operator bekend."""
    app, listener = n1mm_app(db)
    app.operators_seen = {}
    listener.handle(b"<RadioInfo><app>N1MM</app><StationName>DESKTOP-EGCUFGO</StationName><OpCall>K6GTE</OpCall>"
                    b"<Freq>352500</Freq><Mode>CW</Mode></RadioInfo>")
    listener.handle(REAL.replace(b"<band>14<", b"<band>3,5<").replace(b"1402500", b"352500"))
    app.server_message()
    with db._write() as conn:
        (row,) = conn.execute("select Band from DXLOG").fetchall()
    assert row["Band"] == 3.5
    assert list(app.operators_seen) == ["K6GTE"]
    netbios, band, mode = app.operators_seen["K6GTE"]
    assert netbios == "DESKTOP-EGCUFGO" and band != "Unknown" and mode == "CW"


def n1mm_app(db):
    app = bare_app(db)
    module = SimpleNamespace(cabrillo_name="CQ-WW-CW", dupe_type=2, name="CQ WW CW")
    app.handler = PacketHandler(app, load_plugin=lambda name: module)
    listener = n1mm.N1MMListener(app, feed=app.inbox.put_nowait)
    return app, listener


def rows(db):
    with db._write() as conn:
        cur = conn.execute("select Call, NetBiosName, Operator, ContestName, Freq from DXLOG order by TS")
        return [tuple(r[k] for k in ("Call", "NetBiosName", "Operator", "ContestName", "Freq")) for r in cur]


def test_end_to_end_into_database_dedupes_and_deletes(db):
    app, listener = n1mm_app(db)
    import random
    from datetime import UTC, datetime

    rnd = random.Random(1)
    payload, fields = n1mm_sim.contactinfo(rnd, "RUN", "PE5JW", datetime.now(UTC))
    listener.handle(payload)
    # dezelfde QSO, doorgestuurd door een andere pc in het netwerk
    listener.handle(payload.replace(b"<IsOriginal>True<", b"<IsOriginal>False<")
                    .replace(b"<StationName>RUN<", b"<StationName>TENT<"))
    second, f2 = n1mm_sim.contactinfo(rnd, "MULT", "PA1AA", datetime.now(UTC))
    listener.handle(second)
    app.server_message()
    assert db.current_contest == "CQ-WW-CW"
    got = rows(db)
    assert len(got) == 2
    assert {r[1] for r in got} == {"RUN", "MULT"} and {r[3] for r in got} == {"CQ-WW-CW"}
    assert app.station["Call"] == "PA6D"
    # gecorrigeerde call en een gewist contact
    fixed, _ = n1mm_sim.contactinfo(rnd, "RUN", "PE5JW", datetime.now(UTC), root="contactreplace",
                                    qso_id=fields["ID"], call="PA0FIX")
    listener.handle(fixed)
    listener.handle(n1mm_sim._xml("contactdelete", {"app": n1mm.TEST_APP, "StationName": "MULT", "ID": f2["ID"]}))
    app.server_message()
    assert [r[0] for r in rows(db)] == ["PA0FIX"]


def test_unknown_contest_still_logs(db):
    app, listener = n1mm_app(db)
    listener.translator.names = []
    listener.handle(REAL.replace(b"CQWPXCW", b"SOMETHINGNEW"))
    app.server_message()
    assert db.current_contest == "SOMETHINGNEW"
    assert [r[0] for r in rows(db)] == ["W2AW"]


def test_listener_over_udp(db):
    app, _ = n1mm_app(db)
    listener = n1mm.N1MMListener(app, "127.0.0.1", 0, feed=app.inbox.put_nowait).start()
    try:
        assert listener.error is None and listener.port
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.sendto(REAL, ("127.0.0.1", listener.port))
        sock.close()
        deadline = time.monotonic() + 3
        while listener.received == 0 and time.monotonic() < deadline:
            time.sleep(0.02)
        app.server_message()
        assert [r[0] for r in rows(db)] == ["W2AW"]
    finally:
        listener.stop()


def test_port_in_use_is_told(db):
    app, _ = n1mm_app(db)
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as other:
        other.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)  # een programma dat delen toestaat
        other.bind(("127.0.0.1", 0))
        port = other.getsockname()[1]
        listener = n1mm.N1MMListener(app, "127.0.0.1", port).start()
    assert "al in gebruik" in listener.error and f"--n1mm {port + 1}" in listener.error
    listener.port = n1mm.DEFAULT_PORT
    assert "--n1mm 12070" in listener._cannot_open(OSError(10048, "WSAEADDRINUSE"))


def test_simulator_sends_packets():
    recv = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    recv.bind(("127.0.0.1", 0))
    recv.settimeout(2)
    port = recv.getsockname()[1]
    count = n1mm_sim.run("127.0.0.1", port, speed=500, limit=4, out=lambda *_: None)
    kinds = set()
    try:
        while True:
            kinds.add(n1mm.parse(recv.recv(65535))[0])
    except TimeoutError:
        pass
    recv.close()
    assert count >= 4 and {"contactinfo", "radioinfo"} <= kinds
