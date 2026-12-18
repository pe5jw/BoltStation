"""Waarschuwt zodra upstream renfield iets verandert waar renfield-plus op steunt.

Een mislukte test hier is geen bug in renfield-plus: het betekent "kijk wat er in
upstream veranderd is". Zie UPSTREAM.md voor de stappen.
"""

import json
import pathlib

from upstream_fingerprint import (
    application_overrides_exist,
    current,
    database_methods_not_overridden,
)

FINGERPRINT = pathlib.Path(__file__).with_name("upstream_fingerprint.json")


def test_every_upstream_database_method_is_covered():
    missing = sorted(database_methods_not_overridden())
    assert not missing, (
        f"Upstream DataBase heeft methoden die SafeDataBase niet overschrijft: {missing}. "
        "Beoordeel of ze SQL met invoer bevatten, overschrijf ze veilig of zet ze in "
        "DATABASE_INHERITED_OK (tests/upstream_fingerprint.py)."
    )


def test_application_overrides_are_present():
    assert application_overrides_exist()


def test_upstream_functions_unchanged_since_fingerprint():
    pinned = json.loads(FINGERPRINT.read_text(encoding="utf-8"))
    now = current()
    changed = sorted(
        name
        for name in set(pinned["functions"]) | set(now["functions"])
        if pinned["functions"].get(name) != now["functions"].get(name)
    )
    assert not changed, (
        f"Upstream renfield {pinned['version']} -> {now['version']}: gewijzigd/nieuw/verdwenen: "
        f"{changed}. Loop de verschillen na, pas renfield-plus aan waar nodig en draai daarna "
        "scripts/update_fingerprint.py."
    )
