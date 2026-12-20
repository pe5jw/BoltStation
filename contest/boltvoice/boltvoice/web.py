"""Webpagina en API (standaard alleen op 127.0.0.1)."""

from __future__ import annotations

import json
import logging
import os
import subprocess
import sys
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from importlib import resources
from urllib.parse import unquote

from . import __version__
from .audio import decode_wav, encode_wav, for_dvk
from .engine import Engine
from .store import SLOTS, Store, fill_call
from .text import LETTER_CHARS, letter_text, spoken_text

log = logging.getLogger("boltvoice.web")

MAX_BODY = 25 * 1024 * 1024
KEEP_PREVIEWS = 40


class App:
    def __init__(self, store: Store) -> None:
        self.store = store
        self.engine = Engine(store.dir / "models")
        self.previews: dict[str, bytes] = {}
        self.job = {"running": False, "done": 0, "total": 0, "error": "", "what": ""}

    def state(self) -> dict:
        return {"version": __version__, "model": self.engine.status(), "settings": self.store.cfg,
                "dvk": self.store.dvk_state(), "refs": self.store.ref_list(), "job": self.job}

    def _ref(self, name: str | None):
        name = self.store.cfg.get("ref", "") if name is None else name
        return self.store.ref_path(name) if name else None

    def speak(self, text: str, ref: str | None = None, spell: bool | None = None) -> bytes:
        c = self.store.cfg
        spell = c["spell"] if spell is None else spell
        t = spoken_text(fill_call(text, c.get("call", "")), c.get("replace", ""), spell)
        log.info("maken: %s", t)
        t0 = time.time()
        x, sr = self.engine.generate(t, self._ref(ref), float(c["exaggeration"]), float(c["cfg_weight"]),
                                     float(c["temperature"]))
        wav = encode_wav(for_dvk(x, sr))
        log.info("klaar in %.1f s", time.time() - t0)
        return wav

    def preview(self, wav: bytes) -> str:
        pid = uuid.uuid4().hex[:12]
        self.previews[pid] = wav
        while len(self.previews) > KEEP_PREVIEWS:
            self.previews.pop(next(iter(self.previews)))
        return pid

    def letters_async(self) -> None:
        if self.job["running"]:
            raise RuntimeError("er loopt al een taak")
        self.job = {"running": True, "done": 0, "total": len(LETTER_CHARS), "error": "", "what": "letters"}

        def run() -> None:
            try:
                nato = bool(self.store.cfg.get("nato_letters", True))
                for c in LETTER_CHARS:
                    self.store.save_letter(c, self.speak(letter_text(c, nato), spell=False))
                    self.job["done"] += 1
            except Exception as e:  # noqa: BLE001
                log.exception("letters")
                self.job["error"] = str(e)
            finally:
                self.job["running"] = False

        threading.Thread(target=run, daemon=True).start()

    def all_slots_async(self) -> None:
        """Alle F-toetsen met tekst opnieuw maken en bewaren."""
        if self.job["running"]:
            raise RuntimeError("er loopt al een taak")
        texts = {int(k): v for k, v in self.store.cfg["texts"].items() if v.strip() and int(k) in SLOTS}
        self.job = {"running": True, "done": 0, "total": len(texts), "error": "", "what": "macros"}

        def run() -> None:
            try:
                for slot, text in sorted(texts.items()):
                    self.store.save_slot(slot, self.speak(text))
                    self.job["done"] += 1
            except Exception as e:  # noqa: BLE001
                log.exception("macro's")
                self.job["error"] = str(e)
            finally:
                self.job["running"] = False

        threading.Thread(target=run, daemon=True).start()


def make_handler(app: App):
    class Handler(BaseHTTPRequestHandler):
        server_version = f"BoltVoice/{__version__}"

        def log_message(self, fmt, *args):  # noqa: D401
            log.debug(fmt, *args)

        # ── hulpjes ──
        def _send(self, code: int, obj) -> None:
            self._raw(code, "application/json; charset=utf-8", json.dumps(obj, ensure_ascii=False).encode("utf-8"))

        def _raw(self, code: int, ctype: str, data: bytes) -> None:
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def _body(self) -> bytes:
            n = int(self.headers.get("Content-Length") or 0)
            if n > MAX_BODY:
                raise ValueError("te groot")
            return self.rfile.read(n) if n > 0 else b""

        def _json(self) -> dict:
            b = self._body()
            return json.loads(b) if b else {}

        def _same_origin(self) -> bool:
            # Geen andere website die via de browser iets laat doen
            origin = self.headers.get("Origin")
            return not origin or origin.endswith("//" + self.headers.get("Host", ""))

        def _wrap(self, fn) -> None:
            try:
                if self.command != "GET" and not self._same_origin():
                    return self._send(403, {"error": "andere herkomst"})
                fn(unquote(self.path.split("?")[0]))
            except FileNotFoundError:
                self._send(404, {"error": "niet gevonden"})
            except (ValueError, RuntimeError) as e:
                self._send(400, {"error": str(e)})
            except (ConnectionError, BrokenPipeError):
                pass
            except Exception as e:  # noqa: BLE001
                log.exception("web")
                self._send(500, {"error": f"{type(e).__name__}: {e}"})

        def do_GET(self):  # noqa: N802
            self._wrap(self._get)

        def do_POST(self):  # noqa: N802
            self._wrap(self._post)

        def do_DELETE(self):  # noqa: N802
            self._wrap(self._delete)

        # ── routes ──
        def _get(self, path: str) -> None:
            if path in ("/", "/index.html"):
                html = resources.files(__package__).joinpath("index.html").read_bytes()
                return self._raw(200, "text/html; charset=utf-8", html)
            if path == "/api/state":
                return self._send(200, app.state())
            if path.startswith("/api/preview/"):
                wav = app.previews.get(path.rsplit("/", 1)[1].removesuffix(".wav"))
                if wav is None:
                    raise FileNotFoundError(path)
                return self._raw(200, "audio/wav", wav)
            if path.startswith("/api/dvk/"):
                p = app.store.slot_file(int(path.rsplit("/", 1)[1].removesuffix(".wav").lstrip("F")))
                return self._raw(200, "audio/wav", p.read_bytes())
            if path.startswith("/api/letters/"):
                c = path.rsplit("/", 1)[1].removesuffix(".wav")
                if c not in LETTER_CHARS:
                    raise FileNotFoundError(c)
                return self._raw(200, "audio/wav", (app.store.letters_dir() / f"{c}.wav").read_bytes())
            if path.startswith("/api/refs/"):
                p = app.store.ref_path(path.rsplit("/", 1)[1])
                ctype = {".wav": "audio/wav", ".flac": "audio/flac", ".mp3": "audio/mpeg", ".ogg": "audio/ogg"}
                return self._raw(200, ctype.get(p.suffix.lower(), "application/octet-stream"), p.read_bytes())
            raise FileNotFoundError(path)

        def _post(self, path: str) -> None:
            if path == "/api/settings":
                return self._send(200, app.store.update(self._json()))
            if path == "/api/load":
                c = app.store.cfg
                app.engine.load_async(c.get("model", "standard"), c.get("device", "auto"))
                return self._send(200, app.engine.status())
            if path == "/api/generate":
                b = self._json()
                wav = app.speak(str(b.get("text", "")), b.get("ref"))
                return self._send(200, {"id": app.preview(wav), "seconds": round((len(wav) - 44) / 96000, 2)})
            if path == "/api/save":
                b = self._json()
                wav = app.previews.get(str(b.get("id", "")))
                if wav is None:
                    raise ValueError("deze proef is er niet meer; maak hem opnieuw")
                label = b.get("label")
                app.store.save_slot(int(b["slot"]), wav, None if label is None else str(label)[:40])
                return self._send(200, app.store.dvk_state())
            if path == "/api/letters":
                app.letters_async()
                return self._send(200, app.job)
            if path == "/api/macros":
                app.all_slots_async()
                return self._send(200, app.job)
            if path == "/api/refs":
                body = self._body()
                name = unquote(self.headers.get("X-Name", "stem.wav"))
                if name.lower().endswith(".wav"):
                    decode_wav(body)  # controleren dat het een bruikbare WAV is
                return self._send(200, {"name": app.store.ref_save(name, body), "refs": app.store.ref_list()})
            if path == "/api/open-dvk":
                open_dir(app.store.dvk_dir())
                return self._send(200, {})
            raise FileNotFoundError(path)

        def _delete(self, path: str) -> None:
            if path.startswith("/api/refs/"):
                app.store.ref_delete(path.rsplit("/", 1)[1])
                return self._send(200, {"refs": app.store.ref_list(), "settings": app.store.cfg})
            raise FileNotFoundError(path)

    return Handler


def open_dir(p) -> None:
    if sys.platform == "win32":
        os.startfile(str(p))  # noqa: S606
    else:
        subprocess.Popen(["xdg-open", str(p)])  # noqa: S603, S607


def serve(app: App, host: str, port: int) -> ThreadingHTTPServer:
    srv = ThreadingHTTPServer((host, port), make_handler(app))
    srv.daemon_threads = True
    return srv
