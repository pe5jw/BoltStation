<div align="center">

# ⚡ BoltStation

**Een lokale, snelle desktop-frontend voor de Hermes-Lite 2**

Windows x64 · Linux x64 · geen account · geen cloud · geen telemetrie

**Nederlands** · [English](README.en.md) · [Deutsch](README.de.md)

[![Trakteer me op een kop koffie](https://img.shields.io/badge/Ko--fi-trakteer%20op%20koffie-ff5e5b?logo=ko-fi&logoColor=white)](https://ko-fi.com/pe5jw)

</div>

---

> **Gebruik je BoltStation?** [Laat het weten met je call](https://github.com/pe5jw/BoltStation/issues/new?title=Ik%20gebruik%20BoltStation%3A%20%5Bjouw%20call%5D), dan weet ik dat er gebruikers zijn. Je hebt er een gratis GitHub-account voor nodig, en je bericht is openbaar.

BoltStation is een desktop-bediening voor de **Hermes-Lite 2** SDR-transceiver. Alles draait op je eigen pc: de radio-engine, de DSP en de interface. Er gaat niets naar het internet, behalve wat jij zelf aanzet.

## Waarom BoltStation

- **Van jou, op jouw pc** — geen login, geen registratie, geen updates of meldingen van buitenaf
- **Vensters waar jij ze wilt** — elk paneel is een los venster dat je over al je monitoren kunt verplaatsen, schalen en inzoomen
- **Eén TRX-scherm** — VFO, band, mode, filter, panadapter, waterval en meters bij elkaar
- **Aparte schermen per functie** — TRX, Decoder (CW, RTTY, PSK, Hell, SSTV, WSPR, FT8/FT4, analyse), Log, Instellingen
- **Ook in de browser** — optionele webtoegang op je LAN of via Tailscale: luisteren, zenden, MIDI
- **Werkt met je eigen logger** — BoltStation gedraagt zich als een radio: CAT (Kenwood), TCI, Winkeyer. Voor contesten zijn er Not1MM-plus en Renfield-plus (multi-op): versies van Not1MM en Renfield, aangepast voor gebruik met BoltStation, die via TCI werken, ook spraakmacro's (zie [Contest-loggers](#contest-loggers-not1mm-plus-en-renfield-plus))
- **Klein en zuinig** — native venster via Tauri, geen meegeleverde browser

## Handleidingen

- [BoltStation](docs/handleiding/boltstation.md): van eerste start tot webtoegang
- [Contesten met Not1MM-plus en Renfield-plus](docs/handleiding/contest.md): alleen of met een team
- [BoltCluster](contest/boltcluster/LEES-MIJ.md): DX-spots filteren
- [BoltSimBridge](boltsimbridge/LEES-MIJ.md): een andere radio dan de HL2 gebruiken, via Hamlib en geluidskaart (eerste versie)
- [BoltTRXsim](boltsimbridge/BoltTRXsim.md): een FT-897, FT-950 of IC-7300 nabootsen om BoltSimBridge te testen
- [Command-line opties](docs/handleiding/opties.md): van alle programma's en installatiescripts
- [Alle handleidingen](docs/handleiding/README.md)

## Schermen

| Venster | Inhoud |
|---|---|
| **TRX** | VFO A/B, split, RIT/XIT, band, mode, filter (ook eSSB tot 6 kHz, randen versleepbaar), MOX/TUNE, TX-filter, panadapter + waterval, meters |
| **Decoder** | Analyse (USB/LSB/AM/FM: spectrum, signaalherkenning met kenmerken en zekerheid, breedband-analyse tot 10 kHz met IQ-spectrum, SSB-afstemhulp), CW (klassiek en DeepCW), RTTY (klassiek en slim), PSK31/63/125 en QPSK31, Hell (Feld Hell, Slow Hell, x5, x9, FSK Hell, Hell 80), SSTV (Martin, Scottie, Robot, PD; ontvangen en zenden), WSPR, FT8/FT4 via WSJT-X |
| **Log** | Logboek met contest-modus, ADIF-export, macro's en F-toetsen |
| **Bandmap** | DX-spots van een band als lijst naast de VFO (openen bij Instellingen → Weergave) |
| **Instellingen** | Station, Audio (met vertraging per stap), DSP, PureSignal, Hardware, Geheugen, MIDI, Koppelingen, Web, DVK, Macro's, CW, Weergave, Over |

> Status: in ontwikkeling. Zie [Roadmap](#roadmap).

## Alles in één map

BoltStation schrijft niets in je gebruikersprofiel. Alles staat in de installatiemap:

```
C:\BoltStation\            (Linux: /opt/boltstation/)
├── frontend\               de app
├── engine\publish\         de engine
├── config\engine.json      poort (standaard 4040) en instellingen
└── data\                   alle gegevens
    ├── local\  roaming\  common\   engine-instellingen, logboek, logs
    ├── webview\            opgeslagen interface-instellingen
    ├── windows.json        positie en grootte van elk venster
    ├── midi.json           MIDI-koppelingen
    ├── dvk\                spraakgeheugens
    ├── tts\                tekst → spraak: Piper, stemmen, tts.json
    ├── certs\              BoltStation-CA en eventueel een eigen webcertificaat
    ├── web.json  app.json  webtoegang en tray
    └── logs\               console-uitvoer van de engine
```

Map weg = alles weg. Een andere installatie (ook van andere software op basis van station-engine) deelt hier niets mee.

## Privacy

BoltStation maakt standaard **geen enkele internetverbinding**. Onderstaande functies zijn optioneel en staan uit tot jij ze inschakelt:

| Functie | Wat het doet | Standaard |
|---|---|---|
| DX-cluster | Telnet-verbinding naar een cluster naar keuze | uit |
| QRZ.com | Roepnaam opzoeken in het logboek | uit |
| APRS-IS | APRS-gegevens op de kaart | uit |
| NTP-controle | Klokcontrole voor FT8-timing | uit |
| Webtoegang | HTTPS-poort op je LAN (en Tailscale) voor de browser; niets naar internet | uit |
| BoltCluster (los programma) | Telnet naar de DX-cluster/RBN-servers die jij invult; spots via TCI naar BoltStation | uit |
| BoltCluster: Lijst bijwerken | Haalt de clusterlijst op bij dxcluster.info en test de clusters in de buurt, alleen als je op de knop drukt | uit |
| Tekst → spraak | Eenmalig Piper (GitHub) en stemmen (Hugging Face) downloaden, alleen als je op de knop drukt; daarna offline | uit |

## Installatie

### Downloaden (aanbevolen)

Op de [releases-pagina](https://github.com/pe5jw/BoltStation/releases) staat per versie een compleet pakket:
engine (met alle patches), app en webinterface. Uitpakken en starten, er hoeft niets gebouwd te worden.

- **Windows x64:** `BoltStation-<versie>-windows-x64.zip` uitpakken naar bv. `C:\BoltStation`, dan `start.cmd`.
  Windows kan de eerste keer waarschuwen (onbekende uitgever): *Meer info → Toch uitvoeren*.
- **Linux x64:** `BoltStation-<versie>-linux-x64.tar.gz` uitpakken naar bv. `/opt/boltstation`, dan `./start.sh`.
  Nodig: `libwebkit2gtk-4.1-0 libgtk-3-0 libasound2 libayatana-appindicator3-1`; `start.sh` controleert dat en installeert wat ontbreekt via apt.

De poort van de engine staat in `config/engine.json` (`"port"`, standaard 4040).

### Zelf bouwen

Vereisten om te bouwen: **git**, de **.NET 10 SDK**, **Node.js 20+** en **Rust** ([rustup.rs](https://rustup.rs)).
Op Linux daarnaast: `sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev libasound2-dev libayatana-appindicator3-dev build-essential pkg-config`.
Op Windows daarnaast: de Visual Studio Build Tools (C++); WebView2 zit al in Windows 10/11.
Voor Not1MM-plus, Renfield-plus en BoltCluster ook **Python 3.11+** (Windows: `winget install Python.Python.3.12`; Linux: `sudo apt install python3-venv binutils libportaudio2 libsndfile1 libxcb-cursor0`). BoltSimBridge heeft op Linux Hamlib nodig (`sudo apt install libhamlib-utils`), en voor een RTL-SDR `libusb-1.0-0-dev`.

**Linux x64**

```bash
git clone https://github.com/pe5jw/BoltStation
cd BoltStation
bash scripts/install.sh            # optioneel: --port <poort> --dir /opt/boltstation
```

**Windows x64** (PowerShell)

```powershell
git clone https://github.com/pe5jw/BoltStation
cd BoltStation
.\scripts\install.ps1              # optioneel: -Port <poort> -Dir C:\BoltStation
```

Zonder opties installeert het script **alle programma's**, en werkt het ze bij na een `git pull`. Wat niet veranderd is, slaat het over;
alleen de BoltStation-app wordt altijd gebouwd. Met een optie doe je **alleen dat programma**. Meer opties samen mag ook.

| Windows | Linux | Programma |
|---|---|---|
| `-BoltStation` | `--boltstation` | BoltStation (engine en app) |
| `-Not1MM` | `--not1mm` | Not1MM-plus |
| `-Renfield` | `--renfield` | Renfield-plus |
| `-BoltCluster` | `--boltcluster` | BoltCluster |
| `-BoltSimBridge` | `--boltsimbridge` | BoltSimBridge |
| `-BoltTRXsim` | `--bolttrxsim` | BoltTRXsim |
| `-Voice` | [eigen script](contest/boltvoice/LEES-MIJ.md#als-server-thuis-lan) | BoltVoice |

BoltVoice is zo groot (5 GB en meer) dat je hem de eerste keer zelf kiest met `-Voice`. Daarna gaat hij op Windows vanzelf mee.
Je `data`-mappen blijven staan. De andere opties staan bovenaan in het script.

Zonder `--port`/`-Port` wordt het 4040. Je kunt de poort later altijd wijzigen in `config/engine.json`.

Starten gaat daarna met `start.sh` / `start.bat` of via het menu. BoltStation start de engine zelf en stopt hem weer bij afsluiten, ook als de app crasht.

**Tray:** BoltStation staat in het systeemvak. Bij het sluiten van het TRX-venster (X) vraagt BoltStation of het naar
de tray moet (engine en webtoegang lopen door) of moet afsluiten; met "keuze onthouden" (of in Instellingen → Web)
maak je er een vaste keuze van. Afsluiten kan ook via het tray-menu. Met `--headless` start BoltStation zonder vensters.

Het script haalt de engine-broncode op (vastgepinde, geteste versie uit [`engine.lock`](engine.lock)), past de patches uit [`engine-patches/`](engine-patches/) toe en bouwt alles lokaal.

## Contest-loggers: Not1MM-plus en Renfield-plus

BoltStation is de radio; de logger is de baas over de contest. Elke logger die CAT, TCI of een Winkeyer
spreekt kan BoltStation bedienen. Voor [Not1MM](https://github.com/mbridak/not1mm) en de multi-op-server
[Renfield](https://github.com/mbridak/renfield) (beide K6GTE, GPL-3) zijn er **Not1MM-plus** en
**Renfield-plus**: versies van Not1MM en Renfield, aangepast voor gebruik met BoltStation (patches in
[`contest/`](contest/), en voor Renfield de veilige renfield-plus-laag). Het zijn geen officiële releases van
K6GTE; meld problemen bij BoltStation. Builds voor Windows en Linux: uitpakken en starten, geen Python
nodig, alles in een `data`-map naast het programma. Ze zitten in elke BoltStation-release (de
contest-suite: `not1mm-plus-…-boltstation-…` en `renfield-plus-…-boltstation-…`);
tussendoor verschijnen nieuwe builds onder de tags `contest-v…` op de
[releases-pagina](https://github.com/pe5jw/BoltStation/releases).

- **Not1MM-plus** via TCI (poort 40001): frequentie, mode, PTT, CW (CW-type "CAT"), RTTY (de engine maakt
  de RTTY zelf, fldigi alleen nog nodig om te ontvangen) en spraakmacro's als TCI-zendaudio, zonder virtuele kabel. De spraak beheer je in BoltStation: `[f1]`…`[f8]` speelt je
  spraakgeheugens, en de letters en cijfers voor roepnamen en volgnummers maakt BoltStation met
  tekst naar spraak (DVK → Letters en cijfers maken).
  Bij een operatorwissel (Ctrl+O of `OPON`) gaan de spraakopnames van die operator mee. Volgnummers van de
  server komen meestal binnen 0,2 seconde, en het venster wacht nooit op het netwerk.
- **Renfield-plus** verzamelt de QSO's van alle Not1MM-stations op het LAN of via een VPN, deelt volgnummers uit en maakt één
  Cabrillo (met zendernummers waar de contest dat vraagt) en één ADIF met de operator per QSO.
  `renfield-plus --web 0.0.0.0 8000` maakt er een webpagina van (ook via je tailnet). Valt de server of het netwerk weg,
  dan log je door en gaan de gemiste QSO's later vanzelf mee.
- **Contest-monitor** (`renfield-plus --monitor 0.0.0.0 8100`, of de toets `m`): wereldkaart met live grayline, score,
  rate per werkplek en operator, en een analysepagina die het lopende log elke 5 seconden doorrekent. Met `--n1mm`
  werkt de monitor ook bij een team dat [N1MM Logger+](contest/renfield/N1MM-KOPPELEN.md) gebruikt.
- **Scores nagerekend:** een [simulator](contest/simulator/README.md) speelt contesten na in beide programma's en
  vergelijkt de telling met het reglement. Een [test van de hele suite](contest/suitetest/README.md) start alle
  programma's echt en speelt een PACC met zes werkplekken.
- **Andere TCI-programma's**: de engine kent de RTTY-commando's van deskHPSDR (`rtty_enable:1;`,
  `rtty_text:[tekst];`, `rtty_stop;`, `rtty_drain;`, `rtty_baud`, `rtty_shift`, …, melding `rtty_buffer_empty;`)
  en voor CW `cw_msg:rx,prefix,call,suffix;` met correctie van de call (`cw_msg:CALL;`, melding
  `callsign_send:CALL;`), `cw_terminal`, `cw_macros_delay`, `cw_macros_speed_up/down` en in de tekst
  `[+` / `[-` (25 % sneller/langzamer, `]` terug). Opeenvolgende CW-berichten gaan zonder de zender tussendoor
  uit te zetten. Standaard-TCI-programma's merken hier niets van.
- **N1MM+ en andere loggers**: CAT als Kenwood (`{CAT1ASC PB1;}` start een spraakgeheugen), CW via
  `KY` of de Winkeyer-nabootsing.

Bron, patches en bouwstappen: map [`contest/`](contest/README.md); uitleg voor gebruikers:
[`contest/LEES-MIJ.md`](contest/LEES-MIJ.md).

## DX-spots: BoltCluster

DX-spots verschijnen als call in het spectrum. Klik op een spot: BoltStation stemt af, zet de juiste mode
en meldt de klik aan TCI-programma's (`clicked_on_spot`, een logger kan de call dan invullen). De knop
**spots** in de spectrumbalk zet ze aan of uit. Elke spot die een TCI-programma met `spot:` naar de
engine stuurt, komt in het spectrum. Dat kan een logger zijn, maar ook BoltCluster.

**BoltCluster** is een los programma (onderdeel van de BoltContestSuite, map [`contest/boltcluster/`](contest/boltcluster/LEES-MIJ.md), in elke release als
`boltcluster-…-boltstation-…`). Het haalt spots van een DX-cluster (telnet), het RBN/CW-skimmer of een
cluster/skimmer op je LAN en filtert op:

- band en mode;
- continent, DXCC-land en CQ-zone;
- calls en woorden;
- skimmer-SNR;
- spotters bij jou in de buurt.

BoltCluster is zelf ook een telnet-cluster (poort 7373), zodat Not1MM en andere loggers dezelfde gefilterde spots krijgen. Met meer stations haalt
één [centrale BoltCluster](contest/boltcluster/LEES-MIJ.md#meer-stations-centraal-en-lokaal) de spots op voor alle pc's.

Instellen doe je in de browser (http://127.0.0.1:8075). Alle bronnen staan standaard uit: BoltCluster
maakt alleen verbinding met de servers die je zelf invult. Clusters kies je uit een lijst op afstand van je locator, met de stabielste nodes in de buurt als aanbevolen. Die lijst haal je met **Lijst bijwerken** op bij AD1C (dxcluster.info); BoltCluster test daarna vanaf je eigen pc welke clusters in de buurt antwoorden.

## Bediening

| Actie | Hoe |
|---|---|
| Afstemmen | Muiswiel op een cijfer van de VFO, of muiswiel / klik in de panadapter |
| Frequentie typen | Dubbelklik op de VFO (`7.074` = MHz, `7074` = kHz) |
| Grove stap | Shift + muiswiel in de panadapter |
| Notch | Rechtsklik in het spectrum; Alt + muiswiel verandert de breedte |
| Vloer, top en snelheid van de waterval | Spectrummenu (tandwiel bij het spectrum) |
| Venster groter/kleiner | Gewoon slepen: de inhoud schaalt mee |
| Inzoomen binnen een venster | Ctrl + muiswiel, Ctrl +/−, Ctrl 0 = terug naar 100% |
| Ander venster openen | Knoppen rechtsboven; positie en grootte worden onthouden |

## MIDI

Elke MIDI-controller kan BoltStation bedienen. Instellen gaat in **Instellingen → MIDI**:
kies het apparaat, klik bij een actie op **Leer** en druk op (of draai aan) de knop van je controller.

- **Knop, encoder of draaiknop/schuif.** Bij een draaiknop eerst een paar klikjes rechtsom, dan linksom; het type
  (rond 64, 1/127, 1/65, richting) wordt vanzelf herkend. Met **Bewerk** kun je alles ook handmatig instellen.
- **Acties:** VFO, stapgrootte, PTT (vasthouden of aan/uit), MOX, TUNE, drive, mic, volume, mute, leveler,
  band (direct of omhoog/omlaag), mode, AGC-modus, AGC-T en zoom.
- Een knop-actie op een encoder werkt in twee richtingen: rechtsom = de actie, linksom = de tegenhanger
  (band omhoog/omlaag, volgende/vorige mode, …). Een draaiknop of schuif op volume, drive, mic of AGC-T zet de
  waarde op de stand van de knop.
- **Veilig zenden:** valt de controller weg of sluit BoltStation terwijl er via MIDI gezonden kan worden, dan gaan
  MOX en TUNE direct uit.
- Instellingen staan in `data/midi.json`. Op Linux moet je gebruiker in de groep `audio` zitten
  (`sudo usermod -aG audio $USER`, daarna opnieuw inloggen).

## Webtoegang

Instellingen → **Web**: de engine opent dan een HTTPS-poort (standaard 5809) op je LAN en Tailscale, met dezelfde
interface in de browser. Luisteren en zenden (microfoon van de tablet of laptop, PTT), Opus-compressie met lage
vertraging, Web MIDI en de spraakgeheugens werken ook daar. Optioneel met een toegangscode (geen account).

De engine maakt een eigen **BoltStation-CA**; installeer die één keer per apparaat (knop en QR-code op het
Web-tabblad), dan waarschuwt de browser niet meer. Een eigen certificaat (`web.crt` + `web.key` of `web.pfx` in
`data/certs`, bv. van `tailscale cert`) heeft voorrang.

Alleen in de desktop-app: logboek, WSJT-X, MIDI aan de pc zelf, WinKey/CW-key en de pc-klokknop.

## Hoe het in elkaar zit

```
┌──────────────────────┐   HTTP + WebSocket   ┌──────────────────────┐   UDP   ┌──────────┐
│  BoltStation (Tauri) │ ◄──── 127.0.0.1 ───► │  station-engine      │ ◄─────► │   HL2    │
│  React / TypeScript  │                      │  (lokaal gebouwd)    │         │          │
└──────────────────────┘                      └──────────────────────┘         └──────────┘
```

BoltStation is een aparte applicatie die alleen via de lokale API met de engine praat. De engine luistert standaard uitsluitend op `127.0.0.1`; alleen met webtoegang aan komt daar een HTTPS-poort op het LAN bij (de gewone HTTP-poort blijft op `127.0.0.1`).

## Repo-indeling

```
BoltStation/
├── frontend/          Tauri 2 + React app
│   ├── src/           UI (React/TypeScript)
│   └── src-tauri/     native shell (Rust): vensters, tray, engine starten/stoppen
├── engine-patches/    kleine aanpassingen op de engine (GPL-2.0-or-later)
├── engine.lock        geteste engine-versie
├── boltsimbridge/     BoltSimBridge: andere radio's via Hamlib als nagebootste HL2 (.NET, MIT)
├── contest/           BoltContestSuite: losse programma's naast BoltStation
│   ├── not1mm/        Not1MM-plus: Not1MM aangepast voor BoltStation (patches, GPL-3)
│   ├── renfield/      Renfield-plus: Renfield aangepast voor BoltStation (patches + plus/, GPL-3)
│   ├── boltcluster/   BoltCluster: DX-spots filteren en via TCI doorgeven (Python, MIT)
│   ├── boltvoice/     BoltVoice: spraakmacro's met je eigen stem (Python, MIT, optie)
│   ├── simulator/     rekent de scores na tegen de reglementen (GPL-3)
│   └── suitetest/     test alle contest-programma's samen (GPL-3)
├── scripts/           install.sh / install.ps1
├── docs/              handleidingen, vertraging en notities per release
├── LICENSE            MIT (frontend, scripts, BoltCluster en BoltVoice)
└── NOTICE.md          licenties en herkomst
```

## Roadmap

- [x] Install-scripts Windows/Linux
- [x] Engine-patches tegen vastgepinde versie
- [x] Tauri-skelet, engine als child-process (stopt mee, ook bij crash)
- [x] WebSocket-client: spectrum, waterval, RX/TX-meters, MOX, VFO
- [x] TRX-venster: verbinden/probe, VFO, band, mode, filter, MOX/TUNE, drive, panadapter + waterval
- [x] Losse vensters, positie/grootte onthouden, schalen en zoomen per venster
- [x] MIDI: leren door aanwijzen, encoders herkennen, PTT-veiligheid
- [x] Audio: apparaten, RX-/TX-EQ, CFC
- [x] Engine-audit: uitgaande verbindingen van de engine zelf uitschakelen (getest met strace)
- [x] DSP, CW, geheugen, hardware, split
- [x] Decoders: CW (ook DeepCW), RTTY, PSK31, WSPR, FT8/FT4 via WSJT-X, signaalanalyse
- [x] Logboek met contest-modus en ADIF, DVK, CW-macro's, WinKey/CW-key
- [x] Spraakgeheugens maken uit tekst (Piper, lokaal; alleen stemmen met een vrije licentie)
- [x] Webtoegang: HTTPS, Opus, microfoon, Web MIDI, toegangscode, eigen CA
- [x] Tray en headless
- [x] Releases met complete pakketten
- [x] Voortgang tonen bij de eerste start en bij het opnieuw opbouwen van de FFTW-wisdom
- [x] PureSignal
- [x] Kleurthema's (donker, nacht, blauw, licht, hoog contrast)
- [x] Taalkeuze: Nederlands, Engels en Duits (hele interface)
- [x] CAT-commando's om de macro's (DVK, CW, RTTY) vanuit andere software te starten (`PB1;`, `KY tekst;`, `BSxx`)
- [x] Split met de muis in het spectrum
- [x] Audio-analyse: sample opnemen en afspelen
- [ ] VOX onderzoeken (zenden op de stem; vraagt een engine-aanpassing)
- [x] SSTV: Martin M1/M2, Scottie S1/S2/DX, Robot 36/72, PD 50/90/120/180 (VIS, scheefheid automatisch rechtgezet, beelden in data/sstv)
- [x] Signalen herkennen in de audio-analyse: digimodes (PSK, RTTY, Olivia/Contestia, MFSK, DominoEX, FT8, Hell, SSTV, Pactor), utility (NAVTEX/SITOR, weerfax, HFDL, tijdseinen, DRM), militair (STANAG 4285, MIL-STD-188-110A/B, 39-toons, Link-11, ALE) en radar (gepulst, FMCW-veeg)
- [x] Breedband-analyse: tijdelijk DIGU met 10 kHz filter plus het IQ-spectrum (±12 kHz), zenden geblokkeerd, daarna alles terug
- [x] TCI: CW-tekst en stoppen zoals ExpertSDR3 (Not1MM en andere TCI-loggers)
- [x] RTTY uit de engine (ook via TCI, zelfde commando's als deskHPSDR), in BoltStation te kiezen naast audio
- [x] CW via TCI: doorlopende buffer, `cw_msg` met callcorrectie, `cw_terminal`, snelheid in de tekst
- [x] Not1MM-plus en Renfield-plus (aangepast voor BoltStation) als losse builds (Windows/Linux), spraakmacro's via TCI-audio
- [x] DX-spots in het spectrum (klik = afstemmen) en BoltCluster: DX-cluster, RBN en LAN-skimmer met filters, via TCI
- [x] Contest-monitor in Renfield-plus: kaart met grayline, score, rate, operators en realtime loganalyse
- [ ] Contest-monitor voor Not1MM alleen (single-station)
- [x] Renfield-plus: ADIF-export met operators, zendernummers in de Cabrillo, meeluisteren op N1MM Logger+
- [x] Spraakgeheugens per operator, wisselen mee met Not1MM-plus
- [x] Contestsimulator en suitetest: scores en samenwerking automatisch gecontroleerd
- [x] Vertraging van zenden en ontvangen in beeld, spectrummenu met watervalsnelheid, bandmap
- [x] Geheugens: beheer per band en mode (filter, sorteren, meerdere tegelijk verplaatsen of wissen), opslaan en laden als bestand (ook CSV in Zeus- of CHIRP-formaat)
- [x] Hell: Feld Hell, Slow Hell, Hell x5/x9, FSK Hell 245/105, Hell 80
- [x] PSK63, PSK125 en QPSK31 (met Viterbi-foutcorrectie)

## Ontwikkelen

```bash
cd frontend
npm install
npx tauri dev                 # app met hot-reload, start de engine als die gevonden wordt
```

Zonder engine-installatie: zet `BOLTSTATION_ENGINE_BIN` naar een gebouwde `StationEngine`,
of `BOLTSTATION_ENGINE_URL=http://127.0.0.1:<poort>` om een al draaiende engine te gebruiken.
In een gewone browser kan ook: `npm run dev` en open `http://127.0.0.1:5173/?engine=http://127.0.0.1:<poort>`.
`<poort>` is de poort van je engine (`config/engine.json`, standaard 4040).

Tests van de frontend (frames van de engine, decoders, MOX, signaalherkenning) en van de app:

```bash
cd frontend
npm test                                      # alles, zonder engine
VITE_ENGINE=http://127.0.0.1:4040 npm test    # ook tegen een draaiende engine zonder radio
VITE_RUIS=0.3 npx vitest run sigid            # signaalherkenning met meer ruis (1 = 0 dB)
cd src-tauri && cargo test                    # het Rust-deel (eerst npm run build)
# crashtest: engine afschieten tijdens CW, met een nagebootste HL2 (Linux zonder scherm: xvfb-run ervoor)
cd ../.. && python scripts/test/crashtest.py <boltstation> <StationEngine> frontend/dist <datamap>
```

Elke push naar `main` bouwt engine + app op Windows x64 en Linux x64 via GitHub Actions. Wijzigingen aan de engine-patches worden daarnaast getest op opstarten, TCI, webtoegang (toegangscode, certificaat, Opus), datamappen en uitgaand netwerkverkeer (strace).

### Engine bijwerken

De engine-versie staat vast in [`engine.lock`](engine.lock). Elke maandag (en op verzoek: *Actions → engine-update →
Run workflow*) kijkt de workflow **engine-update** of upstream een nieuwere release heeft. Zo ja:

1. een rapport: passen de patches, wat veranderde er in bestanden die wij patchen, nieuwe of verdwenen API-endpoints,
   nieuwe netwerkcode, NuGet-pakketten;
2. een branch `engine/<versie>` met de nieuwe `engine.lock` en een pull request (of issue) met het rapport en een checklist;
3. alle tests op die branch, en een testversie (pre-release) om met de radio te proberen.

Daarna: fork `pe5jw/station-engine` op GitHub bijwerken (*Sync fork*), testversie proberen, samenvoegen en een nieuwe
release maken. Passen niet alle patches, dan komt er alleen een issue met welke patches bijgewerkt moeten worden.

Elke release bevat ook `BoltStation-<versie>-engine-source.tar.gz`: precies de engine-broncode (met patches) waarmee
die versie is gebouwd. Zo blijft elke versie opnieuw te bouwen, wat upstream ook doet.

Een release maak je met een versietag: `git tag v0.2.0 && git push origin v0.2.0`. De workflow bouwt dan de
pakketten en zet ze met de notities uit `docs/release-notes/<tag>.md` op de releases-pagina.

## Met dank aan

BoltStation bouwt op het werk van velen: de Hermes-Lite 2, station-engine van het Zeus-project, Thetis/OpenHPSDR,
WDSP, WSJT-X, DeepCW, Opus en nog veel meer. Zie [CREDITS.md](CREDITS.md) (ook in de app: Instellingen → Over).


## ☕ Koffie

BoltStation wordt gemaakt met veel liefde voor de radio, en nog meer koffie. Een flink deel van de code is
geschreven met een dampende mok naast het toetsenbord en een S9+ signaal in de koptelefoon.

Heb je plezier van BoltStation en wil je de koffiepot vol houden? Trakteer me dan op een kopje via
**[ko-fi.com/pe5jw](https://ko-fi.com/pe5jw)**. Elke kop wordt dankbaar opgedronken, en meestal komt er een
nieuwe functie uit. Geen koffie? Ook goed: een QSO, een bugmelding of een idee via een issue is net zo welkom.

73, Joeri (PE5JW)

## Licentie

- **BoltStation** (frontend, scripts), **BoltCluster**, **BoltVoice**, **BoltSimBridge** en **BoltTRXsim**: **MIT** — zie [LICENSE](LICENSE).
- **`engine-patches/`** wijzigen GPL-code en vallen onder **GPL-2.0-or-later**.
- **Release-pakketten** bevatten ook een gebouwde engine. Die wordt verspreid onder **GPL-3.0-or-later**
  (Linux) of **GPL-3.0-only** (Windows, vanwege de ASIO-brug). De licentieteksten staan in het pakket in
  `engine/licenses/`; de volledige broncode van precies die engine staat op dezelfde releasepagina
  (`…-engine-source.tar.gz`).
- **Not1MM-plus** en **Renfield-plus** (de rest van `contest/`): **GPL-3.0-or-later** — zie [contest/LICENSE](contest/LICENSE).
  Het gebouwde Not1MM-plus valt als geheel onder GPL-3.0-only, vanwege PyQt6. De volledige broncode staat bij elke
  release (`…-boltstation-source.tar.gz`).
- Het Windows-pakket van BoltSimBridge bevat **Hamlib** (LGPL/GPL) als apart programma; de broncode staat bij de release.
- Onderdelen van derden in de app (npm-pakketten, Rust-crates, DeepCW, libopus): zie [NOTICE.md](NOTICE.md) en
  `THIRD-PARTY-NOTICES.txt` in elk release-pakket.

BoltStation is niet verbonden aan en niet goedgekeurd door het Zeus-project; Zeus en ZeusSDR zijn merken van
hun eigenaren.
