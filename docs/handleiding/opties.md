# Command-line opties

**Nederlands** · [English](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/opties.en.md) · [Deutsch](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/opties.de.md)

Alle opties die je bij het starten kunt meegeven, per programma en per script. De voorbeelden gaan uit van Windows; op
Linux heten de programma's hetzelfde, zonder `.exe`. De nieuwste versie staat op
[GitHub](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/opties.md).

## Installatiescripts

### install.ps1 (Windows)

Zonder opties installeert of werkt `.\scripts\install.ps1` alle programma's bij, behalve BoltVoice als die er nog niet
staat. Met een of meer van deze opties doet het script alleen die programma's:

<!-- opties: scripts/install.ps1 -->
| Optie | Wat het doet |
|---|---|
| `-BoltStation` | Engine en app |
| `-EngineOnly` | Alleen de engine |
| `-AppOnly` | Alleen de app; de engine moet er al staan |
| `-Not1MM` | Not1MM-plus |
| `-Renfield`, `-RenfieldOnly` | Renfield-plus, met controle van de Windows-firewall (`-RenfieldOnly` is de oude naam) |
| `-BoltCluster` | BoltCluster |
| `-BoltSimBridge`, `-SimBridge` | BoltSimBridge |
| `-BoltTRXsim`, `-TRXsim` | BoltTRXsim |
| `-Voice`, `-BoltVoice` | BoltVoice (groot: PyTorch en ongeveer 3 GB model) |
| `-ContestOnly` | Not1MM-plus, Renfield-plus en BoltCluster |
| `-NoContest` | Alles behalve die drie |
| `-NoVoice` | Werkt een bestaande BoltVoice niet bij |
| `-Dir <map>` | Installatiemap, standaard `C:\BoltStation` |
| `-Port <poort>` | Poort van de engine, standaard 4040; geldt alleen bij de eerste installatie |
| `-ForceEngine` | Bouwt de engine ook als er niets veranderd is |
| `-ForceContest` | Hetzelfde voor alle andere programma's |
| `-GeenBureaublad` | Snelkoppelingen alleen in het Startmenu |

```
.\scripts\install.ps1
.\scripts\install.ps1 -Renfield
.\scripts\install.ps1 -Not1MM -BoltCluster
```

Programma's die je niet kiest, blijven zoals ze zijn en mogen blijven draaien. `-NoContest` gaat niet samen met
`-ContestOnly`, `-Not1MM`, `-Renfield` of `-BoltCluster`, en `-AppOnly` niet met `-EngineOnly` of `-ForceEngine`.

### install.sh (Linux)

Werkt hetzelfde: zonder opties alle programma's. BoltVoice heeft op Linux een eigen script,
`contest/boltvoice/server/install-linux.sh [map]` (standaard `~/boltvoice`).

<!-- opties: scripts/install.sh -->
| Optie | Wat het doet |
|---|---|
| `--boltstation` | Engine en app |
| `--engine-only` | Alleen de engine |
| `--app-only` | Alleen de app; de engine moet er al staan |
| `--not1mm` | Not1MM-plus |
| `--renfield` | Renfield-plus |
| `--boltcluster` | BoltCluster |
| `--boltsimbridge`, `--simbridge` | BoltSimBridge |
| `--bolttrxsim`, `--trxsim` | BoltTRXsim |
| `--contest-only` | Not1MM-plus, Renfield-plus en BoltCluster |
| `--no-contest` | Alles behalve die drie |
| `--dir <map>` | Installatiemap, standaard `/opt/boltstation` |
| `--port <poort>` | Poort van de engine, standaard 4040; geldt alleen bij de eerste installatie |
| `--force-engine` | Bouwt de engine ook als er niets veranderd is |
| `--force-contest` | Hetzelfde voor alle andere programma's |
| `--geen-bureaublad`, `--no-desktop` | Snelkoppelingen alleen in het menu |
| `--help`, `-h` | Toont de opties |

### Snelkoppelingen

`snelkoppelingen.ps1` of `snelkoppelingen.cmd` (Windows):

<!-- opties: scripts/snelkoppelingen.ps1 -->
| Optie | Wat het doet |
|---|---|
| `-Dir <map>` | Map van BoltStation; zonder deze optie zoekt het script zelf |
| `-GeenBureaublad` | Alleen in het Startmenu |
| `-Verwijder` | Haalt de snelkoppelingen weg |

`snelkoppelingen.sh` (Linux):

<!-- opties: scripts/linux/snelkoppelingen.sh -->
| Optie | Wat het doet |
|---|---|
| `--dir <map>` | Map van BoltStation; zonder deze optie zoekt het script zelf |
| `--geen-bureaublad`, `--no-desktop` | Alleen in het menu |
| `--verwijder`, `--remove` | Haalt de snelkoppelingen weg |
| `--help`, `-h` | Toont de uitleg |

### Windows-firewall

`firewall-suite.ps1` zet de firewall open voor alle programma's die op de pc staan:

<!-- opties: scripts/firewall-suite.ps1 -->
| Optie | Wat het doet |
|---|---|
| `-Dir <map>` | Map van BoltStation, standaard `C:\BoltStation` |
| `-Only <naam>` | Alleen dit programma: `engine`, `boltstation`, `not1mm`, `renfield`, `boltcluster` of `boltvoice` |
| `-Status` | Toont alleen de stand en verandert niets |
| `-Json` | Antwoord als JSON, voor gebruik door een programma |

`firewall-renfield.ps1` of `firewall-renfield.cmd` doet dat alleen voor Renfield-plus:

<!-- opties: scripts/firewall-renfield.ps1 -->
| Optie | Wat het doet |
|---|---|
| `-Exe <pad>` | Pad naar `renfield-plus.exe`, standaard naast het script |
| `-Controle` | Controleert alleen en verandert niets |
| `-Verwijder` | Haalt de regel weg |

## BoltStation

`frontend\BoltStation.exe [optie]`

<!-- opties: frontend/src-tauri/src/tray.rs -->
| Optie | Wat het doet |
|---|---|
| `--tray`, `--headless` | Start verborgen, met alleen het tray-icoon |

Dit werkt ook via `start.cmd` uit het releasepakket en via `start.sh`. De `start.bat` die `install.ps1` maakt, geeft
opties niet door; start dan `frontend\BoltStation.exe` zelf.

### StationEngine

BoltStation start de engine en vult deze opties zelf in. Je hebt ze alleen nodig als je `StationEngine.exe` los start.

<!-- opties: engine -->
| Optie | Wat het doet |
|---|---|
| `--port <poort>` | HTTP-poort, verplicht |
| `--bind <loopback of lan>` | Alleen deze pc (standaard) of het hele LAN |
| `--native-audio-output <true of false>` | Geluid via de pc waar de engine draait, standaard `false` |
| `--webroot <map>` | Map met de webinterface |
| `--lan-https-port <poort>` | HTTPS-poort voor webtoegang; vraagt ook `--bind lan` en `--product-lan-https-port` |
| `--product-lan-https-port <poort>` | Tweede poortnummer dat de engine bij webtoegang eist |
| `--receive-only <true of false>` | Alleen ontvangen, standaard `false` |
| `--supervise-pid <pid>` | Koppelt de engine aan een ander proces; alleen met `--receive-only true` |

## Not1MM-plus

`not1mm-plus.exe` heeft geen eigen opties; alles staat in de instellingen. Wel zijn er
[omgevingsvariabelen](#omgevingsvariabelen).

## Renfield-plus

`renfield-plus.exe [opties]`. Zonder opties opent het gewone terminalscherm.

<!-- opties: contest/renfield/launcher.py -->
| Optie | Wat het doet |
|---|---|
| `--web [host] [poort]` | Hetzelfde scherm als webpagina, standaard `127.0.0.1 8000` |
| `--monitor [host] [poort]` | Contest-monitor erbij, standaard `127.0.0.1 8100` (ook met toets `m`) |
| `--n1mm [host] [poort]` | Luistert mee op een N1MM Logger+-netwerk en start de monitor erbij, standaard `0.0.0.0 12060` |
| `--n1mm-test [host] [poort]` | Stuurt nagespeelde N1MM-pakketten, standaard naar `127.0.0.1 12060` |
| `--vpn [poort]` | Laat Not1MM-plus-stations via een VPN toe, standaard poort 2239 (ook met toets `v`) |
| `--interface <ip>` | Gebruikt de netwerkkaart met dit IP-adres, voor een pc met meer netwerken |
| `--demo` | Nagespeelde PACC met monitor, in een eigen datamap |
| `--origineel` | Het originele Renfield-scherm, zonder de plus-functies, op dezelfde data |

```
renfield-plus.exe --monitor 0.0.0.0 8100
renfield-plus.exe --web 0.0.0.0 8000 --monitor 0.0.0.0 8100
renfield-plus.exe --n1mm --monitor 0.0.0.0 8100
```

- Met `0.0.0.0` is een pagina op het hele LAN te bereiken, met `127.0.0.1` alleen op de pc zelf.
- Bij `--monitor`, `--n1mm` en `--n1mm-test` mag je alleen een poort opgeven. Bij `--web` moet de host erbij:
  `--web 127.0.0.1 9000`.
- `--web` en `--origineel` gaan niet samen.
- Een `--help` is er niet, en een onbekende optie wordt zonder melding genegeerd. Let dus op tikfouten.

## BoltCluster

`boltcluster.exe [opties]`

<!-- opties: contest/boltcluster/boltcluster/__main__.py -->
| Optie | Wat het doet |
|---|---|
| `--host <adres>` | Adres van de webpagina, standaard uit de instellingen (`127.0.0.1`) |
| `--port <poort>` | Poort van de webpagina, standaard uit de instellingen (8075) |
| `--no-browser` | Opent de webpagina niet bij het starten |
| `--version` | Toont de versie |
| `--help`, `-h` | Toont de opties |

## BoltVoice

`boltvoice.bat [opties]`

<!-- opties: contest/boltvoice/boltvoice/__main__.py -->
| Optie | Wat het doet |
|---|---|
| `--host <adres>` | Adres van de webpagina, standaard uit de instellingen (`127.0.0.1`) |
| `--port <poort>` | Poort van de webpagina, standaard uit de instellingen (8076) |
| `--lan` | Luistert op het hele LAN; zet eerst een wachtwoord |
| `--set-password` | Zet het wachtwoord (leeg is uit) en stopt |
| `--load` | Laadt Chatterbox meteen bij het starten |
| `--no-browser` | Opent de webpagina niet bij het starten |
| `--version` | Toont de versie |
| `--help`, `-h` | Toont de opties |

`boltvoice.bat` heeft geen tekstvenster. Gebruik voor `--set-password`, `--version` en `--help` in de map van BoltVoice:
`venv\Scripts\python.exe -m boltvoice --set-password`.

## BoltSimBridge

`BoltSimBridge.exe [opties]`

<!-- opties: boltsimbridge/src/BoltSimBridge/Program.cs -->
| Optie | Wat het doet |
|---|---|
| `--port <poort>` | Poort van de webpagina, standaard 4060 |
| `--no-browser` | Opent de webpagina niet bij het starten |
| `--start` | Start de verbinding met de radio meteen, met de bewaarde instellingen |

## BoltTRXsim

`BoltTRXsim.exe [opties]`

<!-- opties: boltsimbridge/src/BoltTRXsim/Program.cs -->
| Optie | Wat het doet |
|---|---|
| `--radio <ft897, ft950 of ic7300>` | De radio die nagebootst wordt; anders de laatst gekozen |
| `--serial <poort>` | CAT ook op een COM-poort, bijvoorbeeld `COM5` |
| `--lan` | CAT, audio en RTL ook bereikbaar vanaf andere pc's |
| `--port <poort>` | Poort van de webpagina, standaard 4061 |
| `--cat <poort>` | Poort voor CAT, standaard 4711 |
| `--audio <poort>` | Poort voor audio, standaard 4710 |
| `--rtl <poort>` | Poort van de nagebootste RTL-SDR, standaard 1234 |
| `--no-browser` | Opent de webpagina niet bij het starten |

## Omgevingsvariabelen

Deze zet je vóór het starten, bijvoorbeeld `set NOT1MM_HOME=D:\log`.

<!-- variabelen -->
| Variabele | Programma | Wat het doet |
|---|---|---|
| `NOT1MM_HOME` | Not1MM-plus | Andere datamap |
| `NOT1MM_TCI_VOICE=0` | Not1MM-plus | Zet spraak via TCI-audio uit |
| `BOLTSTATION_HOME` | Not1MM-plus | Map van BoltStation |
| `RENFIELD_HOME` | Renfield-plus | Andere datamap |
| `RENFIELD_LOG_LEVEL` | Renfield-plus | `DEBUG`, `INFO` (standaard) of `WARNING` |
| `RENFIELD_N1MM_CONTEST` | Renfield-plus | Contest-plug-in als de naam van N1MM niet herkend wordt |
| `RENFIELD_MONITOR_HOURS` | Renfield-plus | Duur van de contest in uren, voor de monitor |
| `BOLTCLUSTER_HOME` | BoltCluster, Not1MM-plus | Andere datamap van BoltCluster |
| `BOLTVOICE_HOME` | BoltVoice | Andere datamap |
| `BOLTSIMBRIDGE_DATA` | BoltSimBridge | Andere datamap |
| `BOLTSIMBRIDGE_RTLTCP` | BoltSimBridge | Eigen pad naar `rtl_tcp` |
| `BOLTCAT_RIGCTLD` | BoltSimBridge | Eigen pad naar `rigctld` van Hamlib |
| `BOLTTRXSIM_DATA` | BoltTRXsim | Andere datamap |
| `BOLTSTATION_DATA_DIR` | BoltStation, BoltVoice | Andere datamap van BoltStation |
| `BOLTSTATION_CONFIG` | BoltStation | Ander `engine.json` |
| `BOLTSTATION_ENGINE_URL` | BoltStation | Gebruikt een engine die al ergens draait |
| `BOLTSTATION_ENGINE_BIN` | BoltStation | Eigen pad naar StationEngine |
| `BOLTSTATION_WEBROOT` | BoltStation | Andere map met de webinterface |
| `BOLTSTATION_EGRESS_ALLOW` | BoltStation | Extra internethosts die de engine mag bereiken |
| `BOLTSTATION_SPOT_MAX_AGE_MIN` | BoltStation | Hoe lang spots blijven staan, in minuten (standaard 60) |
| `BOLTSTATION_CW_HOLD=0` | BoltStation | Houdt de zender niet aan tussen CW-berichten |
| `BOLTSTATION_NO_DEPCHECK=1` | BoltStation (Linux) | Slaat de controle op bibliotheken in `start.sh` over |

## Testprogramma's

Deze horen bij de broncode en zitten niet in de pakketten.

`python -m contestsim [contest ...]`, in `contest/simulator`:

<!-- opties: contest/simulator/contestsim/__main__.py -->
| Optie | Wat het doet |
|---|---|
| `--lijst` | Toont de contests met reglement |
| `--regels` | Toont het reglement dat geldt |
| `--controleer-regels` | Kijkt of de geciteerde regels nog op de website staan |
| `--kant <land>` | Land van de eigen deelnemer, bijvoorbeeld `PA` of `DL` |
| `--scenario <naam>` | `gewoon`, `bijzonder` of `dubbel`; standaard alle drie |
| `--qso <aantal>` | Aantal QSO's, standaard 400 |
| `--werkplekken <aantal>` | Aantal werkplekken, standaard 3 |
| `--zaad <getal>` | Ander getal geeft een ander log, standaard 1 |
| `--rapport <map>` | Schrijft het rapport naar deze map |
| `--taken <aantal>` | Aantal processen tegelijk |
| `--streng` | Geeft foutcode 1 bij een afwijking |
| `--help`, `-h` | Toont de opties |

`python -m suitetest`, in `contest/suitetest`:

<!-- opties: contest/suitetest/suitetest/__main__.py -->
| Optie | Wat het doet |
|---|---|
| `--stations <1 t/m 6>` | Aantal werkplekken, standaard 6 |
| `--diensten <aantal>` | Operatorwissels per werkplek, standaard 4 |
| `--qso <aantal>` | Aantal QSO's, standaard 288 |
| `--zaad <getal>` | Ander getal geeft een ander log, standaard 1 |
| `--land <land>` | Land van het eigen station, standaard `PA` |
| `--vensters` | Laat de vensters van Not1MM zien |
| `--engine <pad>` | Test ook deze StationEngine |
| `--rapport <map>` | Bewaart rapport, logs en schermafdrukken |
| `--help`, `-h` | Toont de opties |

`scripts\test\boltstation-test.ps1` (PowerShell 7):

<!-- opties: scripts/test/boltstation-test.ps1 -->
| Optie | Wat het doet |
|---|---|
| `-EnginePort <poort>` | Poort van de engine, standaard 4040 |
| `-CatPort <poort>` | CAT-poort, standaard 19090 |
| `-TciPort <poort>` | TCI-poort, standaard 40001 |
| `-WinkeyPort <poort>` | Winkeyer-poort, standaard 4545 |
| `-WebPort <poort>` | Poort van de webtoegang, standaard 5809 |
| `-WebCode <code>` | Code van de webtoegang |
| `-Zend` | Zendt echt: alleen op een dummyload of met laag vermogen |

`scripts\test\winkey-test.ps1`:

<!-- opties: scripts/test/winkey-test.ps1 -->
| Optie | Wat het doet |
|---|---|
| `-Port <poort>` | Poort van de Winkeyer, standaard 4545 |
| `-HostName <adres>` | Adres van BoltStation, standaard `127.0.0.1` |
