"""Mappen en bestanden: eigen data (instellingen, stemmen, modellen) en de DVK-map van BoltStation.

Indeling na installatie (net als Not1MM en BoltCluster naast BoltStation):

    C:\\BoltStation\\boltvoice\\            deze app (venv\\, boltvoice.bat)
    C:\\BoltStation\\boltvoice\\data\\      boltvoice.json, refs\\ (eigen stem), models\\ (Chatterbox, ~3 GB)
    C:\\BoltStation\\data\\dvk\\            F1.wav … F8.wav, labels.json, letters\\a.wav … 9.wav (van BoltStation)

Zonder BoltStation, maar met Not1MM-plus ernaast, gaan de bestanden naar de map van de operator:

    C:\\BoltStation\\not1mm-plus\\data\\<CALL>\\   F1.wav … F8.wav, a.wav … 9.wav (letters in dezelfde map)
"""

from __future__ import annotations

import copy
import json
import os
import re
import sys
from pathlib import Path

from .text import LETTER_CHARS

DEFAULTS: dict = {
    "http": {"host": "127.0.0.1", "port": 8076},
    # Leeg = zelf zoeken: BOLTSTATION_DATA_DIR, anders <BoltStation>\data naast deze map
    "boltstation_data": "",
    "model": "standard",  # standard | turbo
    "device": "auto",  # auto | cuda | cpu
    "ref": "",  # bestandsnaam in refs\, leeg = ingebouwde stem
    "exaggeration": 0.5,
    "cfg_weight": 0.5,
    "temperature": 0.8,
    "spell": True,
    "nato_letters": True,
    "replace": "",
    # Teksten per F-toets (alleen voor deze app; BoltStation bewaart alleen de WAV en het label)
    "texts": {"1": "CQ contest, CQ contest, {call}, {call}, contest", "2": "", "3": "Thank you, {call}, contest",
              "4": "{call}", "5": "", "6": "Again?", "7": "", "8": ""},
    "call": "",
    # pbkdf2-hash; zetten met: boltvoice --set-password. Verplicht als BoltVoice op het LAN luistert.
    "password": "",
}

SLOTS = range(1, 9)
REF_EXT = (".wav", ".flac", ".mp3", ".ogg")
MAX_REF_BYTES = 20 * 1024 * 1024


def app_dir() -> Path:
    """De map van de app: BOLTVOICE_APP, anders de map boven de venv, anders de huidige map."""
    if os.environ.get("BOLTVOICE_APP"):
        return Path(os.environ["BOLTVOICE_APP"])
    prefix = Path(sys.prefix)
    if prefix.name.lower() == "venv":
        return prefix.parent
    return Path.cwd()


def data_dir() -> Path:
    d = Path(os.environ.get("BOLTVOICE_HOME") or (app_dir() / "data"))
    d.mkdir(parents=True, exist_ok=True)
    return d


def _merge(base: dict, over: dict) -> dict:
    out = copy.deepcopy(base)
    for k, v in (over or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _merge(out[k], v)
        elif k in out:
            out[k] = v
    return out


class Store:
    def __init__(self, data: Path | None = None) -> None:
        self.dir = data or data_dir()
        self.cfg_path = self.dir / "boltvoice.json"
        self.refs = self.dir / "refs"
        self.refs.mkdir(parents=True, exist_ok=True)
        self.cfg = self.load()

    # ── instellingen ──────────────────────────────────────────────────────
    def load(self) -> dict:
        try:
            return _merge(DEFAULTS, json.loads(self.cfg_path.read_text(encoding="utf-8")))
        except (OSError, ValueError):
            return copy.deepcopy(DEFAULTS)

    def update(self, changes: dict) -> dict:
        self.cfg = _merge(self.cfg, changes)
        tmp = self.cfg_path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.cfg, indent=2, ensure_ascii=False), encoding="utf-8")
        os.replace(tmp, self.cfg_path)
        return self.cfg

    # ── BoltStation ───────────────────────────────────────────────────────
    def boltstation_data(self) -> Path:
        if self.cfg.get("boltstation_data"):
            return Path(self.cfg["boltstation_data"])
        if os.environ.get("BOLTSTATION_DATA_DIR"):
            return Path(os.environ["BOLTSTATION_DATA_DIR"])
        bs = app_dir().parent / "data"
        # Geen BoltStation ernaast (bv. op een server): in de eigen data-map, ophalen met de zip
        return bs if bs.is_dir() else self.dir / "uitvoer"

    def not1mm_data(self) -> Path | None:
        """De datamap van Not1MM-plus, als er geen BoltStation is; anders None."""
        if self.boltstation_data() != self.dir / "uitvoer":
            return None
        d = app_dir().parent / "not1mm-plus" / "data"
        return d if d.is_dir() else None

    def operator_dir(self) -> Path | None:
        """De map waarin Not1MM-plus de opnames van deze operator zoekt (zonder BoltStation)."""
        data, call = self.not1mm_data(), str(self.cfg.get("call") or "").strip().upper().replace("/", "-")
        if data is None or not re.fullmatch(r"(?=.*\d)(?=.*[A-Z])[A-Z0-9-]{3,16}", call):
            return None
        return data / call

    def dvk_dir(self) -> Path:
        d = self.operator_dir() or self.boltstation_data() / "dvk"
        d.mkdir(parents=True, exist_ok=True)
        return d

    def letters_dir(self) -> Path:
        # Not1MM zoekt de letters in de operatormap zelf, BoltStation heeft er een map voor
        d = self.operator_dir() or self.dvk_dir() / "letters"
        d.mkdir(parents=True, exist_ok=True)
        return d

    def labels(self) -> dict:
        try:
            v = json.loads((self.dvk_dir() / "labels.json").read_text(encoding="utf-8"))
            return v if isinstance(v, dict) else {}
        except (OSError, ValueError):
            return {}

    def save_slot(self, slot: int, wav: bytes, label: str | None = None) -> Path:
        if slot not in SLOTS:
            raise ValueError(f"ongeldig geheugen: {slot}")
        if wav[:4] != b"RIFF" or len(wav) > 8 * 1024 * 1024:
            raise ValueError("geen geldig WAV-bestand (of groter dan 8 MB)")
        p = self.dvk_dir() / f"F{slot}.wav"
        _write(p, wav)
        if label is not None:
            labels = self.labels()
            labels[str(slot)] = label
            _write(self.dvk_dir() / "labels.json", json.dumps(labels, indent=2, ensure_ascii=False).encode("utf-8"))
        return p

    def slot_file(self, slot: int) -> Path:
        if slot not in SLOTS:
            raise ValueError(f"ongeldig geheugen: {slot}")
        return self.dvk_dir() / f"F{slot}.wav"

    def save_letter(self, c: str, wav: bytes) -> None:
        if c not in LETTER_CHARS:
            raise ValueError(f"ongeldige naam: {c}")
        _write(self.letters_dir() / f"{c}.wav", wav)

    def letters_count(self) -> int:
        d = self.letters_dir()
        return sum((d / f"{c}.wav").is_file() for c in LETTER_CHARS)

    def dvk_state(self) -> dict:
        labels = self.labels()
        slots = {}
        for s in SLOTS:
            p = self.dvk_dir() / f"F{s}.wav"
            slots[str(s)] = {"bytes": p.stat().st_size if p.is_file() else 0, "label": labels.get(str(s), "")}
        return {"dir": str(self.dvk_dir()), "slots": slots, "letters": self.letters_count(),
                "found": self.boltstation_data() != self.dir / "uitvoer",
                "not1mm": self.not1mm_data() is not None, "operator": self.operator_dir() is not None}

    # ── eigen stemmen (referentie-opnames) ────────────────────────────────
    def ref_list(self) -> list[dict]:
        return [{"name": p.name, "bytes": p.stat().st_size}
                for p in sorted(self.refs.iterdir()) if p.suffix.lower() in REF_EXT and p.is_file()]

    def ref_path(self, name: str) -> Path:
        if not valid_ref_name(name):
            raise ValueError("ongeldige naam")
        p = self.refs / name
        if not p.is_file():
            raise FileNotFoundError(name)
        return p

    def ref_save(self, name: str, data: bytes) -> str:
        name = clean_ref_name(name)
        if len(data) > MAX_REF_BYTES:
            raise ValueError("bestand te groot (max 20 MB)")
        _write(self.refs / name, data)
        return name

    def ref_delete(self, name: str) -> None:
        self.ref_path(name).unlink()
        if self.cfg.get("ref") == name:
            self.update({"ref": ""})


def valid_ref_name(name: str) -> bool:
    return bool(re.fullmatch(r"[A-Za-z0-9 _.()-]{1,80}", name or "")) and not name.startswith(".") \
        and Path(name).suffix.lower() in REF_EXT


def clean_ref_name(name: str) -> str:
    stem, ext = os.path.splitext(Path(name or "").name)
    ext = ext.lower() if ext.lower() in REF_EXT else ".wav"
    stem = re.sub(r"[^A-Za-z0-9 _()-]+", "_", stem).strip(" _") or "stem"
    return stem[:60] + ext


def _write(p: Path, data: bytes) -> None:
    tmp = p.with_name(p.name + ".tmp")
    tmp.write_bytes(data)
    os.replace(tmp, p)


def fill_call(text: str, call: str) -> str:
    """{call} in een macrotekst vervangen door de eigen roepnaam."""
    return text.replace("{call}", call or "").replace("{CALL}", call or "")
