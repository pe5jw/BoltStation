"""Eén werkplek: de echte Not1MM-plus, met een operator die op de toetsen drukt.

Draait als eigen proces: ``python station.py <poort> <naam werkplek>``. Alles gaat via de vensters,
velden en toetsen die een operator ook gebruikt. Alleen de computernaam (alle werkplekken draaien
hier op één pc) en het venster "Opslaan als" zijn vervangen.
"""

from __future__ import annotations

import faulthandler
import re
import socket
import sys
import time
import traceback
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path = [p for p in sys.path if Path(p or ".").resolve() != HERE]  # niet onze map als bron
sys.path.insert(0, str(HERE.parent))

faulthandler.enable()  # bij een harde crash: waar elke thread was
PORT, NAME = int(sys.argv[1]), sys.argv[2]
sys.argv = ["not1mm"]
socket.gethostname = lambda: NAME

import not1mm.__main__ as n1  # noqa: E402
from not1mm import voice_keying  # noqa: E402
from not1mm.lib.edit_opon import OpOn  # noqa: E402
from not1mm.lib.edit_station import EditStation  # noqa: E402
from not1mm.lib.new_contest import NewContest  # noqa: E402
from PyQt6 import QtCore, QtWidgets  # noqa: E402
from PyQt6.QtTest import QTest  # noqa: E402

from suitetest.link import Client  # noqa: E402

Key, Ctrl = QtCore.Qt.Key, QtCore.Qt.KeyboardModifier.ControlModifier


def press_ok(dialog) -> None:
    """Klik op OK. Los van de huidige gebeurtenis, want OK kan een volgend venster openen."""
    button = dialog.buttonBox.button(QtWidgets.QDialogButtonBox.StandardButton.Ok)
    QtCore.QTimer.singleShot(0, button.click)


def type_in(widget, text: str) -> None:
    widget.clear()
    QTest.keyClicks(widget, text)


class Operator:
    """Voert de opdrachten van de test uit en vult vensters in die Not1MM opent."""

    def __init__(self):
        self.client = Client(PORT)
        self.window = None
        self.entry = None
        self.setup: dict = {}
        self.new_operator = ""
        self.messages: list[str] = []
        self.busy = False
        self.started = False  # pas waar als Not1MM klaar is met opstarten
        self.handled: list = []
        self.dialogs = QtCore.QTimer(interval=25)
        self.dialogs.timeout.connect(self.answer_dialogs)
        self.dialogs.start()
        self.alive = QtCore.QTimer(interval=1000)
        self.alive.timeout.connect(self.still_alive)
        self.alive.start()
        self.still_alive()
        QtCore.QTimer.singleShot(60_000, self.tell_if_not_started)
        self.work = QtCore.QTimer(interval=5)
        self.work.timeout.connect(self.next_command)
        self.work.start()

    @staticmethod
    def still_alive() -> None:
        """Staat het venster langer dan 20 s stil, schrijf dan op waar elke thread is."""
        faulthandler.dump_traceback_later(20, exit=False)

    def tell_if_not_started(self) -> None:
        """Not1MM hangt bij het opstarten: welk venster staat er open, en wie wacht waarop?"""
        if self.started:
            return
        seen = [f"{type(w).__name__} '{w.windowTitle()}' al beantwoord: {w in self.handled}"
                for w in n1.app.topLevelWidgets() if w.isVisible()]
        print("Timeout (0:01:00)! Not1MM is nog niet gestart. Vensters:", seen, file=sys.stderr,
              flush=True)
        faulthandler.dump_traceback()

    # ---- vensters ----

    def answer_dialogs(self) -> None:
        for widget in n1.app.topLevelWidgets():
            if not widget.isVisible() or not isinstance(widget, QtWidgets.QDialog):
                continue
            if any(widget is done for done in self.handled):
                continue
            if isinstance(widget, EditStation) and self.setup:
                self.handled.append(widget)
                self.fill_station(widget)
            elif isinstance(widget, NewContest) and self.setup:
                self.handled.append(widget)
                self.fill_contest(widget)
            elif isinstance(widget, OpOn) and self.new_operator:
                self.handled.append(widget)
                type_in(widget.NewOperator, self.new_operator)
                press_ok(widget)
            elif isinstance(widget, QtWidgets.QMessageBox):
                self.handled.append(widget)
                self.messages.append(widget.text())
                button = widget.defaultButton() or widget.buttons()[0]
                QtCore.QTimer.singleShot(0, button.click)

    def fill_station(self, dialog) -> None:
        for name, text in self.setup["station"].items():
            type_in(getattr(dialog, name), text)
        press_ok(dialog)

    def fill_contest(self, dialog) -> None:
        settings = self.setup["contest"]
        dialog.contest.setCurrentIndex(dialog.contest.findData(settings["contest"]))
        for name in ("operator_class", "transmitter", "band", "mode", "power", "assisted"):
            box = getattr(dialog, name)
            index = box.findText(settings[name])
            if index < 0:
                choices = [box.itemText(i) for i in range(box.count())]
                self.messages.append(f"Keuze {settings[name]} ontbreekt bij {name}: {choices}")
            box.setCurrentIndex(index)
        type_in(dialog.exchange, settings["exchange"])
        type_in(dialog.operators, settings["operators"])
        press_ok(dialog)

    # ---- opdrachten ----

    def next_command(self) -> None:
        if self.busy or self.client.commands.empty():
            return
        if not self.started and self.client.commands.queue[0]["do"] not in ("setup", "stop"):
            return
        self.busy = True
        command = self.client.commands.get()
        do = command.pop("do")
        try:
            result = getattr(self, f"do_{do}")(**command)
            self.client.reply(result=result)
        except Exception as err:  # noqa: BLE001 - de fout gaat naar de test
            traceback.print_exc()
            self.client.reply(error=f"{type(err).__name__}: {err}")
        finally:
            self.busy = False

    def wait(self, condition, timeout: float = 3.0) -> bool:
        end = time.monotonic() + timeout
        while not condition():
            if time.monotonic() > end:
                return False
            QTest.qWait(10)
        return True

    def do_setup(self, **setup) -> None:
        """Wat er in de vensters bij de eerste start moet komen."""
        self.setup = setup

    def do_ready(self) -> dict:
        """Not1MM draait; wacht tot het ook BoltStation en BoltCluster gevonden heeft."""
        self.window = next(w for w in n1.app.topLevelWidgets() if isinstance(w, n1.MainWindow))
        self.entry = self.window.log_entry  # de invoer, sinds Not1MM 26.12.31 een eigen venster
        # Not1MM zoekt BoltStation en BoltCluster 1,5 en 2,5 s na de start.
        cluster = self.window.cluster_window
        self.wait(lambda: voice_keying.extra_voice_dirs and cluster.connected, 15)
        return self.do_state()

    def do_menu_setup(self) -> dict:
        """Menu File, Setup BoltStation (local)."""
        self.window.actionBoltStationSetup.trigger()
        self.wait(lambda: self.window.rig_control and self.window.rig_control.online, 8)
        return self.do_state()

    def do_state(self) -> dict:
        window, entry = self.window, self.entry
        rig = window.rig_control
        return {
            "contest": window.contest.name if window.contest else "",
            "operator": window.pref.get("current_op", ""),
            "title": window.windowTitle(),
            "radio": getattr(rig, "interface", "") if rig and rig.online else "",
            "mode": window.current_mode,
            "radio_mode": window.radio_state.get("mode", ""),
            "khz": int(window.radio_state.get("vfoa") or 0) / 1000,
            "run": bool(entry.run_state),
            "report": entry.fields.SNTText.text(),
            "keys": {name: [w.text(), w.toolTip()] for name, w in entry.fkey_widgets.items()},
            "voice": [str(folder) for folder in voice_keying.extra_voice_dirs],
            "cluster": bool(window.cluster_window.connected),
            "messages": self.take_messages(),
            **self.score(),
        }

    def take_messages(self) -> list[str]:
        taken, self.messages = self.messages, []
        return taken

    def score(self) -> dict:
        """Wat er in het venster staat: QSO's, multipliers en score."""
        # sinds Not1MM 26.12.26 in één veld: "6 QSO, 4 mult, score: 24"
        text = self.window.score.text()
        found = re.fullmatch(r"(\d+) QSO, (\d+) mult, score: (\d+)", text)
        if not found:
            raise ValueError(f"scoreveld niet herkend: {text!r}")
        qsos, mults, score = map(int, found.groups())
        return {"qsos": qsos, "mults": mults, "score": score}

    def do_operator(self, call: str, command: bool = False) -> dict:
        """Operatorwissel met Ctrl+O, of met OPON in het roepnaamveld."""
        self.new_operator = call
        if command:
            type_in(self.entry.callsign, "OPON")
            QTest.keyClick(self.entry.callsign, Key.Key_Space)
        else:
            QTest.keyClick(self.entry.callsign, Key.Key_O, Ctrl)
        self.wait(lambda: self.window.pref.get("current_op") == call.upper())
        QTest.qWait(80)  # tijd voor een eventuele melding
        self.new_operator = ""
        return self.do_state()

    def do_tune(self, khz: int, mode: str) -> dict:
        """Typ eerst de mode, dan de frequentie, zoals in Not1MM gebruikelijk is."""
        window, entry = self.window, self.entry
        for text in (mode, str(khz)):
            type_in(entry.callsign, text)
            QTest.keyClick(entry.callsign, Key.Key_Space)
            QTest.qWait(30)
        self.wait(
            lambda: window.current_mode == mode
            and int(window.radio_state.get("vfoa") or 0) == khz * 1000,
            2.5,
        )
        QTest.qWait(550)  # één peiling van de radio later moet het nog zo zijn
        entry.callsign.clear()
        return self.do_state()

    def do_run(self, run: bool) -> dict:
        """Run of S&P met Ctrl+R."""
        if bool(self.entry.run_state) != run:
            QTest.keyClick(self.entry.callsign, Key.Key_R, Ctrl)
        return self.do_state()

    def do_key(self, key: str) -> None:
        QTest.keyClick(self.entry.callsign, getattr(Key, f"Key_{key}"))

    def do_call(self, call: str, dupe: bool = False, serial: bool = False, key: str = "",
                lose: bool = False) -> dict:
        """Typ een roepnaam. Geeft de melding (Dupe, New Mult) en het volgnummer om te geven.

        ``key``: druk die toets meteen, zonder op het volgnummer te wachten. ``lose``: de eerste
        aanvraag van het volgnummer gaat verloren, zoals op een netwerk kan gebeuren.
        """
        # Na een QSO weet Not1MM de band pas weer bij de volgende peiling (0,5 s). Een operator
        # is nooit zo snel, deze test wel.
        self.wait(lambda: float(self.entry.contact.get("Band") or 0) > 0)
        lose = lose and self.entry.current_sn is None  # anders is het nummer er al
        if lose:
            self.lose_next_request()
        begin = time.monotonic()
        type_in(self.entry.callsign, call)
        if key:
            self.do_key(key)
        waited = None
        if serial:
            self.wait(lambda: str(self.entry.current_sn).isdigit(), 5.0)
            waited = time.monotonic() - begin
        if dupe:
            QTest.qWait(100)  # Renfield antwoordt op elke letter; het laatste antwoord telt
        self.wait(  # samen, zodat er tussen controleren en aflezen niets meer verandert
            lambda: (not dupe or self.entry.is_dupe)
            and (not serial or str(self.entry.current_sn).isdigit()),
            2.0,
        )
        return {"shown": self.entry.dupe_indicator.text(), "serial": self.entry.current_sn,
                "waited": waited, "lost": lose}

    def lose_next_request(self) -> None:
        """Verstuur de eerstvolgende aanvraag van een volgnummer niet echt."""
        channel = self.window.server_channel
        send = channel.send_as_json

        def lossy(command: dict) -> None:
            if command.get("cmd") == "GET_SN":
                channel.send_as_json = send
            else:
                send(command)

        channel.send_as_json = lossy

    def do_log(self, received: str) -> dict:
        """Spatie, uitwisseling, Enter. Geeft de opgeslagen regel en de score in beeld."""
        window, entry = self.window, self.entry
        call = entry.callsign.text()
        before = int(window.contest.show_qso())
        QTest.keyClick(entry.callsign, Key.Key_Space)
        type_in(entry.fields.RcvNrText, received)
        QTest.keyClick(entry.fields.RcvNrText, Key.Key_Return)
        if not self.wait(lambda: int(window.contest.show_qso()) > before):
            raise RuntimeError(f"QSO met {call} is niet gelogd")
        return {"row": dict(entry.previous_contact), **self.score()}

    def do_refused(self, received: str) -> dict:
        """Enter zonder volgnummer. Geeft of er gelogd is, wat Not1MM meldt en waar je dan typt."""
        window, entry = self.window, self.entry
        before, told = int(window.contest.show_qso()), window.statusbar.currentMessage()
        type_in(entry.fields.RcvNrText, received)
        QTest.keyClick(entry.fields.RcvNrText, Key.Key_Return)
        self.wait(lambda: window.statusbar.currentMessage() != told, 6)
        return {"logged": int(window.contest.show_qso()) > before,
                "message": window.statusbar.currentMessage(),
                "focus": window.focusWidget() is entry.fields.SntNrText}

    def do_number(self, number: str) -> None:
        """Typ zelf het volgnummer dat je geeft."""
        type_in(self.entry.fields.SntNrText, number)

    def do_correct(self, unique_id: str, call: str) -> dict:
        """Wijzig een roepnaam in het venster dat bij een QSO in het log hoort."""
        log = self.window.log_window

        def change() -> None:
            type_in(log.edit_contact_dialog.call, call)
            log.edit_contact_dialog.accept()

        QtCore.QTimer.singleShot(200, change)
        log.edit_contact(unique_id)
        QTest.qWait(100)
        return self.window.database.fetch_contact_by_uuid(unique_id)

    def do_rows(self) -> list[dict]:
        return self.window.database.fetch_all_contacts_asc()

    def do_waiting(self) -> int:
        """Aantal QSO's dat Renfield nog niet heeft bevestigd."""
        self.wait(lambda: not self.window.server_commands, 10)
        return len(self.window.server_commands)

    def do_spots(self) -> list[str]:
        return [spot["callsign"] for spot in self.window.spots.getspots()]

    def do_export(self, folder: str) -> list[str]:
        """Cabrillo en ADIF via het menu; alleen de bestandskeuze is ingevuld."""
        made = []

        def choose(_parent, _title, proposed, _filter=""):
            path = Path(folder) / f"{NAME}{Path(proposed).suffix}"
            made.append(str(path))
            return str(path), ""

        n1.plugin_common.QFileDialog.getSaveFileName = choose
        self.window.generate_adif()
        self.window.generate_cabrillo("utf-8")
        return made

    def do_picture(self, path: str) -> None:
        self.window.grab().save(path)

    def do_stop(self) -> None:
        QtCore.QTimer.singleShot(50, self.window.close if self.window else n1.app.quit)


if __name__ == "__main__":
    operator = Operator()
    execute = n1.app.exec

    def main_loop() -> int:
        operator.started = True
        return execute()

    n1.app.exec = main_loop
    n1.run()
