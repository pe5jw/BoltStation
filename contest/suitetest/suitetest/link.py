"""De verbinding tussen de test en een app: opdrachten en antwoorden als regels JSON over TCP."""

from __future__ import annotations

import json
import queue
import socket
import threading


class AppError(RuntimeError):
    """Een app gaf een fout of geen antwoord."""


class Server:
    """Kant van de test: wacht op de app en stuurt opdrachten."""

    def __init__(self, name: str):
        self.name = name
        self._listener = socket.create_server(("127.0.0.1", 0))
        self.port = self._listener.getsockname()[1]
        self._file = None

    def accept(self, timeout: float) -> None:
        self._listener.settimeout(timeout)
        try:
            connection, _ = self._listener.accept()
        except TimeoutError as err:
            raise AppError(f"{self.name} is niet binnen {timeout:.0f} s gestart") from err
        self._file = connection.makefile("rw", encoding="utf-8", newline="\n")
        self._socket = connection

    def ask(self, do: str, timeout: float = 30.0, **arguments):
        """Geef een opdracht en wacht op het resultaat."""
        if self._file is None:
            raise AppError(f"{self.name} draait niet")
        self._socket.settimeout(timeout)
        try:
            self._file.write(json.dumps({"do": do, **arguments}) + "\n")
            self._file.flush()
            line = self._file.readline()
        except OSError as err:
            raise AppError(f"{self.name} antwoordt niet op '{do}': {err}") from err
        if not line:
            raise AppError(f"{self.name} is gestopt tijdens '{do}'")
        answer = json.loads(line)
        if "error" in answer:
            raise AppError(f"{self.name}, '{do}': {answer['error']}")
        return answer["result"]


class Client:
    """Kant van de app: een thread leest de opdrachten, de app haalt ze op wanneer het kan."""

    def __init__(self, port: int):
        self.commands: queue.Queue[dict] = queue.Queue()
        self._socket = socket.create_connection(("127.0.0.1", port))
        threading.Thread(target=self._read, name="suitetest", daemon=True).start()

    def _read(self) -> None:
        with self._socket.makefile("r", encoding="utf-8") as lines:
            for line in lines:
                self.commands.put(json.loads(line))
        self.commands.put({"do": "stop"})  # de test is weg

    def reply(self, **answer) -> None:
        self._socket.sendall((json.dumps(answer, default=str) + "\n").encode())
