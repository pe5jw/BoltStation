# contest/ — BoltContestSuite: Not1MM-plus, Renfield-plus, BoltCluster und BoltVoice für BoltStation

[Nederlands](README.md) · [English](README.en.md) · **Deutsch**

Not1MM-plus und Renfield-plus sind Versionen von Not1MM und Renfield (K6GTE), angepasst für den Einsatz mit
BoltStation: der originale Code aus den Forks, mit den Patches unten (und für Renfield der Schicht `plus/`).

Getrennt von der BoltStation-App: eigene Patches, eigener Build (`.github/workflows/contest.yml`) und eigene
Releases (Tags `contest-v…`, nicht als „latest“). Jedes BoltStation-Release baut die Contest-Suite
ebenfalls und legt die Zips dazu (`release.yml` → Job `contest`). Für Benutzer: die [Contest-Anleitung](../docs/handleiding/contest.de.md) und zum Nachschlagen [LEES-MIJ.de.md](LEES-MIJ.de.md).

| Ordner | Inhalt |
|---|---|
| `not1mm/lock` | Commit von Not1MM; geholt aus dem Fork pe5jw/not1mm, mit mbridak/not1mm als Rückfall |
| `not1mm/patches/` | N1 Datenordner, N2 Sprache über TCI-Audio, N3 kein automatisches Internet, N4 Sprachdateien aus BoltStation, N5 Menü Setup BoltStation (local), N6 RTTY über TCI (`rtty_text`), N7 BoltStation-Engine finden, N8 PACC-Multiplikatoren (NL: Land/Rufzeichengebiet je Band und Betriebsart), N9 niederländische Übersetzung, N10 BoltCluster automatisch als DX-Cluster, N11 ARRL Field Day: Punkte × Leistungsmultiplikator, N12 PACC: VO/VY einzeln, nur DXCC-Länder, N13 Zählung nach den Ausschreibungen (WAG, JIDX, EUHFC, SAC, REF, ARI, HA-DX, LZ DX, Stew Perry; Länderliste je Contest), N14 Sprache je Operator (OPON) + OPERATOR in ADIF, N15 CW-Betriebsart über TCI (CWU/CWL von BoltStation), N16 laufende Nummer von Renfield im Log, N17 Fenster wartet nicht mehr auf Rotor, Suchdienst oder Cluster, N18 Zählung nach den Ausschreibungen, Teil 2 (CQWS, Schwaben, ES Field Day, ES Manual Key, John Moyle, NAC, RSGB Commonwealth, TA VHF UHF, Trans Tasman, WIA Remembrance), N19 laufende Nummer von Renfield ohne Verzögerung, wiederholt bei Verlust, N20 eigene XML-Pakete statt dicttoxml (Lizenz), N21 Fenster wartet nicht mehr auf flrig oder rigctld, N22 BoltStation im Hintergrund suchen, keine Frage beim Start, N23 Verbinden mit Renfield-plus über ein VPN (TCP), N24 Störungen und Korrekturen bei Multi-OP (verpasste QSOs nachschicken, laufende Nummer ohne Server, Rufzeichen ändern), N25 ADIF-Import ohne Fehler (26.12.26), N27 schnellerer erster Start mit einem neuen Log, N28 Band in jedem QSO (26.12.31), N29 Kopie der alten Einstellungen, N30 ein Test von Not1MM selbst (27.1.1) |
| `renfield/lock` | Commit von Renfield; geholt aus dem Fork pe5jw/renfield, mit mbridak/renfield als Rückfall |
| `renfield/patches/` | R1 Datenordner, R2 PACC-Multiplikatoren (gleiche Regeln wie N8; Ergebnis Punkte × Mults), R3 ES Open, EU DX, Helvetia und Weekly RTTY laden wieder, R4 ARRL Field Day: Punkte × Multiplikator für die Sendeleistung, R5 PACC: VO/VY einzeln, nur DXCC-Länder (gleich wie N12) |
| `renfield/plus/` | renfield-plus: Schicht über Renfield (sichere Datenbank, ACK erst nach dem Speichern, Zählung nach den Ausschreibungen über alle Arbeitsplätze, Contest-Monitor mit Loganalyse, ADIF-Export, Mithören bei N1MM Logger+, Tests mit Upstream-Fingerabdruck); im Build enthalten |
| `migrate_data.py` | übernimmt beim ersten Start den Ordner `data` aus einem alten Ordner `not1mm`/`renfield` daneben (die Builds heißen seit dem 21. Dez. 2026 `not1mm-plus`/`renfield-plus`) |
| `*/launcher.py` | Startpunkt für PyInstaller (Renfield: startet renfield-plus; auch `--web`, `--monitor`, `--n1mm`, `--vpn`, `--demo` und `--origineel`) |
| `boltcluster/` | BoltCluster: eigener Code (kein Upstream), Build `.github/workflows/cluster.yml`, Erklärung [boltcluster/LEES-MIJ.de.md](boltcluster/LEES-MIJ.de.md) |
| `iconen/` | Symbole von Not1MM-plus, Renfield-plus, BoltCluster, BoltSimBridge, BoltTRXsim und BoltVoice, abgeleitet vom Blitz von BoltStation; die SVG ist die Quelle, `node contest/iconen/maak.js` erzeugt daraus `.ico` und `.png` |
| `simulator/` | Contestsimulator: spielt einen Contest mit mehreren Arbeitsplätzen nach und prüft die Ergebnisse beider Apps gegen die Ausschreibung; Actions → contestsimulator, Erklärung [simulator/README.de.md](simulator/README.de.md) |
| `suitetest/` | Test der ganzen Suite: startet alle Apps wirklich und spielt einen PACC Multi-Multi mit sechs Arbeitsplätzen und wechselnden Operatoren nach; Actions → suitetest, Erklärung [suitetest/README.de.md](suitetest/README.de.md) |
| `boltvoice/` | BoltVoice: Chatterbox-Sprache (Englisch, eigene Stimme) für den DVK von BoltStation und die Buchstaben von Not1MM. Eigener Code, kein PyInstaller (PyTorch ist zu groß): `install.ps1 -Voice` legt ein venv in `<Dir>\boltvoice` an. Tests: `.github/workflows/boltvoice.yml`. Erklärung [boltvoice/LEES-MIJ.de.md](boltvoice/LEES-MIJ.de.md) |
| `LICENSE`, `licenses/` | GPL-3.0 für diesen Ordner, und Lizenztexte, die nicht in den Python-Paketen selbst stecken (siehe *Lizenzen*) |
| `fetch.sh` | `bash contest/fetch.sh not1mm|renfield <Ordner> [--no-patches]`: holen (aus dem Fork) + patchen |

Nach der Montagsprüfung setzt `.github/workflows/upstream-status.yml` eine rote Meldung mit dem Status je Upstream in
das Issue mit dem Label `upstream-check`. Passt alles, gibt es auch eine Testversion (`test-not1mm-<Version>` oder
`test-renfield-<Version>`, Pre-Release) auf der Releases-Seite. Erst diese ausprobieren und zusammenführen, dann erst weiterentwickeln.

Das Aktualisieren auf eine neue Upstream-Version geht bei Not1MM automatisch, wie bei der Engine:
`.github/workflows/not1mm-update.yml` prüft jeden Montag, ob mbridak/not1mm einen neueren Tag hat.
Passen alle Patches, entsteht ein Branch `not1mm/<Version>` mit einem Pull Request (Bericht:
Patches, geänderte Dateien, die wir patchen, neuer Netzwerkcode, Abhängigkeiten), und der
Contest-Build läuft darauf. Passen sie nicht, entsteht ein Issue mit dem Bericht. Danach den Fork `pe5jw/not1mm`
auf GitHub synchronisieren (*Sync fork*); bis dahin holen die Builds den Commit bei Upstream, mit einer Warnung.
Von Hand: Actions → not1mm-update → Run workflow (mit einem Tag), oder den Commit in `lock` ändern und
`fetch.sh` ausführen.

Renfield geht genauso mit `.github/workflows/renfield-update.yml` (Montag). Renfield hat
keine Git-Tags: Die Prüfung schaut auf die Version in `pyproject.toml` auf main von mbridak/renfield und schlägt
nur etwas vor, wenn sie höher ist als in `renfield/lock` (Branch `renfield/<Version>`). Danach den Fork
`pe5jw/renfield` synchronisieren. Von Hand: Actions → renfield-update → Run workflow (mit einem Commit oder Branch). Passt ein Patch nicht mehr, neu erstellen und die `.diff` ersetzen.

BoltStation selbst hat dafür Engine-Patch 14 (CW-Text und Stoppen über TCI) und 15 (RTTY aus der Engine
mit den `rtty_*`-Befehlen von deskHPSDR, und die CW-Erweiterungen); TCI-Sendeaudio war schon in der Engine.

## Lizenzen

| Teil | Lizenz |
|---|---|
| `not1mm/`, `renfield/`, `simulator/`, `suitetest/`, `migrate_data.py`, `fetch.sh` | GPL-3.0-or-later ([LICENSE](LICENSE)), denn sie ändern oder benutzen Code von Not1MM und Renfield |
| Not1MM-plus als gebautes Programm | GPL-3.0-only, wegen PyQt6 |
| `boltcluster/`, `boltvoice/` | MIT, eigener Code (siehe [`../LICENSE`](../LICENSE)) |

Der Build erstellt je Programm eine `THIRD-PARTY-NOTICES.txt` mit `scripts/ci/third-party.py` und stoppt, wenn von einem Paket
der Lizenztext fehlt. Lege diesen Text dann in `licenses/` ab, mit dem Namen des Pakets. Für Not1MM-plus und Renfield-plus
erstellt der Build auch ein Paket mit dem vollständigen Quellcode, das beim Release stehen muss.

Zwei Dinge halten wir aus den Paketen heraus, und der Build prüft das: **dicttoxml** (GPL Version 2, nicht mit
GPL Version 3 vereinbar) in Not1MM-plus und Renfield-plus, sowie **readline** und **gdbm** (GPL) in BoltCluster, das MIT ist. Kommt eine
neue Abhängigkeit dazu, prüfe zuerst, ob die Lizenz passt.
