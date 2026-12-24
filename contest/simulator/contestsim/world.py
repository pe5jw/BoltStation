"""De gesimuleerde wereld: stations met hun land, zones, prefix en uitwisselingsgegevens.

Deze tabel is met de hand gemaakt en gebruikt met opzet niets uit Not1MM of Renfield
(dus ook niet hun cty-bestand), zodat een fout daarin zichtbaar wordt.

Een regel in TEMPLATES: ``land continent CQ ITU | prefixen | kenmerk=waarde/waarde ...``.
De prefix is ook de WPX-prefix; de simulator plakt er een suffix achter. ``UA9:C`` betekent
prefix UA9 met een suffix die met een C begint (bij Russen bepaalt die letter de oblast).
"""

from __future__ import annotations

import random
import string
from dataclasses import dataclass, field

TEMPLATES = """
PA EU 14 27 | PA0 PA3 PD1 PE2 PG7 PI4 | prov=DR/FL/FR/GD/GR/LB/NB/NH/OV/UT/ZH/ZL eu=NL02/NL04/NL07
DL EU 14 28 | DL1 DK5 DJ9 DF3 DM2 DO7 | dok=A05/B12/C08/D03/F41/G25/H33/I10/K16/L02/N38/O22/P07/S51/W09/NM/60CHILD/DVA eu=DE02/DE08/DE14
SP EU 15 28 | SP1 SP4 SP7 SQ9 SN3 SO6 | woj=B/C/D/F/G/J/K/L/M/O/P/R/S/U/W/Z eu=PL01/PL09
LZ EU 20 28 | LZ1 LZ2 LZ5 | lz=BU/VN/SF/PD/RS/VT/GA/SN eu=BG01/BG05
HA EU 15 28 | HA1 HA5 HA8 HG3 | county=BA/BE/BP/PE/SO/ZA/VA/GY eu=HU03/HU06
F EU 14 27 | F1 F4 F5 F6 F8 | dep=01/06/33/59/67/75/92 eu=FR03/FR11
G EU 14 27 | G3 G4 M0 2E0 | district=LO/MA/BT/KE iota=EU005
GM EU 14 27 | GM3:A MM0:A | district=ED/IV iota=EU005/EU008
GW EU 14 27 | GW4 MW0 | district=CF iota=EU005
GI EU 14 27 | GI4 MI0 | district=BF iota=EU115
EI EU 14 27 | EI2 EI7 | district=DU/CK iota=EU115 eu=IE02
HB EU 14 28 | HB9 | canton=AG/BE/GE/LU/SG/TI/VD/ZH
I EU 15 28 | I2 IK1 IZ8 IU3 | ip=MI/TO/NA/RM/BO eu=IT03/IT09
IS EU 15 28 | IS0 | ip=CA/SS iota=EU024 eu=IT16
EA EU 14 37 | EA1 EB1 | ep=LU/C/LE eu=ES11
EA EU 14 37 | EA3 | ep=B/GI eu=ES09
EA EU 14 37 | EA4 EC4 | ep=M/TO eu=ES13
EA EU 14 37 | EA7 | ep=SE/MA eu=ES01
EA6 EU 14 37 | EA6 | ep=IB iota=EU004 eu=ES04
EA8 AF 33 36 | EA8 | ep=TF/GC iota=AF004
EA9 AF 33 37 | EA9 | ep=CE/ML
UA EU 16 29 | UA3:A RA3:A | ob=MA
UA EU 16 29 | UA1:A RV1:A | ob=SP
UA EU 16 29 | UA6:A RA6:A | ob=KR
UA9 AS 17 30 | UA9:C RA9:C | ob=SV
UA9 AS 18 31 | UA9:O RW9:O | ob=NS
UA9 AS 19 34 | UA0:L RA0:L | ob=PK
SM EU 14 18 | SM0 SM3 SM5 SM7 SA6 SK2 | area=0 eu=SE01
OH EU 15 18 | OH1 OH2 OH6 OH8 | eu=FI02
LA EU 14 18 | LA1 LA4 LA9 LB5 |
OZ EU 14 18 | OZ1 OZ5 OZ8 5P2 | iota=EU029 eu=DK03
OY EU 14 18 | OY1 | iota=EU018
TF EU 40 17 | TF3 | iota=EU021
OX NA 40 5 | OX3 | iota=NA018
OE EU 15 28 | OE1 OE3 | eu=AT01
ON EU 14 27 | ON4 OT7 | eu=BE04
OK EU 15 28 | OK1 OL5 | eu=CZ05
S5 EU 15 28 | S51 S57 | eu=SI01
9A EU 15 28 | 9A1 9A5 | eu=HR02
YO EU 20 28 | YO3 YO8 | eu=RO06
UR EU 16 29 | UR5 UT7 |
YU EU 15 28 | YU1 YT5 |
LY EU 15 29 | LY2 | eu=LT01
CT EU 14 37 | CT1 | eu=PT03
CT3 AF 33 36 | CT3 | iota=AF014
SV9 EU 20 28 | SV9 | iota=EU015 eu=GR12
JA AS 25 45 | JA1 JH1 JI1 | jp=10/11/12/14
JA AS 25 45 | JA3 | jp=22/25/27
JA AS 25 45 | JA7 | jp=02/06/07
JA AS 25 45 | JA8 | jp=01 iota=AS078
BY AS 24 44 | BY1 BD4 |
VU AS 22 41 | VU2 |
4X AS 20 39 | 4X4 4Z5 |
A6 AS 21 39 | A61 |
YB OC 28 54 | YB1 | iota=OC021
VK OC 30 59 | VK2 VK3 | vkarea=2/3
ZL OC 32 60 | ZL1 ZL3 | iota=OC036
ZS AF 38 57 | ZS1 ZS6 |
CN AF 33 37 | CN8 |
PY SA 11 15 | PY2 PY1 |
LU SA 13 14 | LU1:D LU7:H |
CE SA 12 14 | CE3 |
YV SA 9 12 | YV5 |
K NA 5 8 | K1 W1 | state=CT sect=CT
K NA 5 8 | N2 W2 | state=NY sect=NLI
K NA 5 8 | K3 | state=PA sect=EPA
K NA 5 8 | K4 | state=GA sect=GA
K NA 5 8 | N4 | state=FL sect=NFL
K NA 5 8 | W4 | state=VA sect=VA
K NA 4 7 | K5 N5 | state=TX sect=STX
K NA 3 6 | W6 K6 | state=CA sect=SCV
K NA 3 6 | W7 | state=WA sect=WWA
K NA 4 8 | K8 | state=OH sect=OH
K NA 4 8 | N9 K9 | state=IL sect=IL
K NA 4 7 | W0 K0 | state=CO sect=CO
VE NA 4 4 | VE3 VA3 | state=ON sect=ONS
VE NA 5 4 | VE2 | state=QC sect=QC
VE NA 5 9 | VE1 | state=NS sect=NS
VE NA 3 2 | VE7 | state=BC sect=BC
VE NA 4 3 | VE6 | state=AB sect=AB
XE NA 6 10 | XE1 | xe=JAL/COL
KP4 NA 8 11 | KP4 | sect=PR iota=NA099
"""

# Bijzondere roepnamen: precies zo, één station per regel. Velden als hierboven, dan de
# roepnaam met WPX-prefix, dan kenmerken. wae/cqc alleen als die van het DXCC-land afwijken.
SPECIALS = """
IT AF 33 37 | IG9ABC IG9 | dxcc=I wae=I cqc=IG9 ip=AG
IT EU 15 28 | IT9XYZ IT9 | dxcc=I wae=IT9 cqc=IT9 ip=PA iota=EU025 eu=IT15
TA EU 20 39 | TA1ABC TA1 | dxcc=TA wae=TA1 cqc=TA1
TA AS 20 39 | TA3DEF TA3 |
OE EU 15 28 | 4U1VIC 4U1 | dxcc=OE wae=4U1V cqc=4U1V
KH6 OC 31 61 | KH6LC KH6 | state=HI sect=PAC iota=OC019
KL NA 1 1 | KL7RA KL7 | state=AK sect=AK
OH0 EU 15 18 | OH0BT OH0 | iota=EU002 area=0
OJ0 EU 15 18 | OJ0DX OJ0 | iota=EU053 area=0
JW EU 40 18 | JW5XY JW5 | iota=EU026 area=5
LA EU 14 18 | LA/G3XYZ LA0 | area=0
OZ EU 14 18 | OZ150A OZ150 | area=1 iota=EU029
PJ4 SA 9 11 | PJ4/PA3ABC PJ4 | iota=SA006
K NA 5 8 | N8BJQ/4 N4 | state=VA sect=VA
TK EU 15 28 | TK5EP TK5 | dep=2A iota=EU014
FM NA 8 11 | FM5CD FM5 | dep=FM iota=NA107
FR AF 39 53 | FR5AB FR5 | dep=FR iota=AF016
UA2 EU 15 29 | UA2FAB UA2 | ob=KA
VE NA 5 9 | VO1AB VO1 | state=NL sect=NL
VE NA 5 9 | VY2CD VY2 | state=PE sect=PE
VE NA 1 2 | VY1EF VY1 | state=YT sect=TER
MM -- 14 37 | PY5XYZ/MM PY5 | mm=1 region=1
"""

# HQ-stations en functionarissen: alleen in de IARU HF-contest.
HQ = """
DL EU 14 28 | DA0HQ DA0 | hq=DARC
F EU 14 27 | TM0HQ TM0 | hq=REF
SP EU 15 28 | SN0HQ SN0 | hq=PZK
K NA 5 8 | W1AW W1 | hq=ARRL
G EU 14 27 | GR2HQ GR2 | hq=RSGB
"""

# Vaste (/P-)stations voor de velddag.
PORTABLE = """
DL EU 14 28 | DF0CB/P DF0 | port=1
G EU 14 27 | G3ZZZ/P G3 | port=1
HB EU 14 28 | HB9AA/P HB9 | port=1
F EU 14 27 | F6KKK/P F6 | port=1
K NA 5 8 | W1XX/P W1 | port=1
OK EU 15 28 | OK1KVK/P OK1 | port=1
"""

# De eigen deelnemer per 'kant' van de contest. Not1MM leidt het land af uit de roepnaam.
OWN = {
    "PA": "PA EU 14 27 | PA0SIM PA0 | prov=GD eu=NL05 grid=JO22",
    "DL": "DL EU 14 28 | DL1SIM DL1 | dok=B12 eu=DE02 grid=JO50",
    "SP": "SP EU 15 28 | SP5SIM SP5 | woj=R eu=PL05 grid=KO02",
    "LZ": "LZ EU 20 28 | LZ1SIM LZ1 | lz=SF eu=BG05 grid=KN12",
    "HA": "HA EU 15 28 | HA5SIM HA5 | county=BP eu=HU05 grid=JN97",
    "F": "F EU 14 27 | F5SIM F5 | dep=75 eu=FR11 grid=JN18",
    "G": "G EU 14 27 | G4SIM G4 | district=LO iota=EU005 grid=IO91",
    "HB": "HB EU 14 28 | HB9SIM HB9 | canton=ZH grid=JN47",
    "I": "I EU 15 28 | IK2SIM IK2 | ip=MI eu=IT03 grid=JN45",
    "EA": "EA EU 14 37 | EA4SIM EA4 | ep=M eu=ES13 grid=IN80",
    "UA": "UA EU 16 29 | UA3ASM UA3 | ob=MA grid=KO85",
    "SM": "SM EU 14 18 | SM5SIM SM5 | area=5 eu=SE01 grid=JO89",
    "JA": "JA AS 25 45 | JA1SIM JA1 | jp=10 grid=PM95",
    "K": "K NA 5 8 | K1SIM K1 | state=CT sect=CT grid=FN31",
    "VK": "VK OC 30 59 | VK2SIM VK2 | grid=QF56",
    "PA/P": "PA EU 14 27 | PA0SIM/P PA0 | prov=GD grid=JO22 port=1",
}

NAMES = ["JAN", "PIET", "ANNA", "HANS", "BOB", "EVA", "TOM", "JOE", "MARIA", "KEES"]
GRIDS = [
    "JO22", "JN58", "IO91", "FN31", "EM73", "DM13", "PM95", "KO85", "GG66", "QF56", "KP20",
]

ATTRS = [
    "prov", "dok", "woj", "lz", "county", "dep", "district", "canton", "ip", "ep", "ob", "area",
    "jp", "state", "sect", "xe", "iota", "eu", "hq", "port", "region", "vkarea", "grid", "name",
    "age", "year", "member", "mm",
]


@dataclass
class Station:
    """Eén station zoals de regels het zien. Onbekende kenmerken zijn een lege tekst."""

    call: str
    dxcc: str
    cont: str
    cq: int
    itu: int
    wpx: str
    wae: str = ""
    cqc: str = ""  # landenlijst van de CQ-contests: DXCC + WAE + IG9/IH9
    attrs: dict = field(default_factory=dict)

    def __post_init__(self):
        self.wae = self.wae or self.dxcc
        self.cqc = self.cqc or self.wae

    def __getattr__(self, name):
        if name.startswith("__") or name == "attrs":
            raise AttributeError(name)
        if name in ATTRS:
            return self.attrs.get(name, "")
        raise AttributeError(f"onbekend kenmerk {name!r}")


def _lines(text):
    for line in text.strip().splitlines():
        head, calls, attrs = (part.strip() for part in line.split("|"))
        pairs = dict(item.split("=", 1) for item in attrs.split())
        yield head.split(), calls.split(), pairs


def _finish(station: Station, rnd: random.Random) -> Station:
    attrs = station.attrs
    attrs.setdefault("name", rnd.choice(NAMES))
    attrs.setdefault("grid", rnd.choice(GRIDS))
    attrs.setdefault("age", str(rnd.randint(18, 88)))
    attrs.setdefault("year", f"{rnd.randint(1955, 2024) % 100:02d}")
    attrs.setdefault("member", str(rnd.randint(1, 3500)))
    if "area" not in attrs or station.call[:2] in ("SM", "SA", "SK"):
        digits = [c for c in station.wpx[2:] if c.isdigit()]
        attrs["area"] = digits[0] if digits else "0"
    attrs["mm"] = bool(attrs.get("mm"))
    attrs["port"] = bool(attrs.get("port"))
    return station


def exact(text: str, rnd: random.Random) -> list[Station]:
    """Stations met een vaste roepnaam."""
    result = []
    for (dxcc, cont, cq, itu), (call, wpx), pairs in _lines(text):
        pairs = dict(pairs)
        facts = {key: pairs.pop(key) for key in ("dxcc", "wae", "cqc") if key in pairs}
        land = facts.pop("dxcc", dxcc)
        if pairs.get("mm"):
            land, cont = "", ""
        result.append(
            _finish(Station(call, land, cont, int(cq), int(itu), wpx, attrs=pairs, **facts), rnd)
        )
    return result


def own_station(side: str) -> Station:
    """De deelnemer voor een kant van de contest, bv. ``PA``."""
    return exact(OWN[side], random.Random(1))[0]


class World:
    """Maakt gewone stations aan uit de sjablonen, steeds met een nieuwe roepnaam."""

    def __init__(self, rnd: random.Random, avoid=None, skip=()):
        self.rnd = rnd
        self.avoid = avoid or (lambda call: False)  # bestaande calls met een eigen landregel
        self.templates = [t for t in _lines(TEMPLATES) if t[0][0] not in skip]
        self.used: set[str] = set()

    def make(self, focus: set[str] | None = None) -> Station:
        """Een nieuw station; met ``focus`` alleen uit die landen."""
        rnd = self.rnd
        choices = [t for t in self.templates if not focus or t[0][0] in focus]
        (dxcc, cont, cq, itu), prefixes, pairs = rnd.choice(choices)
        prefix, _, first = rnd.choice(prefixes).partition(":")
        while True:
            letters = first + "".join(
                rnd.choice(string.ascii_uppercase) for _ in range(3 - len(first))
            )
            call = prefix + letters
            if call not in self.used and letters[0] != "Q" and "SIM" not in letters:
                if self.avoid(call):
                    continue
                self.used.add(call)
                break
        attrs = {key: rnd.choice(value.split("/")) for key, value in pairs.items()}
        return _finish(Station(call, dxcc, cont, int(cq), int(itu), prefix, attrs=attrs), rnd)
