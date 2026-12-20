"""Starten: boltvoice [--port 8076] [--host 127.0.0.1] [--no-browser] [--load]"""

from __future__ import annotations

import argparse
import logging
import logging.handlers
import os
import sys
import threading
import webbrowser

from . import __version__
from .store import Store, data_dir


def main() -> int:
    ap = argparse.ArgumentParser(prog="boltvoice", description="Chatterbox-spraak voor de spraakgeheugens van BoltStation")
    ap.add_argument("--host", help="adres van de webpagina (standaard 127.0.0.1)")
    ap.add_argument("--port", type=int, help="poort van de webpagina (standaard 8076)")
    ap.add_argument("--no-browser", action="store_true", help="de webpagina niet openen bij het starten")
    ap.add_argument("--load", action="store_true", help="Chatterbox meteen laden")
    ap.add_argument("--version", action="version", version=__version__)
    args = ap.parse_args()

    d = data_dir()
    os.environ.setdefault("HF_HOME", str(d / "models"))
    handlers: list[logging.Handler] = [
        logging.handlers.RotatingFileHandler(d / "boltvoice.log", maxBytes=1_000_000, backupCount=2, encoding="utf-8")
    ]
    if sys.stderr is not None:
        handlers.append(logging.StreamHandler())
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s", handlers=handlers)

    from .web import App, serve

    store = Store(d)
    app = App(store)
    host = args.host or store.cfg["http"].get("host", "127.0.0.1")
    port = args.port or int(store.cfg["http"].get("port", 8076))
    try:
        srv = serve(app, host, port)
    except OSError as e:
        # Draait al (zelfde poort): dan alleen de pagina openen
        logging.getLogger("boltvoice").warning("poort %s bezet (%s); pagina openen", port, e)
        if not args.no_browser:
            webbrowser.open(f"http://127.0.0.1:{port}/")
        return 0
    url = f"http://{'127.0.0.1' if host in ('0.0.0.0', '') else host}:{port}/"
    logging.getLogger("boltvoice").info("BoltVoice %s: %s (data: %s, DVK: %s)", __version__, url, d, store.dvk_dir())
    if args.load:
        app.engine.load_async(store.cfg.get("model", "standard"), store.cfg.get("device", "auto"))
    if not args.no_browser:
        threading.Timer(0.5, webbrowser.open, args=(url,)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
