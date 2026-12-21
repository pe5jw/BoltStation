"""Startpunt voor de BoltStation-build van Renfield-plus (PyInstaller).

  renfield-plus       terminal-scherm (TUI), met renfield-plus (veilige database, ACK na opslaan)
  renfield-plus --origineel
                      het ongewijzigde Renfield, voor als er iets mis lijkt
  renfield-plus --web [host] [poort]
                      hetzelfde scherm als webpagina (standaard 127.0.0.1 8000;
                      0.0.0.0 voor het LAN/tailnet)
"""

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))  # migrate_data (niet bevroren)

from migrate_data import migrate  # noqa: E402


def main() -> None:
    frozen = getattr(sys, "frozen", False)
    migrate("renfield")
    if frozen:
        data = Path(os.environ.get("RENFIELD_HOME") or Path(sys.executable).resolve().parent / "data")
        data.mkdir(parents=True, exist_ok=True)
        os.environ["RENFIELD_HOME"] = str(data)
        # Cabrillo/ADIF-export schrijft naar Path.home(): houd dat in de datamap
        os.environ["HOME"] = os.environ["USERPROFILE"] = str(data)
    args = sys.argv[1:]
    if args and args[0] == "--web":
        host = args[1] if len(args) > 1 else "127.0.0.1"
        port = int(args[2]) if len(args) > 2 else 8000
        from textual_serve.server import Server

        command = f'"{sys.executable}"' if frozen else f'"{sys.executable}" "{Path(__file__).resolve()}"'
        Server(command, host=host, port=port, title="Renfield-plus").serve()
        return
    if args and args[0] == "--origineel":
        from renfield.__main__ import run
    else:
        from renfield_plus.__main__ import run

    run()


if __name__ == "__main__":
    main()
