# Not1MM-patches voor BoltStation

BoltStation bouwt Not1MM (contest-logger van K6GTE, GPL-3) zelf: de upstream-commit uit
`../not1mm.lock` (via de fork `pe5jw/not1mm`), met deze patches erop. Alle drie doen alleen
iets als BoltStation Not1MM start met de omgevingsvariabelen hieronder; zonder die
variabelen werkt Not1MM precies als het origineel.

| Patch | Wat |
|---|---|
| `N1-portable-data.diff` | `NOT1MM_HOME=<map>`: instellingen, logboek-databases, logbestand, spraakbestanden en de vensterindeling (`not1mm.ini` i.p.v. het Windows-register) komen in die map. BoltStation gebruikt `<BoltStation>\data\not1mm`. |
| `N2-voice-via-boltstation.diff` | `BOLTSTATION_URL=http://127.0.0.1:<engine-poort>`: spraakmacro's gaan niet naar een geluidskaart. Not1MM plakt de WAV-bestanden van de macro aan elkaar tot één bestand in `<NOT1MM_HOME>/voice-out/` en vraagt BoltStation dat uit te zenden (`POST /api/boltstation/macros {"kind":"voice","arg":"v3"}`, engine-patch 15). BoltStation zet zelf MOX aan en uit. Stoppen (Esc) stuurt `{"kind":"stop"}`. |
| `N3-no-auto-internet.diff` | Met `NOT1MM_HOME`: geen automatische versiecontrole bij PyPI bij het starten, en op Linux geen menu-item/iconen in het gebruikersprofiel. Callsign-opzoeken (QRZ/HamQTH/HamDB), cty- en SCP-updates en de DX-cluster blijven werken, maar alleen als je ze zelf instelt of start. |

CW gaat via TCI (engine-patch 14): in Not1MM radio-interface TCI, poort 40001, CW-type "CAT".

Bouwen: `.github/workflows/not1mm.yml` (Windows x64 en Linux x64, PyInstaller), met een starttest
die controleert dat niets buiten `NOT1MM_HOME` wordt geschreven.
