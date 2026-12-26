"""Filters: welke spots gaan naar de radio. Elk filter geeft een reden als het een spot tegenhoudt."""

from __future__ import annotations

import fnmatch
from dataclasses import dataclass

from .cty import Cty, clean_call, distance_km, grid_to_latlon
from .spots import Spot

DEFAULT_FILTERS: dict = {
    "bands": [],               # leeg = alle banden
    "radioBandOnly": False,    # alleen de band waar de radio op staat (alleen met TCI: anders is die onbekend)
    "modes": [],               # leeg = alle modes (CW, SSB, RTTY, FT8, FT4, PSK, DIGI, AM, FM, SSTV)
    "dxContinents": [],        # EU, NA, SA, AF, AS, OC, AN; leeg = alle
    "dxEntities": [],          # alleen deze landen (prefix of naam), leeg = alle
    "dxEntitiesBlock": [],     # deze landen nooit
    "dxCqZones": [],           # leeg = alle
    "spotterContinents": [],   # spotter op deze continenten
    "spotterSameEntity": False,  # spotter in hetzelfde land als ik
    "spotterSameCqZone": False,  # spotter in dezelfde CQ-zone
    "spotterMaxKm": 0,         # spotter binnen zoveel km van mijn locator (0 = uit)
    "callsAllow": [],          # alleen deze calls (wildcards: PA*, */P); leeg = alle
    "callsBlock": [],          # deze calls nooit
    "spottersBlock": [],       # spots van deze spotters nooit
    "wordsRequire": [],        # commentaar moet een van deze woorden bevatten (POTA, SOTA, IOTA …)
    "wordsBlock": [],          # commentaar met deze woorden nooit
    "skimmerMinSnr": 0,        # RBN/skimmer: minimale SNR in dB (0 = uit)
    "maxAgeMin": 15,           # zo lang blijft een spot op de radio staan
    "alwaysMyCall": True,      # mijn eigen call altijd doorlaten
}


@dataclass
class Verdict:
    ok: bool
    reason: str = ""


def _match_any(value: str, patterns: list[str]) -> bool:
    v = value.upper()
    return any(fnmatch.fnmatchcase(v, p.strip().upper()) for p in patterns if p.strip())


class SpotFilter:
    def __init__(self, cfg: dict, cty: Cty, mycall: str, locator: str) -> None:
        self.f = {**DEFAULT_FILTERS, **(cfg or {})}
        self.cty = cty
        self.mycall = clean_call(mycall)
        self.my_ent = cty.lookup(self.mycall) if self.mycall else None
        self.my_pos = grid_to_latlon(locator) or (
            (self.my_ent.lat, self.my_ent.lon) if self.my_ent else None
        )
        self.radio_band: str | None = None

    def spotter_pos(self, spot: Spot) -> tuple[float, float] | None:
        if spot.spotter_grid:
            p = grid_to_latlon(spot.spotter_grid)
            if p:
                return p
        e = self.cty.lookup(spot.spotter)
        return (e.lat, e.lon) if e else None

    def check(self, spot: Spot) -> Verdict:
        f = self.f
        dx = clean_call(spot.dx)
        if f["alwaysMyCall"] and self.mycall and dx == self.mycall:
            return Verdict(True, "eigen call")
        if f["callsBlock"] and _match_any(dx, f["callsBlock"]):
            return Verdict(False, "call geblokkeerd")
        if f["callsAllow"] and not _match_any(dx, f["callsAllow"]):
            return Verdict(False, "call niet in de lijst")
        if f["spottersBlock"] and _match_any(clean_call(spot.spotter), f["spottersBlock"]):
            return Verdict(False, "spotter geblokkeerd")
        if spot.band is None:
            return Verdict(False, "geen amateurband")
        if f["radioBandOnly"] and self.radio_band and spot.band != self.radio_band:
            return Verdict(False, f"niet op {self.radio_band}")
        if f["bands"] and spot.band not in f["bands"]:
            return Verdict(False, f"band {spot.band}")
        if f["modes"] and spot.mode not in f["modes"]:
            return Verdict(False, f"mode {spot.mode}")
        com = spot.comment.upper()
        if f["wordsBlock"] and any(w.strip() and w.strip().upper() in com for w in f["wordsBlock"]):
            return Verdict(False, "woord in commentaar")
        if f["wordsRequire"] and not any(w.strip() and w.strip().upper() in com for w in f["wordsRequire"]):
            return Verdict(False, "woord ontbreekt")
        if f["skimmerMinSnr"] and spot.skimmer and spot.snr is not None and spot.snr < f["skimmerMinSnr"]:
            return Verdict(False, f"SNR {spot.snr} dB")

        ent = self.cty.lookup(dx)
        if f["dxContinents"] and (not ent or ent.continent not in f["dxContinents"]):
            return Verdict(False, f"continent {ent.continent if ent else '?'}")
        if f["dxCqZones"] and (not ent or ent.cq not in [int(z) for z in f["dxCqZones"]]):
            return Verdict(False, f"CQ-zone {ent.cq if ent else '?'}")
        if f["dxEntities"] and not (ent and self._entity_in(ent, f["dxEntities"])):
            return Verdict(False, f"land {ent.name if ent else '?'}")
        if f["dxEntitiesBlock"] and ent and self._entity_in(ent, f["dxEntitiesBlock"]):
            return Verdict(False, f"land {ent.name} geblokkeerd")

        # Waar zit de spotter? (in de buurt = hij hoort wat ik waarschijnlijk ook hoor)
        sp_ent = self.cty.lookup(spot.spotter)
        if f["spotterContinents"] and (not sp_ent or sp_ent.continent not in f["spotterContinents"]):
            return Verdict(False, f"spotter in {sp_ent.continent if sp_ent else '?'}")
        if f["spotterSameEntity"] and self.my_ent and (not sp_ent or sp_ent.prefix != self.my_ent.prefix):
            return Verdict(False, f"spotter in {sp_ent.name if sp_ent else '?'}")
        if f["spotterSameCqZone"] and self.my_ent and (not sp_ent or sp_ent.cq != self.my_ent.cq):
            return Verdict(False, "spotter in andere CQ-zone")
        if f["spotterMaxKm"] and self.my_pos:
            pos = self.spotter_pos(spot)
            if not pos:
                return Verdict(False, "plaats spotter onbekend")
            km = distance_km(self.my_pos, pos)
            if km > float(f["spotterMaxKm"]):
                return Verdict(False, f"spotter op {round(km)} km")
        return Verdict(True)

    @staticmethod
    def _entity_in(ent, items: list[str]) -> bool:
        for it in items:
            s = it.strip().upper()
            if not s:
                continue
            if s == ent.prefix.upper() or s == ent.name.upper():
                return True
        return False
