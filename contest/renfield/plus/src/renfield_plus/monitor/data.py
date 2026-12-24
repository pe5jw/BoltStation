"""De cijfers voor de contest-monitor, uit een eigen databaselezer en de app.

Alles hier leest alleen. De score komt van de app (dezelfde als in het Renfield-scherm);
de rest uit het gezamenlijke log (DXLOG) van de actieve contest.
"""

from __future__ import annotations

import os
from datetime import UTC, datetime, timedelta

from renfield_plus.db import _C  # contestfilter: "ContestName = ? COLLATE NOCASE"

from . import geo

TS_FORMAT = "%Y-%m-%d %H:%M:%S"
# Duur van bekende contests in uren (contestperiode volgens het reglement). Andere contests:
# RENFIELD_MONITOR_HOURS, of ?duur= in de URL; zonder duur toont de pagina alleen de verstreken tijd.
CONTEST_HOURS = {
    "CQ-WW-CW": 48, "CQ-WW-SSB": 48, "CQ-WW-RTTY": 48,
    "CQ-WPX-CW": 48, "CQ-WPX-SSB": 48, "CQ-WPX-RTTY": 48,
    "CQ-160-CW": 48, "CQ-160-SSB": 48,
    "ARRL-DX-CW": 48, "ARRL-DX-SSB": 48, "ARRL-10": 48,
    "IARU-HF": 24, "PACC": 24, "SPDX": 24, "UKEI-DX": 24, "HELVETIA": 24, "ARRL-FIELD-DAY": 24,
    "NAQP-CW": 12, "NAQP-SSB": 12, "NAQP-RTTY": 12,
    "CWT": 1, "K1USNSST": 1,
}
# Als de laatste QSO langer geleden is dan dit, kijken we terug (simulator, oud log):
# "nu" wordt dan het moment van de laatste QSO.
REPLAY_AFTER = timedelta(hours=12)


def _parse(ts: str | None) -> datetime | None:
    try:
        return datetime.strptime(str(ts)[:19], TS_FORMAT).replace(tzinfo=UTC)
    except (TypeError, ValueError):
        return None


def _fmt(dt: datetime | None) -> str | None:
    return dt.strftime(TS_FORMAT) if dt else None


def _snapshot(value, empty):
    """Kopie van een dict/lijst van de app die in een andere thread kan veranderen."""
    for _ in range(5):
        try:
            return type(empty)(value or empty)
        except RuntimeError:
            continue
    return empty


class MonitorData:
    """Bouwt de JSON voor de API; ``app`` is de PlusApplication (of iets dat erop lijkt)."""

    def __init__(self, app):
        self.app = app

    # -------------------------------------------------------- hulpjes

    def _db(self):
        return self.app.database.reader()

    def _contest(self) -> str:
        return getattr(self.app.database, "current_contest", "") or ""

    def _now(self, last: datetime | None, real_now: datetime | None = None) -> tuple[datetime, bool]:
        now = real_now or datetime.now(UTC)
        if last and now - last > REPLAY_AFTER:
            return last, True
        return now, False

    def _hours(self, cabrillo: str) -> float | None:
        env = os.environ.get("RENFIELD_MONITOR_HOURS", "").strip()
        if env:
            try:
                return float(env)
            except ValueError:
                pass
        return CONTEST_HOURS.get(cabrillo.upper())

    # ------------------------------------------------------------ API

    def state(self, real_now: datetime | None = None) -> dict:
        app, contest = self.app, self._contest()
        db = self._db()
        try:
            row = db._one_uncached(
                f"select count(*) as qsos, min(TS) as first, max(TS) as last from DXLOG where {_C};",  # noqa: S608
                (contest,),
            ) or {}
        finally:
            db.close()
        first, last = _parse(row.get("first")), _parse(row.get("last"))
        now, replay = self._now(last, real_now)
        settings = _snapshot(getattr(app, "contest_settings", None), {})
        station = _snapshot(getattr(app, "station", None), {})
        start = _parse(settings.get("StartDate")) or first
        scores = getattr(app, "monitor_scores", None)
        module = getattr(app, "contest", None)
        call = str(station.get("Call", "") or "").upper()
        pos = geo.position(call, station.get("GridSquare"))
        return {
            "contest": {
                "name": getattr(module, "name", None) or getattr(app, "active_contest", "") or contest,
                "cabrillo": contest,
                "start": _fmt(start),
                "hours": self._hours(contest),
            },
            "station": {"call": call, "grid": station.get("GridSquare", ""),
                        "lat": pos[0] if pos else None, "lon": pos[1] if pos else None},
            "score": {
                "qsos": row.get("qsos", 0) or 0,
                "points": scores[0] if scores else None,
                "mults": scores[1] if scores else None,
                "score": scores[2] if scores else None,
            },
            "first": _fmt(first),
            "last": _fmt(last),
            "now": _fmt(now),
            "replay": replay,
        }

    def qsos(self, after: int = 0, limit: int = 20_000) -> dict:
        """QSO's met rowid > ``after``, met positie en land (voor de kaart en de lijst)."""
        contest = self._contest()
        db = self._db()
        try:
            rows = db._many(
                "select rowid as r, TS, Call, Band, Mode, Operator, NetBiosName, GridSquare "  # noqa: S608
                f"from DXLOG where {_C} and rowid > ? order by rowid limit ?;",
                (contest, int(after), int(limit)),
            )
        finally:
            db.close()
        out = []
        for r in rows:
            call = r.get("Call") or ""
            info = geo.lookup(call)
            pos = geo.position(call, r.get("GridSquare"))
            out.append([
                r["r"], r.get("TS"), call, r.get("Band"), r.get("Mode"), r.get("Operator") or "",
                r.get("NetBiosName") or "", pos[0] if pos else None, pos[1] if pos else None,
                info["continent"] if info else "", info["country"] if info else "",
            ])
        return {
            "fields": ["rowid", "ts", "call", "band", "mode", "operator", "station", "lat", "lon",
                       "continent", "country"],
            "rows": out,
            "last": out[-1][0] if out else int(after),
            "more": len(out) == limit,
        }

    def activity(self, real_now: datetime | None = None) -> dict:
        """Per werkplek: rate, totaal, laatste QSO, band en mode nu; en QSO's per band per uur."""
        contest = self._contest()
        db = self._db()
        try:
            last_row = db._one_uncached(f"select max(TS) as last from DXLOG where {_C};", (contest,)) or {}  # noqa: S608
            now, replay = self._now(_parse(last_row.get("last")), real_now)
            t10, t60 = _fmt(now - timedelta(minutes=10)), _fmt(now - timedelta(minutes=60))
            per_station = db._many(
                "select coalesce(NetBiosName, '') as station, count(*) as total, "  # noqa: S608
                "sum(TS > ?) as last10, sum(TS > ?) as last60, max(TS) as last "
                f"from DXLOG where {_C} group by 1 order by 1;",
                (t10, t60, contest),
            )
            latest = db._many(
                "select coalesce(NetBiosName, '') as station, Operator, Band, Mode, Call, TS from DXLOG d "  # noqa: S608
                f"where {_C} and rowid = (select max(rowid) from DXLOG x "
                "where coalesce(x.NetBiosName, '') = coalesce(d.NetBiosName, '') and x.ContestName = d.ContestName);",
                (contest,),
            )
            buckets = db._many(
                "select coalesce(NetBiosName, '') as station, substr(TS, 1, 15) as bucket, count(*) as n "  # noqa: S608
                f"from DXLOG where {_C} group by 1, 2 order by 2;",
                (contest,),
            )
            bands = db._many(
                f"select Band, substr(TS, 1, 13) as hour, count(*) as n from DXLOG where {_C} "  # noqa: S608
                "group by 1, 2 order by 2;",
                (contest,),
            )
        finally:
            db.close()
        last_by_station = {r["station"]: r for r in latest}
        live = _snapshot(getattr(self.app, "operators_seen", None), {})
        live_by_station = {}
        for operator, value in live.items():
            try:
                netbios, band, mode = value
            except (TypeError, ValueError):
                continue
            live_by_station[str(netbios or "")] = {"operator": operator, "band": band, "mode": mode}
        stations = []
        for r in per_station:
            name = r["station"]
            last = last_by_station.get(name, {})
            now_live = live_by_station.get(name, {})
            stations.append({
                "station": name,
                "total": r["total"],
                "rate10": (r["last10"] or 0) * 6,
                "rate60": r["last60"] or 0,
                "last": r["last"],
                "operator": now_live.get("operator") or last.get("Operator") or "",
                "band": now_live.get("band") or last.get("Band"),
                "mode": now_live.get("mode") or last.get("Mode") or "",
                "last_call": last.get("Call") or "",
            })
        series: dict[str, list] = {}
        for r in buckets:
            series.setdefault(r["station"], []).append([r["bucket"] + "0:00", r["n"]])
        band_hours: dict[str, list] = {}
        for r in bands:
            band_hours.setdefault(str(r["Band"]), []).append([r["hour"] + ":00:00", r["n"]])
        return {"now": _fmt(now), "replay": replay, "stations": stations, "series": series,
                "band_hours": band_hours}
