# NOTICE

## BoltStation
Copyright (C) 2026 Joeri, PE5JW. Frontend (app en interface) en scripts: **MIT-licentie** (zie `LICENSE`).

BoltStation is niet verbonden aan en niet goedgekeurd door het Zeus-project. **Zeus** en **ZeusSDR** zijn
merken van hun eigenaren (zie `TRADEMARK.md` in station-engine); BoltStation gebruikt die namen en logo's
niet voor zichzelf en noemt de engine alleen feitelijk ("station-engine", "gebaseerd op code van het
Zeus-project").

## station-engine
De engine komt van https://github.com/Zeus-SDR/station-engine (via de ongewijzigde fork
https://github.com/pe5jw/station-engine), op de commit uit `engine.lock`, met de BoltStation-patches uit
`engine-patches/`.

- **Broncode in deze repository:** geen; de install-scripts en de CI halen de engine-broncode op en bouwen die.
- **Release-pakketten** bevatten wél een gebouwde engine (`engine/publish`). Daarvoor geldt:
  - de engine-bestanden vallen grotendeels onder **GPL-2.0-or-later**, enkele onder GPL-3.0-or-later;
    een gebouwde engine wordt verspreid onder **GPL-3.0-or-later**;
  - de Windows-engine bevat de ASIO-brug (`zeus_asio.dll`, Steinberg ASIO SDK, GPL-3-optie) en wordt
    daarom verspreid onder **GPL-3.0-only**;
  - de licentieteksten van de engine en van alles wat erin zit (WDSP, FFTW, Codec2/RADE, LiteDB,
    miniaudio, RNNoise, .NET, …) staan in het pakket in `engine/licenses/`;
  - de NNR-netwerken (neurale ruisonderdrukking, Standard en Premium, spraak en CW) zijn © 2026 Warren
    Pratt (NR0V), GPL-2.0-or-later, en zitten in de WDSP-bibliotheek van de engine; BoltStation kiest
    alleen via de API welk netwerk de engine gebruikt;
  - de **volledige bijbehorende broncode** (engine op de gebruikte commit, met patches) staat bij elke
    release als `BoltStation-<versie>-engine-source.tar.gz` op dezelfde releasepagina.

De licentie van station-engine geeft geen rechten op de namen en logo's van dat project.

## engine-patches/
De bestanden in `engine-patches/` zijn wijzigingen op station-engine en vallen onder
**GPL-2.0-or-later**. Nieuwe engine-bestanden uit die patches (`BoltStation*.cs`) dragen die
licentie in hun kop.

Engine-patch 09 voegt het NuGet-pakket **Concentus** (C#-versie van Opus) toe:
https://github.com/lostromb/concentus — Copyright Skype Limited, Xiph.Org Foundation, CSIRO, Microsoft
Corporation, Jean-Marc Valin, Gregory Maxwell, Mark Borgerding, Timothy B. Terriberry, Logan Stromberg e.a.,
**BSD-3-Clause**. De licentietekst staat in release-pakketten in
`engine/licenses/THIRD-PARTY-LICENSES/Concentus-LICENSE`.

## DeepCW (CW-decoder)
`frontend/src/engine/deepcw/` bevat het model `model_narrow` van DeepCW
(https://github.com/e04/deepcw-engine) en een TypeScript-bewerking van de voorbeeldcode daaruit
(spectrogram, het aan elkaar zetten van vensters, CTC-decodering). Copyright (c) 2026 e04,
**MIT-licentie** — volledige tekst in `frontend/src/engine/deepcw/LICENSE-DeepCW.txt` (in release-pakketten
`LICENSE-DeepCW.txt`).

## DeepRTTY (RTTY-decoder "diep")
`frontend/src/engine/deeprtty/` bevat het model van DeepRTTY (https://github.com/e04/DeepRTTY,
`model.onnx` als `model.bin`, zie `SOURCE.txt`) en een TypeScript-bewerking van de voorbeeldcode daaruit
(`examples/nodejs/rtty_stream.mjs`: spectrogram, CTC-tokens, samenvoegen van overlappende vensters,
ITA2). Copyright (c) 2026 e04, **MIT-licentie** — volledige tekst in
`frontend/src/engine/deeprtty/LICENSE-DeepRTTY.txt` (in release-pakketten `LICENSE-DeepRTTY.txt`).

## Overige onderdelen in de app
De interface bundelt onder meer React, ONNX Runtime Web (Microsoft, MIT), opus-decoder (Ethan Halsall,
MIT; bevat libopus als WebAssembly, Xiph.Org e.a., BSD-3-Clause — tekst in `frontend/licenses/libopus-COPYING`) en qrcode-generator (Kazuhiko Arase, MIT). Het programma linkt
Tauri en andere Rust-crates (MIT, Apache-2.0, BSD, ISC, Zlib, Unicode-3.0; enkele onder MPL-2.0, ongewijzigd
en openbaar op crates.io).

Een volledige lijst met versies en licentieteksten wordt bij elke release automatisch gemaakt
(`scripts/ci/third-party.mjs`) en staat in het pakket als `THIRD-PARTY-NOTICES.txt`.

## Niet meegeleverd
Piper (tekst → spraak, MIT, met eSpeak NG onder GPL-3.0 en ONNX Runtime onder MIT) en de Piper-stemmen
zitten niet in BoltStation. Je downloadt ze zelf vanuit de app (Instellingen → DVK) naar `data/tts/`; het
programma wordt als los proces gestart. De app biedt stemmen met een vrije licentie aan (public
domain, CC0, CC BY 4.0) en, apart gemarkeerd, enkele CC BY-NC-stemmen (alleen niet-commercieel gebruik); de licentie staat bij elke stem en in de meegedownloade `MODEL_CARD`. Gemaakte
opnames met een CC BY-stem (nl_NL-mls) vragen naamsvermelding van de dataset (Multilingual LibriSpeech).

WSJT-X (GPL-3) wordt niet meegeleverd: BoltStation start alleen een WSJT-X dat je zelf hebt geïnstalleerd.
Not1MM en Renfield (GPL-3) zijn alleen bekeken; er is geen code van overgenomen. De "slimme" RTTY-decoder
is een eigen implementatie van het idee achter GRITTY, zonder code daarvan.
