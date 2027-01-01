<div align="center">

# ⚡ BoltStation

**Eine lokale, schnelle Desktop-Oberfläche für den Hermes-Lite 2**

Windows x64 · Linux x64 · kein Konto · keine Cloud · keine Telemetrie

[Nederlands](README.md) · [English](README.en.md) · **Deutsch**

[![Spendier mir einen Kaffee](https://img.shields.io/badge/Ko--fi-Kaffee%20spendieren-ff5e5b?logo=ko-fi&logoColor=white)](https://ko-fi.com/pe5jw)

</div>

---

> **Benutzt du BoltStation?** [Sag mir mit deinem Rufzeichen Bescheid](https://github.com/pe5jw/BoltStation/issues/new?title=Ich%20benutze%20BoltStation%3A%20%5Bdein%20Rufzeichen%5D), dann weiß ich, dass es Benutzer gibt. Du brauchst dafür ein kostenloses GitHub-Konto, und deine Nachricht ist öffentlich.

BoltStation ist eine Desktop-Bedienung für den SDR-Transceiver **Hermes-Lite 2**. Alles läuft auf deinem eigenen PC: die Radio-Engine, die DSP und die Oberfläche. Nichts geht ins Internet, außer dem, was du selbst einschaltest.

## Warum BoltStation

- **Deins, auf deinem PC** — kein Login, keine Registrierung, keine Updates oder Meldungen von außen
- **Fenster, wo du sie haben willst** — jedes Panel ist ein eigenes Fenster, das du über alle Monitore verschieben, skalieren und zoomen kannst
- **Ein TRX-Bildschirm** — VFO, Band, Betriebsart, Filter, Panadapter, Wasserfall und Anzeigen beieinander
- **Eigene Fenster je Funktion** — TRX, Decoder (CW, RTTY, PSK, Hell, SSTV, WSPR, FT8/FT4, Analyse), Log, Einstellungen
- **Auch im Browser** — optionaler Webzugang im LAN oder über Tailscale: hören, senden, MIDI
- **Arbeitet mit deinem eigenen Logger** — BoltStation verhält sich wie ein Funkgerät: CAT (Kenwood), TCI, Winkeyer. Für Conteste gibt es Not1MM-plus und Renfield-plus (Multi-OP): Versionen von Not1MM und Renfield, angepasst für den Einsatz mit BoltStation, die über TCI arbeiten, auch mit Sprachmakros (siehe [Contest-Logger](#contest-logger-not1mm-plus-und-renfield-plus))
- **Klein und sparsam** — natives Fenster über Tauri, kein mitgelieferter Browser

Die Oberfläche gibt es auf Deutsch, Englisch und Niederländisch (**Einstellungen → Darstellung**; beim ersten Start ist sie niederländisch, dort heißt es **Instellingen → Weergave**).

## Anleitungen

- [BoltStation](docs/handleiding/boltstation.de.md): vom ersten Start bis zum Webzugang
- [Conteste mit Not1MM-plus und Renfield-plus](docs/handleiding/contest.de.md): allein oder im Team
- [BoltCluster](contest/boltcluster/LEES-MIJ.de.md): DX-Spots filtern
- [BoltSimBridge](boltsimbridge/LEES-MIJ.de.md): ein anderes Funkgerät als den HL2 benutzen, über Hamlib und Soundkarte (erste Version)
- [BoltTRXsim](boltsimbridge/BoltTRXsim.de.md): bildet ein FT-897, FT-950 oder einen IC-7300 nach, um BoltSimBridge zu testen
- [Kommandozeilenoptionen](docs/handleiding/opties.de.md): für alle Programme und Installationsskripte
- [Alle Anleitungen](docs/handleiding/README.de.md)

## Fenster

| Fenster | Inhalt |
|---|---|
| **TRX** | VFO A/B, Split, RIT/XIT, Band, Betriebsart, Filter (auch eSSB bis 6 kHz, Kanten ziehbar), MOX/TUNE, TX-Filter, Panadapter + Wasserfall, Anzeigen |
| **Decoder** | Analyse (USB/LSB/AM/FM: Spektrum, Signalerkennung mit Merkmalen und Sicherheit, Breitbandanalyse bis 10 kHz mit IQ-Spektrum, SSB-Abstimmhilfe), CW (klassisch und DeepCW), RTTY (klassisch und intelligent), PSK31/63/125 und QPSK31, Hell (Feld-Hell, Slow Hell, x5, x9, FSK-Hell, Hell 80), SSTV (Martin, Scottie, Robot, PD; empfangen und senden), WSPR, FT8/FT4 über WSJT-X |
| **Log** | Logbuch mit Contest-Modus, ADIF-Export, Makros und F-Tasten |
| **Bandmap** | DX-Spots eines Bandes als Liste neben dem VFO (öffnen unter Einstellungen → Darstellung) |
| **Einstellungen** | Station, Audio (mit Verzögerung je Schritt), DSP, PureSignal, Hardware, Speicher, MIDI, Verbindungen, Web, DVK, Makros, CW, Darstellung, Über |

> Status: in Entwicklung. Siehe [Roadmap](#roadmap).

## Alles in einem Ordner

BoltStation schreibt nichts in dein Benutzerprofil. Alles steht im Installationsordner:

```
C:\BoltStation\            (Linux: /opt/boltstation/)
├── frontend\               die App
├── engine\publish\         die Engine
├── config\engine.json      Port (Standard 4040) und Einstellungen
└── data\                   alle Daten
    ├── local\  roaming\  common\   Engine-Einstellungen, Logbuch, Logs
    ├── webview\            gespeicherte Einstellungen der Oberfläche
    ├── windows.json        Position und Größe jedes Fensters
    ├── midi.json           MIDI-Zuordnungen
    ├── dvk\                Sprachspeicher
    ├── tts\                Text zu Sprache: Piper, Stimmen, tts.json
    ├── certs\              BoltStation-CA und eventuell ein eigenes Webzertifikat
    ├── web.json  app.json  Webzugang und Infobereich
    └── logs\               Konsolenausgabe der Engine
```

Ordner weg = alles weg. Eine andere Installation (auch von anderer Software auf Basis von station-engine) teilt hiermit nichts.

## Datenschutz

BoltStation baut standardmäßig **keine einzige Internetverbindung** auf. Die folgenden Funktionen sind optional und bleiben aus, bis du sie einschaltest:

| Funktion | Was sie tut | Standard |
|---|---|---|
| DX-Cluster | Telnet-Verbindung zu einem Cluster deiner Wahl | aus |
| QRZ.com | Rufzeichen im Logbuch nachschlagen | aus |
| APRS-IS | APRS-Daten auf der Karte | aus |
| NTP-Prüfung | Uhrprüfung für das FT8-Timing | aus |
| Webzugang | HTTPS-Port im LAN (und Tailscale) für den Browser; nichts ins Internet | aus |
| BoltCluster (eigenes Programm) | Telnet zu den DX-Cluster-/RBN-Servern, die du einträgst; Spots über TCI an BoltStation | aus |
| BoltCluster: Liste aktualisieren | Holt die Clusterliste von dxcluster.info und testet die Cluster in der Nähe, nur wenn du auf den Knopf drückst | aus |
| Text zu Sprache | Einmaliger Download von Piper (GitHub) und Stimmen (Hugging Face), nur wenn du auf den Knopf drückst; danach offline | aus |

## Installation

### Herunterladen (empfohlen)

Auf der [Releases-Seite](https://github.com/pe5jw/BoltStation/releases) steht je Version ein komplettes Paket:
Engine (mit allen Patches), App und Weboberfläche. Entpacken und starten, es muss nichts gebaut werden.

- **Windows x64:** `BoltStation-<Version>-windows-x64.zip` z. B. nach `C:\BoltStation` entpacken, dann `start.cmd`.
  Windows warnt beim ersten Mal eventuell (unbekannter Herausgeber): *Weitere Informationen → Trotzdem ausführen*.
- **Linux x64:** `BoltStation-<Version>-linux-x64.tar.gz` z. B. nach `/opt/boltstation` entpacken, dann `./start.sh`.
  Nötig: `libwebkit2gtk-4.1-0 libgtk-3-0 libasound2 libayatana-appindicator3-1`; `start.sh` prüft das und installiert Fehlendes über apt.

Der Port der Engine steht in `config/engine.json` (`"port"`, Standard 4040).

### Selbst bauen

Voraussetzungen zum Bauen: **git**, das **.NET 10 SDK**, **Node.js 20+** und **Rust** ([rustup.rs](https://rustup.rs)).
Unter Linux außerdem: `sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev libasound2-dev libayatana-appindicator3-dev build-essential pkg-config`.
Unter Windows außerdem: die Visual Studio Build Tools (C++); WebView2 ist in Windows 10/11 schon enthalten.
Für Not1MM-plus, Renfield-plus und BoltCluster auch **Python 3.11+** (Windows: `winget install Python.Python.3.12`; Linux: `sudo apt install python3-venv binutils libportaudio2 libsndfile1 libxcb-cursor0`). BoltSimBridge braucht unter Linux Hamlib (`sudo apt install libhamlib-utils`), und für einen RTL-SDR `libusb-1.0-0-dev`.

**Linux x64**

```bash
git clone https://github.com/pe5jw/BoltStation
cd BoltStation
bash scripts/install.sh            # optional: --port <Port> --dir /opt/boltstation
```

**Windows x64** (PowerShell)

```powershell
git clone https://github.com/pe5jw/BoltStation
cd BoltStation
.\scripts\install.ps1              # optional: -Port <Port> -Dir C:\BoltStation
```

Ohne Optionen installiert das Skript **alle Programme** und aktualisiert sie nach einem `git pull`. Was sich nicht geändert hat, überspringt es;
nur die BoltStation-App wird immer gebaut. Mit einer Option machst du **nur dieses Programm**. Mehrere Optionen zusammen gehen auch.

| Windows | Linux | Programm |
|---|---|---|
| `-BoltStation` | `--boltstation` | BoltStation (Engine und App) |
| `-Not1MM` | `--not1mm` | Not1MM-plus |
| `-Renfield` | `--renfield` | Renfield-plus |
| `-BoltCluster` | `--boltcluster` | BoltCluster |
| `-BoltSimBridge` | `--boltsimbridge` | BoltSimBridge |
| `-BoltTRXsim` | `--bolttrxsim` | BoltTRXsim |
| `-Voice` | [eigenes Skript](contest/boltvoice/LEES-MIJ.de.md) | BoltVoice |

BoltVoice ist so groß (5 GB und mehr), dass du es beim ersten Mal selbst mit `-Voice` wählst. Danach wird es unter Windows mit aktualisiert.
Deine `data`-Ordner bleiben erhalten. Die übrigen Optionen stehen oben im Skript.

Ohne `--port`/`-Port` wird es 4040. Du kannst den Port später jederzeit in `config/engine.json` ändern.

Danach startest du mit `start.sh` / `start.bat` oder über das Menü. BoltStation startet die Engine selbst und beendet sie beim Schließen wieder, auch wenn die App abstürzt.

**Infobereich (Tray):** BoltStation sitzt im Infobereich. Beim Schließen des TRX-Fensters (X) fragt BoltStation, ob es
in den Infobereich soll (Engine und Webzugang laufen weiter) oder beendet werden soll; wenn du die Wahl merken lässt (oder in Einstellungen → Web)
gilt sie dauerhaft. Beenden geht auch über das Tray-Menü. Mit `--headless` startet BoltStation ohne Fenster.

Das Skript holt den Quellcode der Engine (festgelegte, getestete Version aus [`engine.lock`](engine.lock)), wendet die Patches aus [`engine-patches/`](engine-patches/README.de.md) an und baut alles lokal.

## Contest-Logger: Not1MM-plus und Renfield-plus

BoltStation ist das Funkgerät; der Logger ist der Chef im Contest. Jeder Logger, der CAT, TCI oder Winkeyer
spricht, kann BoltStation bedienen. Für [Not1MM](https://github.com/mbridak/not1mm) und den Multi-OP-Server
[Renfield](https://github.com/mbridak/renfield) (beide K6GTE, GPL-3) gibt es **Not1MM-plus** und
**Renfield-plus**: Versionen von Not1MM und Renfield, angepasst für den Einsatz mit BoltStation (Patches in
[`contest/`](contest/README.de.md), und für Renfield die sichere renfield-plus-Schicht). Es sind keine offiziellen Releases von
K6GTE; melde Probleme bei BoltStation. Builds für Windows und Linux: entpacken und starten, kein Python
nötig, alles in einem Ordner `data` neben dem Programm. Sie sind in jedem BoltStation-Release enthalten (die
Contest-Suite: `not1mm-plus-…-boltstation-…` und `renfield-plus-…-boltstation-…`);
zwischendurch erscheinen neue Builds unter den Tags `contest-v…` auf der
[Releases-Seite](https://github.com/pe5jw/BoltStation/releases).

- **Not1MM-plus** über TCI (Port 40001): Frequenz, Betriebsart, PTT, CW (CW-Typ „CAT“), RTTY (die Engine erzeugt
  die RTTY selbst, fldigi ist nur noch zum Empfangen nötig) und Sprachmakros als TCI-Sendeaudio, ohne virtuelles Kabel. Die Sprache verwaltest du in BoltStation: `[f1]`…`[f8]` spielt deine
  Sprachspeicher ab, und die Buchstaben und Ziffern für Rufzeichen und laufende Nummern erstellt BoltStation mit
  Text zu Sprache (DVK → Buchstaben und Ziffern erstellen).
  Bei einem Operatorwechsel (Strg+O oder `OPON`) wechseln die Sprachaufnahmen mit. Laufende Nummern vom
  Server kommen meist innerhalb von 0,2 Sekunden, und das Fenster wartet nie auf das Netzwerk.
- **Renfield-plus** sammelt die QSOs aller Not1MM-Stationen im LAN oder über ein VPN, vergibt laufende Nummern und erstellt eine
  Cabrillo-Datei (mit Sendernummern, wo der Contest das verlangt) und eine ADIF-Datei mit dem Operator je QSO.
  `renfield-plus --web 0.0.0.0 8000` macht daraus eine Webseite (auch über dein Tailnet). Fällt der Server oder das Netzwerk weg,
  loggst du weiter, und die verpassten QSOs gehen später von selbst mit.
- **Contest-Monitor** (`renfield-plus --monitor 0.0.0.0 8100`, oder die Taste `m`): Weltkarte mit Live-Grayline, Punktestand,
  Rate je Arbeitsplatz und Operator, und eine Analyseseite, die das laufende Log alle 5 Sekunden durchrechnet. Mit `--n1mm`
  funktioniert der Monitor auch bei einem Team, das [N1MM Logger+](contest/renfield/N1MM-KOPPELEN.de.md) benutzt.
- **Punkte nachgerechnet:** Ein [Simulator](contest/simulator/README.de.md) spielt Conteste in beiden Programmen nach und
  vergleicht die Zählung mit der Ausschreibung. Ein [Test der ganzen Suite](contest/suitetest/README.de.md) startet alle
  Programme wirklich und spielt einen PACC mit sechs Arbeitsplätzen.
- **Andere TCI-Programme**: Die Engine kennt die RTTY-Befehle von deskHPSDR (`rtty_enable:1;`,
  `rtty_text:[Text];`, `rtty_stop;`, `rtty_drain;`, `rtty_baud`, `rtty_shift`, …, Meldung `rtty_buffer_empty;`)
  und für CW `cw_msg:rx,prefix,call,suffix;` mit Korrektur des Rufzeichens (`cw_msg:CALL;`, Meldung
  `callsign_send:CALL;`), `cw_terminal`, `cw_macros_delay`, `cw_macros_speed_up/down` und im Text
  `[+` / `[-` (25 % schneller/langsamer, `]` zurück). Aufeinanderfolgende CW-Nachrichten gehen hinaus, ohne den Sender zwischendurch
  auszuschalten. Standard-TCI-Programme merken davon nichts.
- **N1MM+ und andere Logger**: CAT als Kenwood (`{CAT1ASC PB1;}` startet einen Sprachspeicher), CW über
  `KY` oder die Winkeyer-Nachbildung.

Quellcode, Patches und Bauschritte: Ordner [`contest/`](contest/README.de.md); Erklärung für Benutzer:
[`contest/LEES-MIJ.de.md`](contest/LEES-MIJ.de.md).

## DX-Spots: BoltCluster

DX-Spots erscheinen als Rufzeichen im Spektrum. Klick auf einen Spot: BoltStation stimmt ab, stellt die richtige Betriebsart ein
und meldet den Klick an TCI-Programme (`clicked_on_spot`, ein Logger kann das Rufzeichen dann übernehmen). Der Knopf
**Spots** in der Spektrumleiste schaltet sie ein oder aus. Jeder Spot, den ein TCI-Programm mit `spot:` an die
Engine schickt, erscheint im Spektrum. Das kann ein Logger sein, aber auch BoltCluster.

**BoltCluster** ist ein eigenes Programm (Teil der BoltContestSuite, Ordner [`contest/boltcluster/`](contest/boltcluster/LEES-MIJ.de.md), in jedem Release als
`boltcluster-…-boltstation-…`). Es holt Spots von einem DX-Cluster (Telnet), vom RBN/CW-Skimmer oder von einem
Cluster/Skimmer in deinem LAN und filtert nach:

- Band und Betriebsart;
- Kontinent, DXCC-Land und CQ-Zone;
- Rufzeichen und Wörtern;
- Skimmer-SNR;
- Spottern in deiner Nähe.

BoltCluster ist selbst auch ein Telnet-Cluster (Port 7373), sodass Not1MM und andere Logger dieselben gefilterten Spots bekommen. Bei mehreren Stationen holt
ein [zentraler BoltCluster](contest/boltcluster/LEES-MIJ.de.md#mehrere-stationen-zentral-und-lokal) die Spots für alle PCs.

Einstellen geht im Browser (http://127.0.0.1:8075). Alle Quellen sind standardmäßig aus: BoltCluster
verbindet sich nur mit den Servern, die du selbst einträgst. Cluster wählst du aus einer Liste nach Entfernung von deinem Locator, mit den stabilsten Knoten in der Nähe als Empfehlung. Diese Liste holst du mit **Liste aktualisieren** bei AD1C (dxcluster.info); danach testet BoltCluster von deinem eigenen PC aus, welche Cluster in der Nähe antworten.

## Bedienung

| Aktion | Wie |
|---|---|
| Abstimmen | Mausrad auf einer Ziffer des VFO, oder Mausrad / Klick im Panadapter |
| Frequenz eingeben | Doppelklick auf den VFO (`7.074` = MHz, `7074` = kHz) |
| Grober Schritt | Umschalt + Mausrad im Panadapter |
| Notch | Rechtsklick im Spektrum; Alt + Mausrad ändert die Breite |
| Boden, Oberkante und Tempo des Wasserfalls | Spektrummenü (Zahnrad beim Spektrum) |
| Fenster größer/kleiner | Einfach ziehen: der Inhalt skaliert mit |
| Zoomen im Fenster | Strg + Mausrad, Strg +/−, Strg 0 = zurück auf 100 % |
| Anderes Fenster öffnen | Knöpfe rechts oben; Position und Größe werden gemerkt |

## MIDI

Jeder MIDI-Controller kann BoltStation bedienen. Eingestellt wird das unter **Einstellungen → MIDI**:
Wähle das Gerät, klicke bei einer Aktion auf **Lernen** und drücke (oder drehe) den Regler deines Controllers.

- **Taste, Encoder oder Drehknopf/Schieber.** Bei einem Drehregler zuerst ein paar Rasten rechtsherum, dann linksherum; der Typ
  (um 64, 1/127, 1/65, Richtung) wird von selbst erkannt. Mit **Bearbeiten** kannst du alles auch von Hand einstellen.
- **Aktionen:** VFO, Schrittweite, PTT (halten oder ein/aus), MOX, TUNE, Drive, Mikrofon, Lautstärke, Stumm, Leveler,
  Band (direkt oder auf/ab), Betriebsart, AGC-Modus, AGC-T und Zoom.
- Eine Tastenaktion auf einem Encoder wirkt in zwei Richtungen: rechtsherum = die Aktion, linksherum = das Gegenstück
  (Band auf/ab, nächste/vorige Betriebsart, …). Ein Drehknopf oder Schieber auf Lautstärke, Drive, Mikrofon oder AGC-T stellt den
  Wert auf die Position des Reglers.
- **Sicher senden:** Fällt der Controller weg oder schließt BoltStation, während über MIDI gesendet werden kann, gehen
  MOX und TUNE sofort aus.
- Die Einstellungen stehen in `data/midi.json`. Unter Linux muss dein Benutzer in der Gruppe `audio` sein
  (`sudo usermod -aG audio $USER`, danach neu anmelden).

## Webzugang

Einstellungen → **Web**: Die Engine öffnet dann einen HTTPS-Port (Standard 5809) im LAN und in Tailscale, mit derselben
Oberfläche im Browser. Hören und Senden (Mikrofon des Tablets oder Laptops, PTT), Opus-Kompression mit geringer
Verzögerung, Web MIDI und die Sprachspeicher funktionieren auch dort. Optional mit einem Zugangscode (kein Konto).

Die Engine erstellt eine eigene **BoltStation-CA**; installiere sie einmal je Gerät (Knopf und QR-Code auf der
Web-Seite), dann warnt der Browser nicht mehr. Ein eigenes Zertifikat (`web.crt` + `web.key` oder `web.pfx` in
`data/certs`, z. B. von `tailscale cert`) hat Vorrang.

Nur in der Desktop-App: Logbuch, WSJT-X, MIDI am PC selbst, WinKey/CW-Taste und der Knopf für die PC-Uhr.

## Wie es aufgebaut ist

```
┌──────────────────────┐   HTTP + WebSocket   ┌──────────────────────┐   UDP   ┌──────────┐
│  BoltStation (Tauri) │ ◄──── 127.0.0.1 ───► │  station-engine      │ ◄─────► │   HL2    │
│  React / TypeScript  │                      │  (lokal gebaut)      │         │          │
└──────────────────────┘                      └──────────────────────┘         └──────────┘
```

BoltStation ist eine eigene Anwendung, die nur über die lokale API mit der Engine spricht. Die Engine lauscht standardmäßig ausschließlich auf `127.0.0.1`; nur bei eingeschaltetem Webzugang kommt ein HTTPS-Port im LAN dazu (der normale HTTP-Port bleibt auf `127.0.0.1`).

## Aufbau des Repos

```
BoltStation/
├── frontend/          Tauri 2 + React-App
│   ├── src/           Oberfläche (React/TypeScript)
│   └── src-tauri/     native Hülle (Rust): Fenster, Infobereich, Engine starten/beenden
├── engine-patches/    kleine Anpassungen an der Engine (GPL-2.0-or-later)
├── engine.lock        getestete Engine-Version
├── boltsimbridge/     BoltSimBridge: andere Funkgeräte über Hamlib als nachgebildeter HL2 (.NET, MIT)
├── contest/           BoltContestSuite: eigene Programme neben BoltStation
│   ├── not1mm/        Not1MM-plus: Not1MM angepasst für BoltStation (Patches, GPL-3)
│   ├── renfield/      Renfield-plus: Renfield angepasst für BoltStation (Patches + plus/, GPL-3)
│   ├── boltcluster/   BoltCluster: DX-Spots filtern und über TCI weitergeben (Python, MIT)
│   ├── boltvoice/     BoltVoice: Sprachmakros mit deiner eigenen Stimme (Python, MIT, optional)
│   ├── simulator/     rechnet die Punkte gegen die Ausschreibungen nach (GPL-3)
│   └── suitetest/     testet alle Contest-Programme zusammen (GPL-3)
├── scripts/           install.sh / install.ps1
├── docs/              Anleitungen, Verzögerung und Notizen je Release
├── LICENSE            MIT (Frontend, Skripte, BoltCluster und BoltVoice)
└── NOTICE.md          Lizenzen und Herkunft
```

## Roadmap

- [x] Installationsskripte für Windows/Linux
- [x] Engine-Patches gegen eine festgelegte Version
- [x] Tauri-Gerüst, Engine als Kindprozess (endet mit, auch bei einem Absturz)
- [x] WebSocket-Client: Spektrum, Wasserfall, RX/TX-Anzeigen, MOX, VFO
- [x] TRX-Fenster: verbinden/Probe, VFO, Band, Betriebsart, Filter, MOX/TUNE, Drive, Panadapter + Wasserfall
- [x] Eigene Fenster, Position/Größe merken, Skalieren und Zoomen je Fenster
- [x] MIDI: lernen durch Zeigen, Encoder erkennen, PTT-Sicherheit
- [x] Audio: Geräte, RX-/TX-EQ, CFC
- [x] Engine-Audit: ausgehende Verbindungen der Engine selbst abschalten (mit strace getestet)
- [x] DSP, CW, Speicher, Hardware, Split
- [x] Decoder: CW (auch DeepCW), RTTY, PSK31, WSPR, FT8/FT4 über WSJT-X, Signalanalyse
- [x] Logbuch mit Contest-Modus und ADIF, DVK, CW-Makros, WinKey/CW-Taste
- [x] Sprachspeicher aus Text erstellen (Piper, lokal; nur Stimmen mit freier Lizenz)
- [x] Webzugang: HTTPS, Opus, Mikrofon, Web MIDI, Zugangscode, eigene CA
- [x] Infobereich und headless
- [x] Releases mit kompletten Paketen
- [x] Fortschritt anzeigen beim ersten Start und beim Neuaufbau der FFTW-Wisdom
- [x] PureSignal
- [x] Farbthemen (dunkel, Nacht, blau, hell, hoher Kontrast)
- [x] Sprachwahl: Niederländisch, Englisch und Deutsch (ganze Oberfläche)
- [x] CAT-Befehle, um die Makros (DVK, CW, RTTY) aus anderer Software zu starten (`PB1;`, `KY Text;`, `BSxx`)
- [x] Split mit der Maus im Spektrum
- [x] Audioanalyse: Probe aufnehmen und abspielen
- [ ] VOX untersuchen (Senden auf Stimme; braucht eine Änderung an der Engine)
- [x] SSTV: Martin M1/M2, Scottie S1/S2/DX, Robot 36/72, PD 50/90/120/180 (VIS, Schräglauf automatisch korrigiert, Bilder in data/sstv)
- [x] Signale erkennen in der Audioanalyse: Digimodes (PSK, RTTY, Olivia/Contestia, MFSK, DominoEX, FT8, Hell, SSTV, Pactor), Utility (NAVTEX/SITOR, Wetterfax, HFDL, Zeitzeichen, DRM), Militär (STANAG 4285, MIL-STD-188-110A/B, 39-Ton, Link-11, ALE) und Radar (gepulst, FMCW-Sweep)
- [x] Breitbandanalyse: vorübergehend DIGU mit 10-kHz-Filter plus IQ-Spektrum (±12 kHz), Senden gesperrt, danach alles zurück
- [x] TCI: CW-Text und Stoppen wie ExpertSDR3 (Not1MM und andere TCI-Logger)
- [x] RTTY aus der Engine (auch über TCI, gleiche Befehle wie deskHPSDR), in BoltStation neben Audio wählbar
- [x] CW über TCI: fortlaufender Puffer, `cw_msg` mit Rufzeichenkorrektur, `cw_terminal`, Tempo im Text
- [x] Not1MM-plus und Renfield-plus (angepasst für BoltStation) als eigene Builds (Windows/Linux), Sprachmakros über TCI-Audio
- [x] DX-Spots im Spektrum (Klick = abstimmen) und BoltCluster: DX-Cluster, RBN und LAN-Skimmer mit Filtern, über TCI
- [x] Contest-Monitor in Renfield-plus: Karte mit Grayline, Punktestand, Rate, Operatoren und Loganalyse in Echtzeit
- [ ] Contest-Monitor für Not1MM allein (Einzelstation)
- [x] Renfield-plus: ADIF-Export mit Operatoren, Sendernummern in der Cabrillo-Datei, Mithören bei N1MM Logger+
- [x] Sprachspeicher je Operator, wechseln mit Not1MM-plus mit
- [x] Contestsimulator und Suitetest: Punkte und Zusammenarbeit automatisch geprüft
- [x] Verzögerung beim Senden und Empfangen sichtbar, Spektrummenü mit Wasserfalltempo, Bandmap
- [x] Speicher: Verwaltung je Band und Betriebsart (filtern, sortieren, mehrere zugleich verschieben oder löschen), als Datei speichern und laden (auch CSV im Zeus- oder CHIRP-Format)
- [x] Hell: Feld-Hell, Slow Hell, Hell x5/x9, FSK-Hell 245/105, Hell 80
- [x] PSK63, PSK125 und QPSK31 (mit Viterbi-Fehlerkorrektur)

## Entwickeln

```bash
cd frontend
npm install
npx tauri dev                 # App mit Hot-Reload, startet die Engine, wenn sie gefunden wird
```

Ohne Engine-Installation: Setze `BOLTSTATION_ENGINE_BIN` auf eine gebaute `StationEngine`,
oder `BOLTSTATION_ENGINE_URL=http://127.0.0.1:<Port>`, um eine schon laufende Engine zu benutzen.
In einem normalen Browser geht es auch: `npm run dev` und `http://127.0.0.1:5173/?engine=http://127.0.0.1:<Port>` öffnen.
`<Port>` ist der Port deiner Engine (`config/engine.json`, Standard 4040).

Tests des Frontends (Frames der Engine, Decoder, MOX, Signalerkennung) und der App:

```bash
cd frontend
npm test                                      # alles, ohne Engine
VITE_ENGINE=http://127.0.0.1:4040 npm test    # auch gegen eine laufende Engine ohne Funkgerät
VITE_RUIS=0.3 npx vitest run sigid            # Signalerkennung mit mehr Rauschen (1 = 0 dB)
cd src-tauri && cargo test                    # der Rust-Teil (zuerst npm run build)
# Crashtest: Engine während CW abschießen, mit nachgebildetem HL2 (Linux ohne Bildschirm: xvfb-run davor)
cd ../.. && python scripts/test/crashtest.py <boltstation> <StationEngine> frontend/dist <datamap>
```

Jeder Push auf `main` baut Engine + App für Windows x64 und Linux x64 über GitHub Actions. Änderungen an den Engine-Patches werden außerdem auf Starten, TCI, Webzugang (Zugangscode, Zertifikat, Opus), Datenordner und ausgehenden Netzwerkverkehr (strace) getestet.

### Engine aktualisieren

Die Engine-Version ist in [`engine.lock`](engine.lock) festgelegt. Jeden Montag (und auf Wunsch: *Actions → engine-update →
Run workflow*) prüft der Workflow **engine-update**, ob Upstream ein neueres Release hat. Wenn ja:

1. ein Bericht: passen die Patches, was hat sich in Dateien geändert, die wir patchen, neue oder verschwundene API-Endpunkte,
   neuer Netzwerkcode, NuGet-Pakete;
2. ein Branch `engine/<Version>` mit der neuen `engine.lock` und ein Pull Request (oder Issue) mit dem Bericht und einer Checkliste;
3. alle Tests auf diesem Branch, und eine Testversion (Pre-Release) zum Ausprobieren mit dem Funkgerät.

Danach: den Fork `pe5jw/station-engine` auf GitHub aktualisieren (*Sync fork*), Testversion ausprobieren, zusammenführen und ein neues
Release erstellen. Passen nicht alle Patches, gibt es nur ein Issue mit den Patches, die angepasst werden müssen.

Jedes Release enthält auch `BoltStation-<Version>-engine-source.tar.gz`: genau den Engine-Quellcode (mit Patches), aus dem
diese Version gebaut wurde. So lässt sich jede Version erneut bauen, was Upstream auch tut.

Ein Release erstellst du mit einem Versionstag: `git tag v0.2.0 && git push origin v0.2.0`. Der Workflow baut dann die
Pakete und stellt sie mit den Notizen aus `docs/release-notes/<tag>.md` auf die Releases-Seite.

## Mit Dank an

BoltStation baut auf der Arbeit vieler auf: Hermes-Lite 2, station-engine des Zeus-Projekts, Thetis/OpenHPSDR,
WDSP, WSJT-X, DeepCW, Opus und noch viel mehr. Siehe [CREDITS.de.md](CREDITS.de.md) (auch in der App: Einstellungen → Über).


## ☕ Kaffee

BoltStation entsteht mit viel Liebe zum Funk, und noch mehr Kaffee. Ein guter Teil des Codes wurde
mit einer dampfenden Tasse neben der Tastatur und einem S9+-Signal im Kopfhörer geschrieben.

Hast du Freude an BoltStation und willst die Kaffeekanne voll halten? Dann spendier mir eine Tasse über
**[ko-fi.com/pe5jw](https://ko-fi.com/pe5jw)**. Jede Tasse wird dankbar ausgetrunken, und meist kommt eine
neue Funktion dabei heraus. Kein Kaffee? Auch gut: Ein QSO, eine Fehlermeldung oder eine Idee per Issue ist genauso willkommen.

73, Joeri (PE5JW)

## Lizenz

- **BoltStation** (Frontend, Skripte), **BoltCluster**, **BoltVoice**, **BoltSimBridge** und **BoltTRXsim**: **MIT** — siehe [LICENSE](LICENSE).
- **`engine-patches/`** ändern GPL-Code und fallen unter **GPL-2.0-or-later**.
- **Release-Pakete** enthalten auch eine gebaute Engine. Sie wird unter **GPL-3.0-or-later**
  (Linux) oder **GPL-3.0-only** (Windows, wegen der ASIO-Brücke) verbreitet. Die Lizenztexte stehen im Paket in
  `engine/licenses/`; der vollständige Quellcode genau dieser Engine steht auf derselben Release-Seite
  (`…-engine-source.tar.gz`).
- **Not1MM-plus** und **Renfield-plus** (der Rest von `contest/`): **GPL-3.0-or-later** — siehe [contest/LICENSE](contest/LICENSE).
  Das gebaute Not1MM-plus fällt als Ganzes unter GPL-3.0-only, wegen PyQt6. Der vollständige Quellcode liegt jedem
  Release bei (`…-boltstation-source.tar.gz`).
- Das Windows-Paket von BoltSimBridge enthält **Hamlib** (LGPL/GPL) als eigenes Programm; der Quellcode steht beim Release.
- Komponenten Dritter in der App (npm-Pakete, Rust-Crates, DeepCW, libopus): siehe [NOTICE.md](NOTICE.md) (niederländisch) und
  `THIRD-PARTY-NOTICES.txt` in jedem Release-Paket.

BoltStation ist weder mit dem Zeus-Projekt verbunden noch von ihm gebilligt; Zeus und ZeusSDR sind Marken
ihrer Eigentümer.
