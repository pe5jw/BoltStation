# BoltVoice — Chatterbox speech for BoltStation

[Nederlands](https://github.com/pe5jw/BoltStation/blob/main/contest/boltvoice/LEES-MIJ.md) · **English** · [Deutsch](https://github.com/pe5jw/BoltStation/blob/main/contest/boltvoice/LEES-MIJ.de.md)

Separate app next to BoltStation (like Not1MM and BoltCluster) that uses
[Chatterbox](https://github.com/resemble-ai/chatterbox) (Resemble AI, MIT) to make speech **locally**
for the voice memories (DVK) of BoltStation, with the built-in English voice or with **your own voice**.
BoltStation and the Piper voices stay as they are; BoltVoice only writes WAV files.
The page of BoltVoice is in Dutch; the names of the buttons are given below with their meaning.

## Installing

    .\scripts\install.ps1 -Voice              (or -ContestOnly -Voice: skip engine and app)

- Python 3.11 (or 3.10/3.12) is needed: `winget install Python.Python.3.11`.
- With an NVIDIA card you get PyTorch with CUDA (fast); without one it runs on the processor (slow).
- Large: PyTorch and Chatterbox together take 2–5 GB in `C:\BoltStation\boltvoice\venv`, plus ~3 GB for the model,
  which is downloaded to `boltvoice\data\models` the first time you press **Laden** (load). Offline after that.
- BoltVoice is optional: without `-Voice`, `install.ps1` does not install or update it (an existing one stays).
- Starting: Start menu → **BoltVoice**, or `C:\BoltStation\boltvoice\boltvoice.bat`. The page
  opens in the browser at http://127.0.0.1:8076/.

## Folders

    C:\BoltStation\boltvoice\             the app (venv, boltvoice.bat)
    C:\BoltStation\boltvoice\data\        boltvoice.json, refs\ (your own voice), models\, boltvoice.log
    C:\BoltStation\data\dvk\              F1.wav … F8.wav, labels.json      ← BoltStation (DVK)
    C:\BoltStation\data\dvk\letters\      a.wav … z.wav, 0.wav … 9.wav     ← Not1MM spells with these

The BoltStation folder is found automatically (`data` folder next to `boltvoice`). Otherwise: `BOLTSTATION_DATA_DIR`
or `"boltstation_data"` in `boltvoice.json`.

**Without BoltStation** but with Not1MM-plus next to it, the files go to the folder where Not1MM-plus looks for the recordings
of an operator: `C:\BoltStation\not1mm-plus\data\<CALLSIGN>\` (F1 … F8 and the letters in the same folder).
For that, enter in BoltVoice the callsign you use as operator in Not1MM-plus, and start Not1MM-plus once
first, so its `data` folder exists.

## Use

1. **Laden** (load; first time: download).
2. **Stem** (voice): built-in, or record 10 s / choose a file (5–10 s of clean speech, no reverb).
3. **Macro's** (macros): text per F key (`{call}` = your callsign, callsigns are spelled in the NATO alphabet),
   **Maak** (make) to listen, **Opslaan in Fn** (save in Fn) to put it in BoltStation. Or **Alles maken en opslaan** (make and save all).
4. **Letters en cijfers voor Not1MM** (letters and digits for Not1MM): 36 files in one go.

The WAVs are mono, 16 bit, 48 kHz, with silence at the beginning and end removed, and normalised: the same as a recording
in BoltStation. Chatterbox puts an inaudible watermark (PerTh) in everything it makes.
Only clone your own voice, or a voice you have permission for.

## As a server at home (LAN)

Handy if the PC with the NVIDIA card is not the shack PC: BoltVoice runs there, and you make the
macros from the browser on any PC in the house.

- **Windows server**: `.\scripts\install.ps1 -ContestOnly -Voice` (or just `-Voice`), then
  `C:\BoltStation\boltvoice\venv\Scripts\python.exe -m boltvoice --set-password` and start with
  `boltvoice.bat --lan --no-browser --load`. The first time, Windows asks whether the firewall may open port 8076.
- **Linux server**: `bash contest/boltvoice/server/install-linux.sh` (venv in `~/boltvoice`, systemd service),
  then `~/boltvoice/venv/bin/python -m boltvoice --set-password` and `systemctl --user enable --now boltvoice`.
- In the browser: `http://<server>:8076/`, log in with the password (the user name does not matter).
- **Opslaan** (save) stores on the server. Get everything with **Zip downloaden** (F1–F8, `labels.json`, `letters\`)
  and unpack it in `C:\BoltStation\data\dvk`. BoltStation itself needs nothing for this.
- Without a password BoltVoice refuses to start on the LAN. The password crosses your network without https:
  do not open it to the internet.
- Recording in the browser only works on the server itself (browsers only give the microphone to https or
  localhost). Record your voice on another PC with e.g. Audacity (WAV) and choose the file.

## Development

    cd contest\boltvoice
    pip install numpy pytest && pip install --no-deps -e .
    python -m pytest -q          (no PyTorch needed: fake model)
    python -m boltvoice          (without chatterbox-tts: the page works, loading does not)
