# BoltVoice — Chatterbox-spraak voor BoltStation

**Nederlands** · [English](https://github.com/pe5jw/BoltStation/blob/main/contest/boltvoice/LEES-MIJ.en.md) · [Deutsch](https://github.com/pe5jw/BoltStation/blob/main/contest/boltvoice/LEES-MIJ.de.md)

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
- BoltVoice is een optie: zonder `-Voice` installeert of werkt `install.ps1` hem niet bij (een bestaande blijft staan).
- Starten: Startmenu → **BoltVoice**, of `C:\BoltStation\boltvoice\boltvoice.bat`. De pagina
  opent in de browser op http://127.0.0.1:8076/.

## Mappen

    C:\BoltStation\boltvoice\             de app (venv, boltvoice.bat)
    C:\BoltStation\boltvoice\data\        boltvoice.json, refs\ (je eigen stem), models\, boltvoice.log
    C:\BoltStation\data\dvk\              F1.wav … F8.wav, labels.json      ← BoltStation (DVK)
    C:\BoltStation\data\dvk\letters\      a.wav … z.wav, 0.wav … 9.wav     ← Not1MM spelt hiermee

De BoltStation-map wordt vanzelf gevonden (map `data` naast `boltvoice`). Anders: `BOLTSTATION_DATA_DIR`
of `"boltstation_data"` in `boltvoice.json`.

**Zonder BoltStation** maar met Not1MM-plus ernaast gaan de bestanden naar de map waarin Not1MM-plus de opnames
van een operator zoekt: `C:\BoltStation\not1mm-plus\data\<ROEPNAAM>\` (F1 … F8 en de letters in dezelfde map).
Vul daarvoor in BoltVoice de roepnaam in waarmee je in Not1MM-plus als operator werkt, en start Not1MM-plus eerst één
keer, zodat zijn map `data` bestaat.

## Gebruik

1. **Laden** (eerste keer: download).
2. **Stem**: ingebouwd, of neem 10 s op / kies een bestand (5–10 s schoon praten, geen galm).
3. **Macro's**: tekst per F-toets (`{call}` = je roepnaam, roepletters worden NAVO gespeld),
   **Maak** om te beluisteren, **Opslaan in Fn** om hem in BoltStation te zetten. Of **Alles maken en opslaan**.
4. **Letters en cijfers voor Not1MM**: 36 bestanden in één keer.

De WAV's zijn mono, 16 bit, 48 kHz, stilte aan begin en eind weg, genormaliseerd: hetzelfde als een opname
in BoltStation. Chatterbox zet een onhoorbaar watermerk (PerTh) in alles wat hij maakt.
Kloon alleen je eigen stem, of een stem waarvoor je toestemming hebt.

## Als server thuis (LAN)

Handig als de pc met de NVIDIA-kaart niet de shack-pc is: BoltVoice draait daar, en je maakt de
macro's vanuit de browser op elke pc in huis.

- **Windows-server**: `.\scripts\install.ps1 -ContestOnly -Voice` (of alleen `-Voice`), daarna
  `C:\BoltStation\boltvoice\venv\Scripts\python.exe -m boltvoice --set-password` en starten met
  `boltvoice.bat --lan --no-browser --load`. Windows vraagt de eerste keer of de firewall poort 8076 mag openzetten.
- **Linux-server**: `bash contest/boltvoice/server/install-linux.sh` (venv in `~/boltvoice`, systemd-dienst),
  dan `~/boltvoice/venv/bin/python -m boltvoice --set-password` en `systemctl --user enable --now boltvoice`.
- In de browser: `http://<server>:8076/`, inloggen met het wachtwoord (gebruikersnaam maakt niet uit).
- **Opslaan** bewaart op de server. Haal alles op met **Zip downloaden** (F1–F8, `labels.json`, `letters\`)
  en pak die uit in `C:\BoltStation\data\dvk`. BoltStation zelf hoeft daarvoor niets.
- Zonder wachtwoord weigert BoltVoice op het LAN te starten. Het wachtwoord gaat zonder https over je
  netwerk: niet openzetten naar internet.
- Opnemen in de browser kan alleen op de server zelf (browsers geven de microfoon alleen aan https of
  localhost). Neem je stem op een andere pc op met bv. Audacity (WAV) en kies het bestand.

## Ontwikkelen

    cd contest\boltvoice
    pip install numpy pytest && pip install --no-deps -e .
    python -m pytest -q          (geen PyTorch nodig: nep-model)
    python -m boltvoice          (zonder chatterbox-tts: pagina werkt, Laden niet)
