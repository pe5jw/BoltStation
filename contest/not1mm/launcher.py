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

# Eigen icoon voor venster, taakbalk en systeemvak: in de build naast de modules, anders uit contest/iconen
_here = Path(__file__).resolve().parent
_icon = next((p for p in (Path(getattr(sys, "_MEIPASS", _here)) / "not1mm-plus.ico",
                          _here.parent / "iconen" / "not1mm-plus.ico") if p.is_file()), None)
if _icon:
    _qicon = n1.QIcon

    def _plus_icon(*args):
        if args and isinstance(args[0], str) and Path(args[0]).name.startswith(("k6gte.not1mm", "macosicon")):
            return _qicon(str(_icon))
        return _qicon(*args)

    n1.QIcon = _plus_icon
    n1.app.setWindowIcon(_qicon(str(_icon)))   # app is al gemaakt bij het importeren

if __name__ == "__main__":
    n1.run()
