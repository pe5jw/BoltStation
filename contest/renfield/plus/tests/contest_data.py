"""Een vast, gevarieerd contestlog voor de plug-in- en Cabrillo-tests (fase 3)."""

import uuid

BANDS = ["1.8", "3.5", "7", "14", "21", "28"]
MODES = ["CW", "CW", "USB", "LSB", "FT8", "RTTY"]
CALLS = [
    # call, land, continent, CQ-zone, sectie/staat, WPX
    ("PA1AA", "PA", "EU", 14, "DX", "PA1"),
    ("PE5JW", "PA", "EU", 14, "DX", "PE5"),
    ("DL1ABC", "DL", "EU", 14, "DX", "DL1"),
    ("G4XYZ", "G", "EU", 14, "DX", "G4"),
    ("F5AAA", "F", "EU", 14, "DX", "F5"),
    ("OH2BH", "OH", "EU", 15, "DX", "OH2"),
    ("UA9ABC", "UA9", "AS", 17, "DX", "UA9"),
    ("JA1XYZ", "JA", "AS", 25, "DX", "JA1"),
    ("VK2ABC", "VK", "OC", 30, "DX", "VK2"),
    ("K1ABC", "K", "NA", 5, "CT", "K1"),
    ("W6XYZ", "K", "NA", 3, "SCV", "W6"),
    ("VE3ABC", "VE", "NA", 4, "ON", "VE3"),
    ("LU1AA", "LU", "SA", 13, "DX", "LU1"),
    ("ZS6AA", "ZS", "AF", 38, "DX", "ZS6"),
    ("PY2AA", "PY", "SA", 11, "DX", "PY2"),
]
NAMES = ["JOE", "ANN", "BOB", "EVA", "TOM"]


def contest_log(contest_name: str, count: int = 120) -> list[dict]:
    """``count`` QSO's: elke call op meerdere banden en modes, oplopende tijd en serienummers."""
    rows = []
    for i in range(count):
        call, country, continent, zone, sect, wpx = CALLS[i % len(CALLS)]
        band = BANDS[(i // len(CALLS)) % len(BANDS)]
        mode = MODES[(i * 7) % len(MODES)]
        rows.append(
            {
                "TS": f"2026-11-28 {i // 60:02d}:{i % 60:02d}:00",
                "Call": call,
                "Freq": float(band) * 1000 + 25,
                "Mode": mode,
                "ContestName": contest_name,
                "SNT": "599" if mode in ("CW", "RTTY", "FT8") else "59",
                "RCV": "599" if mode in ("CW", "RTTY", "FT8") else "59",
                "CountryPrefix": country,
                "Continent": continent,
                "ZN": zone,
                "Sect": sect,
                "WPXPrefix": wpx,
                "NR": 100 + (i % 37),
                "SentNr": i + 1,
                "Exchange1": f"{zone}",
                "Name": NAMES[i % len(NAMES)],
                "GridSquare": "JO22",
                "Points": 1 + (i % 3),
                "IsMultiplier1": int(i % 4 == 0),
                "IsMultiplier2": int(i % 5 == 0),
                "Band": band,
                "Operator": ["PE5JW", "PA1AA", "PD0ZZZ"][i % 3],
                "NetBiosName": f"shack{i % 2}",
                "Run1Run2": 0,
                "IsRunQSO": int(i % 2 == 0),
                "ID": uuid.UUID(int=i + 1).hex,
            }
        )
    return rows


class FakeApp:
    """Wat een plug-in van de app gebruikt (station, instellingen, database, log)."""

    def __init__(self, database):
        self.database = database
        self.station = {
            "Call": "PE5JW", "Name": "Joeri", "Street1": "Straat 1", "City": "Plaats",
            "State": "", "Zip": "1234AB", "Country": "Netherlands", "GridSquare": "JO22",
            "LicenseClass": "", "Latitude": 52.0, "Longitude": 5.0, "CQZone": "14",
            "IARUZone": "27", "STXeq": "", "SPowe": "", "SAnte": "", "SAntH1": "",
            "SAntH2": "", "Email": "", "Club": "", "ARRLSection": "DX",
        }
        self.contest_settings = {
            "OperatorCategory": "MULTI-ONE", "BandCategory": "ALL", "PowerCategory": "HIGH",
            "ModeCategory": "MIXED", "OverlayCategory": "N/A", "TransmitterCategory": "ONE",
            "SentExchange": "14", "StartDate": "2026-11-28 00:00:00",
        }
        self.log = []

    def log_info(self, msg=""):
        self.log.append(msg)
