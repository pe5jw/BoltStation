"""Kleine webserver voor de instellingen en de live lijst (standaard alleen op 127.0.0.1)."""

from __future__ import annotations

import asyncio
import json
import logging
from importlib import resources

log = logging.getLogger("boltcluster.web")


class WebServer:
    def __init__(self, app) -> None:
        self.app = app

    async def start(self, host: str, port: int) -> asyncio.base_events.Server:
        return await asyncio.start_server(self._client, host, port)

    async def _client(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        try:
            head = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), 10)
            lines = head.decode("latin-1").split("\r\n")
            method, path, _ = (lines[0].split(" ") + ["", ""])[:3]
            headers = {}
            for h in lines[1:]:
                k, _, v = h.partition(":")
                headers[k.strip().lower()] = v.strip()
            body = b""
            n = int(headers.get("content-length") or 0)
            if 0 < n <= 1_000_000:
                body = await reader.readexactly(n)
            # Alleen verzoeken van deze pagina zelf (geen andere website die meekijkt)
            origin = headers.get("origin")
            host = headers.get("host", "")
            if method == "POST" and origin and not origin.endswith("//" + host):
                return await self._send(writer, 403, {"error": "andere herkomst"})
            await self._route(writer, method, path.split("?")[0], body)
        except (asyncio.IncompleteReadError, asyncio.TimeoutError, ConnectionError):
            pass
        except Exception as e:  # noqa: BLE001
            log.warning("web: %s", e)
            try:
                await self._send(writer, 500, {"error": str(e)})
            except Exception:  # noqa: BLE001
                pass
        finally:
            try:
                writer.close()
            except Exception:  # noqa: BLE001
                pass

    async def _route(self, w, method: str, path: str, body: bytes) -> None:
        a = self.app
        if method == "GET" and path in ("/", "/index.html"):
            html = resources.files(__package__).joinpath("index.html").read_bytes()
            return await self._raw(w, 200, "text/html; charset=utf-8", html)
        if method == "GET" and path == "/icon.svg":
            svg = resources.files(__package__).joinpath("icon.svg").read_bytes()
            return await self._raw(w, 200, "image/svg+xml", svg)
        if method == "GET" and path == "/api/state":
            return await self._send(w, 200, a.state())
        if method == "POST" and path == "/api/config":
            cfg = json.loads(body or b"{}")
            if not isinstance(cfg, dict):
                return await self._send(w, 400, {"error": "geen object"})
            a.save_config(cfg)
            return await self._send(w, 200, {"ok": True})
        if method == "POST" and path == "/api/clear":
            await a.clear_radio()
            return await self._send(w, 200, {"ok": True})
        if method == "POST" and path == "/api/test":
            line = json.loads(body or b"{}").get("line", "")
            return await self._send(w, 200, {"ok": a.inject(line, "test")})
        if method == "GET" and path == "/api/clusterlist":
            return await self._send(w, 200, a.clusters.view(a.cfg.get("locator", ""), a.cfg.get("mycall", "")))
        if method == "POST" and path in ("/api/clusterlist/update", "/api/clusterlist/check"):
            try:
                if path.endswith("update"):
                    r = await a.clusters.update()
                else:
                    r = await a.clusters.check(a.cfg.get("locator", ""), a.cfg.get("mycall", ""))
                return await self._send(w, 200, r)
            except Exception as e:
                return await self._send(w, 200, {"ok": False, "error": str(e)[:200] or type(e).__name__})
        if method == "POST" and path == "/api/clusterlist/test":
            q = json.loads(body or b"{}")
            host, port = str(q.get("host", "")).strip(), q.get("port")
            if not host or not isinstance(port, int) or not 0 < port < 65536:
                return await self._send(w, 400, {"error": "host en poort nodig"})
            return await self._send(w, 200, await a.clusters.test(host, port))
        return await self._send(w, 404, {"error": "niet gevonden"})

    async def _send(self, w, code: int, obj) -> None:
        await self._raw(w, code, "application/json; charset=utf-8", json.dumps(obj, ensure_ascii=False).encode())

    async def _raw(self, w, code: int, ctype: str, data: bytes) -> None:
        reason = {200: "OK", 400: "Bad Request", 403: "Forbidden", 404: "Not Found", 500: "Error"}.get(code, "OK")
        w.write(
            f"HTTP/1.1 {code} {reason}\r\nContent-Type: {ctype}\r\nContent-Length: {len(data)}\r\n"
            "Cache-Control: no-store\r\nConnection: close\r\n\r\n".encode() + data
        )
        await w.drain()
