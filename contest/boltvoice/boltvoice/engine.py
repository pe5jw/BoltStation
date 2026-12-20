"""Chatterbox laden en spraak maken. PyTorch en chatterbox worden pas hier (lui) geïmporteerd,
zodat de webpagina ook start als ze (nog) niet geïnstalleerd zijn."""

from __future__ import annotations

import logging
import os
import threading
from pathlib import Path

import numpy as np

log = logging.getLogger("boltvoice.engine")


def installed() -> bool:
    import importlib.util

    return importlib.util.find_spec("chatterbox") is not None and importlib.util.find_spec("torch") is not None


def usable_gpu(torch) -> bool:
    """NVIDIA-kaart die PyTorch 2.6 aankan (Maxwell of nieuwer, compute 5.0+) met genoeg geheugen.
    Oudere kaarten (bv. GeForce 720M) melden zich wel, maar rekenen dan niet: dan de processor."""
    try:
        if not torch.cuda.is_available():
            return False
        p = torch.cuda.get_device_properties(0)
        ok = (p.major, p.minor) >= (5, 0) and p.total_memory >= 3.5 * 1024**3
        if not ok:
            log.info("%s (compute %d.%d, %.1f GB) te oud of te klein: processor", p.name, p.major, p.minor,
                     p.total_memory / 1024**3)
        return ok
    except Exception:  # noqa: BLE001
        return False


class Engine:
    """Eén model tegelijk; generate() is thread-safe (één tegelijk)."""

    def __init__(self, models_dir: Path) -> None:
        self.models_dir = models_dir
        self.lock = threading.Lock()
        self.model = None
        self.kind = ""
        self.device = ""
        self.state = "uit"  # uit | laden | klaar | fout
        self.error = ""
        self._default_conds = None
        self._ref_loaded: tuple[str, float] | None = None

    def status(self) -> dict:
        return {"installed": installed(), "state": self.state, "kind": self.kind, "device": self.device,
                "error": self.error, "gpu": self._gpu_name()}

    @staticmethod
    def _gpu_name() -> str:
        try:
            import sys

            if "torch" not in sys.modules:
                return ""
            import torch

            return torch.cuda.get_device_name(0) if torch.cuda.is_available() else ""
        except Exception:  # noqa: BLE001
            return ""

    def load_async(self, kind: str, device: str) -> None:
        if self.state == "laden":
            return
        self.state, self.error = "laden", ""
        threading.Thread(target=self._load, args=(kind, device), daemon=True).start()

    def _load(self, kind: str, device: str) -> None:
        try:
            # Modellen in de eigen data-map (en niet in de gebruikersmap): weg met de map = alles weg
            os.environ.setdefault("HF_HOME", str(self.models_dir))
            os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
            import torch

            if device == "auto":
                device = "cuda" if usable_gpu(torch) else "cpu"
            if kind == "turbo":
                from chatterbox.tts_turbo import ChatterboxTurboTTS as Model
            else:
                from chatterbox.tts import ChatterboxTTS as Model
            log.info("Chatterbox %s laden op %s (eerste keer: download ~3 GB naar %s)", kind, device, self.models_dir)
            with self.lock:
                self.model = None
                model = Model.from_pretrained(device=device)
                self.model, self.kind, self.device = model, kind, device
                self._default_conds = model.conds
                self._ref_loaded = None
            self.state = "klaar"
            log.info("Chatterbox klaar")
        except Exception as e:  # noqa: BLE001
            log.exception("laden mislukt")
            self.state, self.error = "fout", f"{type(e).__name__}: {e}"

    def generate(self, text: str, ref: Path | None, exaggeration: float, cfg_weight: float,
                 temperature: float) -> tuple[np.ndarray, int]:
        if self.state != "klaar" or self.model is None:
            raise RuntimeError("Chatterbox is nog niet geladen")
        text = text.strip()
        if not text:
            raise ValueError("geen tekst")
        with self.lock:
            m = self.model
            if ref is None:
                if self._ref_loaded is not None:
                    m.conds, self._ref_loaded = self._default_conds, None
                if m.conds is None:
                    raise RuntimeError("dit model heeft geen ingebouwde stem: kies een eigen stem")
            else:
                key = (str(ref), ref.stat().st_mtime)
                if self._ref_loaded != key:
                    m.prepare_conditionals(str(ref), exaggeration=exaggeration if self.kind != "turbo" else 0.0)
                    self._ref_loaded = key
            kw = {"temperature": temperature}
            if self.kind != "turbo":
                kw.update(exaggeration=exaggeration, cfg_weight=cfg_weight)
            wav = m.generate(text, **kw)
            return wav.squeeze(0).detach().cpu().numpy().astype(np.float32), int(m.sr)
