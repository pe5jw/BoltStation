"""Eenmalig de data-map overnemen na het hernoemen van de map (not1mm -> not1mm-plus).

Gedeeld door de launchers van Not1MM-plus en Renfield-plus (wordt in de build
meegenomen als los module-bestand).
"""

import shutil
import sys
from pathlib import Path


def migrate(old_dir_name: str) -> None:
    """Als <programmamap>/data nog niet bestaat maar ../<oude naam>/data wel: kopiëren.

    Kopiëren, niet verplaatsen: de oude map blijft een terugweg zolang je hem niet weggooit.
    """
    if not getattr(sys, "frozen", False):
        return
    here = Path(sys.executable).resolve().parent
    new = here / "data"
    old = here.parent / old_dir_name / "data"
    if new.exists() or not old.is_dir() or here.name == old_dir_name:
        return
    try:
        shutil.copytree(old, new)
        print(f"Data overgenomen uit {old}", file=sys.stderr)
    except OSError as error:
        print(f"Data uit {old} overnemen mislukt: {error}", file=sys.stderr)
