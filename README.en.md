<div align="center">

# ⚡ BoltStation

**A local, fast desktop front end for the Hermes-Lite 2**

Windows x64 · Linux x64 · no account · no cloud · no telemetry

[Nederlands](README.md) · **English** · [Deutsch](README.de.md)

[![Buy me a coffee](https://img.shields.io/badge/Ko--fi-buy%20me%20a%20coffee-ff5e5b?logo=ko-fi&logoColor=white)](https://ko-fi.com/pe5jw)

</div>

---

> **Do you use BoltStation?** [Let me know with your callsign](https://github.com/pe5jw/BoltStation/issues/new?title=I%20use%20BoltStation%3A%20%5Byour%20call%5D), so I know there are users. You need a free GitHub account for that, and your message is public.

BoltStation is a desktop control program for the **Hermes-Lite 2** SDR transceiver. Everything runs on your own PC: the radio engine, the DSP and the interface. Nothing goes to the internet except what you switch on yourself.

## Why BoltStation

- **Yours, on your PC** — no login, no registration, no updates or messages from outside
- **Windows where you want them** — every panel is a separate window that you can move across all your monitors, resize and zoom
- **One TRX screen** — VFO, band, mode, filter, panadapter, waterfall and meters together
- **Separate screens per function** — TRX, Decoder (CW, RTTY, PSK, Hell, SSTV, WSPR, FT8/FT4, analysis), Log, Settings
- **In the browser too** — optional web access on your LAN or via Tailscale: listen, transmit, MIDI
- **Works with your own logger** — BoltStation behaves like a radio: CAT (Kenwood), TCI, Winkeyer. For contesting there are Not1MM-plus and Renfield-plus (multi-op): versions of Not1MM and Renfield adapted for use with BoltStation, which work over TCI, including voice macros (see [Contest loggers](#contest-loggers-not1mm-plus-and-renfield-plus))
- **Small and light** — native window via Tauri, no bundled browser

The interface is available in English, German and Dutch (**Settings → Appearance**; on the first start it is in Dutch, so look for **Instellingen → Weergave**).

## Manuals

- [BoltStation](docs/handleiding/boltstation.en.md): from first start to web access
- [Contesting with Not1MM-plus and Renfield-plus](docs/handleiding/contest.en.md): alone or with a team
- [BoltCluster](contest/boltcluster/LEES-MIJ.en.md): filtering DX spots
- [BoltSimBridge](boltsimbridge/LEES-MIJ.en.md): using a radio other than the HL2, through Hamlib and the sound card (first version)
- [BoltTRXsim](boltsimbridge/BoltTRXsim.en.md): simulates an FT-897, FT-950 or IC-7300 to test BoltSimBridge
- [Command-line options](docs/handleiding/opties.en.md): for all programs and installation scripts
- [All manuals](docs/handleiding/README.en.md)

## Screens

| Window | Contents |
|---|---|
| **TRX** | VFO A/B, split, RIT/XIT, band, mode, filter (also eSSB up to 6 kHz, draggable edges), MOX/TUNE, TX filter, panadapter + waterfall, meters |
| **Decoder** | Analysis (USB/LSB/AM/FM: spectrum, signal identification with characteristics and confidence, wideband analysis up to 10 kHz with IQ spectrum, SSB tuning aid), CW (classic and DeepCW), RTTY (classic and smart), PSK31/63/125 and QPSK31, Hell (Feld Hell, Slow Hell, x5, x9, FSK Hell, Hell 80), SSTV (Martin, Scottie, Robot, PD; receive and transmit), WSPR, FT8/FT4 via WSJT-X |
| **Log** | Logbook with contest mode, ADIF export, macros and F keys |
| **Band map** | DX spots of one band as a list next to the VFO (open it at Settings → Appearance) |
| **Settings** | Station, Audio (with the delay per step), DSP, PureSignal, Hardware, Memory, MIDI, Links, Web, DVK, Macros, CW, Appearance, About |

> Status: in development. See [Roadmap](#roadmap).

## Everything in one folder

BoltStation writes nothing to your user profile. Everything is in the installation folder:

```
C:\BoltStation\            (Linux: /opt/boltstation/)
├── frontend\               the app
├── engine\publish\         the engine
├── config\engine.json      port (default 4040) and settings
└── data\                   all data
    ├── local\  roaming\  common\   engine settings, logbook, logs
    ├── webview\            saved interface settings
    ├── windows.json        position and size of every window
    ├── midi.json           MIDI mappings
    ├── dvk\                voice memories
    ├── tts\                text to speech: Piper, voices, tts.json
    ├── certs\              BoltStation CA and optionally your own web certificate
    ├── web.json  app.json  web access and tray
    └── logs\               console output of the engine
```

Remove the folder and everything is gone. Another installation (also of other software based on station-engine) shares nothing with this one.

## Privacy

By default BoltStation makes **no internet connection at all**. The functions below are optional and stay off until you switch them on:

| Function | What it does | Default |
|---|---|---|
| DX cluster | Telnet connection to a cluster of your choice | off |
| QRZ.com | Callsign lookup in the logbook | off |
| APRS-IS | APRS data on the map | off |
| NTP check | Clock check for FT8 timing | off |
| Web access | HTTPS port on your LAN (and Tailscale) for the browser; nothing to the internet | off |
| BoltCluster (separate program) | Telnet to the DX cluster/RBN servers you enter; spots to BoltStation via TCI | off |
| BoltCluster: Update list | Fetches the cluster list from dxcluster.info and tests the nearby clusters, only when you press the button | off |
| Text to speech | One-time download of Piper (GitHub) and voices (Hugging Face), only when you press the button; offline after that | off |

## Installation

### Download (recommended)

The [releases page](https://github.com/pe5jw/BoltStation/releases) has a complete package for every version:
engine (with all patches), app and web interface. Unpack and start, there is nothing to build.

- **Windows x64:** unpack `BoltStation-<version>-windows-x64.zip` to e.g. `C:\BoltStation`, then run `start.cmd`.
  Windows may warn the first time (unknown publisher): *More info → Run anyway*.
- **Linux x64:** unpack `BoltStation-<version>-linux-x64.tar.gz` to e.g. `/opt/boltstation`, then run `./start.sh`.
  Needed: `libwebkit2gtk-4.1-0 libgtk-3-0 libasound2 libayatana-appindicator3-1`; `start.sh` checks this and installs what is missing via apt.

The port of the engine is in `config/engine.json` (`"port"`, default 4040).

### Build it yourself

Needed for building: **git**, the **.NET 10 SDK**, **Node.js 20+** and **Rust** ([rustup.rs](https://rustup.rs)).
On Linux also: `sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev libasound2-dev libayatana-appindicator3-dev build-essential pkg-config`.
On Windows also: the Visual Studio Build Tools (C++); WebView2 is already part of Windows 10/11.
Not1MM-plus, Renfield-plus and BoltCluster also need **Python 3.11+** (Windows: `winget install Python.Python.3.12`; Linux: `sudo apt install python3-venv binutils libportaudio2 libsndfile1 libxcb-cursor0`). On Linux, BoltSimBridge needs Hamlib (`sudo apt install libhamlib-utils`), and `libusb-1.0-0-dev` for an RTL-SDR.

**Linux x64**

```bash
git clone https://github.com/pe5jw/BoltStation
cd BoltStation
bash scripts/install.sh            # optional: --port <port> --dir /opt/boltstation
```

**Windows x64** (PowerShell)

```powershell
git clone https://github.com/pe5jw/BoltStation
cd BoltStation
.\scripts\install.ps1              # optional: -Port <port> -Dir C:\BoltStation
```

Without options the script installs **all programs**, and updates them after a `git pull`. It skips what has not changed;
only the BoltStation app is always built. With an option you do **only that program**. You can combine options.

| Windows | Linux | Program |
|---|---|---|
| `-BoltStation` | `--boltstation` | BoltStation (engine and app) |
| `-Not1MM` | `--not1mm` | Not1MM-plus |
| `-Renfield` | `--renfield` | Renfield-plus |
| `-BoltCluster` | `--boltcluster` | BoltCluster |
| `-BoltSimBridge` | `--boltsimbridge` | BoltSimBridge |
| `-BoltTRXsim` | `--bolttrxsim` | BoltTRXsim |
| `-Voice` | [its own script](contest/boltvoice/LEES-MIJ.en.md) | BoltVoice |

BoltVoice is so large (5 GB and more) that you choose it yourself the first time, with `-Voice`. After that it is updated along with the rest on Windows.
Your `data` folders stay. The other options are listed at the top of the script.

Without `--port`/`-Port` the port is 4040. You can always change it later in `config/engine.json`.

After that, start with `start.sh` / `start.bat` or from the menu. BoltStation starts the engine itself and stops it again on exit, also when the app crashes.

**Tray:** BoltStation sits in the system tray. When you close the TRX window (X), BoltStation asks whether to go to
the tray (engine and web access keep running) or to quit; with the option to remember your choice (or in Settings → Web)
you make it permanent. You can also quit from the tray menu. With `--headless` BoltStation starts without windows.

The script fetches the engine source (pinned, tested version from [`engine.lock`](engine.lock)), applies the patches from [`engine-patches/`](engine-patches/README.en.md) and builds everything locally.

## Contest loggers: Not1MM-plus and Renfield-plus

BoltStation is the radio; the logger is in charge of the contest. Any logger that speaks CAT, TCI or Winkeyer
can control BoltStation. For [Not1MM](https://github.com/mbridak/not1mm) and the multi-op server
[Renfield](https://github.com/mbridak/renfield) (both by K6GTE, GPL-3) there are **Not1MM-plus** and
**Renfield-plus**: versions of Not1MM and Renfield adapted for use with BoltStation (patches in
[`contest/`](contest/README.en.md), and for Renfield the safe renfield-plus layer). They are not official releases by
K6GTE; report problems to BoltStation. Builds for Windows and Linux: unpack and start, no Python
needed, everything in a `data` folder next to the program. They are part of every BoltStation release (the
contest suite: `not1mm-plus-…-boltstation-…` and `renfield-plus-…-boltstation-…`);
in between, new builds appear under the tags `contest-v…` on the
[releases page](https://github.com/pe5jw/BoltStation/releases).

- **Not1MM-plus** via TCI (port 40001): frequency, mode, PTT, CW (CW type "CAT"), RTTY (the engine generates
  the RTTY itself, fldigi is only needed for receiving) and voice macros as TCI transmit audio, without a virtual cable. You manage the voice files in BoltStation: `[f1]`…`[f8]` plays your
  voice memories, and BoltStation makes the letters and digits for callsigns and serial numbers with
  text to speech (DVK → Make letters and digits).
  When the operator changes (Ctrl+O or `OPON`), that operator's recordings are used. Serial numbers from the
  server usually arrive within 0.2 seconds, and the window never waits for the network.
- **Renfield-plus** collects the QSOs of all Not1MM stations on the LAN or through a VPN, hands out serial numbers and makes one
  Cabrillo (with transmitter numbers where the contest asks for them) and one ADIF with the operator per QSO.
  `renfield-plus --web 0.0.0.0 8000` turns it into a web page (also via your tailnet). If the server or the network drops,
  you keep logging and the missed QSOs are sent later by themselves.
- **Contest monitor** (`renfield-plus --monitor 0.0.0.0 8100`, or the `m` key): world map with live grayline, score,
  rate per station and operator, and an analysis page that recalculates the running log every 5 seconds. With `--n1mm`
  the monitor also works for a team that uses [N1MM Logger+](contest/renfield/N1MM-KOPPELEN.en.md).
- **Scores checked:** a [simulator](contest/simulator/README.en.md) replays contests in both programs and
  compares the count with the rules. A [test of the whole suite](contest/suitetest/README.en.md) really starts all
  programs and plays a PACC with six stations.
- **Other TCI programs**: the engine knows the RTTY commands of deskHPSDR (`rtty_enable:1;`,
  `rtty_text:[text];`, `rtty_stop;`, `rtty_drain;`, `rtty_baud`, `rtty_shift`, …, message `rtty_buffer_empty;`)
  and for CW `cw_msg:rx,prefix,call,suffix;` with callsign correction (`cw_msg:CALL;`, message
  `callsign_send:CALL;`), `cw_terminal`, `cw_macros_delay`, `cw_macros_speed_up/down` and in the text
  `[+` / `[-` (25 % faster/slower, `]` back to normal). Consecutive CW messages are sent without switching the transmitter
  off in between. Standard TCI programs notice nothing of this.
- **N1MM+ and other loggers**: CAT as Kenwood (`{CAT1ASC PB1;}` starts a voice memory), CW via
  `KY` or the Winkeyer emulation.

Source, patches and build steps: folder [`contest/`](contest/README.en.md); explanation for users:
[`contest/LEES-MIJ.en.md`](contest/LEES-MIJ.en.md).

## DX spots: BoltCluster

DX spots appear as callsigns in the spectrum. Click a spot: BoltStation tunes to it, sets the right mode
and reports the click to TCI programs (`clicked_on_spot`, so a logger can fill in the call). The **spots** button
in the spectrum bar switches them on or off. Every spot that a TCI program sends to the engine with `spot:`
appears in the spectrum. That can be a logger, but also BoltCluster.

**BoltCluster** is a separate program (part of the BoltContestSuite, folder [`contest/boltcluster/`](contest/boltcluster/LEES-MIJ.en.md), in every release as
`boltcluster-…-boltstation-…`). It gets spots from a DX cluster (telnet), the RBN/CW Skimmer or a
cluster/skimmer on your LAN and filters by:

- band and mode;
- continent, DXCC entity and CQ zone;
- calls and words;
- skimmer SNR;
- spotters near you.

BoltCluster is itself a telnet cluster too (port 7373), so Not1MM and other loggers get the same filtered spots. With several stations,
one [central BoltCluster](contest/boltcluster/LEES-MIJ.en.md#several-stations-central-and-local) fetches the spots for all PCs.

You set it up in the browser (http://127.0.0.1:8075). All sources are off by default: BoltCluster
only connects to the servers you enter yourself. You choose clusters from a list sorted by distance from your locator, with the most stable nearby nodes recommended. **Update list** fetches that list from AD1C (dxcluster.info); BoltCluster then tests from your own PC which nearby clusters answer.

## Operation

| Action | How |
|---|---|
| Tune | Mouse wheel on a digit of the VFO, or mouse wheel / click in the panadapter |
| Type a frequency | Double-click the VFO (`7.074` = MHz, `7074` = kHz) |
| Coarse step | Shift + mouse wheel in the panadapter |
| Notch | Right-click in the spectrum; Alt + mouse wheel changes the width |
| Floor, top and speed of the waterfall | Spectrum menu (gear icon at the spectrum) |
| Larger/smaller window | Just drag: the contents scale along |
| Zoom inside a window | Ctrl + mouse wheel, Ctrl +/−, Ctrl 0 = back to 100% |
| Open another window | Buttons at the top right; position and size are remembered |

## MIDI

Any MIDI controller can operate BoltStation. Set it up in **Settings → MIDI**:
choose the device, click **Learn** at an action and press (or turn) the control on your controller.

- **Button, encoder or knob/fader.** With a rotary control, first turn a few clicks clockwise, then counter-clockwise; the type
  (around 64, 1/127, 1/65, direction) is recognised automatically. With **Edit** you can also set everything by hand.
- **Actions:** VFO, step size, PTT (hold or toggle), MOX, TUNE, drive, mic, volume, mute, leveler,
  band (direct or up/down), mode, AGC mode, AGC-T and zoom.
- A button action on an encoder works in two directions: clockwise = the action, counter-clockwise = its opposite
  (band up/down, next/previous mode, …). A knob or fader on volume, drive, mic or AGC-T sets the
  value to the position of the control.
- **Safe transmitting:** if the controller disappears or BoltStation closes while MIDI can be transmitting,
  MOX and TUNE go off immediately.
- Settings are in `data/midi.json`. On Linux your user must be in the `audio` group
  (`sudo usermod -aG audio $USER`, then log in again).

## Web access

Settings → **Web**: the engine then opens an HTTPS port (default 5809) on your LAN and Tailscale, with the same
interface in the browser. Listening and transmitting (microphone of the tablet or laptop, PTT), Opus compression with low
delay, Web MIDI and the voice memories work there too. Optionally with an access code (no account).

The engine makes its own **BoltStation CA**; install it once per device (button and QR code on the
Web tab) and the browser no longer warns. Your own certificate (`web.crt` + `web.key` or `web.pfx` in
`data/certs`, e.g. from `tailscale cert`) takes precedence.

Only in the desktop app: logbook, WSJT-X, MIDI on the PC itself, WinKey/CW key and the PC clock button.

## How it fits together

```
┌──────────────────────┐   HTTP + WebSocket   ┌──────────────────────┐   UDP   ┌──────────┐
│  BoltStation (Tauri) │ ◄──── 127.0.0.1 ───► │  station-engine      │ ◄─────► │   HL2    │
│  React / TypeScript  │                      │  (built locally)     │         │          │
└──────────────────────┘                      └──────────────────────┘         └──────────┘
```

BoltStation is a separate application that talks to the engine only through the local API. By default the engine listens only on `127.0.0.1`; only with web access on is an HTTPS port on the LAN added (the normal HTTP port stays on `127.0.0.1`).

## Repository layout

```
BoltStation/
├── frontend/          Tauri 2 + React app
│   ├── src/           UI (React/TypeScript)
│   └── src-tauri/     native shell (Rust): windows, tray, starting/stopping the engine
├── engine-patches/    small changes to the engine (GPL-2.0-or-later)
├── engine.lock        tested engine version
├── boltsimbridge/     BoltSimBridge: other radios through Hamlib as an emulated HL2 (.NET, MIT)
├── contest/           BoltContestSuite: separate programs next to BoltStation
│   ├── not1mm/        Not1MM-plus: Not1MM adapted for BoltStation (patches, GPL-3)
│   ├── renfield/      Renfield-plus: Renfield adapted for BoltStation (patches + plus/, GPL-3)
│   ├── boltcluster/   BoltCluster: filter DX spots and pass them on via TCI (Python, MIT)
│   ├── boltvoice/     BoltVoice: voice macros in your own voice (Python, MIT, optional)
│   ├── simulator/     checks the scores against the rules (GPL-3)
│   └── suitetest/     tests all contest programs together (GPL-3)
├── scripts/           install.sh / install.ps1
├── docs/              manuals, delay and notes per release
├── LICENSE            MIT (frontend, scripts, BoltCluster and BoltVoice)
└── NOTICE.md          licences and origin
```

## Roadmap

- [x] Install scripts for Windows/Linux
- [x] Engine patches against a pinned version
- [x] Tauri skeleton, engine as child process (stops along, also after a crash)
- [x] WebSocket client: spectrum, waterfall, RX/TX meters, MOX, VFO
- [x] TRX window: connect/probe, VFO, band, mode, filter, MOX/TUNE, drive, panadapter + waterfall
- [x] Separate windows, remembering position/size, scaling and zooming per window
- [x] MIDI: learn by pointing, recognise encoders, PTT safety
- [x] Audio: devices, RX/TX EQ, CFC
- [x] Engine audit: switch off outgoing connections of the engine itself (tested with strace)
- [x] DSP, CW, memories, hardware, split
- [x] Decoders: CW (also DeepCW), RTTY, PSK31, WSPR, FT8/FT4 via WSJT-X, signal analysis
- [x] Logbook with contest mode and ADIF, DVK, CW macros, WinKey/CW key
- [x] Make voice memories from text (Piper, local; only voices with a free licence)
- [x] Web access: HTTPS, Opus, microphone, Web MIDI, access code, own CA
- [x] Tray and headless
- [x] Releases with complete packages
- [x] Show progress at the first start and when rebuilding the FFTW wisdom
- [x] PureSignal
- [x] Colour themes (dark, night, blue, light, high contrast)
- [x] Language choice: Dutch, English and German (whole interface)
- [x] CAT commands to start the macros (DVK, CW, RTTY) from other software (`PB1;`, `KY text;`, `BSxx`)
- [x] Split with the mouse in the spectrum
- [x] Audio analysis: record and play back a sample
- [ ] Look into VOX (transmitting on voice; needs an engine change)
- [x] SSTV: Martin M1/M2, Scottie S1/S2/DX, Robot 36/72, PD 50/90/120/180 (VIS, slant corrected automatically, images in data/sstv)
- [x] Signal identification in the audio analysis: digital modes (PSK, RTTY, Olivia/Contestia, MFSK, DominoEX, FT8, Hell, SSTV, Pactor), utility (NAVTEX/SITOR, weather fax, HFDL, time signals, DRM), military (STANAG 4285, MIL-STD-188-110A/B, 39-tone, Link-11, ALE) and radar (pulsed, FMCW sweep)
- [x] Wideband analysis: temporarily DIGU with a 10 kHz filter plus the IQ spectrum (±12 kHz), transmitting blocked, everything restored afterwards
- [x] TCI: CW text and stopping like ExpertSDR3 (Not1MM and other TCI loggers)
- [x] RTTY from the engine (also via TCI, same commands as deskHPSDR), selectable in BoltStation next to audio
- [x] CW via TCI: continuous buffer, `cw_msg` with callsign correction, `cw_terminal`, speed in the text
- [x] Not1MM-plus and Renfield-plus (adapted for BoltStation) as separate builds (Windows/Linux), voice macros via TCI audio
- [x] DX spots in the spectrum (click = tune) and BoltCluster: DX cluster, RBN and LAN skimmer with filters, via TCI
- [x] Contest monitor in Renfield-plus: map with grayline, score, rate, operators and real-time log analysis
- [ ] Contest monitor for Not1MM alone (single station)
- [x] Renfield-plus: ADIF export with operators, transmitter numbers in the Cabrillo, listening in on N1MM Logger+
- [x] Voice memories per operator, changing along with Not1MM-plus
- [x] Contest simulator and suite test: scores and cooperation checked automatically
- [x] Transmit and receive delay shown, spectrum menu with waterfall speed, band map
- [x] Memories: manage per band and mode (filter, sort, move or delete several at once), save and load as a file (also CSV in Zeus or CHIRP format)
- [x] Hell: Feld Hell, Slow Hell, Hell x5/x9, FSK Hell 245/105, Hell 80
- [x] PSK63, PSK125 and QPSK31 (with Viterbi error correction)

## Development

```bash
cd frontend
npm install
npx tauri dev                 # app with hot reload, starts the engine if it is found
```

Without an engine installation: set `BOLTSTATION_ENGINE_BIN` to a built `StationEngine`,
or `BOLTSTATION_ENGINE_URL=http://127.0.0.1:<port>` to use an engine that is already running.
A normal browser works too: `npm run dev` and open `http://127.0.0.1:5173/?engine=http://127.0.0.1:<port>`.
`<port>` is the port of your engine (`config/engine.json`, default 4040).

Tests of the frontend (engine frames, decoders, MOX, signal identification) and of the app:

```bash
cd frontend
npm test                                      # everything, without an engine
VITE_ENGINE=http://127.0.0.1:4040 npm test    # also against a running engine without a radio
VITE_RUIS=0.3 npx vitest run sigid            # signal identification with more noise (1 = 0 dB)
cd src-tauri && cargo test                    # the Rust part (run npm run build first)
# crash test: kill the engine during CW, with a simulated HL2 (Linux without a display: prefix xvfb-run)
cd ../.. && python scripts/test/crashtest.py <boltstation> <StationEngine> frontend/dist <datamap>
```

Every push to `main` builds engine + app on Windows x64 and Linux x64 via GitHub Actions. Changes to the engine patches are also tested for starting up, TCI, web access (access code, certificate, Opus), data folders and outgoing network traffic (strace).

### Updating the engine

The engine version is pinned in [`engine.lock`](engine.lock). Every Monday (and on request: *Actions → engine-update →
Run workflow*) the workflow **engine-update** checks whether upstream has a newer release. If so:

1. a report: do the patches fit, what changed in files we patch, new or removed API endpoints,
   new network code, NuGet packages;
2. a branch `engine/<version>` with the new `engine.lock` and a pull request (or issue) with the report and a checklist;
3. all tests on that branch, and a test version (pre-release) to try with the radio.

After that: update the fork `pe5jw/station-engine` on GitHub (*Sync fork*), try the test version, merge and make a new
release. If not all patches fit, there is only an issue that says which patches need updating.

Every release also contains `BoltStation-<version>-engine-source.tar.gz`: exactly the engine source (with patches) that
version was built from. That way every version can be rebuilt, whatever upstream does.

You make a release with a version tag: `git tag v0.2.0 && git push origin v0.2.0`. The workflow then builds the
packages and puts them on the releases page with the notes from `docs/release-notes/<tag>.md`.

## Thanks to

BoltStation builds on the work of many: the Hermes-Lite 2, station-engine of the Zeus project, Thetis/OpenHPSDR,
WDSP, WSJT-X, DeepCW, Opus and much more. See [CREDITS.en.md](CREDITS.en.md) (also in the app: Settings → About).


## ☕ Coffee

BoltStation is made with a lot of love for radio, and even more coffee. A good part of the code was
written with a steaming mug next to the keyboard and an S9+ signal in the headphones.

Do you enjoy BoltStation and want to keep the coffee pot full? Then buy me a cup via
**[ko-fi.com/pe5jw](https://ko-fi.com/pe5jw)**. Every cup is gratefully emptied, and usually a
new feature comes out of it. No coffee? Fine too: a QSO, a bug report or an idea via an issue is just as welcome.

73, Joeri (PE5JW)

## Licence

- **BoltStation** (frontend, scripts), **BoltCluster**, **BoltVoice**, **BoltSimBridge** and **BoltTRXsim**: **MIT** — see [LICENSE](LICENSE).
- **`engine-patches/`** change GPL code and fall under **GPL-2.0-or-later**.
- **Release packages** also contain a built engine. It is distributed under **GPL-3.0-or-later**
  (Linux) or **GPL-3.0-only** (Windows, because of the ASIO bridge). The licence texts are in the package in
  `engine/licenses/`; the full source of exactly that engine is on the same release page
  (`…-engine-source.tar.gz`).
- **Not1MM-plus** and **Renfield-plus** (the rest of `contest/`): **GPL-3.0-or-later** — see [contest/LICENSE](contest/LICENSE).
  The built Not1MM-plus as a whole falls under GPL-3.0-only, because of PyQt6. The full source is with every
  release (`…-boltstation-source.tar.gz`).
- The Windows package of BoltSimBridge contains **Hamlib** (LGPL/GPL) as a separate program; the source code is with the release.
- Third-party components in the app (npm packages, Rust crates, DeepCW, libopus): see [NOTICE.md](NOTICE.md) (in Dutch) and
  `THIRD-PARTY-NOTICES.txt` in every release package.

BoltStation is not affiliated with or endorsed by the Zeus project; Zeus and ZeusSDR are trademarks of
their owners.
