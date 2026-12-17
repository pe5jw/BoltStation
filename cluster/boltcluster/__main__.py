"""Starten: boltcluster [--port 8075] [--host 127.0.0.1] [--no-browser]"""

from __future__ import annotations

import argparse
import asyncio
import logging
import logging.handlers
import sys
import webbrowser

from . import __version__
from .app import BoltCluster, data_dir
from .web import WebServer


def main() -> int:
    ap = argparse.ArgumentParser(prog="boltcluster", description="DX-spots van clusters en RBN, gefilterd, via TCI naar de radio")
    ap.add_argument("--host", help="adres van de webpagina (standaard uit de instellingen, 127.0.0.1)")
    ap.add_argument("--port", type=int, help="poort van de webpagina (standaard 8075)")
    ap.add_argument("--no-browser", action="store_true", help="de webpagina niet openen bij het starten")
    ap.add_argument("--version", action="version", version=__version__)
    args = ap.parse_args()

    d = data_dir()
    handlers: list[logging.Handler] = [
        logging.handlers.RotatingFileHandler(d / "boltcluster.log", maxBytes=1_000_000, backupCount=2, encoding="utf-8")
    ]
    if sys.stderr is not None:
        handlers.append(logging.StreamHandler())
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s", handlers=handlers)

    async def run() -> None:
        app = BoltCluster()
        host = args.host or app.cfg["http"].get("host", "127.0.0.1")
        port = args.port or int(app.cfg["http"].get("port", 8075))
        server = await WebServer(app).start(host, port)
        await app.start()
        url = f"http://{'127.0.0.1' if host in ('0.0.0.0', '') else host}:{port}/"
        logging.getLogger("boltcluster").info("BoltCluster %s: %s (data: %s)", __version__, url, d)
        if not args.no_browser:
            try:
                webbrowser.open(url)
            except Exception:  # noqa: BLE001
                pass
        async with server:
            await server.serve_forever()

    try:
        asyncio.run(run())
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
