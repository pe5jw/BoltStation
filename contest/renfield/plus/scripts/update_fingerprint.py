#!/usr/bin/env python3
"""Leg vast welke upstream-functies renfield-plus overschrijft en hoe ze er nu uitzien.

Draai dit na het updaten van renfield, ná het nalopen van de verschillen:

    python scripts/update_fingerprint.py

De test tests/test_upstream_drift.py vergelijkt daarna steeds met dit bestand.
"""

import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "tests"))

from upstream_fingerprint import current  # noqa: E402

TARGET = pathlib.Path(__file__).resolve().parent.parent / "tests" / "upstream_fingerprint.json"

if __name__ == "__main__":
    data = current()
    TARGET.write_text(json.dumps(data, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(f"Vastgelegd voor renfield {data['version']}: {len(data['functions'])} functies -> {TARGET}")
