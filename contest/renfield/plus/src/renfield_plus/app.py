"""PlusApplication: het originele renfield met veilige database en verwerking.

We erven alles van ``renfield.__main__.Application`` (scherm, widgets, pulse,
Cabrillo) en vervangen alleen de database en ``server_message``.
"""

from __future__ import annotations

import contextlib
import gc
import logging
import os
import queue
import socket
import threading
from json import dumps
from pathlib import Path
from time import gmtime, monotonic, strftime

import renfield.__main__ as original
from renfield.__main__ import Application, doimp
from renfield.lib import fsutils
from textual.app import ComposeResult
from textual.binding import Binding
from textual.widgets import Footer

from renfield_plus import adif, adif_import, own_station, stations
from renfield_plus.db import SafeDataBase
from renfield_plus.dispatch import Outcome, PacketHandler
from renfield_plus.footer import WrapFooter
from renfield_plus.help import HelpScreen
from renfield_plus.network import interface_ip, tolerant_socket
from renfield_plus.resume import Resume
from renfield_plus.scoring import load_contest
from renfield_plus.screens import ImportScreen, StationScreen, WipeScreen, ZeroSerialScreen

log = logging.getLogger("renfield_plus.app")

# Het originele schermlog bewaart elke regel en tekent bij elke nieuwe regel de
# hele lijst opnieuw: na een paar uur contest kost dat veel CPU. Wij houden er
# zoveel (nieuwste bovenaan) en tekenen het hooguit één keer per tik.
LOG_LINES = 300
# Fase 2: een eigen thread leest de socket en zet pakketten in een wachtrij; de
# interface wacht dus nooit op het netwerk. Elke tik (0,2 s) verwerkt de
# interface wat er klaarstaat, in één databasetransactie per batch.
MAX_PACKETS_PER_TICK = 200
TICK_BUDGET = 0.04  # s: daarna de rest bij de volgende tik
QUEUE_LIMIT = 100_000
RECV_BUFFER = 4 * 1024 * 1024  # SO_RCVBUF; het OS kan het lager afronden
# Widgets (statistieken, score) en het schermlog hooguit zo vaak tekenen. Ze
# worden in verschillende tikken getekend: allebei in hetzelfde frame liet de
# interface bij een volle database ruim 100 ms haperen, elk apart niet.
REFRESH_INTERVAL = 0.5
# Monitor via de toets m zonder --monitor: ook op het LAN, zodat andere schermen meekijken.
MONITOR_DEFAULT = "0.0.0.0:8100"
LOG_INTERVAL = 0.5

class _ScoreView:
    """Wat ScoringInfo.on_update van upstream nodig heeft, met vooraf berekende cijfers."""

    class _Contest:
        def __init__(self, points, mults, score):
            self._values = (points, mults, score)

        def get_points(self, _app):
            return self._values[0]

        def show_mults(self, _app):
            return self._values[1]

        def calc_score(self, _app):
            return self._values[2]

    def __init__(self, values):
        self.contest = None if values is None else self._Contest(*values)


class _ReaderApp:
    """De app zoals een plug-in hem ziet, maar met een eigen databaselezer."""

    def __init__(self, app, database):
        self._app = app
        self.database = database

    def __getattr__(self, name):
        return getattr(self._app, name)


_REFRESH = {
    "contest": "update_contest_window",
    "contacts": "update_contacts_window",
    "scoring": "update_scoring_window",
    "operators": "update_operators_window",
}


class PlusApplication(Application):
    """Renfield met geparametriseerde SQL, ACK-na-succes en een eigen ontvanger."""

    BINDINGS = [
        Binding("h,question_mark,f1", "open_help", "Help"),
        *Application.BINDINGS, ("a", "save_adif", "Save ADIF"), ("i", "import_adif", "ADIF inlezen"),
        ("s", "own_station", "Eigen station"), ("m", "toggle_monitor", "Monitor aan/uit"),
        ("v", "toggle_stations", "VPN-stations aan/uit"),
    ]

    def __init__(self):
        interface = interface_ip()
        with tolerant_socket(original, interface):
            super().__init__()
        self.INTERFACE_IP = interface
        self.database = SafeDataBase("server_database.db", fsutils.HOME_PATH)
        self.handler = PacketHandler(self, load_plugin=lambda name: load_contest(name, doimp))
        self._setup_plus()
        if not os.environ.get("RENFIELD_DEMO"):
            self.resume = Resume(self, str(fsutils.HOME_PATH))
            self.own = own_station.load(str(fsutils.HOME_PATH))
        try:
            self.network_socket.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, RECV_BUFFER)
        except OSError as error:
            log.warning("SO_RCVBUF: %s", error)
        self.network_socket.settimeout(0.5)

    def _setup_plus(self) -> None:
        """Toestand voor de ontvanger en de vertraagde verversing (ook voor tests)."""
        self.inbox: queue.Queue = queue.Queue(maxsize=QUEUE_LIMIT)
        self.dropped = 0
        self._plus_stop = threading.Event()
        self._receiver: threading.Thread | None = None
        self._pending_refresh: set[str] = set()
        self._last_refresh = 0.0
        self._last_log = 0.0
        self._log_buffer: list[str] = []
        self._scores_busy = False
        self._scores_again = False
        self.monitor_scores: tuple | None = None  # (punten, mults, score) voor de contest-monitor
        self.monitor = None
        self.resume: Resume | None = None
        self.own = {"grid": "", "power": ""}
        self._network_told = True
        self._version_title = ""
        self._shown_stations: list[str] = []
        self.stations: stations.StationServer | None = None  # Not1MM-plus op afstand, via TCP
        self._lines: queue.SimpleQueue = queue.SimpleQueue()  # meldingen uit andere threads
        self.n1mm = None  # ontvanger voor de UDP-broadcast van N1MM Logger+

    def compose(self) -> ComposeResult:
        """Het scherm van het origineel, met een voetregel waar alle toetsen op passen."""
        for widget in super().compose():
            yield WrapFooter() if isinstance(widget, Footer) else widget

    def on_mount(self) -> None:
        """Titel "Renfield-plus" (Textual roept ook de on_mount van het origineel aan,
        die "renfield" zet; daarom pas na de eerste verversing) en de ontvanger starten."""
        self.call_after_refresh(self._plus_title)
        self.start_receiver()
        self.start_resume()
        self.start_monitor()
        if os.environ.get("RENFIELD_DEMO"):
            self.start_demo()
        self.start_n1mm()
        self.start_stations()

    def on_unmount(self) -> None:
        self._plus_stop.set()
        if self.stations is not None:
            self.stations.stop()
        if self.n1mm is not None:
            self.n1mm.stop()
        if self.monitor is not None:
            self.monitor.stop()

    def start_resume(self) -> None:
        """Na een herstart meteen weer de contest tonen die liep."""
        self.database.delete_test_contacts()
        own_station.apply(self, self.own)
        saved = self.resume.load() if self.resume is not None else None
        if saved is None:
            return
        if saved["plugin"]:
            self._apply(self.handler.handle(dumps({"cmd": "CURRENT_CONTEST", "ContestName": saved["plugin"]}).encode()))
        self.database.current_contest = saved["contest"]
        self.station = saved.get("station") or {}
        self.contest_settings = saved.get("settings") or {}
        own_station.apply(self, self.own)
        # Nog geen antwoord van een client: het origineel blijft vragen welke contest het is.
        self.active_contest = None
        self._pending_refresh |= {"contest", "contacts", "scoring"}
        self.log_info(f"Verder met {saved['contest']}, tot een logger een andere contest meldt.")

    def start_demo(self) -> None:
        """``--demo``: een nagespeelde PACC (CW en SSB), als pakketten van drie Not1MM-werkplekken."""
        from renfield_plus.monitor.demo import Demo  # pylint: disable=import-outside-toplevel

        def feed(payload: bytes) -> None:
            with contextlib.suppress(queue.Full):
                self.inbox.put_nowait(payload)

        count = Demo(feed, self._plus_stop).start(self.database)
        self.log_info(f"DEMO: {count} QSO's van een nagespeelde PACC (CW en SSB); er komen live QSO's bij.")

    def start_n1mm(self, spec: str | None = None) -> None:
        """Meeluisteren op een N1MM Logger+-netwerk als RENFIELD_N1MM="host:poort" gezet is."""
        from renfield_plus.n1mm import DEFAULT_PORT, N1MMListener  # pylint: disable=import-outside-toplevel

        spec = spec if spec is not None else os.environ.get("RENFIELD_N1MM", "")
        if not spec or self.n1mm is not None:
            return
        host, _, port = spec.rpartition(":")
        try:
            port_nr = int(port)
        except ValueError:
            host, port_nr = spec, DEFAULT_PORT
        host = host or "0.0.0.0"

        def feed(payload: bytes) -> None:
            try:
                self.inbox.put_nowait(payload)
            except queue.Full:
                self.dropped += 1

        listener = N1MMListener(self, host, port_nr, feed=feed, stop=self._plus_stop).start()
        if listener.error:
            self.log_info(listener.error)
            return
        self.n1mm = listener
        self.log_info(f"N1MM: luistert op UDP {host}:{port_nr} naar de broadcast van N1MM Logger+ (contacten en radio).")

    # -------------------------------------------------- stations op afstand

    def start_stations(self, port: int | None = None) -> None:
        """Stations via een VPN toelaten: met RENFIELD_VPN=<poort>, of als het de vorige keer aan stond."""
        if port is None:
            value = os.environ.get("RENFIELD_VPN", "")
            if value.isdigit():
                port = int(value)
            elif not os.environ.get("RENFIELD_DEMO"):
                port = stations.saved(str(fsutils.HOME_PATH))
        if not port or self.stations is not None:
            return
        server = stations.StationServer(
            port, feed=self._feed_remote, to_lan=self._send_lan, tell=self._lines.put
        ).start()
        if server.error:
            self.log_info(f"VPN-stations: poort {port} lukt niet: {server.error}")
            return
        self.stations = server
        self.log_info(
            f"VPN-stations kunnen verbinden op TCP-poort {server.port}. "
            "Vul in Not1MM-plus bij Multicast Group het IP-adres van deze pc in."
        )

    def action_toggle_stations(self) -> None:
        """Toets v: stations via een VPN toelaten of niet. Blijft zo na een herstart."""
        if self.stations is not None:
            self.stations.stop()
            self.stations = None
            self.log_info("VPN-stations kunnen niet meer verbinden.")
        else:
            self.start_stations(stations.DEFAULT_PORT)
        try:
            stations.save(str(fsutils.HOME_PATH), self.stations.port if self.stations else 0)
        except OSError as error:
            self.log_info(f"Keuze voor VPN-stations niet bewaard: {error}")

    def _feed_remote(self, payload: bytes) -> None:
        try:
            self.inbox.put_nowait(payload)
        except queue.Full:
            self.dropped += 1

    def _send_lan(self, payload: bytes) -> None:
        """Alleen naar de multicastgroep."""
        try:
            self.network_socket.sendto(payload, (self.MULTICAST_GROUP, self.MULTICAST_PORT))
        except OSError as error:
            log.warning("multicast: %s", error)

    def send_pulse(self) -> None:
        super().send_pulse()
        if self.stations is not None:
            self.stations.send({"cmd": "PING", "host": "server"})

    def send_contest_request(self) -> None:
        super().send_contest_request()
        if self.stations is not None:
            self.stations.send({"cmd": "CONTEST_REQUEST", "host": "server"})

    def _tell_stations(self) -> None:
        """Meldingen van de TCP-thread, en in de titel wie er verbonden is."""
        while not self._lines.empty():
            self.log_info(self._lines.get_nowait())
        names = sorted(self.stations.names()) if self.stations is not None else []
        if names != self._shown_stations:
            self._shown_stations = names
            self.sub_title = f"via VPN: {', '.join(names)}" if names else self._version_title

    def action_open_help(self) -> None:
        """Toets h, ? of F1: uitleg van de toetsen, een nieuwe contest, insturen en problemen."""
        self.push_screen(HelpScreen(str(Path.home()), str(Path(fsutils.HOME_PATH) / "renfield_plus.log")))

    def action_save_cabrillo(self) -> None:
        """Toets c. Zonder contest stopte het origineel hier met een fout."""
        if self.contest is None:
            self.log_info("Nog geen contest: open eerst de contest in Not1MM, dan kan de Cabrillo gemaakt worden.")
            return
        super().action_save_cabrillo()

    def action_save_adif(self) -> None:
        """Toets a: het log van alle werkplekken als ADIF, voor analyse en andere logprogramma's."""
        adif.save(self)

    def action_import_adif(self) -> None:
        """Toets i: gemiste QSO's aanvullen uit de ADIF-export van N1MM."""

        def done(values: dict | None) -> None:
            if values is not None:
                self.import_adif(values["pad"])

        self.push_screen(ImportScreen(adif_import.newest(Path.home())), done)

    def import_adif(self, filename: str) -> None:
        try:
            text = adif_import.load(self, filename)
        except adif_import.AdifError as error:
            self.log_info(f"ADIF niet ingelezen: {error}.")
            return
        except Exception as error:  # pylint: disable=broad-exception-caught
            log.exception("ADIF inlezen")
            self.log_info(f"ADIF niet ingelezen: {error!r}")
            return
        self.log_info(text)
        if self.resume is not None:
            self.resume.recheck()  # misschien zit er een vorige keer bij
        self._pending_refresh |= {"contest", "contacts", "scoring"}

    def action_reset_db(self) -> None:
        """Toets R: het hele log wissen, na een vraag. Het origineel wist meteen."""

        def done(values: dict | None) -> None:
            if values is None:
                self.log_info("Log niet gewist.")
                return
            super(PlusApplication, self).action_reset_db()

        count = self.database.count_all()
        if count or self.database.last_serial():
            self.push_screen(WipeScreen(count), done)
        else:
            self.log_info("Het log is al leeg.")

    def action_zero_sn(self) -> None:
        """Toets Z: volgnummers op nul, na een vraag. In het origineel ontbreekt deze actie en doet de toets niets."""

        def done(values: dict | None) -> None:
            if values is None:
                return
            self.database.wipe_sn_table()  # het origineel slikt een fout in, dus kijken of het gelukt is
            if self.database.last_serial():
                self.log_info("Volgnummers niet op nul gezet: de database was bezet. Probeer het opnieuw.")
            else:
                self.log_info("Volgnummers staan op nul: het volgende nummer is 1.")

        last = self.database.last_serial()
        if last:
            self.push_screen(ZeroSerialScreen(last), done)
        else:
            self.log_info("De volgnummers staan al op nul.")

    def action_own_station(self) -> None:
        """Toets s: eigen locator en vermogen, voor gebruik zonder Not1MM-plus."""

        def done(values: dict | None) -> None:
            if values is not None:
                self.set_own_station(values["grid"], values["power"])

        self.push_screen(StationScreen(self.own), done)

    def set_own_station(self, grid: str, power: str) -> None:
        self.own = {"grid": grid, "power": power}
        try:
            own_station.save(str(fsutils.HOME_PATH), grid, power)
        except OSError as error:
            self.log_info(f"Eigen station niet bewaard: {error}")
        own_station.apply(self, self.own, clear=True)
        text = f"Eigen station: locator {grid or 'leeg'}, vermogen {power or 'leeg'}."
        if own_station.from_master(self):
            text += " Nu gelden de gegevens uit Not1MM-plus."
        self.log_info(text)
        self._pending_refresh |= {"contest", "scoring"}

    def action_toggle_monitor(self) -> None:
        """Toets m (of klik in de voetregel): contest-monitor aan of uit."""
        if self.monitor is not None:
            self.monitor.stop()
            self.monitor = None
            self.log_info("Contest-monitor gestopt.")
            return
        self.start_monitor(os.environ.get("RENFIELD_MONITOR") or MONITOR_DEFAULT)

    def start_monitor(self, spec: str | None = None) -> None:
        """Contest-monitor (webpagina) als RENFIELD_MONITOR="host:poort" gezet is."""
        spec = spec if spec is not None else os.environ.get("RENFIELD_MONITOR", "")
        if not spec or self.monitor is not None:
            return
        host, _, port = spec.rpartition(":")
        try:
            from renfield_plus.monitor.server import MonitorServer  # pylint: disable=import-outside-toplevel

            server = MonitorServer(self, host or "127.0.0.1", int(port or 8100)).start()
        except Exception as error:  # pylint: disable=broad-exception-caught
            self.log_info(f"Contest-monitor start niet: {error!r}")
            return
        if server.error is not None:
            self.log_info(f"Contest-monitor start niet: {server.error}")
            return
        self.monitor = server
        shown = "localhost" if server.host in ("127.0.0.1", "0.0.0.0", "") else server.host
        lan = " (ook op het LAN: naam of IP van deze pc)" if server.host in ("0.0.0.0", "") else ""
        self.log_info(f"Contest-monitor: http://{shown}:{server.port}/{lan}")

    def _plus_title(self) -> None:
        self.title = "Renfield-plus"
        self._version_title = self.sub_title
        # Alles wat er na het opstarten is (Textual, plug-ins) hoeft de garbage
        # collector niet steeds opnieuw te doorlopen: scheelt pauzes van ~50 ms.
        gc.collect()
        gc.freeze()

    # ------------------------------------------------------------ ontvanger

    def start_receiver(self) -> None:
        if self._receiver is None or not self._receiver.is_alive():
            self._receiver = threading.Thread(
                target=self._receive_loop, name="renfield-plus-udp", daemon=True
            )
            self._receiver.start()

    def _receive_loop(self) -> None:
        """Lees de socket zo snel als pakketten binnenkomen; verwerkt niets zelf."""
        retry_at = 0.0
        while not self._plus_stop.is_set():
            if not getattr(self.network_socket, "online", True) and monotonic() >= retry_at:
                self.network_socket.join()  # misschien is het netwerk er inmiddels
                retry_at = monotonic() + 5
            try:
                payload = self.network_socket.recv(65535)
            except (TimeoutError, BlockingIOError):
                continue
            except OSError as error:
                if self._plus_stop.is_set():
                    return
                log.warning("recv: %s", error)
                self._plus_stop.wait(0.1)
                continue
            if not payload:
                continue
            if self.stations is not None:
                self.stations.from_lan(payload)
            try:
                self.inbox.put_nowait(payload)
            except queue.Full:
                self.dropped += 1  # de client stuurt het na 30 s opnieuw

    # -------------------------------------------------------------- schermlog

    def log_info(self, msg: str = "") -> None:
        """Regel voor het schermlog; getekend aan het eind van de tik (of meteen buiten een tik)."""
        self._log_buffer.append(msg)
        if not getattr(self, "_in_tick", False):
            self._flush_log()

    def _flush_log(self) -> None:
        if not self._log_buffer:
            return
        self._last_log = monotonic()
        lines, self._log_buffer = self._log_buffer[-LOG_LINES:], []
        widget = self.server_msg
        contents = getattr(widget, "contents", None)
        if not isinstance(contents, list) or not hasattr(widget, "update"):
            for line in lines:
                super().log_info(line)
            if isinstance(getattr(widget, "contents", None), list):
                del widget.contents[LOG_LINES:]
            return
        stamp = strftime("%H:%M:%S", gmtime())
        for line in lines:
            contents.insert(0, f"\\[{stamp}] {line}")
        del contents[LOG_LINES:]
        widget.update("\n".join(contents))

    # ------------------------------------------- statistieken en score

    def update_contacts_window(self) -> None:
        """Statistieken per band: uitgerekend in een achtergrond-thread."""
        self._request_scores()

    def update_scoring_window(self) -> None:
        """Punten, mults en score: uitgerekend in een achtergrond-thread."""
        self._request_scores()

    def _request_scores(self) -> None:
        if self._scores_busy:
            self._scores_again = True
            return
        self._scores_busy = True
        self._scores_again = False
        threading.Thread(
            target=self._compute_scores, args=(self.contest,), name="renfield-plus-score", daemon=True
        ).start()

    def _compute_scores(self, contest) -> None:
        """Achtergrond: statistieken en de plug-in-score met een eigen lezer."""
        stats, values, error = [], None, None
        reader = self.database.reader()
        try:
            stats = reader.get_statistics()
            if contest is not None:
                view = _ReaderApp(self, reader)
                values = (contest.get_points(view), contest.show_mults(view), contest.calc_score(view))
        except Exception as err:  # pylint: disable=broad-exception-caught
            log.exception("score uitrekenen")
            error = err
        finally:
            reader.close()
        try:
            self.call_from_thread(self._show_scores, stats, values, error)
        except Exception:  # pylint: disable=broad-exception-caught
            self._scores_busy = False  # app gestopt

    def _show_scores(self, stats, values, error) -> None:
        """Interface: de uitgerekende cijfers tonen (snel)."""
        self._scores_busy = False
        try:
            if error is not None:
                self.log_info(f"Fout bij score uitrekenen: {error!r}")
            else:
                self.monitor_scores = values
                self.contactsinfo.on_update(stats)
                self.scoringinfo.on_update(_ScoreView(values))
        finally:
            if self._scores_again:
                self._request_scores()

    # ------------------------------------------------------------ verwerking

    def _send(self, packet: dict) -> None:
        if self.stations is not None:
            self.stations.send(packet)
        try:
            self.network_socket.sendto(
                bytes(dumps(packet), encoding="ascii"),
                (self.MULTICAST_GROUP, self.MULTICAST_PORT),
            )
        except OSError as error:
            self.log_info(f"OSError: {error}")

    def _apply(self, outcome: Outcome) -> None:
        for line in outcome.messages:
            self.log_info(line)
        for packet in outcome.responses:
            self._send(packet)
        self._pending_refresh |= outcome.refresh

    def _take(self) -> list[bytes]:
        """Haal wat er klaarstaat uit de wachtrij (hooguit één batch)."""
        batch = []
        while len(batch) < MAX_PACKETS_PER_TICK:
            try:
                batch.append(self.inbox.get_nowait())
            except queue.Empty:
                break
        return batch

    def _handle_all(self, payloads: list[bytes]) -> list[Outcome]:
        """Verwerk een batch in één transactie; ACK's pas als die gecommit is.

        Mislukt de batch als geheel, dan opnieuw één voor één (elk een eigen
        transactie): writes zijn idempotent op ``ID``.
        """
        handle = self.handler.handle
        batch = getattr(self.database, "batch", None)
        if batch is None or len(payloads) < 2:
            return [handle(p) for p in payloads]
        try:
            with batch():
                return [handle(p) for p in payloads]
        except Exception as error:  # pylint: disable=broad-exception-caught
            log.warning("Batch van %s pakketten mislukt (%r); nu één voor één", len(payloads), error)
            return [handle(p) for p in payloads]

    def server_message(self) -> None:
        """Elke 0,2 s (timer van het origineel): verwerk wat de ontvanger klaarzette."""
        self._in_tick = True
        refreshed = False
        try:
            if not hasattr(self, "inbox"):
                self._setup_plus()
            deadline = monotonic() + TICK_BUDGET
            while True:
                payloads = self._take()
                if not payloads:
                    break
                try:
                    outcomes = self._handle_all(payloads)
                except Exception as error:  # pylint: disable=broad-exception-caught
                    log.exception("server_message")
                    self.log_info(f"Interne fout: {error!r}")
                    outcomes = []
                for outcome in outcomes:
                    if outcome is not None:
                        self._apply(outcome)
                if monotonic() >= deadline:
                    break
            if self.dropped:
                self.log_info(f"Wachtrij vol: {self.dropped} pakketten weggegooid (clients sturen opnieuw)")
                self.dropped = 0
            self._check_network()
            self._tell_stations()
            if self.resume is not None:
                for line in self.resume.check():
                    self.log_info(line)
            refreshed = self._refresh_if_due()
        finally:
            self._in_tick = False
        if not refreshed and monotonic() - self._last_log >= LOG_INTERVAL:
            self._flush_log()

    def _check_network(self) -> None:
        """Meld het als er geen netwerk is, en als het er weer is."""
        online = getattr(self.network_socket, "online", True)
        if online == self._network_told:
            return
        self._network_told = online
        if online:
            self.log_info("Netwerk gevonden: Not1MM-plus kan verbinden.")
            return
        where = "" if self.INTERFACE_IP == "0.0.0.0" else f" op {self.INTERFACE_IP}"
        self.log_info(
            f"Geen netwerk{where}: Not1MM-plus op andere pc's kan niet verbinden. "
            "Ik probeer het elke 5 seconden opnieuw."
        )

    def _refresh_if_due(self, force: bool = False) -> bool:
        """Ververs de widgets als het tijd is; True als er iets getekend is."""
        if not self._pending_refresh:
            return False
        now = monotonic()
        if not force and now - self._last_refresh < REFRESH_INTERVAL:
            return False
        names, self._pending_refresh = self._pending_refresh, set()
        self._last_refresh = now
        if names & {"contacts", "scoring"}:
            # statistieken en score samen, in één achtergrondberekening
            names = (names - {"scoring"}) | {"contacts"}
        for name in ("contest", "contacts", "operators"):
            if name in names:
                try:
                    getattr(self, _REFRESH[name])()
                except Exception as error:  # pylint: disable=broad-exception-caught
                    log.exception("verversen %s", name)
                    self.log_info(f"Fout bij verversen {name}: {error!r}")
        return True
