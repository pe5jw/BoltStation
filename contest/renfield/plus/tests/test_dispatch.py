import json
from types import SimpleNamespace

import pytest
from conftest import make_qso

from renfield_plus.dispatch import PacketHandler


def packet(**fields):
    return json.dumps(fields).encode()


@pytest.fixture
def app(db):
    contest = SimpleNamespace(cabrillo_name="TEST", dupe_type=2)
    return SimpleNamespace(
        database=db, contest=contest, active_contest="TEST", station={},
        contest_settings={}, operators_seen={},
    )


@pytest.fixture
def handler(app):
    def loader(name):
        if name == "bekend":
            return SimpleNamespace(cabrillo_name="BEKEND", dupe_type=1)
        raise ImportError(f"no plugin {name}")
    return PacketHandler(app, load_plugin=loader)


def test_post_is_stored_and_acked(handler, app):
    qso = make_qso()
    out = handler.handle(packet(cmd="POST", expire="x", **qso))
    assert out.responses == [
        {"cmd": "RESPONSE", "recipient": "shack1", "subject": "POST", "unique_id": qso["ID"]}
    ]
    assert app.database.fetch_qso_count()["qsos"] == 1
    assert {"contacts", "operators", "scoring"} <= out.refresh
    assert app.operators_seen["PE5JW"][0] == "shack1"


def test_post_without_successful_write_gets_no_ack(handler, app, tmp_path):
    app.database.database = str(tmp_path)  # write zal mislukken
    out = handler.handle(packet(cmd="POST", **make_qso()))
    assert out.responses == []
    assert any("NIET opgeslagen" in m for m in out.messages)


def test_post_twice_is_acked_twice_but_stored_once(handler, app):
    qso = make_qso()
    handler.handle(packet(cmd="POST", **qso))
    out = handler.handle(packet(cmd="POST", **qso))
    assert len(out.responses) == 1
    assert app.database.fetch_qso_count()["qsos"] == 1


def test_contactchanged_updates_and_acks(handler, app):
    qso = make_qso()
    handler.handle(packet(cmd="POST", **qso))
    changed = {**qso, "Comment": "it's me", "station": "shack1"}
    out = handler.handle(packet(cmd="CONTACTCHANGED", **changed))
    assert out.responses[0]["subject"] == "CONTACTCHANGED"
    assert app.database.fetch_contact_by_uuid(qso["ID"])["Comment"] == "it's me"


def test_delete_with_injection_deletes_nothing_extra(handler, app):
    for i in range(3):
        handler.handle(packet(cmd="POST", **make_qso(call=f"PA{i}X")))
    out = handler.handle(packet(cmd="DELETE", station="shack1", unique_id="x' OR '1'='1"))
    assert app.database.fetch_qso_count()["qsos"] == 3
    assert out.responses[0]["subject"] == "DELETE"


def test_delete_removes_contact(handler, app):
    qso = make_qso()
    handler.handle(packet(cmd="POST", **qso))
    out = handler.handle(packet(cmd="DELETE", station="shack1", unique_id=qso["ID"]))
    assert app.database.fetch_qso_count()["qsos"] == 0
    assert out.responses[0]["unique_id"] == qso["ID"]


@pytest.mark.parametrize(
    "raw",
    [b"", b"\xff\xfe", b"niet json", b"[1, 2]", b"null", b'"tekst"', b"{" * 5000],
)
def test_garbage_never_raises(handler, raw):
    out = handler.handle(raw)
    assert out.responses == []


def test_unknown_command_is_ignored(handler):
    out = handler.handle(packet(cmd="PING", host="server"))
    assert out.responses == [] and out.messages == []


def test_bad_band_does_not_crash(handler, app):
    out = handler.handle(packet(cmd="POST", **make_qso(Band="geen getal")))
    assert out.responses  # QSO is wel opgeslagen en bevestigd
    assert app.operators_seen["PE5JW"][1] == "Unknown"


def test_isdupe_without_contest(handler, app):
    app.contest = None
    out = handler.handle(packet(cmd="ISDUPE", Call="PA1A", Band="14", Mode="CW", NetBiosName="shack1"))
    assert out.responses == [
        {"cmd": "RESPONSE", "recipient": "shack1", "subject": "ISDUPE", "isdupe": False}
    ]


def test_isdupe_on_band(handler, app):
    handler.handle(packet(cmd="POST", **make_qso("PA1A", Band="14")))
    yes = handler.handle(packet(cmd="ISDUPE", Call="PA1A", Band="14", Mode="CW", NetBiosName="s"))
    other_band = handler.handle(packet(cmd="ISDUPE", Call="PA1A", Band="7", Mode="CW", NetBiosName="s"))
    assert yes.responses[0]["isdupe"] is True
    assert other_band.responses[0]["isdupe"] is False


@pytest.mark.parametrize(
    ("logged", "radio", "dupe"),
    [("SSB", "LSB", True), ("SSB", "USB", True), ("CW", "CW-U", True), ("CW", "USB", False)],
)
def test_isdupe_uses_the_logged_mode(handler, app, logged, radio, dupe):
    """Not1MM logt SSB, maar vraagt met de stand van de radio."""
    app.contest = SimpleNamespace(cabrillo_name="CQ-WW-CW", dupe_type=3)
    handler.handle(packet(cmd="POST", **make_qso("PA1A", Band="14", Mode=logged)))
    out = handler.handle(packet(cmd="ISDUPE", Call="PA1A", Band="14", Mode=radio, NetBiosName="s"))
    assert out.responses[0]["isdupe"] is dupe


def test_isdupe_type_5_uses_specific_check(handler, app):
    app.contest = SimpleNamespace(
        cabrillo_name="TEST", dupe_type=5,
        specific_contest_check_dupe=lambda self, call: {"isdupe": call == "PA1A"},
    )
    out = handler.handle(packet(cmd="ISDUPE", Call="PA1A", NetBiosName="s"))
    assert out.responses[0]["isdupe"] is True


def test_get_sn(handler):
    out = handler.handle(packet(cmd="GET_SN", Operator="PE5JW", NetBiosName="shack1"))
    assert out.responses == [
        {"cmd": "RESPONSE", "recipient": "shack1", "subject": "GET_SN", "sn": 1}
    ]
    out = handler.handle(packet(cmd="GET_SN", NetBiosName="shack1"))  # zonder Operator
    assert out.responses[0]["sn"] is None


def test_get_sn_repeated_request_gets_the_same_number(handler):
    def ask(request):
        [answer] = handler.handle(
            packet(cmd="GET_SN", Operator="PE5JW", NetBiosName="shack1", ID=request)).responses
        assert answer["unique_id"] == request
        return answer["sn"]

    assert [ask("a"), ask("a"), ask("b"), ask("a"), ask("c")] == [1, 1, 2, 1, 3]


def test_newdb_known_plugin(handler, app):
    out = handler.handle(packet(cmd="NEWDB", ContestName="bekend", ID="n1", NetBiosName="shack1",
                                Station={"Call": "PE5JW"}))
    assert app.active_contest == "bekend"
    assert app.database.current_contest == "BEKEND"
    assert app.station == {"Call": "PE5JW"}
    assert out.responses[0]["subject"] == "NEWDB" and out.responses[0]["unique_id"] == "n1"
    assert {"contest", "contacts", "scoring"} <= out.refresh


def test_newdb_unknown_plugin_does_not_crash_or_ack(handler):
    out = handler.handle(packet(cmd="NEWDB", ContestName="bestaatniet", ID="n1"))
    assert out.responses == []
    assert any("No plugin found" in m for m in out.messages)


@pytest.mark.parametrize("name", ["../etc/passwd", "a.b", "x" * 100, "", None, 5, "naam met spatie"])
def test_contest_name_from_network_is_validated(handler, name):
    called = []
    handler.load_plugin = lambda n: called.append(n)
    handler.handle(packet(cmd="NEWDB", ContestName=name))
    handler.handle(packet(cmd="CURRENT_CONTEST", ContestName=name))
    assert called == []


def test_current_contest_unknown_plugin_does_not_crash(handler):
    out = handler.handle(packet(cmd="CURRENT_CONTEST", ContestName="bestaatniet"))
    assert out.responses == []


def test_station_state(handler, app):
    out = handler.handle(packet(cmd="STATION_STATE", Operator="PA1A", NetBiosName="s2", Band="20m", Mode="CW"))
    assert app.operators_seen["PA1A"] == ["s2", "20m", "CW"]
    assert out.refresh == {"operators"}
