"""Crashtest van de watchdog: de echte app en engine, met een nagebootste HL2 (nep-hl2.py).

Schiet de engine af midden in een CW-tekst en controleert dat BoltStation hem op dezelfde poort
herstart en de radio weer verbindt, dat de radio meteen in ontvangst staat en daar blijft, dat het
logboek van de gestopte engine bewaard is, en dat het na drie keer ophoudt.

    python scripts/test/crashtest.py <boltstation> <StationEngine> <webroot> <datamap>

Alleen standaardbibliotheek. Op Linux zonder scherm: xvfb-run ervoor.
"""

import json
import os
import signal
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

PORT = 4040
ENGINE = f"http://127.0.0.1:{PORT}"
RADIO = "http://127.0.0.1:4062/"
TEXT = "TEST DE PE5JW " * 6


def call(url: str, body: dict | None = None, seconds: float = 5):
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(url, data, {"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=seconds) as answer:
            return json.loads(answer.read() or b"null")
    except (OSError, ValueError):
        return None


def wait(what: str, check, seconds: float):
    begin = time.monotonic()
    while time.monotonic() - begin < seconds:
        if value := check():
            print(f"ok    {what} ({time.monotonic() - begin:.1f} s)", flush=True)
            return value
        time.sleep(0.1)
    raise SystemExit(f"FOUT  {what}: niet binnen {seconds:.0f} s")


def engine_pid(app: int) -> int | None:
    """De engine die deze app startte; een andere engine op deze pc blijft ongemoeid."""
    if os.name == "nt":
        query = f"(Get-CimInstance Win32_Process -Filter \"ParentProcessId={app} AND Name='StationEngine.exe'\").ProcessId"
        out = subprocess.run(["powershell", "-NoProfile", "-Command", query], capture_output=True, text=True,
                             check=False).stdout
        return int(out.split()[0]) if out.strip() else None
    for stat in Path("/proc").glob("[0-9]*/stat"):
        try:
            name, rest = stat.read_text().rsplit(")", 1)
        except OSError:
            continue
        if name.endswith("(StationEngine") and rest.split()[1] == str(app) and rest.split()[0] != "Z":
            return int(stat.parent.name)
    return None


def kill(pid: int) -> None:
    os.kill(pid, signal.SIGTERM if os.name == "nt" else signal.SIGKILL)  # Windows: TerminateProcess


def radio() -> dict:
    return call(RADIO) or {}


def dsp() -> dict:
    return call(f"{ENGINE}/api/station/dsp-diagnostics") or {}


def receiving() -> bool:
    return dsp().get("wdspActive") and (dsp().get("rxMeters") or {}).get("fresh")


def connected() -> bool:
    return (call(f"{ENGINE}/api/state") or {}).get("status") == "Connected" and radio().get("running")


def connect() -> bool:
    if connected():
        return True
    # Meteen na de start: de engine moet zelf wachten tot hij kan ontvangen (patch 17).
    call(f"{ENGINE}/api/connect",
         {"endpoint": "127.0.0.1:1024", "sampleRate": 48000, "boardId": 6, "force": False}, 70)
    time.sleep(1)
    return connected()


def main() -> None:
    app_path, engine, webroot, data = (Path(p).resolve() for p in sys.argv[1:5])
    data.mkdir(parents=True, exist_ok=True)
    if call(f"{ENGINE}/api/state"):
        raise SystemExit(f"Er draait al een engine op poort {PORT}; sluit die eerst.")
    env = os.environ | {
        "BOLTSTATION_ENGINE_BIN": str(engine), "BOLTSTATION_WEBROOT": str(webroot), "BOLTSTATION_DATA_DIR": str(data),
        "BOLTSTATION_CRASHTEST": "1",  # geen FFT-plannen vooraf berekenen
    }
    logs = data / "logs"
    for old in logs.glob("engine-gestopt-*.log"):
        old.unlink()
    jobs = [subprocess.Popen([sys.executable, str(Path(__file__).with_name("nep-hl2.py"))])]
    try:
        app = subprocess.Popen([str(app_path)], env=env)
        jobs.append(app)
        wait("engine antwoordt", lambda: call(f"{ENGINE}/api/state"), 90)
        wait("radio verbonden", connect, 120)
        wait("ontvangst, ook bij verbinden vlak na de start", receiving, 20)
        call(f"{ENGINE}/api/mode", {"mode": "CWU"})
        time.sleep(3)  # de watchdog kijkt elke twee seconden welke radio er verbonden is

        first = engine_pid(app.pid)
        call(f"{ENGINE}/api/cw/send", {"text": TEXT, "wpm": 20})
        wait("radio zendt CW", lambda: radio().get("mox"), 10)
        time.sleep(2)
        if not radio().get("mox"):
            raise SystemExit("FOUT  de CW-tekst was al klaar voor de crash")
        kill(first)
        before = len(radio()["events"])
        wait("zender uit na de crash", lambda: not radio().get("mox"), 3)
        wait("nieuwe engine op dezelfde poort", lambda: engine_pid(app.pid) not in (None, first)
             and call(f"{ENGINE}/api/state"), 60)
        wait("radio weer verbonden", connected, 90)
        wait("weer ontvangst", receiving, 120)
        time.sleep(10)  # langer dan de rest van de tekst nodig had om alsnog te beginnen
        if any(what == "mox aan" for _, what in radio()["events"][before:]):
            raise SystemExit(f"FOUT  er is na de crash weer gezonden: {radio()['events']}")
        print("ok    na de crash niet meer gezonden")
        if len(list(logs.glob("engine-gestopt-*.log"))) != 1:
            raise SystemExit("FOUT  het logboek van de gestopte engine is niet bewaard")
        print("ok    logboek bewaard")

        for number in (2, 3):
            pid = engine_pid(app.pid)
            kill(pid)
            wait(f"herstart {number}", lambda pid=pid: engine_pid(app.pid) not in (None, pid)
                 and call(f"{ENGINE}/api/state"), 60)
        kill(engine_pid(app.pid))
        time.sleep(8)
        if engine_pid(app.pid) or app.poll() is not None:
            raise SystemExit("FOUT  na de vierde crash hoort BoltStation te wachten op de knop")
        print("ok    na de vierde crash geen herstart meer")
    finally:
        pid = engine_pid(jobs[-1].pid)
        for job in reversed(jobs):
            job.kill()
        if pid:
            try:
                kill(pid)
            except OSError:
                pass


if __name__ == "__main__":
    main()
