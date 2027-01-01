# Kommandozeilenoptionen

[Nederlands](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/opties.md) · [English](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/opties.en.md) · **Deutsch**

Alle Optionen, die du beim Start mitgeben kannst, pro Programm und pro Skript. Die Beispiele gehen von Windows aus; unter
Linux heißen die Programme genauso, ohne `.exe`. Die neueste Fassung steht auf
[GitHub](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/opties.de.md).

## Installationsskripte

### install.ps1 (Windows)

Ohne Optionen installiert oder aktualisiert `.\scripts\install.ps1` alle Programme, außer BoltVoice, wenn es noch nicht
da ist. Mit einer oder mehreren dieser Optionen kümmert sich das Skript nur um diese Programme:

<!-- opties: scripts/install.ps1 -->
| Option | Was sie tut |
|---|---|
| `-BoltStation` | Engine und App |
| `-EngineOnly` | Nur die Engine |
| `-AppOnly` | Nur die App; die Engine muss schon da sein |
| `-Not1MM` | Not1MM-plus |
| `-Renfield`, `-RenfieldOnly` | Renfield-plus, mit Prüfung der Windows-Firewall (`-RenfieldOnly` ist der alte Name) |
| `-BoltCluster` | BoltCluster |
| `-BoltSimBridge`, `-SimBridge` | BoltSimBridge |
| `-BoltTRXsim`, `-TRXsim` | BoltTRXsim |
| `-Voice`, `-BoltVoice` | BoltVoice (groß: PyTorch und ein Modell von etwa 3 GB) |
| `-ContestOnly` | Not1MM-plus, Renfield-plus und BoltCluster |
| `-NoContest` | Alles außer diesen dreien |
| `-NoVoice` | Aktualisiert ein vorhandenes BoltVoice nicht |
| `-Dir <Ordner>` | Installationsordner, Standard `C:\BoltStation` |
| `-Port <Port>` | Port der Engine, Standard 4040; gilt nur bei der ersten Installation |
| `-ForceEngine` | Baut die Engine auch, wenn sich nichts geändert hat |
| `-ForceContest` | Dasselbe für alle anderen Programme |
| `-GeenBureaublad` | Verknüpfungen nur im Startmenü |

```
.\scripts\install.ps1
.\scripts\install.ps1 -Renfield
.\scripts\install.ps1 -Not1MM -BoltCluster
```

Programme, die du nicht auswählst, bleiben, wie sie sind, und dürfen weiterlaufen. `-NoContest` geht nicht zusammen mit
`-ContestOnly`, `-Not1MM`, `-Renfield` oder `-BoltCluster`, und `-AppOnly` nicht mit `-EngineOnly` oder `-ForceEngine`.

### install.sh (Linux)

Funktioniert genauso: ohne Optionen alle Programme. BoltVoice hat unter Linux ein eigenes Skript,
`contest/boltvoice/server/install-linux.sh [Ordner]` (Standard `~/boltvoice`).

<!-- opties: scripts/install.sh -->
| Option | Was sie tut |
|---|---|
| `--boltstation` | Engine und App |
| `--engine-only` | Nur die Engine |
| `--app-only` | Nur die App; die Engine muss schon da sein |
| `--not1mm` | Not1MM-plus |
| `--renfield` | Renfield-plus |
| `--boltcluster` | BoltCluster |
| `--boltsimbridge`, `--simbridge` | BoltSimBridge |
| `--bolttrxsim`, `--trxsim` | BoltTRXsim |
| `--contest-only` | Not1MM-plus, Renfield-plus und BoltCluster |
| `--no-contest` | Alles außer diesen dreien |
| `--dir <Ordner>` | Installationsordner, Standard `/opt/boltstation` |
| `--port <Port>` | Port der Engine, Standard 4040; gilt nur bei der ersten Installation |
| `--force-engine` | Baut die Engine auch, wenn sich nichts geändert hat |
| `--force-contest` | Dasselbe für alle anderen Programme |
| `--geen-bureaublad`, `--no-desktop` | Verknüpfungen nur im Menü |
| `--help`, `-h` | Zeigt die Optionen |

### Verknüpfungen

`snelkoppelingen.ps1` oder `snelkoppelingen.cmd` (Windows):

<!-- opties: scripts/snelkoppelingen.ps1 -->
| Option | Was sie tut |
|---|---|
| `-Dir <Ordner>` | Ordner von BoltStation; ohne diese Option sucht das Skript selbst |
| `-GeenBureaublad` | Nur im Startmenü |
| `-Verwijder` | Entfernt die Verknüpfungen |

`snelkoppelingen.sh` (Linux):

<!-- opties: scripts/linux/snelkoppelingen.sh -->
| Option | Was sie tut |
|---|---|
| `--dir <Ordner>` | Ordner von BoltStation; ohne diese Option sucht das Skript selbst |
| `--geen-bureaublad`, `--no-desktop` | Nur im Menü |
| `--verwijder`, `--remove` | Entfernt die Verknüpfungen |
| `--help`, `-h` | Zeigt die Erklärung |

### Windows-Firewall

`firewall-suite.ps1` öffnet die Firewall für alle Programme, die auf dem PC sind:

<!-- opties: scripts/firewall-suite.ps1 -->
| Option | Was sie tut |
|---|---|
| `-Dir <Ordner>` | Ordner von BoltStation, Standard `C:\BoltStation` |
| `-Only <Name>` | Nur dieses Programm: `engine`, `boltstation`, `not1mm`, `renfield`, `boltcluster` oder `boltvoice` |
| `-Status` | Zeigt nur den Stand und ändert nichts |
| `-Json` | Antwortet als JSON, zur Verwendung durch ein Programm |

`firewall-renfield.ps1` oder `firewall-renfield.cmd` macht das nur für Renfield-plus:

<!-- opties: scripts/firewall-renfield.ps1 -->
| Option | Was sie tut |
|---|---|
| `-Exe <Pfad>` | Pfad zu `renfield-plus.exe`, Standard neben dem Skript |
| `-Controle` | Prüft nur und ändert nichts |
| `-Verwijder` | Entfernt die Regel |

## BoltStation

`frontend\BoltStation.exe [Option]`

<!-- opties: frontend/src-tauri/src/tray.rs -->
| Option | Was sie tut |
|---|---|
| `--tray`, `--headless` | Startet verborgen, nur mit dem Tray-Symbol |

Das geht auch über `start.cmd` aus dem Release-Paket und über `start.sh`. Die `start.bat`, die `install.ps1` anlegt, gibt
Optionen nicht weiter; starte dann `frontend\BoltStation.exe` selbst.

### StationEngine

BoltStation startet die Engine und setzt diese Optionen selbst. Du brauchst sie nur, wenn du `StationEngine.exe` einzeln
startest.

<!-- opties: engine -->
| Option | Was sie tut |
|---|---|
| `--port <Port>` | HTTP-Port, erforderlich |
| `--bind <loopback oder lan>` | Nur dieser PC (Standard) oder das ganze LAN |
| `--native-audio-output <true oder false>` | Ton über den PC, auf dem die Engine läuft, Standard `false` |
| `--webroot <Ordner>` | Ordner mit der Weboberfläche |
| `--lan-https-port <Port>` | HTTPS-Port für den Webzugang; braucht auch `--bind lan` und `--product-lan-https-port` |
| `--product-lan-https-port <Port>` | Zweite Portnummer, die die Engine beim Webzugang verlangt |
| `--receive-only <true oder false>` | Nur empfangen, Standard `false` |
| `--supervise-pid <pid>` | Koppelt die Engine an einen anderen Prozess; nur mit `--receive-only true` |

## Not1MM-plus

`not1mm-plus.exe` hat keine eigenen Optionen; alles steht in den Einstellungen. Es gibt aber
[Umgebungsvariablen](#umgebungsvariablen).

## Renfield-plus

`renfield-plus.exe [Optionen]`. Ohne Optionen öffnet sich der normale Terminalbildschirm.

<!-- opties: contest/renfield/launcher.py -->
| Option | Was sie tut |
|---|---|
| `--web [Host] [Port]` | Derselbe Bildschirm als Webseite, Standard `127.0.0.1 8000` |
| `--monitor [Host] [Port]` | Contest-Monitor dazu, Standard `127.0.0.1 8100` (auch mit der Taste `m`) |
| `--n1mm [Host] [Port]` | Hört in einem N1MM-Logger+-Netzwerk mit und startet den Monitor dazu, Standard `0.0.0.0 12060` |
| `--n1mm-test [Host] [Port]` | Sendet nachgespielte N1MM-Pakete, Standard an `127.0.0.1 12060` |
| `--vpn [Port]` | Lässt Not1MM-plus-Stationen über ein VPN zu, Standard Port 2239 (auch mit der Taste `v`) |
| `--interface <IP>` | Benutzt die Netzwerkkarte mit dieser IP-Adresse, für einen PC mit mehreren Netzwerken |
| `--demo` | Nachgespielter PACC mit Monitor, in einem eigenen Datenordner |
| `--origineel` | Der originale Renfield-Bildschirm, ohne die Plus-Funktionen, mit denselben Daten |

```
renfield-plus.exe --monitor 0.0.0.0 8100
renfield-plus.exe --web 0.0.0.0 8000 --monitor 0.0.0.0 8100
renfield-plus.exe --n1mm --monitor 0.0.0.0 8100
```

- Mit `0.0.0.0` ist eine Seite im ganzen LAN erreichbar, mit `127.0.0.1` nur auf dem PC selbst.
- Bei `--monitor`, `--n1mm` und `--n1mm-test` darfst du nur einen Port angeben. Bei `--web` muss der Host dabei sein:
  `--web 127.0.0.1 9000`.
- `--web` und `--origineel` gehen nicht zusammen.
- Ein `--help` gibt es nicht, und eine unbekannte Option wird ohne Meldung ignoriert. Achte also auf Tippfehler.

## BoltCluster

`boltcluster.exe [Optionen]`

<!-- opties: contest/boltcluster/boltcluster/__main__.py -->
| Option | Was sie tut |
|---|---|
| `--host <Adresse>` | Adresse der Webseite, Standard aus den Einstellungen (`127.0.0.1`) |
| `--port <Port>` | Port der Webseite, Standard aus den Einstellungen (8075) |
| `--no-browser` | Öffnet die Webseite beim Start nicht |
| `--version` | Zeigt die Version |
| `--help`, `-h` | Zeigt die Optionen |

## BoltVoice

`boltvoice.bat [Optionen]`

<!-- opties: contest/boltvoice/boltvoice/__main__.py -->
| Option | Was sie tut |
|---|---|
| `--host <Adresse>` | Adresse der Webseite, Standard aus den Einstellungen (`127.0.0.1`) |
| `--port <Port>` | Port der Webseite, Standard aus den Einstellungen (8076) |
| `--lan` | Lauscht im ganzen LAN; setze erst ein Passwort |
| `--set-password` | Setzt das Passwort (leer ist aus) und beendet sich |
| `--load` | Lädt Chatterbox sofort beim Start |
| `--no-browser` | Öffnet die Webseite beim Start nicht |
| `--version` | Zeigt die Version |
| `--help`, `-h` | Zeigt die Optionen |

`boltvoice.bat` hat kein Textfenster. Benutze für `--set-password`, `--version` und `--help` im Ordner von BoltVoice:
`venv\Scripts\python.exe -m boltvoice --set-password`.

## BoltSimBridge

`BoltSimBridge.exe [Optionen]`

<!-- opties: boltsimbridge/src/BoltSimBridge/Program.cs -->
| Option | Was sie tut |
|---|---|
| `--port <Port>` | Port der Webseite, Standard 4060 |
| `--no-browser` | Öffnet die Webseite beim Start nicht |
| `--start` | Startet die Verbindung zum Funkgerät sofort, mit den gespeicherten Einstellungen |

## BoltTRXsim

`BoltTRXsim.exe [Optionen]`

<!-- opties: boltsimbridge/src/BoltTRXsim/Program.cs -->
| Option | Was sie tut |
|---|---|
| `--radio <ft897, ft950 oder ic7300>` | Das Funkgerät, das nachgebildet wird; sonst das zuletzt gewählte |
| `--serial <Port>` | CAT auch an einem COM-Port, zum Beispiel `COM5` |
| `--lan` | CAT, Audio und RTL auch von anderen PCs erreichbar |
| `--port <Port>` | Port der Webseite, Standard 4061 |
| `--cat <Port>` | Port für CAT, Standard 4711 |
| `--audio <Port>` | Port für Audio, Standard 4710 |
| `--rtl <Port>` | Port des nachgebildeten RTL-SDR, Standard 1234 |
| `--no-browser` | Öffnet die Webseite beim Start nicht |

## Umgebungsvariablen

Diese setzt du vor dem Start, zum Beispiel `set NOT1MM_HOME=D:\log`.

<!-- variabelen -->
| Variable | Programm | Was sie tut |
|---|---|---|
| `NOT1MM_HOME` | Not1MM-plus | Anderer Datenordner |
| `NOT1MM_TCI_VOICE=0` | Not1MM-plus | Schaltet Sprache über TCI-Audio aus |
| `BOLTSTATION_HOME` | Not1MM-plus | Ordner von BoltStation |
| `RENFIELD_HOME` | Renfield-plus | Anderer Datenordner |
| `RENFIELD_LOG_LEVEL` | Renfield-plus | `DEBUG`, `INFO` (Standard) oder `WARNING` |
| `RENFIELD_N1MM_CONTEST` | Renfield-plus | Contest-Plug-in, wenn der Name von N1MM nicht erkannt wird |
| `RENFIELD_MONITOR_HOURS` | Renfield-plus | Dauer des Contests in Stunden, für den Monitor |
| `BOLTCLUSTER_HOME` | BoltCluster, Not1MM-plus | Anderer Datenordner von BoltCluster |
| `BOLTVOICE_HOME` | BoltVoice | Anderer Datenordner |
| `BOLTSIMBRIDGE_DATA` | BoltSimBridge | Anderer Datenordner |
| `BOLTSIMBRIDGE_RTLTCP` | BoltSimBridge | Eigener Pfad zu `rtl_tcp` |
| `BOLTCAT_RIGCTLD` | BoltSimBridge | Eigener Pfad zu `rigctld` von Hamlib |
| `BOLTTRXSIM_DATA` | BoltTRXsim | Anderer Datenordner |
| `BOLTSTATION_DATA_DIR` | BoltStation, BoltVoice | Anderer Datenordner von BoltStation |
| `BOLTSTATION_CONFIG` | BoltStation | Andere `engine.json` |
| `BOLTSTATION_ENGINE_URL` | BoltStation | Benutzt eine Engine, die schon irgendwo läuft |
| `BOLTSTATION_ENGINE_BIN` | BoltStation | Eigener Pfad zu StationEngine |
| `BOLTSTATION_WEBROOT` | BoltStation | Anderer Ordner mit der Weboberfläche |
| `BOLTSTATION_EGRESS_ALLOW` | BoltStation | Zusätzliche Internet-Hosts, die die Engine erreichen darf |
| `BOLTSTATION_SPOT_MAX_AGE_MIN` | BoltStation | Wie lange Spots stehen bleiben, in Minuten (Standard 60) |
| `BOLTSTATION_CW_HOLD=0` | BoltStation | Hält den Sender zwischen CW-Nachrichten nicht |
| `BOLTSTATION_NO_DEPCHECK=1` | BoltStation (Linux) | Überspringt die Prüfung der Bibliotheken in `start.sh` |

## Testprogramme

Diese gehören zum Quellcode und sind nicht in den Paketen.

`python -m contestsim [contest ...]`, in `contest/simulator`:

<!-- opties: contest/simulator/contestsim/__main__.py -->
| Option | Was sie tut |
|---|---|
| `--lijst` | Zeigt die Contests mit Regeln |
| `--regels` | Zeigt die geltenden Regeln |
| `--controleer-regels` | Prüft, ob die zitierten Regeln noch auf der Website stehen |
| `--kant <Land>` | Land des eigenen Teilnehmers, zum Beispiel `PA` oder `DL` |
| `--scenario <Name>` | `gewoon`, `bijzonder` oder `dubbel`; Standard alle drei |
| `--qso <Anzahl>` | Anzahl QSOs, Standard 400 |
| `--werkplekken <Anzahl>` | Anzahl Arbeitsplätze, Standard 3 |
| `--zaad <Zahl>` | Eine andere Zahl ergibt ein anderes Log, Standard 1 |
| `--rapport <Ordner>` | Schreibt den Bericht in diesen Ordner |
| `--taken <Anzahl>` | Anzahl Prozesse gleichzeitig |
| `--streng` | Gibt bei einer Abweichung den Fehlercode 1 |
| `--help`, `-h` | Zeigt die Optionen |

`python -m suitetest`, in `contest/suitetest`:

<!-- opties: contest/suitetest/suitetest/__main__.py -->
| Option | Was sie tut |
|---|---|
| `--stations <1 bis 6>` | Anzahl Arbeitsplätze, Standard 6 |
| `--diensten <Anzahl>` | Operatorwechsel pro Arbeitsplatz, Standard 4 |
| `--qso <Anzahl>` | Anzahl QSOs, Standard 288 |
| `--zaad <Zahl>` | Eine andere Zahl ergibt ein anderes Log, Standard 1 |
| `--land <Land>` | Land der eigenen Station, Standard `PA` |
| `--vensters` | Zeigt die Fenster von Not1MM |
| `--engine <Pfad>` | Testet auch diese StationEngine |
| `--rapport <Ordner>` | Speichert Bericht, Logs und Bildschirmfotos |
| `--help`, `-h` | Zeigt die Optionen |

`scripts\test\boltstation-test.ps1` (PowerShell 7):

<!-- opties: scripts/test/boltstation-test.ps1 -->
| Option | Was sie tut |
|---|---|
| `-EnginePort <Port>` | Port der Engine, Standard 4040 |
| `-CatPort <Port>` | CAT-Port, Standard 19090 |
| `-TciPort <Port>` | TCI-Port, Standard 40001 |
| `-WinkeyPort <Port>` | Winkeyer-Port, Standard 4545 |
| `-WebPort <Port>` | Port des Webzugangs, Standard 5809 |
| `-WebCode <Code>` | Code des Webzugangs |
| `-Zend` | Sendet wirklich: nur an einer Dummyload oder mit kleiner Leistung |

`scripts\test\winkey-test.ps1`:

<!-- opties: scripts/test/winkey-test.ps1 -->
| Option | Was sie tut |
|---|---|
| `-Port <Port>` | Port des Winkeyers, Standard 4545 |
| `-HostName <Adresse>` | Adresse von BoltStation, Standard `127.0.0.1` |
