# BoltVoice — Chatterbox-Sprache für BoltStation

[Nederlands](https://github.com/pe5jw/BoltStation/blob/main/contest/boltvoice/LEES-MIJ.md) · [English](https://github.com/pe5jw/BoltStation/blob/main/contest/boltvoice/LEES-MIJ.en.md) · **Deutsch**

Eigene App neben BoltStation (wie Not1MM und BoltCluster), die mit
[Chatterbox](https://github.com/resemble-ai/chatterbox) (Resemble AI, MIT) **lokal** Sprache
für die Sprachspeicher (DVK) von BoltStation erzeugt, mit der eingebauten englischen Stimme oder mit **deiner eigenen Stimme**.
BoltStation und die Piper-Stimmen bleiben, wie sie sind; BoltVoice schreibt nur WAV-Dateien.
Die Seite von BoltVoice ist niederländisch; die Namen der Knöpfe stehen unten mit ihrer Bedeutung.

## Installieren

    .\scripts\install.ps1 -Voice              (oder -ContestOnly -Voice: Engine und App überspringen)

- Python 3.11 (oder 3.10/3.12) nötig: `winget install Python.Python.3.11`.
- Mit einer NVIDIA-Karte kommt PyTorch mit CUDA hinein (schnell); ohne rechnet es auf dem Prozessor (langsam).
- Groß: PyTorch und Chatterbox zusammen 2–5 GB in `C:\BoltStation\boltvoice\venv`, plus ~3 GB Modell,
  das beim ersten **Laden** nach `boltvoice\data\models` heruntergeladen wird. Danach offline.
- BoltVoice ist optional: Ohne `-Voice` installiert oder aktualisiert `install.ps1` es nicht (ein vorhandenes bleibt erhalten).
- Starten: Startmenü → **BoltVoice**, oder `C:\BoltStation\boltvoice\boltvoice.bat`. Die Seite
  öffnet sich im Browser auf http://127.0.0.1:8076/.

## Ordner

    C:\BoltStation\boltvoice\             die App (venv, boltvoice.bat)
    C:\BoltStation\boltvoice\data\        boltvoice.json, refs\ (deine eigene Stimme), models\, boltvoice.log
    C:\BoltStation\data\dvk\              F1.wav … F8.wav, labels.json      ← BoltStation (DVK)
    C:\BoltStation\data\dvk\letters\      a.wav … z.wav, 0.wav … 9.wav     ← damit buchstabiert Not1MM

Der BoltStation-Ordner wird von selbst gefunden (Ordner `data` neben `boltvoice`). Sonst: `BOLTSTATION_DATA_DIR`
oder `"boltstation_data"` in `boltvoice.json`.

**Ohne BoltStation**, aber mit Not1MM-plus daneben, gehen die Dateien in den Ordner, in dem Not1MM-plus die Aufnahmen
eines Operators sucht: `C:\BoltStation\not1mm-plus\data\<RUFZEICHEN>\` (F1 … F8 und die Buchstaben im selben Ordner).
Trage dafür in BoltVoice das Rufzeichen ein, mit dem du in Not1MM-plus als Operator arbeitest, und starte Not1MM-plus vorher
einmal, damit sein Ordner `data` existiert.

## Benutzung

1. **Laden** (beim ersten Mal: Download).
2. **Stem** (Stimme): eingebaut, oder nimm 10 s auf / wähle eine Datei (5–10 s saubere Sprache, kein Hall).
3. **Macro's** (Makros): Text je F-Taste (`{call}` = dein Rufzeichen, Rufzeichen werden nach NATO buchstabiert),
   **Maak** (erstellen) zum Anhören, **Opslaan in Fn** (in Fn speichern), um es in BoltStation abzulegen. Oder **Alles maken en opslaan** (alles erstellen und speichern).
4. **Letters en cijfers voor Not1MM** (Buchstaben und Ziffern für Not1MM): 36 Dateien auf einmal.

Die WAVs sind mono, 16 Bit, 48 kHz, ohne Stille am Anfang und Ende, normalisiert: gleich wie eine Aufnahme
in BoltStation. Chatterbox setzt ein unhörbares Wasserzeichen (PerTh) in alles, was es erzeugt.
Klone nur deine eigene Stimme, oder eine Stimme, für die du eine Erlaubnis hast.

## Als Server zu Hause (LAN)

Praktisch, wenn der PC mit der NVIDIA-Karte nicht der Shack-PC ist: BoltVoice läuft dort, und du erstellst die
Makros vom Browser aus auf jedem PC im Haus.

- **Windows-Server**: `.\scripts\install.ps1 -ContestOnly -Voice` (oder nur `-Voice`), danach
  `C:\BoltStation\boltvoice\venv\Scripts\python.exe -m boltvoice --set-password` und starten mit
  `boltvoice.bat --lan --no-browser --load`. Windows fragt beim ersten Mal, ob die Firewall Port 8076 öffnen darf.
- **Linux-Server**: `bash contest/boltvoice/server/install-linux.sh` (venv in `~/boltvoice`, systemd-Dienst),
  dann `~/boltvoice/venv/bin/python -m boltvoice --set-password` und `systemctl --user enable --now boltvoice`.
- Im Browser: `http://<Server>:8076/`, mit dem Passwort anmelden (der Benutzername ist egal).
- **Opslaan** (speichern) speichert auf dem Server. Hole alles mit **Zip downloaden** (F1–F8, `labels.json`, `letters\`)
  und entpacke es nach `C:\BoltStation\data\dvk`. BoltStation selbst braucht dafür nichts.
- Ohne Passwort weigert sich BoltVoice, im LAN zu starten. Das Passwort geht ohne https durch dein
  Netzwerk: nicht zum Internet hin öffnen.
- Aufnehmen im Browser geht nur auf dem Server selbst (Browser geben das Mikrofon nur an https oder
  localhost). Nimm deine Stimme auf einem anderen PC z. B. mit Audacity (WAV) auf und wähle die Datei.

## Entwickeln

    cd contest\boltvoice
    pip install numpy pytest && pip install --no-deps -e .
    python -m pytest -q          (kein PyTorch nötig: Schein-Modell)
    python -m boltvoice          (ohne chatterbox-tts: Seite funktioniert, Laden nicht)
