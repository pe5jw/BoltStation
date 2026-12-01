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

## Privacy

BoltStation maakt standaard **geen enkele internetverbinding**. Onderstaande functies zijn optioneel en staan uit tot jij ze inschakelt:

| Functie | Wat het doet | Standaard |
|---|---|---|
| DX-cluster | Telnet-verbinding naar een cluster naar keuze | uit |
| QRZ.com | Roepnaam opzoeken in het logboek | uit |
| APRS-IS | APRS-gegevens op de kaart | uit |
| NTP-controle | Klokcontrole voor FT8-timing | uit |

## Installatie

Vereisten: **git** en de **.NET 10 SDK** (alleen nodig om de engine te bouwen).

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

Het script haalt de engine-broncode op (vastgepinde, geteste versie uit [`engine.lock`](engine.lock)), past de patches uit [`engine-patches/`](engine-patches/) toe en bouwt alles lokaal.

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
├── engine-patches/    kleine aanpassingen op de engine (GPL-2.0-or-later)
├── engine.lock        geteste engine-versie
├── scripts/           install.sh / install.ps1
├── LICENSE            MIT (frontend en scripts)
└── NOTICE.md          licenties en herkomst
```

## Roadmap

- [x] Install-scripts Windows/Linux
- [x] Engine-patches tegen vastgepinde versie
- [ ] Tauri-skelet, engine als child-process
- [ ] WebSocket-client voor alle frames
- [ ] TRX-venster met panadapter en waterval
- [ ] Losse vensters + layout opslaan
- [ ] DSP, CW, geheugen, hardware
- [ ] Optionele netwerkfuncties

## Licentie

Frontend en scripts: **MIT** — zie [LICENSE](LICENSE).
De bestanden in `engine-patches/` wijzigen GPL-code en vallen onder **GPL-2.0-or-later**.

BoltStation gebruikt [station-engine](https://github.com/pe5jw/station-engine) als backend. Zie [NOTICE.md](NOTICE.md) voor herkomst en licenties.
BoltStation is een onafhankelijk project en niet gelieerd aan of goedgekeurd door de makers van station-engine.

73 de PE5JW
