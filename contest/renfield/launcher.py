"""Startpunt voor de BoltStation-build van Renfield-plus (PyInstaller).

  renfield-plus       terminal-scherm (TUI), met renfield-plus (veilige database, ACK na opslaan)
  renfield-plus --origineel
                      het ongewijzigde Renfield, voor als er iets mis lijkt
  renfield-plus --web [host] [poort]
                      hetzelfde scherm als webpagina (standaard 127.0.0.1 8000;
                      0.0.0.0 voor het LAN/tailnet)
  renfield-plus --monitor [host] [poort]
                      plus de contest-monitor: kaart, grayline, rates (standaard
                      127.0.0.1 8100; 0.0.0.0 voor het LAN). Mag samen met --web.
  renfield-plus --demo [--monitor ...]
                      nagespeelde PACC (CW+SSB) met live QSO's, om de monitor te bekijken.
                      Eigen datamap (data-demo), het echte log blijft onaangeroerd.
  renfield-plus --n1mm [host] [poort] [--monitor ...]
                      luister mee op een N1MM Logger+-netwerk (UDP-broadcast van N1MM,
                      standaard 0.0.0.0 12060) en start de contest-monitor erbij.
                      Instellen in N1MM: zie contest/renfield/N1MM-KOPPELEN.md.
  renfield-plus --n1mm-test [host] [poort]
                      stuurt nagespeelde N1MM-pakketten (standaard naar 127.0.0.1 12060).
                      Die proef-QSO's verdwijnen zodra de echte N1MM iets stuurt.
  renfield-plus --interface <ip>
                      gebruik voor Not1MM-plus de netwerkkaart met dit IP-adres (pc met
                      meer netwerken, bv. LAN en VPN). Mag bij alle opties hierboven.
  renfield-plus --vpn [poort]
                      laat ook Not1MM-plus-stations via een VPN toe, met TCP (standaard
                      poort 2239). Hetzelfde als de toets v. Mag bij alle opties hierboven.
"""

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))  # migrate_data (niet bevroren)

from migrate_data import migrate  # noqa: E402


def _take_monitor(args: list[str]) -> list[str]:
    """Haal ``--monitor [host] [poort]`` uit de argumenten en zet RENFIELD_MONITOR.

    Via de omgeving, zodat ook de app die ``--web`` (textual-serve) start de monitor krijgt.
    """
    if "--monitor" not in args:
        return args
    i = args.index("--monitor")
    rest = args[i + 1 :]
    host, port = "127.0.0.1", "8100"
    if rest and not rest[0].startswith("--"):
        if rest[0].isdigit():
            port = rest.pop(0)
        else:
            host = rest.pop(0)
            if rest and rest[0].isdigit():
                port = rest.pop(0)
    os.environ["RENFIELD_MONITOR"] = f"{host}:{port}"
    return args[:i] + rest


def _take_n1mm(args: list[str]) -> list[str]:
    """Haal ``--n1mm [host] [poort]`` uit de argumenten en zet RENFIELD_N1MM (plus de monitor)."""
    if "--n1mm" not in args:
        return args
    i = args.index("--n1mm")
    rest = args[i + 1 :]
    host, port = "0.0.0.0", "12060"
    if rest and not rest[0].startswith("--"):
        if rest[0].isdigit():
            port = rest.pop(0)
        else:
            host = rest.pop(0)
            if rest and rest[0].isdigit():
                port = rest.pop(0)
    os.environ["RENFIELD_N1MM"] = f"{host}:{port}"
    rest = args[:i] + rest
    if "--monitor" not in rest:
        rest.append("--monitor")
    return rest


def _take_interface(args: list[str]) -> list[str]:
    """Haal ``--interface <ip>`` uit de argumenten en zet RENFIELD_INTERFACE."""
    if "--interface" not in args:
        return args
    i = args.index("--interface")
    if i + 1 >= len(args):
        sys.exit("--interface: geef het IPv4-adres van de netwerkkaart, bv. --interface 192.168.1.50")
    os.environ["RENFIELD_INTERFACE"] = args[i + 1]
    return args[:i] + args[i + 2 :]


def _take_vpn(args: list[str]) -> list[str]:
    """Haal ``--vpn [poort]`` uit de argumenten en zet RENFIELD_VPN."""
    if "--vpn" not in args:
        return args
    i = args.index("--vpn")
    rest = args[i + 1 :]
    os.environ["RENFIELD_VPN"] = rest.pop(0) if rest and rest[0].isdigit() else "2239"
    return args[:i] + rest


def main() -> None:
    frozen = getattr(sys, "frozen", False)
    if "--n1mm-test" in sys.argv:
        from renfield_plus.n1mm_sim import main as simulate

        simulate(sys.argv[sys.argv.index("--n1mm-test") + 1 :])
        return
    sys.argv[1:] = _take_n1mm(_take_vpn(_take_interface(sys.argv[1:])))
    if "--demo" in sys.argv:
        sys.argv.remove("--demo")
        base = Path(sys.executable).resolve().parent if frozen else Path.home() / ".renfield-plus"
        os.environ["RENFIELD_HOME"] = str(base / "data-demo")
        os.environ["RENFIELD_DEMO"] = "1"
        if "--monitor" not in sys.argv:
            sys.argv.append("--monitor")
    else:
        migrate("renfield")
    if frozen:
        data = Path(os.environ.get("RENFIELD_HOME") or Path(sys.executable).resolve().parent / "data")
        data.mkdir(parents=True, exist_ok=True)
        os.environ["RENFIELD_HOME"] = str(data)
        # Cabrillo/ADIF-export schrijft naar Path.home(): houd dat in de datamap
        os.environ["HOME"] = os.environ["USERPROFILE"] = str(data)
    args = _take_monitor(sys.argv[1:])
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
