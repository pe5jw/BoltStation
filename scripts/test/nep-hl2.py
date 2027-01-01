"""Nagebootste Hermes-Lite 2 voor de crashtest (alleen standaardbibliotheek).

Antwoordt op poort 1024 van 127.0.0.1 zoals een HL2 (protocol 1), stuurt ruis als ontvangst en
houdt bij of de engine zendt. Net als de echte stopt hij vanzelf als er een seconde niets komt.
De stand staat op http://127.0.0.1:4062/: running, mox en events [[seconden, wat], ...].
"""

import http.server
import json
import random
import socket
import struct
import threading
import time

START = time.monotonic()
sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
sock.bind(("127.0.0.1", 1024))
state = {"running": False, "mox": False, "events": []}
peer = None
rate = 48000
last_heard = 0.0


def event(what: str) -> None:
    state["events"].append([round(time.monotonic() - START, 2), what])


def listen() -> None:
    global peer, rate, last_heard
    while True:
        try:
            data, sender = sock.recvfrom(2048)
        except ConnectionResetError:  # Windows: de andere kant is weg
            continue
        if data[:3] == b"\xef\xfe\x02":  # zoeken; 3 = bezet
            reply = bytearray(60)
            reply[:3] = b"\xef\xfe" + (b"\x03" if state["running"] else b"\x02")
            reply[3:9] = bytes([2, 0x4A, 0x57, 0, 0, 1])
            reply[9], reply[10], reply[19], reply[21] = 74, 6, 1, 2
            sock.sendto(reply, sender)
        elif data[:3] == b"\xef\xfe\x04":
            peer, last_heard = sender, time.monotonic()
            if state["running"] != bool(data[3] & 1):
                state["running"] = bool(data[3] & 1)
                event("start" if state["running"] else "stop")
        elif data[:4] == b"\xef\xfe\x01\x02" and len(data) == 1032:
            last_heard = time.monotonic()
            for at in (8, 520):
                c0 = data[at + 3]
                if c0 & 0xFE == 0:
                    rate = 48000 << (data[at + 4] & 3)
                if bool(c0 & 1) != state["mox"]:
                    state["mox"] = bool(c0 & 1)
                    event("mox aan" if state["mox"] else "mox uit")


def send() -> None:
    noise = [random.randbytes(504) for _ in range(16)]
    for block in range(16):  # zachte ruis, microfoon 0
        b = bytearray(noise[block])
        for i in range(0, 504, 8):
            b[i] = b[i + 3] = b[i + 6] = b[i + 7] = 0
            b[i + 1] &= 7
            b[i + 4] &= 7
        noise[block] = bytes(b)
    seq, due = 0, time.monotonic()
    while True:
        now = time.monotonic()
        if state["running"] and now - last_heard > 1:
            state["running"] = False
            event("niets meer gehoord")
            if state["mox"]:
                state["mox"] = False
                event("mox uit")
        if not state["running"]:
            seq, due = 0, now
            time.sleep(0.02)
            continue
        head = b"\xef\xfe\x01\x06" + struct.pack(">I", seq)
        frame = b"".join(b"\x7f\x7f\x7f" + bytes(5) + noise[(seq + i) % 16] for i in range(2))
        try:
            sock.sendto(head + frame, peer)
        except OSError:
            pass
        seq += 1
        due = max(due + 126 / rate, now - 0.2)
        if due > now:
            time.sleep(due - now)


class Page(http.server.BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        body = json.dumps(state).encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args) -> None:
        pass


for job in (listen, send):
    threading.Thread(target=job, daemon=True).start()
http.server.ThreadingHTTPServer(("127.0.0.1", 4062), Page).serve_forever()
