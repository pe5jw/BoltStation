"""Startpunt: ``renfield-plus``."""

import logging
import os


def _setup_logging() -> None:
    """Log naar een bestand; naar het scherm schrijven verstoort de Textual-interface."""
    from renfield.lib import fsutils  # pylint: disable=import-outside-toplevel

    path = str(fsutils.USER_DATA_PATH)
    os.makedirs(path, exist_ok=True)
    logging.basicConfig(
        filename=os.path.join(path, "renfield_plus.log"),
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )


def run() -> None:
    """Start renfield-plus."""
    _setup_logging()
    from renfield_plus.app import PlusApplication  # pylint: disable=import-outside-toplevel

    PlusApplication().run()


if __name__ == "__main__":
    run()
