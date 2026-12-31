# Met dank aan

BoltStation staat op de schouders van veel anderen. Zonder hun werk, en hun keuze om het te delen, had dit niet
bestaan. Dank aan iedereen hieronder; fouten in BoltStation zijn van ons, niet van hen.

## De radio en de engine

- **Hermes-Lite 2** — Steve Haynal (KF7O) en de hele HL2-gemeenschap, voor een open, betaalbare SDR-transceiver.
- **station-engine** van het Zeus-project — Douglas J. Cerrato (KB2UKA), Christian Suarez (N9WAR) en
  bijdragers, voor de engine waarop BoltStation draait.
- **OpenHPSDR Zeus** — Brian Keating (EI6LF) en bijdragers, voor de opensource SDR-console voor de Hermes-Lite 2
  en andere OpenHPSDR-radio's waaruit station-engine is voortgekomen. Toen het project verderging als ZeusSDR,
  bleef station-engine over als het opensource-deel; zonder OpenHPSDR Zeus geen station-engine en geen BoltStation.
- **Thetis, PowerSDR en OpenHPSDR** — Richard Samphire (MW0LGE), Warren Pratt (NR0V), Laurence Barker (G8NJJ)
  en vele anderen, wier werk de basis vormt voor hoe de engine met de radio praat. De volledige stamboom staat
  in `ATTRIBUTIONS.md` van station-engine.
- **WDSP** — Warren Pratt (NR0V), voor de DSP waarmee alles wordt ontvangen en uitgezonden, en voor de neurale ruisonderdrukking NNR (zelf getrainde netwerken voor spraak en CW, Standard en Premium, GPL).
- **FFTW** — Matteo Frigo en Steven G. Johnson; **pffft** — Julien Pommier.
- **Codec2, FreeDV en RADE** — David Rowe (VK5DGR) en het FreeDV-team.
- **RNNoise** — Jean-Marc Valin; **libspecbleach** — Luciano Dato; **miniaudio** — David Reid;
  **LiteDB** — Mauricio David.

## Decoders en modes

- **WSJT-X** (FT8, FT4, WSPR) — Joe Taylor (K1JT), Steve Franke (K9AN), Bill Somerville (G4WJS) en het
  WSJT-team. BoltStation start en bedient een WSJT-X dat je zelf installeert.
- **DeepCW** — e04, voor het neurale CW-model en de voorbeeldcode (MIT).
- **DeepRTTY** — e04, voor het neurale RTTY-model en de voorbeeldcode (MIT). Met dank aan OK2ZAW (IonoTTY) voor de testopnames waarmee we het vergeleken.
- **GRITTY** — Alex Shovkoplyas (VE3NEA), voor het idee achter de "slimme" RTTY-decoder (eigen implementatie).
- **PSK31** — Peter Martinez (G3PLX), voor de mode zelf.

## Audio, web en interface

- **Opus** — Xiph.Org, Jean-Marc Valin, Timothy B. Terriberry en alle Opus-bijdragers.
- **Concentus** — Logan Stromberg, voor Opus in C#; **opus-decoder** — Ethan Halsall, voor Opus in de browser.
- **ONNX Runtime** — Microsoft, om DeepCW en DeepRTTY lokaal te draaien.
- **Tauri**, **React**, **Rust** en **.NET** — en de vele open-source pakketten die daarin zitten
  (zie `THIRD-PARTY-NOTICES.txt` in een release).
- **Hamlib** — Frank Singleton (VK3FCS), Stephane Fillod (F8CFE) en de Hamlib-groep, voor de besturing van honderden radio's in BoltSimBridge.
- **Hexa.NET** — Juna Meinhold, voor miniaudio in C#.
- **qrcode-generator** — Kazuhiko Arase.
- **Piper** — Michael Hansen en het Rhasspy-project, voor de tekst-naar-spraak van de spraakgeheugens;
  **eSpeak NG** voor de uitspraak, en de sprekers en makers van de vrije Piper-stemmen.

## Protocollen en ideeën

- **TCI** — Expert Electronics, voor een open protocol tussen SDR en software.
- **WinKeyer** — Steve Elliott (K1EL), voor het WinKey-protocol.
- **N1MM Logger+** — het N1MM-team, voor het UDP-protocol voor loggers.
- **SH6** — S53ZO, voor het idee achter de loganalyse in de contest-monitor.

## Contesten en DX-spots

- **Not1MM en Renfield** — Michael Bridak (K6GTE) en bijdragers, voor de contest-logger en de multi-op-server waarop
  Not1MM-plus en Renfield-plus zijn gebouwd (GPL).
- **AD1C Country Files** en de **DX Cluster Node Directory** — Jim Reisert (AD1C), voor de landenlijst en de lijst met clusters.
- **Super Check Partial** — de makers van MASTER.SCP en alle stations die hun logs insturen.
- **Reverse Beacon Network** — het RBN-team en alle skimmers.
- **Natural Earth** — voor de wereldkaart in de contest-monitor.
- **PyQt6 en Qt**, **Textual en Rich**, **aiohttp**, **websockets** en **PyInstaller** — waar de contest-programma's op draaien.
- **JetBrains Mono** — het lettertype in Not1MM.
- **Chatterbox** — Resemble AI, voor de spraak in BoltVoice.

---

Hoor jij hier ook te staan, of klopt er iets niet? Laat het weten via een issue op GitHub, dan passen we het aan.

73, Joeri (PE5JW)
