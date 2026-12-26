"""De webserver van de contest-monitor: aiohttp in een eigen thread, alleen lezen.

Start met ``MonitorServer(app, host, port).start()``. Alleen GET (en HEAD); al het andere
krijgt 405. Geen externe bestanden: kaart, scripts en lettertypen komen uit ``static/``.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import threading
from importlib import resources

from aiohttp import web

from .analysis import Analysis
from .data import MonitorData

log = logging.getLogger("renfield_plus.monitor")

_TYPES = {".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
          ".svg": "image/svg+xml"}


def _static(name: str) -> tuple[bytes, str] | None:
    if "/" in name or "\\" in name or name.startswith("."):
        return None
    path = resources.files("renfield_plus.monitor").joinpath("static", name)
    if not path.is_file():
        return None
    ext = name[name.rfind("."):]
    return path.read_bytes(), _TYPES.get(ext, "application/octet-stream")


def make_app(app) -> web.Application:
    data = MonitorData(app)
    analysis = Analysis(data)

    def as_json(payload) -> web.Response:
        return web.Response(text=json.dumps(payload, separators=(",", ":")), content_type="application/json",
                            headers={"Cache-Control": "no-store"})

    async def run(fn, *args):
        return await asyncio.get_running_loop().run_in_executor(None, fn, *args)

    async def index(_request):
        body, ctype = _static("index.html")
        return web.Response(body=body, content_type=ctype)

    async def analyse(_request):
        body, ctype = _static("analyse.html")
        return web.Response(body=body, content_type=ctype)

    async def static(request):
        found = _static(request.match_info["name"])
        if found is None:
            raise web.HTTPNotFound()
        body, ctype = found
        return web.Response(body=body, content_type=ctype, headers={"Cache-Control": "max-age=300"})

    async def state(_request):
        return as_json(await run(data.state))

    async def qsos(request):
        try:
            after = int(request.query.get("after", "0"))
        except ValueError:
            after = 0
        return as_json(await run(data.qsos, after))

    async def activity(_request):
        return as_json(await run(data.activity))

    async def analysis_json(request):
        chosen = {name: request.query.get(name, "") for name in ("station", "operator", "band", "mode")}
        return as_json(await run(analysis.report, chosen))

    @web.middleware
    async def read_only(request, handler):
        if request.method not in ("GET", "HEAD"):
            raise web.HTTPMethodNotAllowed(request.method, ["GET", "HEAD"])
        response = await handler(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        return response

    web_app = web.Application(middlewares=[read_only])
    web_app.router.add_get("/", index)
    web_app.router.add_get("/kaart", index)
    web_app.router.add_get("/analyse", analyse)
    web_app.router.add_get("/static/{name}", static)
    web_app.router.add_get("/api/state", state)
    web_app.router.add_get("/api/qsos", qsos)
    web_app.router.add_get("/api/activity", activity)
    web_app.router.add_get("/api/analysis", analysis_json)
    return web_app


class MonitorServer:
    """Draait de monitor in een daemon-thread met een eigen event loop."""

    def __init__(self, app, host: str = "127.0.0.1", port: int = 8100):
        self.app, self.host, self.port = app, host, int(port)
        self._loop: asyncio.AbstractEventLoop | None = None
        self._runner: web.AppRunner | None = None
        self.ready = threading.Event()
        self.error: Exception | None = None

    def start(self) -> MonitorServer:
        threading.Thread(target=self._run, name="renfield-plus-monitor", daemon=True).start()
        self.ready.wait(5)
        return self

    def _run(self) -> None:
        loop = asyncio.new_event_loop()
        self._loop = loop
        try:
            self._runner = web.AppRunner(make_app(self.app), access_log=None)
            loop.run_until_complete(self._runner.setup())
            site = web.TCPSite(self._runner, self.host, self.port)
            loop.run_until_complete(site.start())
            sockets = getattr(site._server, "sockets", None) or []
            if sockets:
                self.port = sockets[0].getsockname()[1]
            log.info("Contest-monitor op http://%s:%s/", self.host, self.port)
        except Exception as err:
            self.error = err
            log.error("Contest-monitor start niet: %s", err)
            self.ready.set()
            return
        self.ready.set()
        loop.run_forever()

    def stop(self, wait: float = 5) -> None:
        """Stop de server; wacht tot de poort vrij is, zodat opnieuw starten meteen kan."""
        loop = self._loop
        if loop is None or loop.is_closed():
            return

        async def _down():
            if self._runner is not None:
                await self._runner.cleanup()
            loop.call_soon(loop.stop)

        future = asyncio.run_coroutine_threadsafe(_down(), loop)
        with contextlib.suppress(Exception):  # bij afsluiten maakt het niet uit
            future.result(wait)
        self._loop = None
