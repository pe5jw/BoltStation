"""Startpunt: ``renfield-plus``."""

import logging
import os
from logging.handlers import RotatingFileHandler


def _setup_logging() -> None:
    """Log naar een bestand; naar het scherm schrijven verstoort de Textual-interface.

    ``renfield_plus.log`` in de data-map, hooguit 2 MB plus 3 oudere delen.
    Niveau met ``RENFIELD_LOG_LEVEL`` (DEBUG, INFO, WARNING; standaard INFO).
    """
    from renfield.lib import fsutils  # pylint: disable=import-outside-toplevel

    path = str(fsutils.USER_DATA_PATH)
    os.makedirs(path, exist_ok=True)
    handler = RotatingFileHandler(
        os.path.join(path, "renfield_plus.log"), maxBytes=2_000_000, backupCount=3, encoding="utf-8"
    )
    handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s"))
    level = getattr(logging, os.environ.get("RENFIELD_LOG_LEVEL", "INFO").upper(), logging.INFO)
    root = logging.getLogger()
    root.addHandler(handler)
    root.setLevel(level if isinstance(level, int) else logging.INFO)


def run() -> None:
    """Start renfield-plus."""
    _setup_logging()
    from renfield_plus.app import PlusApplication  # pylint: disable=import-outside-toplevel

    PlusApplication().run()


if __name__ == "__main__":
    run()
