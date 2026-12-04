<div align="center">

# ⚡ BoltStation

**Een lokale, snelle desktop-frontend voor de Hermes-Lite 2**

Windows x64 · Linux x64 · geen account · geen cloud · geen telemetrie

</div>

---

BoltStation is een desktop-bediening voor de **Hermes-Lite 2** SDR-transceiver. Alles draait op je eigen pc: de radio-engine, de DSP en de interface. Er gaat niets naar het internet, behalve wat jij zelf aanzet.

## Waarom BoltStation

- **Van jou, op jouw pc** — geen login, geen registratie, geen updates of meldingen van buitenaf
- **Vensters waar jij ze wilt** — elk paneel is een los venster dat je over al je monitoren kunt verplaatsen, schalen en inzoomen
- **Eén TRX-scherm** — VFO, band, mode, filter, panadapter, waterval en meters bij elkaar
- **Aparte schermen per functie** — DSP, CW, digitale modes, geheugens, hardware/IO, log
- **Klein en zuinig** — native venster via Tauri, geen meegeleverde browser

## Schermen

| Venster | Inhoud |
|---|---|
| **TRX** | VFO A/B, split, RIT/XIT, band, mode, filter, MOX/TUNE, panadapter + waterval, S-meter, TX-meters |
| **DSP** | AGC, NR, NB, ANF, squelch, equalizer, compressor, leveler |
| **PureSignal** | Kalibratie, status, auto-attenuatie |
| **CW** | Keyer, snelheid, macro's, decoder |
| **Digitaal** | FT8/WSPR-decoder, RADE |
| **Geheugen** | Kanalen, mappen, bandstack, favorieten |
| **Hardware** | HL2-instellingen, IO-board, antenne, ATU, filters, kalibratie |
| **Log & spots** | Logboek, spotlijst, optioneel DX-cluster |

> Status: in ontwikkeling. Zie [Roadmap](#roadmap).

## Alles in één map

BoltStation schrijft niets in je gebruikersprofiel. Alles staat in de installatiemap:

```
C:\BoltStation\            (Linux: /opt/boltstation/)
├── frontend\               de app
├── engine\publish\         de engine
├── config\engine.json      poort en instellingen
└── data\                   alle gegevens
    ├── local\  roaming\  common\   engine-instellingen, logboek, logs
    ├── webview\            opgeslagen interface-instellingen
    ├── windows.json        positie en grootte van elk venster
    ├── midi.json           MIDI-koppelingen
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

## Installatie

Vereisten om te bouwen: **git**, de **.NET 10 SDK**, **Node.js 20+** en **Rust** ([rustup.rs](https://rustup.rs)).
Op Linux daarnaast: `sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev libasound2-dev build-essential pkg-config`.
Op Windows daarnaast: de Visual Studio Build Tools (C++); WebView2 zit al in Windows 10/11.

**Linux x64**

```bash
git clone https://github.com/pe5jw/BoltStation
cd BoltStation
bash scripts/install.sh            # optioneel: --port 4040 --dir /opt/boltstation
```

**Windows x64** (PowerShell)

```powershell
git clone https://github.com/pe5jw/BoltStation
cd BoltStation
.\scripts\install.ps1              # optioneel: -Port 4040 -Dir C:\BoltStation
```

Starten gaat daarna met `start.sh` / `start.bat` of via het menu. BoltStation start de engine zelf en stopt hem weer bij afsluiten, ook als de app crasht.

Het script haalt de engine-broncode op (vastgepinde, geteste versie uit [`engine.lock`](engine.lock)), past de patches uit [`engine-patches/`](engine-patches/) toe en bouwt alles lokaal.

## Bediening

| Actie | Hoe |
|---|---|
| Afstemmen | Muiswiel op een cijfer van de VFO, of muiswiel / klik in de panadapter |
| Frequentie typen | Dubbelklik op de VFO (`7.074` = MHz, `7074` = kHz) |
| Grove stap | Shift + muiswiel in de panadapter |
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

## Hoe het in elkaar zit

```
┌──────────────────────┐   HTTP + WebSocket   ┌──────────────────────┐   UDP   ┌──────────┐
│  BoltStation (Tauri) │ ◄──── 127.0.0.1 ───► │  station-engine      │ ◄─────► │   HL2    │
│  React / TypeScript  │                      │  (lokaal gebouwd)    │         │          │
└──────────────────────┘                      └──────────────────────┘         └──────────┘
```

BoltStation is een aparte applicatie die alleen via de lokale API met de engine praat. De engine luistert standaard uitsluitend op `127.0.0.1`.

## Repo-indeling

```
BoltStation/
├── frontend/          Tauri 2 + React app
│   ├── src/           UI (React/TypeScript)
│   └── src-tauri/     native shell (Rust): vensters, engine starten/stoppen
├── engine-patches/    kleine aanpassingen op de engine (GPL-2.0-or-later)
├── engine.lock        geteste engine-versie
├── scripts/           install.sh / install.ps1
├── LICENSE            MIT (frontend en scripts)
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
- [ ] RX2 / split
- [ ] Engine-audit: uitgaande verbindingen van de engine zelf uitschakelen
- [ ] DSP, CW, geheugen, hardware
- [ ] Optionele netwerkfuncties

## Ontwikkelen

```bash
cd frontend
npm install
npx tauri dev                 # app met hot-reload, start de engine als die gevonden wordt
```

Zonder engine-installatie: zet `BOLTSTATION_ENGINE_BIN` naar een gebouwde `StationEngine`,
of `BOLTSTATION_ENGINE_URL=http://127.0.0.1:4040` om een al draaiende engine te gebruiken.
In een gewone browser kan ook: `npm run dev` en open `http://127.0.0.1:5173/?engine=http://127.0.0.1:4040`.

Elke push naar `main` bouwt engine + app op Windows x64 en Linux x64 via GitHub Actions. Wijzigingen aan de engine-patches worden daarnaast getest op opstarten (Windows), datamappen en uitgaand netwerkverkeer (strace).

## Licentie

Frontend en scripts: **MIT** — zie [LICENSE](LICENSE).
De bestanden in `engine-patches/` wijzigen GPL-code en vallen onder **GPL-2.0-or-later**.

BoltStation gebruikt [station-engine](https://github.com/pe5jw/station-engine) als backend. Zie [NOTICE.md](NOTICE.md) voor herkomst en licenties.
BoltStation is een onafhankelijk project en niet gelieerd aan of goedgekeurd door de makers van station-engine.

73 de PE5JW
