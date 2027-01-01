"""SafeDataBase: veilige drop-in vervanger voor renfield.lib.database.DataBase.

Verschillen met het origineel:

* Alle queries gebruiken ``?``-placeholders (geen SQL-injectie via UDP-pakketten).
* ``log_contact``, ``change_contact`` en ``delete_contact`` geven ``True`` of
  ``False`` terug, zodat de aanroeper pas na succes een ACK stuurt.
* Opslaan is een echte upsert op ``ID``. De primary key ``(TS, Call)`` van het
  origineel is vervangen door een unieke index op ``ID``, zodat twee QSO's met
  dezelfde call in dezelfde seconde niet meer stil verdwijnen.
* Onbekende velden in een pakket worden genegeerd in plaats van de write te laten
  mislukken.
* WAL-modus en indexen voor snellere en gelijktijdige toegang.
* Eén langlevende verbinding in plaats van een nieuwe per query.
* ``batch()``: meerdere writes in één transactie (fase 2); de aanroeper stuurt
  de ACK's pas na de commit.
* Een leescache voor de kleine tel-queries (``_one``, ``exec_sql`` en
  ``get_statistics``) die bij elke write leeggemaakt wordt: score en statistieken
  worden zo niet steeds opnieuw uit de hele tabel berekend zolang er niets
  veranderd is.

Methoden die hier niet overschreven worden (``exec_sql``, ``exec_sql_mult``,
``seed_sn``, ``wipe_sn_table``, ``create_sn_table``) worden van het origineel
geërfd; ``tests/test_upstream_drift.py`` waarschuwt als upstream er nieuwe bij
krijgt.
"""

from __future__ import annotations

import logging
import os
import shutil
import sqlite3
import threading
import uuid
from contextlib import closing, contextmanager, suppress

from renfield.lib.database import DataBase

log = logging.getLogger("renfield_plus.db")

LEGACY_NULL_ID = "0" * 32
# Leescache: maximaal zoveel resultaten; daarboven wordt hij geleegd.
CACHE_LIMIT = 4096


TEST_ID = "n1mmtest-"


class BatchAborted(sqlite3.Error):
    """SQLite heeft de lopende batch-transactie zelf afgebroken."""

DXLOG_SCHEMA = (
    "CREATE TABLE IF NOT EXISTS DXLOG ("
    "TS DATETIME NOT NULL, "
    "Call VARCHAR(15) NOT NULL, "
    "Freq DOUBLE NULL, "
    "QSXFreq DOUBLE NULL DEFAULT 0, "
    "Mode VARCHAR(6) DEFAULT '', "
    "ContestName VARCHAR(10) DEFAULT 'NORMAL', "
    "SNT VARCHAR(10) DEFAULT '', "
    "RCV VARCHAR(15) DEFAULT '', "
    "CountryPrefix VARCHAR(8) DEFAULT '', "
    "StationPrefix VARCHAR(15) DEFAULT '', "
    "QTH VARCHAR(25) DEFAULT '', "
    "Name VARCHAR(20) DEFAULT '', "
    "Comment VARCHAR(60) DEFAULT '', "
    "NR INTEGER DEFAULT 0, "
    "Sect VARCHAR(8) DEFAULT '', "
    "Prec VARCHAR(1) DEFAULT '', "
    "CK TINYINT DEFAULT 0, "
    "ZN TINYINT DEFAULT 0, "
    "SentNr INTEGER DEFAULT 0, "
    "Points INTEGER DEFAULT 0, "
    "IsMultiplier1 TINYINT DEFAULT 0, "
    "IsMultiplier2 INTEGER DEFAULT 0, "
    "Power VARCHAR(8) DEFAULT '', "
    "Band FLOAT NULL DEFAULT 0, "
    "WPXPrefix VARCHAR(8) DEFAULT '', "
    "Exchange1 VARCHAR(20) DEFAULT '', "
    "RadioNR TINYINT DEFAULT 1, "
    "ContestNR INTEGER, "
    "isMultiplier3 INTEGER DEFAULT 0, "
    "MiscText VARCHAR(20) DEFAULT '', "
    "IsRunQSO TINYINT(1) DEFAULT 0, "
    "ContactType VARCHAR(1) DEFAULT '', "
    "Run1Run2 TINYINT NOT NULL DEFAULT 0, "
    "GridSquare VARCHAR(6) DEFAULT '', "
    "Operator VARCHAR(20) DEFAULT '', "
    "Continent VARCHAR(2) DEFAULT '', "
    "RoverLocation VARCHAR(10) DEFAULT '', "
    "RadioInterfaced INTEGER, "
    "NetworkedCompNr INTEGER, "
    "NetBiosName varchar (255), "
    "IsOriginal Boolean, "
    "ID TEXT(32) NOT NULL UNIQUE, "
    "CLAIMEDQSO INTEGER DEFAULT 1, "
    "Dirty INTEGER DEFAULT 1"
    ");"
)

# Welk nummer op welke aanvraag is gegeven, voor als een werkplek dezelfde aanvraag herhaalt.
SN_REQUEST_SCHEMA = (
    "CREATE TABLE IF NOT EXISTS SN_REQUEST ("
    "ID TEXT NOT NULL PRIMARY KEY, SerialNumber INTEGER NOT NULL);"
)

DXLOG_INDEXES = (
    "CREATE INDEX IF NOT EXISTS idx_dxlog_contest_call "
    "ON DXLOG(ContestName COLLATE NOCASE, Call, Band);",
    "CREATE INDEX IF NOT EXISTS idx_dxlog_contest_ts "
    "ON DXLOG(ContestName COLLATE NOCASE, TS);",
)

# S608 (SQL met f-strings) staat in ruff aan. Waar het hier toch een f-string is,
# gaat het om vaste tekst (_C), kolomnamen uit het schema (_columns) of een getal
# dat vooraf gecontroleerd is; waarden gaan altijd via ?. Die regels hebben noqa.
_C = "ContestName = ? COLLATE NOCASE"
# Voor de telling zijn LSB en USB dezelfde mode.
MODE_GROUP = "CASE WHEN Mode IN ('LSB', 'USB', 'SSB', 'PH') THEN 'SSB' ELSE Mode END"


class SafeDataBase(DataBase):
    """DataBase met geparametriseerde SQL en betrouwbare schrijfresultaten."""

    current_contest = ""
    # Dupe-regel van de contest: 1 per contest, 2 per band, 3 per band en mode. Bij een andere
    # waarde (geen regel, of per tijdvak) tellen alle QSO's.
    dupe_type = 4
    # Bij dupe-regel 5 (eigen regel van de contest): SQL waarover een QSO één keer telt.
    dupe_scope = ""

    # ------------------------------------------------------------------ setup

    def __init__(self, database: str, app_data_dir: str):  # pylint: disable=super-init-not-called
        self.app_data_dir = app_data_dir
        self.database = app_data_dir + "/" + database
        self.current_contest = ""
        self._columns: dict[str, str] = {}
        self._lock = threading.RLock()
        self._conn: sqlite3.Connection | None = None
        self._in_batch = False
        self._cache: dict = {}
        self.create_dxlog_table()
        self.create_sn_table()

    # ------------------------------------------------------- verbinding

    def _connection(self) -> sqlite3.Connection:
        """De langlevende verbinding (autocommit; transacties gaan expliciet)."""
        if self._conn is None:
            conn = sqlite3.connect(self.database, timeout=10, check_same_thread=False)
            conn.isolation_level = None
            conn.execute("PRAGMA synchronous=NORMAL")
            conn.row_factory = self.row_factory
            self._conn = conn
        return self._conn

    def reader(self) -> SafeDataBase:
        """Een losse lezer op hetzelfde bestand, met een eigen verbinding en cache.

        Voor de achtergrond-thread die statistieken en score uitrekent: WAL laat
        lezen naast schrijven toe, dus de interface hoeft niet op die (op een
        grote database trage) queries te wachten. Na gebruik ``close()``.
        """
        other = object.__new__(type(self))
        other.app_data_dir = self.app_data_dir
        other.database = self.database
        other.current_contest = self.current_contest
        other.dupe_type = self.dupe_type
        other.dupe_scope = self.dupe_scope
        other._columns = dict(self._columns)
        other._lock = threading.RLock()
        other._conn = None
        other._in_batch = False
        other._cache = {}
        return other

    def close(self) -> None:
        """Sluit de langlevende verbinding (ze gaat vanzelf weer open)."""
        with self._lock:
            if self._conn is not None:
                self._conn.close()
                self._conn = None
            self._cache.clear()

    def _invalidate(self) -> None:
        self._cache.clear()

    def _cached(self, key, compute):
        """Uit de leescache, of uitrekenen en bewaren. Geeft een kopie terug."""
        with self._lock:
            if key in self._cache:
                value = self._cache[key]
            else:
                value = compute()
                if len(self._cache) >= CACHE_LIMIT:
                    self._cache.clear()
                self._cache[key] = value
        if isinstance(value, dict):
            return dict(value)
        if isinstance(value, list):
            return list(value)
        return value

    @contextmanager
    def _write(self):
        """Een write: in een batch zonder eigen commit, anders een eigen transactie."""
        with self._lock:
            conn = self._connection()
            try:
                if self._in_batch:
                    yield conn
                    if not conn.in_transaction:
                        raise BatchAborted("transactie afgebroken door SQLite")
                    return
                conn.execute("BEGIN IMMEDIATE")
                try:
                    yield conn
                    conn.execute("COMMIT")
                except BaseException:
                    if conn.in_transaction:
                        conn.execute("ROLLBACK")
                    raise
            finally:
                self._invalidate()

    @contextmanager
    def batch(self):
        """Alle writes binnen dit blok in één transactie.

        Gaat de commit mis (of breekt SQLite de transactie halverwege af), dan
        komt er een uitzondering en is niets van de batch opgeslagen, of een
        deel in losse transacties: de aanroeper verwerkt de pakketten dan opnieuw
        één voor één (alle writes zijn idempotent op ``ID``) en stuurt pas daarna
        ACK's.
        """
        with self._lock:
            if self._in_batch:
                yield
                return
            conn = self._connection()
            conn.execute("BEGIN IMMEDIATE")
            self._in_batch = True
            try:
                yield
                if not conn.in_transaction:
                    raise BatchAborted("transactie afgebroken door SQLite")
                conn.execute("COMMIT")
            except BaseException:
                if conn.in_transaction:
                    with suppress(sqlite3.Error):
                        conn.execute("ROLLBACK")
                raise
            finally:
                self._in_batch = False
                self._invalidate()

    def reset_database(self):
        """Wis de database: tabellen weggooien en opnieuw maken.

        Niet het bestand verwijderen: op Windows lukt dat niet zolang er nog een
        verbinding open is, en dan bleef de oude log stil staan.
        """
        log.info("Resetting database: %s", self.database)
        self.close()
        with closing(sqlite3.connect(self.database, timeout=10)) as conn:
            conn.isolation_level = None
            conn.execute("DROP TABLE IF EXISTS DXLOG")
            conn.execute("DROP TABLE IF EXISTS SN")
            conn.execute("DROP TABLE IF EXISTS SN_REQUEST")
            conn.execute("VACUUM")
        self.create_dxlog_table()
        self.create_sn_table()

    def create_dxlog_table(self) -> None:
        """Maak de DXLOG-tabel (en migreer een oude database indien nodig)."""
        try:
            with closing(sqlite3.connect(self.database, timeout=10)) as conn:
                conn.isolation_level = None
                conn.execute("PRAGMA journal_mode=WAL")
                exists = conn.execute(
                    "select 1 from sqlite_master where type='table' and name='DXLOG'"
                ).fetchone()
                if exists and self._is_legacy(conn):
                    self._migrate_legacy(conn)
                conn.execute(DXLOG_SCHEMA)
                for statement in DXLOG_INDEXES:
                    conn.execute(statement)
            self._load_columns()
        except sqlite3.Error as exception:
            log.error("create_dxlog_table: %s", exception)

    @staticmethod
    def _is_legacy(conn: sqlite3.Connection) -> bool:
        """Het oude schema heeft PRIMARY KEY (TS, Call)."""
        return any(col[5] for col in conn.execute("PRAGMA table_info(DXLOG)"))

    def _migrate_legacy(self, conn: sqlite3.Connection) -> None:
        """Bouw de tabel om naar het nieuwe schema, met een back-up vooraf."""
        backup = self.database + ".pre-plus.bak"
        has_rows = conn.execute("select count(*) from DXLOG").fetchone()[0] > 0
        if has_rows and not os.path.exists(backup):
            conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")
            shutil.copy2(self.database, backup)
            log.warning("Back-up van oude database: %s", backup)
        old_cols = [c[1] for c in conn.execute("PRAGMA table_info(DXLOG)")]
        conn.execute("BEGIN IMMEDIATE")
        try:
            conn.execute("ALTER TABLE DXLOG RENAME TO DXLOG_OLD")
            conn.execute(DXLOG_SCHEMA)
            new_cols = {c[1].lower() for c in conn.execute("PRAGMA table_info(DXLOG)")}
            shared = [c for c in old_cols if c.lower() in new_cols and c.lower() != "id"]
            names = ", ".join(shared)
            fresh_id = (
                f"CASE WHEN ID IS NULL OR ID = '' OR ID = '{LEGACY_NULL_ID}' "
                "THEN lower(hex(randomblob(16))) ELSE ID END"
            )
            before = conn.execute("select count(*) from DXLOG_OLD").fetchone()[0]
            conn.execute(
                f"INSERT OR IGNORE INTO DXLOG ({names}, ID) "  # noqa: S608
                f"SELECT {names}, {fresh_id} FROM DXLOG_OLD ORDER BY rowid"
            )
            after = conn.execute("select count(*) from DXLOG").fetchone()[0]
            conn.execute("DROP TABLE DXLOG_OLD")
            conn.execute("COMMIT")
        except sqlite3.Error:
            conn.execute("ROLLBACK")
            raise
        log.warning("Migratie klaar: %s van %s QSO's overgenomen", after, before)

    def _load_columns(self) -> None:
        with closing(sqlite3.connect(self.database, timeout=10)) as conn:
            self._columns = {
                c[1].lower(): c[1] for c in conn.execute("PRAGMA table_info(DXLOG)")
            }

    # --------------------------------------------------------------- helpers

    def _one_uncached(self, sql: str, params: tuple = (), default=None):
        try:
            with self._lock:
                return self._connection().execute(sql, params).fetchone()
        except sqlite3.Error as exception:
            log.error("%s", exception)
            return {} if default is None else default

    def _one(self, sql: str, params: tuple = (), default=None):
        return self._cached(("one", sql, params), lambda: self._one_uncached(sql, params, default))

    def _many(self, sql: str, params: tuple = (), default=()):
        try:
            with self._lock:
                return self._connection().execute(sql, params).fetchall()
        except sqlite3.Error as exception:
            log.error("%s", exception)
            return default

    def exec_sql(self, query: str) -> dict:
        """Losse query van een plug-in (scoring), één rij; gecachet tot de volgende write."""

        def run():
            try:
                with self._lock:
                    return self._connection().execute(query).fetchone()
            except sqlite3.OperationalError as exception:
                log.error("exec_sql: %s", exception)
                return {}

        return self._cached(("exec", query), run)

    def exec_sql_mult(self, query: str) -> list:
        """Losse query van een plug-in, alle rijen (niet gecachet: kan groot zijn)."""
        try:
            with self._lock:
                return self._connection().execute(query).fetchall()
        except sqlite3.OperationalError as exception:
            log.error("exec_sql_mult: %s", exception)
            return []

    def _clean(self, contact: dict) -> dict:
        """Houd alleen bekende kolommen over, met de juiste schrijfwijze."""
        cleaned = {}
        for key, value in contact.items():
            column = self._columns.get(str(key).lower())
            if column is None:
                continue
            if isinstance(value, bool):
                value = int(value)
            elif isinstance(value, (dict, list)):
                continue
            cleaned[column] = value
        return cleaned

    # ----------------------------------------------------------------- write

    def log_contact(self, contact: dict) -> bool:
        """Sla een contact op (upsert op ID). True als het is opgeslagen."""
        record = self._clean(contact)
        if not record.get("ID"):
            record["ID"] = uuid.uuid4().hex
        columns = list(record)
        updates = ", ".join(f"{c} = excluded.{c}" for c in columns if c != "ID")
        sql = (
            f"INSERT INTO DXLOG ({', '.join(columns)}) "  # noqa: S608
            f"VALUES ({', '.join('?' for _ in columns)}) "
            f"ON CONFLICT(ID) DO UPDATE SET {updates};"
            if updates
            else f"INSERT OR IGNORE INTO DXLOG ({', '.join(columns)}) "  # noqa: S608
            f"VALUES ({', '.join('?' for _ in columns)});"
        )
        try:
            with self._write() as conn:
                conn.execute(sql, tuple(record[c] for c in columns))
            return True
        except BatchAborted:
            raise
        except sqlite3.Error as exception:
            log.error("log_contact: %s", exception)
            return False

    def change_contact(self, qso: dict) -> bool:
        """Wijzig een contact; bestaat het nog niet, dan wordt het toegevoegd."""
        record = self._clean(qso)
        unique_id = record.pop("ID", None)
        if not unique_id:
            log.error("change_contact: geen ID in contact")
            return False
        try:
            with self._write() as conn:
                if record:
                    sets = ", ".join(f"{c} = ?" for c in record)
                    cur = conn.execute(
                        f"UPDATE DXLOG SET {sets} WHERE ID = ?;",  # noqa: S608
                        (*record.values(), unique_id),
                    )
                    found = cur.rowcount > 0
                else:
                    found = conn.execute(
                        "select 1 from DXLOG where ID = ?", (unique_id,)
                    ).fetchone() is not None
            if found:
                return True
        except BatchAborted:
            raise
        except sqlite3.Error as exception:
            log.error("change_contact: %s", exception)
            return False
        return self.log_contact({**record, "ID": unique_id})

    def delete_contact(self, unique_id: str) -> bool:
        """Verwijder een contact. Verwijderen van iets dat er niet is telt als gelukt."""
        if not unique_id:
            return False
        try:
            with self._write() as conn:
                conn.execute("DELETE FROM DXLOG WHERE ID = ?;", (unique_id,))
            return True
        except BatchAborted:
            raise
        except sqlite3.Error as exception:
            log.error("delete_contact: %s", exception)
            return False

    def delete_test_contacts(self) -> None:
        """Wis de proef-QSO's van ``--n1mm-test`` (te herkennen aan hun ID)."""
        with self._write() as conn:
            conn.execute("DELETE FROM DXLOG WHERE ID LIKE ?;", (TEST_ID + "%",))

    def get_next_sn(self, call: str, request: str | None = None) -> int | None:
        """Geef het volgende serienummer (atomair).

        Not1MM-plus herhaalt een aanvraag (``request``) tot er antwoord is. Dezelfde aanvraag
        krijgt hetzelfde nummer, ook na een herstart; anders zouden er nummers verdwijnen.
        """
        if not isinstance(call, str) or len(call) == 0:
            return None
        call = call.upper()
        try:
            with self._write() as conn:
                if request:
                    conn.execute(SN_REQUEST_SCHEMA)
                    given = conn.execute(
                        "select SerialNumber from SN_REQUEST where ID = ?", (request,)
                    ).fetchone()
                    if given:
                        return given["SerialNumber"]
                known = conn.execute(
                    "select count(*) as n from SN where Call = ?", (call,)
                ).fetchone()["n"]
                highest = (
                    conn.execute("select max(SerialNumber) as m from SN").fetchone()["m"] or 0
                ) + 1
                if known == 0:
                    conn.execute(
                        "insert into SN (SerialNumber, Call) values (?, ?)", (highest, call)
                    )
                else:
                    conn.execute(
                        "update SN set SerialNumber = ? where Call = ?", (highest, call)
                    )
                if request:
                    conn.execute(
                        "insert into SN_REQUEST (ID, SerialNumber) values (?, ?)",
                        (request, highest),
                    )
            return highest
        except BatchAborted:
            raise
        except sqlite3.Error as exception:
            log.error("get_next_sn: %s", exception)
            return None

    def last_serial(self) -> int:
        """Het laatst uitgegeven volgnummer, 0 als er nog geen is."""
        return self._one_uncached("select max(SerialNumber) as m from SN;").get("m") or 0

    def count_all(self) -> int:
        """Alle QSO's in het log, van elke contest."""
        return self._one_uncached("select count(*) as n from DXLOG;").get("n") or 0

    # ------------------------------------------------------------ plain reads

    def fetch_all_contacts_asc(self) -> list:
        return self._many(
            f"select * from dxlog where {_C} order by TS ASC;", (self.current_contest,)  # noqa: S608
        )

    def fetch_all_contacts_scored(self) -> list:
        """Alle QSO's op volgorde van tijd, met in ``Scored`` de punten zoals de score ze telt."""
        return self._many(
            f"select *, {self._scoring_points()} as Scored from dxlog "  # noqa: S608
            f"where {_C} order by TS, rowid;",
            (self.current_contest,),
        )

    def fetch_all_contacts_desc(self) -> list:
        return self._many(
            f"select * from dxlog where {_C} order by TS desc;", (self.current_contest,)  # noqa: S608
        )

    def fetch_last_contact(self) -> dict:
        return self._one("select * from dxlog order by ts desc;")

    def fetch_contact_by_uuid(self, uuid: str) -> dict:  # pylint: disable=redefined-outer-name
        return self._one("select * from dxlog where ID = ?;", (uuid,))

    def fetch_like_calls(self, call: str) -> list:
        return self._many(
            f"select * from dxlog where call like ? and {_C} order by TS ASC;",  # noqa: S608
            (f"%{call}%", self.current_contest),
        )

    def fetch_mult_count(self, mult: int) -> dict:
        """Aantal QSO's met IsMultiplier<mult> = 1 (mult is 1, 2 of 3)."""
        try:
            number = int(mult)
        except (TypeError, ValueError):
            return {}
        if number not in (1, 2, 3):
            return {}
        return self._one(
            f"select count(*) as count from dxlog where IsMultiplier{number} = 1 and {_C};",  # noqa: S608
            (self.current_contest,),
        )

    def get_ops(self) -> list:
        return self._many(
            f"select DISTINCT(Operator) from DXLOG where {_C};", (self.current_contest,)  # noqa: S608
        )

    def get_calls_and_bands(self) -> dict:
        rows = self._many(
            f"select call, band from DXLOG where {_C} order by rowid;", (self.current_contest,)  # noqa: S608
        )
        return self._group_bands(rows)

    def get_like_calls_and_bands(self, call: str) -> dict:
        rows = self._many(
            f"select call, band from DXLOG where call like ? and {_C} order by rowid;",  # noqa: S608
            (f"%{call}%", self.current_contest),
        )
        return self._group_bands(rows)

    @staticmethod
    def _group_bands(rows) -> dict:
        worked: dict = {}
        for row in rows:
            worked.setdefault(row.get("Call"), []).append(row["Band"])
        return worked

    def _dupe_scope(self) -> str | None:
        """SQL waarover een QSO één keer telt; None als elk QSO telt."""
        if self.dupe_type == 5 and self.dupe_scope:
            return self.dupe_scope
        return {
            1: "Call",
            2: "Call, Band",
            3: f"Call, Band, {MODE_GROUP}",
        }.get(self.dupe_type)

    def scoring_order(self) -> str:
        """SQL: 1 voor het QSO dat telt, 2 en hoger voor de dupes ervan."""
        scope = self._dupe_scope()
        if scope is None:
            return "1"
        return f"row_number() OVER (PARTITION BY {scope} ORDER BY Points = 0, TS, rowid)"

    def _scoring_points(self) -> str:
        """SQL voor de punten van een QSO, met 0 voor een dupe tussen werkplekken.

        Een werkplek geeft zijn eigen dupes al 0 punten, maar kent het log van de andere
        niet. Per station (per band, per mode) telt daarom alleen het eerste QSO waar
        punten voor zijn.
        """
        if self._dupe_scope() is None:
            return "Points"
        return f"CASE WHEN {self.scoring_order()} = 1 THEN Points ELSE 0 END"

    def fetch_points(self) -> dict:
        """Som van de punten; een dupe tussen twee werkplekken telt één keer."""
        return self._one(
            f"select sum(scored) as Points from "  # noqa: S608
            f"(select {self._scoring_points()} as scored from dxlog where {_C});",
            (self.current_contest,),
        )

    def get_statistics(self) -> list:
        query = f"""select
                    Band,
                    count(*) as QSO,
                    sum(sortedmode.mode == 'CW') as CW,
                    sum(sortedmode.mode == 'PH') as PH,
                    sum(sortedmode.mode == 'DI') as DI,
                    sum(Points) as Points
                from (
                    select
                        Band,
                        {self._scoring_points()} as Points,
                        CASE
                            WHEN Mode IN ('LSB','USB','SSB','FM','AM') THEN 'PH'
                            WHEN Mode IN ('CW','CW-R') THEN 'CW'
                            WHEN Mode In ('FT8','FT4','RTTY','PSK31','FSK441','MSK144','JT65','JT9','Q65', 'PKTUSB', 'PKTLSB') THEN 'DI'
                            ELSE 'OTHER'
                        END mode
                    from DXLOG
                    where {_C}
                    ) as sortedmode
                GROUP by Band
                ORDER by Band;"""  # noqa: S608
        def run():
            try:
                with self._lock:
                    conn = self._connection()
                    conn.row_factory = None
                    try:
                        return conn.execute(query, (self.current_contest,)).fetchall()
                    finally:
                        conn.row_factory = self.row_factory
            except sqlite3.Error as exception:
                log.error("get_statistics: %s", exception)
                return []

        return self._cached(("stats", self.current_contest, self.dupe_type, self.dupe_scope), run)


def _install_simple_queries() -> None:
    """Genereer de eenvoudige tel-queries; elk gebruikt ``?``-placeholders.

    Elke regel: (methodenaam, SQL met {C} voor het contestfilter, functie die uit
    de argumenten de parameters in SQL-volgorde haalt). De parameternamen van de
    lambda's zijn gelijk aan die van het origineel.
    """

    simple = [
        ("fetch_cqzn_exists", "select count(*) as zn_count from dxlog where {C} and ZN = ?;", lambda number: (number,)),
        ("fetch_zn_band_count", "select count(DISTINCT(ZN || ':' || Band)) as zb_count from dxlog where {C};", lambda: ()),
        ("fetch_zn_band_mode_count", "select count(DISTINCT(ZN || ':' || Band || ':' || Mode)) as zbm_count from dxlog where {C};", lambda: ()),
        ("fetch_country_band_count", "select count(DISTINCT(CountryPrefix || ':' || Band)) as cb_count from dxlog where {C};", lambda: ()),
        ("fetch_country_count", "select count(DISTINCT(CountryPrefix)) as dxcc_count from dxlog where {C};", lambda: ()),
        ("fetch_exchange1_unique_count", "select count(DISTINCT(Exchange1)) as exch1_count from dxlog where Exchange1 != '' and {C};", lambda: ()),
        ("fetch_arrldx_country_band_count", "select count(DISTINCT(CountryPrefix || ':' || Band)) as cb_count from dxlog where {C} and points = 3;", lambda: ()),
        ("fetch_arrldx_state_prov_count", "select count(DISTINCT(NR || ':' || Band)) as cb_count from dxlog where {C} and points = 3;", lambda: ()),
        ("fetch_nr_count", "select count(DISTINCT NR) as nr_count from dxlog where {C};", lambda: ()),
        ("fetch_nr_exists", "select count(*) as nr_count from dxlog where NR = ? and {C};", lambda number: (number,)),
        ("fetch_call_exists", "select count(*) as call_count from dxlog where Call = ? and {C};", lambda call: (call,)),
        ("fetch_nr_exists_before_me", "select count(*) as nr_count from dxlog where TS < ? and NR = ? and {C};", lambda number, time_stamp: (time_stamp, number)),
        ("fetch_call_count", "select count(DISTINCT Call) as call_count from dxlog where {C};", lambda: ()),
        ("fetch_wpx_count", "select count(DISTINCT WPXPrefix) as wpx_count from dxlog where {C};", lambda: ()),
        ("fetch_dxcc_exists", "select count(*) as dxcc_count from dxlog where CountryPrefix = ? and {C};", lambda dxcc: (dxcc,)),
        ("fetch_dxcc_exists_before_me", "select count(*) as dxcc_count from dxlog where TS < ? and CountryPrefix = ? and {C};", lambda dxcc, time_stamp: (time_stamp, dxcc)),
        ("fetch_wpx_exists", "select count(*) as wpx_count from dxlog where WPXPrefix = ? and {C};", lambda wpx: (wpx,)),
        ("fetch_wpx_exists_before_me", "select count(*) as wpx_count from dxlog where TS < ? and WPXPrefix = ? and {C};", lambda wpx, time_stamp: (time_stamp, wpx)),
        ("fetch_sect_band_exists", "select count(*) as sect_count from dxlog where Sect = ? and Band = ? and {C};", lambda sect, band: (sect, band)),
        ("fetch_sect_exists", "select count(*) as sect_count from dxlog where Sect = ? and {C};", lambda sect: (sect,)),
        ("fetch_sect_exists_before_me", "select count(*) as sect_count from dxlog where TS < ? and Sect = ? and {C};", lambda sec, time_stamp: (time_stamp, sec)),
        ("fetch_section_band_count", "select count(DISTINCT(Sect || ':' || Band)) as sb_count from dxlog where {C};", lambda: ()),
        ("fetch_section_band_count_nodx", "select count(DISTINCT(Sect || ':' || Band)) as sb_count from dxlog where {C} and Sect != 'DX';", lambda: ()),
        ("check_dupe_on_band_mode", "select count(*) as isdupe from dxlog where Call = ? and Mode = ? and Band = ? and {C};", lambda call, band, mode: (call, mode, band)),
        ("check_dupe_on_band", "select count(*) as isdupe from dxlog where Call = ? and Band = ? and {C};", lambda call, band: (call, band)),
        ("check_dupe", "select count(*) as isdupe from dxlog where Call = ? and {C};", lambda call: (call,)),
        ("fetch_qso_count", "select count(*) as qsos from dxlog where {C};", lambda: ()),
        ("get_unique_band_and_mode", "select count(DISTINCT(band || ':' || mode)) as mult from dxlog where {C};", lambda: ()),
        ("get_serial", "select max(SentNR) + 1 as serial_nr from DXLOG where {C};", lambda: ()),
        (
            "check_dupe_on_period_1_mode",
            "select count(*) as isdupe from dxlog where Call = ? and Mode = ? and Band = ? and {C} AND TS >= ? AND TS <= ?;",
            lambda call, band, mode, contest_start_time, contest_time_period_1: (
                call, mode, band, contest_start_time, contest_time_period_1,
            ),
        ),
        (
            "check_dupe_on_period_2_mode",
            "select count(*) as isdupe from dxlog where Call = ? and Mode = ? and Band = ? and {C} AND TS >= ? AND TS <= ?;",
            lambda call, band, mode, contest_start_time, contest_time_period_1, contest_time_period_2: (
                call, mode, band, contest_time_period_1, contest_time_period_2,
            ),
        ),
        (
            "check_dupe_on_period_3_mode",
            "select count(*) as isdupe from dxlog where Call = ? and Mode = ? and Band = ? and {C} AND TS >= ? AND TS <= ?;",
            lambda call, band, mode, contest_start_time, contest_time_period_2, contest_time_period_3: (
                call, mode, band, contest_time_period_2, contest_time_period_3,
            ),
        ),
    ]

    for name, sql, argfn in simple:
        setattr(SafeDataBase, name, _make_with_contest(name, sql, argfn))


def _make_with_contest(name, sql, argfn):
    """Maak een methode die de contestnaam op de plek van {C} in de SQL invult.

    De SQL bevat precies één {C}; de overige ``?`` staan ervoor of erna. Daarom
    wordt de SQL gesplitst en de parameters op de juiste positie gevoegd.
    """
    before, after = sql.split("{C}")
    n_before = before.count("?")
    statement = before + _C + after

    def method(self, *args, **kwargs):
        params = tuple(argfn(*args, **kwargs))
        ordered = params[:n_before] + (self.current_contest,) + params[n_before:]
        return self._one(statement, ordered)

    method.__name__ = name
    method.__qualname__ = f"SafeDataBase.{name}"
    return method


_install_simple_queries()
