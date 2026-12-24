# Startpunt voor de BoltStation-build van Not1MM-plus (PyInstaller).
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))  # migrate_data (niet bevroren)

from migrate_data import migrate  # noqa: E402

# vóór het importeren van not1mm: fsutils bepaalt bij import de data-map
migrate("not1mm")

from PyQt6 import QtWidgets  # noqa: E402

import not1mm.__main__ as n1  # noqa: E402

# Venstertitel: "Not1MM-plus vX" zodat het verschil met het origineel zichtbaar is
_set_title = QtWidgets.QMainWindow.setWindowTitle


def _plus_title(self, title):
    _set_title(self, title.replace("Not1MM v", "Not1MM-plus v"))


n1.MainWindow.setWindowTitle = _plus_title

if __name__ == "__main__":
    n1.run()
