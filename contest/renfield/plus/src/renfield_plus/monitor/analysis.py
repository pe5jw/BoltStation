"""Analyse van het lopende log: per uur, operator, werkplek en band, met pauzes en bandwissels.

Alles komt uit het gezamenlijke log en volgt dezelfde telling als de score: een dupe tussen
werkplekken geeft 0 punten, en een multiplier hoort bij het QSO dat hem als eerste binnenhaalde.
De pagina vraagt dit om de paar seconden op; de rijen worden daarom even bewaard, ook als er
meer schermen meekijken.
"""

from __future__ import annotations

import threading
from collections import Counter
from datetime import datetime, timedelta
from time import monotonic

from renfield.lib.ham_utility import mhz_to_band

from renfield_plus import scoring
from renfield_plus.db import _C

from . import geo
from .data import MonitorData, _fmt, _parse, _snapshot

PAUSE = timedelta(minutes=30)  # langer stil is een pauze, en telt niet als actieve tijd
MAX_HOURS = 24 * 7
KEEP = 4.0  # s: zo lang gelden de opgehaalde rijen; bij een groot log langer (KEEP_FACTOR)
KEEP_FACTOR = 20
FILTERS = ("station", "operator", "band", "mode")
_PHONE = {"SSB", "USB", "LSB", "AM", "FM", "PH"}


def _band(value) -> str:
    try:
        return mhz_to_band(float(value)) or str(value)
    except (TypeError, ValueError):
        return str(value or "?")


def _mode(value) -> str:
    mode = str(value or "").upper()
    if mode in _PHONE:
        return "SSB"
    return "CW" if mode.startswith("CW") else "Digi"


class _Reader:
    """De app met een eigen databaselezer, zoals de multiplierregels hem verwachten."""

    def __init__(self, app, database):
        self._app, self.database = app, database

    def __getattr__(self, name):
        return getattr(self._app, name)


def best_hour(times: list[datetime]) -> tuple[int, datetime | None]:
    """De meeste QSO's in 60 minuten achter elkaar, en wanneer die begonnen."""
    best, start, begin = 0, None, 0
    for end, moment in enumerate(times):
        while moment - times[begin] >= timedelta(hours=1):
            begin += 1
        if end - begin + 1 > best:
            best, start = end - begin + 1, times[begin]
    return best, start


def figures(rows: list[dict], now: datetime) -> dict:
    """De cijfers van een groep QSO's (op volgorde van tijd)."""
    times = [row["time"] for row in rows]
    gaps = [b - a for a, b in zip(times, times[1:], strict=False)]
    active = sum((gap for gap in gaps if gap < PAUSE), timedelta()).total_seconds() / 3600
    best, start = best_hour(times)
    hour_ago = now - timedelta(hours=1)
    return {
        "qsos": len(rows),
        "points": sum(row["points"] for row in rows),
        "mults": sum(row["mults"] for row in rows),
        "dupes": sum(row["dupe"] for row in rows),
        "run": sum(row["run"] for row in rows),
        "countries": len({row["country"] for row in rows if row["country"]}),
        "changes": sum(row["change"] for row in rows),
        "active": round(active * 60),
        # Over een paar minuten zegt een gemiddelde niets.
        "rate": round(len(rows) / active) if active >= 0.25 else None,
        "best": best,
        "best_from": _fmt(start),
        "last60": sum(hour_ago < moment <= now for moment in times),
    }


class Analysis:
    """Bouwt de JSON voor de analysepagina."""

    def __init__(self, data: MonitorData):
        self.data = data
        self._lock = threading.Lock()
        self._rows: list[dict] = []
        self._contest = None
        self._until = 0.0

    # ------------------------------------------------------------- rijen

    def rows(self) -> list[dict]:
        """Alle QSO's van de contest op volgorde van tijd, met wat elk QSO opleverde."""
        with self._lock:
            contest = self.data._contest()
            if contest != self._contest or monotonic() >= self._until:
                begin = monotonic()
                self._rows, self._contest = self._load(contest), contest
                now = monotonic()
                self._until = now + max(KEEP, KEEP_FACTOR * (now - begin))
            return self._rows

    def _load(self, contest: str) -> list[dict]:
        database = self.data._db()
        try:
            found = database._many(
                "select rowid as r, TS, Call, Band, Mode, CountryPrefix, Continent, IsRunQSO, "  # noqa: S608
                "upper(coalesce(Operator, '')) as Operator, coalesce(NetBiosName, '') as station, "
                f"coalesce({database._scoring_points()}, 0) as Scored, {database.scoring_order()} as Nr "
                f"from dxlog where {_C} order by TS, rowid;",
                (contest,),
            )
            mults = scoring.new_mults(_Reader(self.data.app, database))
        finally:
            database.close()
        rows, last_band = [], {}
        for row in found:
            moment = _parse(row["TS"])
            if moment is None:
                continue
            band, station = _band(row["Band"]), row["station"]
            country = geo.country_name(row["CountryPrefix"])
            info = None if country and row["Continent"] else geo.lookup(row["Call"])
            rows.append({
                "time": moment, "station": station, "operator": row["Operator"], "band": band,
                "mode": _mode(row["Mode"]), "points": int(row["Scored"] or 0), "mults": mults.get(row["r"], 0),
                "dupe": row["Nr"] > 1, "run": str(row["IsRunQSO"]) in ("1", "True"),
                "country": country or (info or {}).get("country", ""),
                "continent": row["Continent"] or (info or {}).get("continent", ""),
                "change": last_band.get(station, band) != band,
            })
            last_band[station] = band
        return rows

    # ----------------------------------------------------------- rapport

    def report(self, chosen: dict | None = None, real_now: datetime | None = None) -> dict:
        chosen = {name: str((chosen or {}).get(name) or "") for name in FILTERS}
        everything = self.rows()
        now, replay = self.data._now(everything[-1]["time"] if everything else None, real_now)
        rows = [row for row in everything if all(not value or row[name] == value for name, value in chosen.items())]
        return {
            "contest": getattr(getattr(self.data.app, "contest", None), "name", None) or self.data._contest(),
            "now": _fmt(now),
            "replay": replay,
            "has_mults": bool(scoring.mults_of(self.data.app)),
            "options": {name: sorted({row[name] for row in everything if row[name]}, key=_order)
                        for name in FILTERS},
            "total": figures(rows, now),
            "hours": self._hours(rows),
            "operators": self._groups(rows, now, "operator"),
            "stations": self._groups(rows, now, "station"),
            "bands": self._groups(rows, now, "band", "mode"),
            "continents": self._groups(rows, now, "continent"),
            "countries": Counter(row["country"] for row in rows if row["country"]).most_common(15),
            "pauses": self._pauses(everything, chosen["station"], now, replay),
        }

    @staticmethod
    def _groups(rows: list[dict], now: datetime, *keys: str) -> list[dict]:
        groups: dict[tuple, list] = {}
        for row in rows:
            groups.setdefault(tuple(row[key] for key in keys), []).append(row)
        result = [{**dict(zip(keys, names, strict=True)), **figures(group, now)} for names, group in groups.items()]
        if keys[0] == "band":
            return sorted(result, key=lambda group: (_order(group["band"]), group["mode"]))
        return sorted(result, key=lambda group: (-group["qsos"], group[keys[0]]))

    @staticmethod
    def _hours(rows: list[dict]) -> list[dict]:
        """Elk klokuur van het eerste tot het laatste QSO, ook de lege."""
        if not rows:
            return []
        groups: dict[datetime, list] = {}
        for row in rows:
            groups.setdefault(row["time"].replace(minute=0, second=0), []).append(row)
        hour, last = min(groups), max(groups)
        hour = max(hour, last - timedelta(hours=MAX_HOURS - 1))
        result = []
        while hour <= last:
            group = groups.get(hour, [])
            result.append({
                "hour": _fmt(hour),
                "qsos": len(group),
                "points": sum(row["points"] for row in group),
                "mults": sum(row["mults"] for row in group),
                "run": sum(row["run"] for row in group),
                "bands": Counter(row["band"] for row in group),
                "operators": Counter(row["operator"] for row in group),
            })
            hour += timedelta(hours=1)
        return result

    def _pauses(self, rows: list[dict], station: str, now: datetime, replay: bool) -> list[dict]:
        """Wanneer een werkplek een half uur of langer geen QSO maakte; de nieuwste eerst."""
        settings = _snapshot(getattr(self.data.app, "contest_settings", None), {})
        start = _parse(settings.get("StartDate"))
        hours = self.data._hours(self.data._contest())
        ended = bool(start and hours and now >= start + timedelta(hours=hours))
        previous: dict[str, dict] = {}
        found = []
        for row in rows:
            name = row["station"]
            if station and name != station:
                continue
            before = previous.get(name)
            if before and row["time"] - before["time"] >= PAUSE:
                found.append(self._pause(before, row["time"], row["operator"]))
            previous[name] = row
        if not replay and not ended:
            found += [self._pause(row, None, "", now) for row in previous.values() if now - row["time"] >= PAUSE]
        return sorted(found, key=lambda pause: (pause["to"] is None, pause["from"]), reverse=True)

    @staticmethod
    def _pause(before: dict, end: datetime | None, operator: str, now: datetime | None = None) -> dict:
        return {
            "station": before["station"], "from": _fmt(before["time"]), "to": _fmt(end),
            "minutes": round(((end or now) - before["time"]).total_seconds() / 60),
            "before": before["operator"], "after": operator, "band": before["band"],
        }


def _order(value: str):
    """Banden van laag naar hoog (160m eerst), de rest op naam."""
    number = value.removesuffix("cm").removesuffix("m")
    try:
        size = float(number) / (100 if value.endswith("cm") else 1)
    except ValueError:
        return (1, 0.0, value)
    return (0, -size, value) if value.endswith("m") else (1, 0.0, value)
