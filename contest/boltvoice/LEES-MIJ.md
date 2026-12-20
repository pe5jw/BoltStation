# BoltVoice — Chatterbox-spraak voor BoltStation

Losse app naast BoltStation (zoals Not1MM en BoltCluster) die met
[Chatterbox](https://github.com/resemble-ai/chatterbox) (Resemble AI, MIT) **lokaal** spraak maakt
voor de spraakgeheugens (DVK) van BoltStation, met de ingebouwde Engelse stem of met **je eigen stem**.
BoltStation en de Piper-stemmen blijven zoals ze zijn; BoltVoice schrijft alleen WAV-bestanden.

## Installeren

    .\scripts\install.ps1 -Voice              (of -ContestOnly -Voice: engine en app overslaan)

- Python 3.11 (of 3.10/3.12) nodig: `winget install Python.Python.3.11`.
- Met een NVIDIA-kaart komt PyTorch met CUDA erin (snel); zonder rekent hij op de processor (traag).
- Groot: PyTorch en Chatterbox samen 2–5 GB in `C:\BoltStation\boltvoice\venv`, plus ~3 GB model
  dat bij het eerste **Laden** wordt gedownload naar `boltvoice\data\models`. Daarna offline.
- Daarna wordt BoltVoice bij elke `install.ps1` bijgewerkt; `-NoVoice` slaat hem over.
- Starten: Startmenu → **BoltVoice**, of `C:\BoltStation\boltvoice\boltvoice.bat`. De pagina
  opent in de browser op http://127.0.0.1:8076/.

## Mappen

    C:\BoltStation\boltvoice\             de app (venv, boltvoice.bat)
    C:\BoltStation\boltvoice\data\        boltvoice.json, refs\ (je eigen stem), models\, boltvoice.log
    C:\BoltStation\data\dvk\              F1.wav … F8.wav, labels.json      ← BoltStation (DVK)
    C:\BoltStation\data\dvk\letters\      a.wav … z.wav, 0.wav … 9.wav     ← Not1MM spelt hiermee

De BoltStation-map wordt vanzelf gevonden (map `data` naast `boltvoice`). Anders: `BOLTSTATION_DATA_DIR`
of `"boltstation_data"` in `boltvoice.json`.

## Gebruik

1. **Laden** (eerste keer: download).
2. **Stem**: ingebouwd, of neem 10 s op / kies een bestand (5–10 s schoon praten, geen galm).
3. **Macro's**: tekst per F-toets (`{call}` = je roepnaam, roepletters worden NAVO gespeld),
   **Maak** om te beluisteren, **Opslaan in Fn** om hem in BoltStation te zetten. Of **Alles maken en opslaan**.
4. **Letters en cijfers voor Not1MM**: 36 bestanden in één keer.

De WAV's zijn mono, 16 bit, 48 kHz, stilte aan begin en eind weg, genormaliseerd: hetzelfde als een opname
in BoltStation. Chatterbox zet een onhoorbaar watermerk (PerTh) in alles wat hij maakt.
Kloon alleen je eigen stem, of een stem waarvoor je toestemming hebt.

## Ontwikkelen

    cd contest\boltvoice
    pip install numpy pytest && pip install --no-deps -e .
    python -m pytest -q          (geen PyTorch nodig: nep-model)
    python -m boltvoice          (zonder chatterbox-tts: pagina werkt, Laden niet)
