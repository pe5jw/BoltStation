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
    j = call(base, "/api/refs", encode_wav(np.zeros(4800, dtype=np.float32)), headers={"X-Name": "joeri%20stem.wav"})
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
