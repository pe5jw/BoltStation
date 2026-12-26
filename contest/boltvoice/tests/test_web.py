"""De webpagina en API met een nep-model (geen PyTorch nodig)."""
import json
import threading
import urllib.request

import numpy as np
import pytest

from boltvoice.store import Store
from boltvoice.web import App, serve


class FakeEngine:
    state = "klaar"

    def __init__(self):
        self.calls = []

    def status(self):
        return {"installed": True, "state": "klaar", "kind": "standard", "device": "cpu", "error": "", "gpu": ""}

    def generate(self, text, ref, exaggeration, cfg_weight, temperature):
        self.calls.append((text, ref))
        sr = 24000
        return (0.3 * np.sin(2 * np.pi * 300 * np.arange(sr // 4) / sr)).astype(np.float32), sr


@pytest.fixture()
def server(tmp_path, monkeypatch):
    bs = tmp_path / "BoltStation" / "data"
    bs.mkdir(parents=True)
    monkeypatch.setenv("BOLTSTATION_DATA_DIR", str(bs))
    store = Store(tmp_path / "bv")
    app = App(store)
    app.engine = FakeEngine()
    srv = serve(app, "127.0.0.1", 0)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_address[1]}", app, bs
    srv.shutdown()


def call(base, path, body=None, method=None, headers=None, raw=False):
    data = body if isinstance(body, bytes) or body is None else json.dumps(body).encode()
    req = urllib.request.Request(base + path, data=data, method=method or ("POST" if data is not None else "GET"),
                                 headers={"Content-Type": "application/json", **(headers or {})})
    with urllib.request.urlopen(req) as r:
        b = r.read()
        return b if raw else json.loads(b)


def test_page_and_state(server):
    base, _, bs = server
    assert b"BoltVoice" in call(base, "/", raw=True)
    s = call(base, "/api/state")
    assert s["dvk"]["found"] and s["dvk"]["dir"] == str(bs / "dvk")
    assert s["settings"]["http"]["port"] == 8076


def test_generate_save_slot(server):
    base, app, bs = server
    call(base, "/api/settings", {"call": "PA6D"})
    j = call(base, "/api/generate", {"text": "CQ {call}"})
    assert app.engine.calls[-1][0] == "CQ Papa, Alpha, Six, Delta"
    wav = call(base, f"/api/preview/{j['id']}.wav", raw=True)
    assert wav[:4] == b"RIFF"
    st = call(base, "/api/save", {"id": j["id"], "slot": 3, "label": "TU"})
    assert st["slots"]["3"]["bytes"] == len(wav) and st["slots"]["3"]["label"] == "TU"
    assert (bs / "dvk" / "F3.wav").read_bytes() == wav
    assert json.loads((bs / "dvk" / "labels.json").read_text())["3"] == "TU"
    assert call(base, "/api/dvk/3.wav", raw=True) == wav


def test_refs_upload_and_use(server):
    base, app, _ = server
    from boltvoice.audio import encode_wav
    j = call(base, "/api/refs", encode_wav((0.3 * np.sin(np.arange(96000) / 10)).astype(np.float32)), headers={"X-Name": "joeri%20stem.wav"})
    assert j["name"] == "joeri stem.wav"
    call(base, "/api/generate", {"text": "hello", "ref": "joeri stem.wav"})
    assert app.engine.calls[-1][1].name == "joeri stem.wav"
    with pytest.raises(urllib.error.HTTPError):
        call(base, "/api/refs", b"not a wav", headers={"X-Name": "x.wav"})
    with pytest.raises(urllib.error.HTTPError):
        call(base, "/api/refs/..%2F..%2Fboltvoice.json")
    call(base, "/api/refs/joeri%20stem.wav", method="DELETE")
    assert call(base, "/api/state")["refs"] == []


def test_letters_job(server):
    base, app, bs = server
    call(base, "/api/letters", {})
    for _ in range(200):
        if not app.job["running"]:
            break
        threading.Event().wait(0.02)
    assert app.job["done"] == 36 and not app.job["error"]
    assert len(list((bs / "dvk" / "letters").glob("*.wav"))) == 36
    assert ("Juliet", None) in app.engine.calls


def test_other_origin_refused(server):
    base, _, _ = server
    with pytest.raises(urllib.error.HTTPError) as e:
        call(base, "/api/settings", {"call": "X"}, headers={"Origin": "http://evil.example"})
    assert e.value.code == 403


def test_export_zip(server):
    import io
    import zipfile
    base, app, bs = server
    j = call(base, "/api/generate", {"text": "CQ"})
    call(base, "/api/save", {"id": j["id"], "slot": 1, "label": "CQ"})
    app.store.save_letter("a", b"RIFF....WAVE")
    z = zipfile.ZipFile(io.BytesIO(call(base, "/api/export.zip", raw=True)))
    assert {"F1.wav", "labels.json", "letters/a.wav", "LEES-MIJ.txt"} <= set(z.namelist())


@pytest.fixture()
def locked(server):
    from boltvoice.web import hash_password
    base, app, bs = server
    app.store.update({"password": hash_password("geheim")})
    return base, app


def auth(pw):
    import base64
    return {"Authorization": "Basic " + base64.b64encode(f"x:{pw}".encode()).decode()}


def test_password_required(locked):
    base, app = locked
    with pytest.raises(urllib.error.HTTPError) as e:
        call(base, "/api/state")
    assert e.value.code == 401
    with pytest.raises(urllib.error.HTTPError):
        call(base, "/api/state", headers=auth("fout"))
    threading.Event().wait(1.1)  # na een foute poging even wachten
    s = call(base, "/api/state", headers=auth("geheim"))
    assert "password" not in s["settings"]
    # Wachtwoord niet via de pagina te veranderen of te wissen
    call(base, "/api/settings", {"password": "", "call": "PA6D"}, headers=auth("geheim"))
    assert app.store.cfg["password"].startswith("pbkdf2$") and app.store.cfg["call"] == "PA6D"


def test_no_boltstation_uses_own_folder(tmp_path, monkeypatch):
    from boltvoice.store import Store
    monkeypatch.delenv("BOLTSTATION_DATA_DIR", raising=False)
    monkeypatch.setenv("BOLTVOICE_APP", str(tmp_path / "srv" / "boltvoice"))
    st = Store(tmp_path / "srv" / "boltvoice" / "data")
    assert st.dvk_dir() == tmp_path / "srv" / "boltvoice" / "data" / "uitvoer" / "dvk"
    assert not st.dvk_state()["found"]
    (tmp_path / "srv" / "data").mkdir()
    assert st.dvk_dir() == tmp_path / "srv" / "data" / "dvk"


def test_lan_needs_password(tmp_path, monkeypatch):
    import sys
    from boltvoice.__main__ import main
    monkeypatch.setenv("BOLTVOICE_HOME", str(tmp_path))
    monkeypatch.setattr(sys, "argv", ["boltvoice", "--lan", "--no-browser"])
    assert main() == 2


def test_old_gpu_uses_cpu():
    from types import SimpleNamespace
    from boltvoice.engine import usable_gpu

    def fake(major, minor, gb, avail=True):
        props = SimpleNamespace(name="GPU", major=major, minor=minor, total_memory=gb * 1024**3)
        return SimpleNamespace(cuda=SimpleNamespace(is_available=lambda: avail, get_device_properties=lambda i: props))

    assert not usable_gpu(fake(3, 5, 2))  # GeForce 720M-klasse
    assert not usable_gpu(fake(8, 6, 2))  # nieuw maar te weinig geheugen
    assert usable_gpu(fake(8, 6, 8))
    assert not usable_gpu(fake(8, 6, 8, avail=False))


def test_quit(server, monkeypatch):
    import boltvoice.web as web
    base, _, _ = server
    exits = []
    monkeypatch.setattr(web.os, "_exit", lambda code: exits.append(code))
    call(base, "/api/quit", {})
    threading.Event().wait(0.5)
    assert exits == [0]


def test_without_boltstation_into_not1mm(tmp_path, monkeypatch):
    monkeypatch.delenv("BOLTSTATION_DATA_DIR", raising=False)
    monkeypatch.setenv("BOLTVOICE_APP", str(tmp_path / "boltvoice"))
    store = Store(tmp_path / "boltvoice" / "data")
    assert not store.dvk_state()["not1mm"] and store.dvk_dir() == store.dir / "uitvoer" / "dvk"

    data = tmp_path / "not1mm-plus" / "data"
    data.mkdir(parents=True)
    state = store.dvk_state()  # nog geen roepnaam: niet gokken
    assert state["not1mm"] and not state["operator"] and store.dvk_dir() == store.dir / "uitvoer" / "dvk"
    for wrong in ("..", "../../x1", "TEST", "A" * 16 + "1"):
        store.update({"call": wrong})
        assert store.operator_dir() is None

    store.update({"call": "pa/dl1abc"})
    wav = b"RIFF" + bytes(40)
    store.save_slot(1, wav, "CQ")
    store.save_letter("a", wav)
    # zoals Not1MM-plus zoekt: <data>/<operator met - in plaats van />/f1.wav en a.wav
    assert (data / "PA-DL1ABC" / "F1.wav").is_file() and (data / "PA-DL1ABC" / "a.wav").is_file()
    state = store.dvk_state()
    assert state["operator"] and not state["found"] and state["letters"] == 1

    (tmp_path / "data").mkdir()  # met BoltStation ernaast wint BoltStation
    assert store.dvk_dir() == tmp_path / "data" / "dvk" and not store.dvk_state()["not1mm"]
