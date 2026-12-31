# Mit Dank an

BoltStation steht auf den Schultern vieler anderer. Ohne ihre Arbeit, und ihre Entscheidung, sie zu teilen, gäbe
es BoltStation nicht. Danke an alle unten Genannten; Fehler in BoltStation sind unsere, nicht ihre.

## Das Funkgerät und die Engine

- **Hermes-Lite 2** — Steve Haynal (KF7O) und die ganze HL2-Gemeinschaft, für einen offenen, bezahlbaren SDR-Transceiver.
- **station-engine** vom Zeus-Projekt — Douglas J. Cerrato (KB2UKA), Christian Suarez (N9WAR) und
  Mitwirkende, für die Engine, auf der BoltStation läuft.
- **OpenHPSDR Zeus** — Brian Keating (EI6LF) und Mitwirkende, für die Open-Source-SDR-Konsole für den Hermes-Lite 2
  und andere OpenHPSDR-Geräte, aus der station-engine hervorgegangen ist. Als das Projekt als ZeusSDR weiterging,
  blieb station-engine als Open-Source-Teil übrig; ohne OpenHPSDR Zeus keine station-engine und kein BoltStation.
- **Thetis, PowerSDR und OpenHPSDR** — Richard Samphire (MW0LGE), Warren Pratt (NR0V), Laurence Barker (G8NJJ)
  und viele andere, deren Arbeit die Grundlage dafür ist, wie die Engine mit dem Funkgerät spricht. Der vollständige
  Stammbaum steht in `ATTRIBUTIONS.md` von station-engine.
- **WDSP** — Warren Pratt (NR0V), für die DSP, mit der alles empfangen und gesendet wird, und für die neuronale Rauschunterdrückung NNR (selbst trainierte Netze für Sprache und CW, Standard und Premium, GPL).
- **FFTW** — Matteo Frigo und Steven G. Johnson; **pffft** — Julien Pommier.
- **Codec2, FreeDV und RADE** — David Rowe (VK5DGR) und das FreeDV-Team.
- **RNNoise** — Jean-Marc Valin; **libspecbleach** — Luciano Dato; **miniaudio** — David Reid;
  **LiteDB** — Mauricio David.

## Decoder und Betriebsarten

- **WSJT-X** (FT8, FT4, WSPR) — Joe Taylor (K1JT), Steve Franke (K9AN), Bill Somerville (G4WJS) und das
  WSJT-Team. BoltStation startet und bedient ein WSJT-X, das du selbst installierst.
- **DeepCW** — e04, für das neuronale CW-Modell und den Beispielcode (MIT).
- **DeepRTTY** — e04, für das neuronale RTTY-Modell und den Beispielcode (MIT). Dank an OK2ZAW (IonoTTY) für die Testaufnahmen, mit denen wir es verglichen haben.
- **GRITTY** — Alex Shovkoplyas (VE3NEA), für die Idee hinter dem „intelligenten“ RTTY-Decoder (eigene Umsetzung).
- **PSK31** — Peter Martinez (G3PLX), für die Betriebsart selbst.

## Audio, Web und Oberfläche

- **Opus** — Xiph.Org, Jean-Marc Valin, Timothy B. Terriberry und alle Opus-Mitwirkenden.
- **Concentus** — Logan Stromberg, für Opus in C#; **opus-decoder** — Ethan Halsall, für Opus im Browser.
- **ONNX Runtime** — Microsoft, um DeepCW und DeepRTTY lokal auszuführen.
- **Tauri**, **React**, **Rust** und **.NET** — und die vielen Open-Source-Pakete darin
  (siehe `THIRD-PARTY-NOTICES.txt` in einem Release).
- **Hamlib** — Frank Singleton (VK3FCS), Stephane Fillod (F8CFE) und die Hamlib-Gruppe, für die Steuerung hunderter Funkgeräte in BoltSimBridge.
- **Hexa.NET** — Juna Meinhold, für miniaudio in C#.
- **qrcode-generator** — Kazuhiko Arase.
- **Piper** — Michael Hansen und das Rhasspy-Projekt, für die Sprachausgabe der Sprachspeicher;
  **eSpeak NG** für die Aussprache, und die Sprecher und Macher der freien Piper-Stimmen.

## Protokolle und Ideen

- **TCI** — Expert Electronics, für ein offenes Protokoll zwischen SDR und Software.
- **WinKeyer** — Steve Elliott (K1EL), für das WinKey-Protokoll.
- **N1MM Logger+** — das N1MM-Team, für das UDP-Protokoll für Logprogramme.
- **SH6** — S53ZO, für die Idee hinter der Loganalyse im Contest-Monitor.

## Conteste und DX-Spots

- **Not1MM und Renfield** — Michael Bridak (K6GTE) und Mitwirkende, für den Contest-Logger und den Multi-Op-Server, auf
  denen Not1MM-plus und Renfield-plus aufbauen (GPL).
- **AD1C Country Files** und das **DX Cluster Node Directory** — Jim Reisert (AD1C), für die Länderliste und die Clusterliste.
- **Super Check Partial** — den Machern von MASTER.SCP und allen Stationen, die ihre Logs einsenden.
- **Reverse Beacon Network** — dem RBN-Team und allen Skimmern.
- **Natural Earth** — für die Weltkarte im Contest-Monitor.
- **PyQt6 und Qt**, **Textual und Rich**, **aiohttp**, **websockets** und **PyInstaller** — auf denen die Contest-Programme laufen.
- **JetBrains Mono** — die Schriftart in Not1MM.
- **Chatterbox** — Resemble AI, für die Sprache in BoltVoice.

---

Solltest du hier auch stehen, oder stimmt etwas nicht? Sag es uns mit einem Issue auf GitHub, dann korrigieren wir es.

73, Joeri (PE5JW)
