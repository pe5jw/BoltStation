"""De echte Renfield-plus zonder terminal: ``python server.py <poort> <multicastgroep> <poort>``.

Het scherm draait gewoon mee, alleen onzichtbaar. De groep en poort wijken af van die van Not1MM,
zodat testverbindingen nooit in een echt log op hetzelfde netwerk belanden.
"""

from __future__ import annotations

import socket
import sys
import threading
import traceback
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path = [p for p in sys.path if Path(p or ".").resolve() != HERE]
sys.path.insert(0, str(HERE.parent))

PORT, GROUP, GROUP_PORT = int(sys.argv[1]), sys.argv[2], int(sys.argv[3])
sys.argv = ["renfield-plus"]

from renfield_plus.app import RECV_BUFFER, PlusApplication  # noqa: E402

from suitetest.link import Client  # noqa: E402


def move(app) -> None:
    """Zet de netwerkverbinding op de groep en poort van de test."""
    app.network_socket.close()
    app.MULTICAST_GROUP, app.MULTICAST_PORT = GROUP, GROUP_PORT
    app.network_socket = sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    if sys.platform == "darwin":
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, RECV_BUFFER)
    sock.bind(("", GROUP_PORT))
    member = socket.inet_aton(GROUP) + socket.inet_aton(app.INTERFACE_IP)
    sock.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, member)
    sock.settimeout(0.5)


def serve(app, client: Client) -> None:
    while True:
        command = client.commands.get()
        do = command["do"]
        try:
            result = None
            if do == "cabrillo":
                app.call_from_thread(app.action_save_cabrillo)
            elif do == "adif":
                app.call_from_thread(app.action_save_adif)
            elif do == "stations":
                result = sorted(app.stations.names()) if app.stations else []
            elif do == "picture":
                result = app.call_from_thread(app.save_screenshot, command["path"])
            elif do == "stop":
                client.reply(result=None)
                app.call_from_thread(app.exit)
                return
            client.reply(result=result)
        except Exception as err:  # noqa: BLE001 - de fout gaat naar de test
            traceback.print_exc()
            client.reply(error=f"{type(err).__name__}: {err}")


if __name__ == "__main__":
    application = PlusApplication()
    move(application)
    threading.Thread(target=serve, args=(application, Client(PORT)), daemon=True).start()
    application.run(headless=True, size=(180, 50))
