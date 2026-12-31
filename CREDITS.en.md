# With thanks to

BoltStation stands on the shoulders of many others. Without their work, and their choice to share it, it would not
exist. Thanks to everyone below; mistakes in BoltStation are ours, not theirs.

## The radio and the engine

- **Hermes-Lite 2** — Steve Haynal (KF7O) and the whole HL2 community, for an open, affordable SDR transceiver.
- **station-engine** from the Zeus project — Douglas J. Cerrato (KB2UKA), Christian Suarez (N9WAR) and
  contributors, for the engine BoltStation runs on.
- **OpenHPSDR Zeus** — Brian Keating (EI6LF) and contributors, for the open-source SDR console for the Hermes-Lite 2
  and other OpenHPSDR radios that station-engine grew out of. When the project continued as ZeusSDR,
  station-engine remained as the open-source part; without OpenHPSDR Zeus there would be no station-engine and no BoltStation.
- **Thetis, PowerSDR and OpenHPSDR** — Richard Samphire (MW0LGE), Warren Pratt (NR0V), Laurence Barker (G8NJJ)
  and many others, whose work is the basis for how the engine talks to the radio. The full family tree is
  in `ATTRIBUTIONS.md` of station-engine.
- **WDSP** — Warren Pratt (NR0V), for the DSP that everything is received and transmitted with, and for the NNR neural noise reduction (his own trained networks for speech and CW, Standard and Premium, GPL).
- **FFTW** — Matteo Frigo and Steven G. Johnson; **pffft** — Julien Pommier.
- **Codec2, FreeDV and RADE** — David Rowe (VK5DGR) and the FreeDV team.
- **RNNoise** — Jean-Marc Valin; **libspecbleach** — Luciano Dato; **miniaudio** — David Reid;
  **LiteDB** — Mauricio David.

## Decoders and modes

- **WSJT-X** (FT8, FT4, WSPR) — Joe Taylor (K1JT), Steve Franke (K9AN), Bill Somerville (G4WJS) and the
  WSJT team. BoltStation starts and controls a WSJT-X that you install yourself.
- **DeepCW** — e04, for the neural CW model and the example code (MIT).
- **DeepRTTY** — e04, for the neural RTTY model and the example code (MIT). Thanks to OK2ZAW (IonoTTY) for the test recordings we compared it with.
- **GRITTY** — Alex Shovkoplyas (VE3NEA), for the idea behind the "smart" RTTY decoder (own implementation).
- **PSK31** — Peter Martinez (G3PLX), for the mode itself.

## Audio, web and interface

- **Opus** — Xiph.Org, Jean-Marc Valin, Timothy B. Terriberry and all Opus contributors.
- **Concentus** — Logan Stromberg, for Opus in C#; **opus-decoder** — Ethan Halsall, for Opus in the browser.
- **ONNX Runtime** — Microsoft, to run DeepCW and DeepRTTY locally.
- **Tauri**, **React**, **Rust** and **.NET** — and the many open-source packages inside them
  (see `THIRD-PARTY-NOTICES.txt` in a release).
- **Hamlib** — Frank Singleton (VK3FCS), Stephane Fillod (F8CFE) and the Hamlib group, for the control of hundreds of radios in BoltSimBridge.
- **Hexa.NET** — Juna Meinhold, for miniaudio in C#.
- **qrcode-generator** — Kazuhiko Arase.
- **Piper** — Michael Hansen and the Rhasspy project, for the text-to-speech of the voice memories;
  **eSpeak NG** for the pronunciation, and the speakers and makers of the free Piper voices.

## Protocols and ideas

- **TCI** — Expert Electronics, for an open protocol between SDR and software.
- **WinKeyer** — Steve Elliott (K1EL), for the WinKey protocol.
- **N1MM Logger+** — the N1MM team, for the UDP protocol for loggers.
- **SH6** — S53ZO, for the idea behind the log analysis in the contest monitor.

## Contesting and DX spots

- **Not1MM and Renfield** — Michael Bridak (K6GTE) and contributors, for the contest logger and the multi-op server that
  Not1MM-plus and Renfield-plus are built on (GPL).
- **AD1C Country Files** and the **DX Cluster Node Directory** — Jim Reisert (AD1C), for the country list and the cluster list.
- **Super Check Partial** — the makers of MASTER.SCP and all stations that submit their logs.
- **Reverse Beacon Network** — the RBN team and all skimmers.
- **Natural Earth** — for the world map in the contest monitor.
- **PyQt6 and Qt**, **Textual and Rich**, **aiohttp**, **websockets** and **PyInstaller** — which the contest programs run on.
- **JetBrains Mono** — the typeface in Not1MM.
- **Chatterbox** — Resemble AI, for the speech in BoltVoice.

---

Should you be on this list too, or is something wrong? Let us know with an issue on GitHub and we will fix it.

73, Joeri (PE5JW)
