# engine-patches

[Nederlands](README.md) · [English](README.en.md) · **Deutsch**

Kleine Änderungen an station-engine. Lizenz: **GPL-2.0-or-later** (wie der Code, den sie ändern).
Getestet gegen den Commit in [`../engine.lock`](../engine.lock). Das Installationsskript stoppt, wenn ein Patch nicht passt.

| Patch | Zweck |
|---|---|
| `01-local-origins-only.diff` | Entfernt die gehosteten Web-Origins aus der CORS-Liste und erlaubt nur die lokale Tauri-Webview (`http://tauri.localhost`, `tauri://localhost`) und den Dev-Server. Eine Website in deinem Browser kann dein Funkgerät dann nicht bedienen. |
| `02-probe-endpoint.diff` | `GET /api/radios/probe?ip=…` — Unicast-Discovery für einen HL2 in einem anderen Subnetz (VPN/Tailscale, geroutetes LAN). Auch beim Verbinden fragt die Engine das Funkgerät dann direkt, sodass Board, Firmware und Belegt-Status bekannt sind. |
| `03-webroot.diff` | `--webroot <Ordner>` — die Engine liefert optional den Browser-Build von BoltStation aus. Die Prüfung des Zugangstokens bleibt immer aktiv. |
| `04-af-gain-range.diff` | AF-Lautstärke bis +50 dB statt +20 dB (kein Limiter: hohe Lautstärke kann verzerren; der RX-Leveler ist der sichere Weg). |
| `05-egress-guard.diff` | Blockiert allen Verkehr ins Internet. Nur lokale Ziele (Loopback, LAN, Link-Local, Tailscale 100.64.0.0/10 und `*.ts.net`, `.local`/`.lan`) sind erreichbar. Zusätzliche Hosts nur über `BOLTSTATION_EGRESS_ALLOW` (standardmäßig leer). Blockierte Versuche stehen als `boltstation.egress blocked host=…` in der Engine-Konsole. |
| `06-own-data-folders.diff` | Alle Engine-Daten (Einstellungen, Logbuch, Logs, WDSP-Wisdom, Zertifikate, Plugins) in `<Installationsordner>/data` statt in `%LOCALAPPDATA%\Zeus`, `%APPDATA%\Zeus` oder `%PROGRAMDATA%\ZeusSDR` (Linux: `~/.local/share`). Unterordner `local`, `roaming`, `common`. Überschreibbar mit `BOLTSTATION_DATA_DIR`. So kann es nie eine Vermischung mit einer Zeus-Installation geben. |
| `08-web-access.diff` | Webzugang: optionaler Zugangscode (`BOLTSTATION_WEB_CODE`) für Anfragen am HTTPS-Port (`--lan-https-port`); Cookie nach richtigem Code, max. 5 Versuche je 30 s. Die Desktop-App (Loopback-HTTP) merkt davon nichts. Tailscale-Adressen (100.64.0.0/10, `*.ts.net`) zählen für die Browser-Origin als LAN. |
| `09-opus-audio.diff` | Opus für den Webzugang: Der Client fordert mit `0xB0` RX-Audio als Opus an (Bitrate, Frames von 2,5/5/10/20 ms; kürzer als 20 ms = nur CELT, geringe Verzögerung) und bekommt `0xB1`-Pakete; Mikrofon als Opus über `0xB2` wird in gewöhnliche `0x20`-Frames umgewandelt. Ein Encoder je Einstellung, von allen Clients geteilt. Opus über [Concentus](https://github.com/lostromb/concentus) (BSD). |
| `10-dvk-http.diff` | Sprachspeicher (DVK) auch über HTTP für den Webzugang: `GET/PUT/DELETE /api/boltstation/dvk/{1…8}` und `/api/boltstation/dvk-labels`, auf denselben Dateien wie die Desktop-App (`<data>/dvk`). Fällt unter den Zugangscode von Patch 08. |
| `11-host-audio-mute.diff` | Nur die Soundkarte des Hosts stummschalten (`GET/POST /api/boltstation/host-audio`), für den Betrieb im Infobereich: Der Ton zum Browser läuft weiter. Die normale RX-Stummschaltung der Engine würde auch ihn abschalten. |
| `12-boltstation-ca.diff` | Zertifikat für den Webzugang: Ein eigenes `web.pfx` oder `web.crt`+`web.key` in `<data>/certs` hat Vorrang (z. B. `tailscale cert`); sonst eine BoltStation-CA (10 Jahre, einmalig), die das Webzertifikat unterschreibt (max. 800 Tage, erneuert sich bei neuen IP-Adressen von selbst). Auch Tailscale-Adressen und zusätzliche Namen (`BOLTSTATION_CERT_NAMES`) im Zertifikat. `GET /boltstation-ca.crt` (öffentlich) und `GET /api/boltstation/cert` (Status). |
| `13-cat-macros.diff` | Makros aus externer Software starten. CAT-Server: `PB1;`…`PB8;` Sprachspeicher (`PB0;` Stopp), `KY Text;` CW, und `BSDVn;` / `BSCMn;` (CW-Makro) / `BSCWText;` / `BSRMn;` (RTTY-Makro) / `BSRTText;` / `BSST;` (alles stoppen). Auch `POST /api/boltstation/macros {kind, arg}`. Die Engine stellt sie in eine Warteschlange (`GET /api/boltstation/macros?after=n`); BoltStation führt sie aus. |
| `14-tci-cw-text.diff` | CW-Text über TCI wie ExpertSDR3, Not1MM und andere TCI-Logger: `cw_macros:rx,Text;` sendet den Text (Kommas im Text bleiben erhalten); `cw_macros:n;` bleibt der Makroplatz. `cw_terminate;` und `cw_macros_stop;` stoppen das Senden und leeren die Warteschlange. |
| `15-tci-rtty-cw.diff` | RTTY aus der Engine: ITA2/Baudot mit exaktem Bit-Timing (phasenkontinuierlich, 5 ms Übergang), über den WAV-Eingang in der TX-Kette (Mikrofon stumm, Audiopaket übersprungen). TCI mit den Befehlen von deskHPSDR (`rtty_enable`, `rtty_text:[…]` darf `;` `,` `:` enthalten, `rtty_start/stop/drain`, `rtty_baud/shift/reverse/stop_bits/uos/fill/start_crlf/idle_timeout/line_length`, Meldung `rtty_buffer_empty`), je Verbindung aus bis `rtty_enable:1`; ein Eigentümer, hart zurück auf RX bei Verbindungsabbruch, Betriebsartwechsel oder MOX von außen. HTTP `GET /api/boltstation/rtty`, `POST …/rtty/send`, `…/rtty/stop`, `…/rtty/settings` für die App. Neue MOX-Quelle `Rtty`. CW: Der Sender bleibt zwischen aufeinanderfolgenden Nachrichten an (`BOLTSTATION_CW_HOLD=0` schaltet das ab), `cw_terminal`, `cw_macros_delay`, `cw_macros_speed_up/down`, `[+` `[-` `]` im Text, `cw_msg:rx,prefix,call,suffix` mit Rufzeichenkorrektur (`cw_msg:CALL`) und `callsign_send`. |
| `16-spots-to-app.diff` | DX-Spots, die TCI-Programme mit `spot:` schicken (die Engine bewahrte sie schon auf), auch für die App: `GET /api/boltstation/spots?since=n` (Rufzeichen, Betriebsart, Frequenz, Farbe als `#rrggbb`, Kommentar, Alter; die Liste nur, wenn sich etwas geändert hat), alte Spots verschwinden nach `BOLTSTATION_SPOT_MAX_AGE_MIN` Minuten (Standard 60). `POST /api/boltstation/spots/click` meldet einen Klick an alle TCI-Programme (`clicked_on_spot:CALL,FREQ;` und `rx_clicked_on_spot:0,0,CALL,FREQ;`). |
| `17-connect-waits-for-dsp.diff` | `POST /api/connect` wartet (höchstens 60 s), bis die DSP für ein Funkgerät bereit ist. Der HTTP-Port antwortet schon einige Sekunden früher; wer dann verband, bekam ein verbundenes Funkgerät ohne Empfang. |
| `07-rx-eq.diff` | RX-Equalizer (Vorverstärkung, tief, mittel, hoch; −12…+12 dB) am Hauptempfänger über `GET/POST /api/rx/eq`. Die DSP hatte das schon, aber nur für Mithörempfänger. Wird erneut angewendet, wenn ein neuer Empfangskanal öffnet; die App speichert die Werte und stellt sie nach einem Neustart der Engine wieder her. |

`--bind loopback|lan` ist seit v2 fest in der Engine und braucht keinen Patch mehr.

## Neue Engine-Version

```bash
git clone https://github.com/pe5jw/station-engine /tmp/se && cd /tmp/se
git checkout <neuer-Commit>
for p in <Pfad>/engine-patches/0*.diff; do git apply --check "$p" && echo "OK $p" || echo "CONFLICT $p"; done
```

Alles OK → Commit-Hash in `engine.lock` eintragen, bauen, testen, committen.
Konflikt → Patch mit `git apply --3way` neu erstellen, lösen, `git diff > engine-patches/0x-….diff`.
