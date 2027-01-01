# engine-patches

[Nederlands](README.md) · **English** · [Deutsch](README.de.md)

Small changes to station-engine. Licence: **GPL-2.0-or-later** (like the code they change).
Tested against the commit in [`../engine.lock`](../engine.lock). The install script stops if a patch does not fit.

| Patch | Purpose |
|---|---|
| `01-local-origins-only.diff` | Removes the hosted web origins from the CORS list and only allows the local Tauri webview (`http://tauri.localhost`, `tauri://localhost`) and the dev server. A website in your browser can then not control your radio. |
| `02-probe-endpoint.diff` | `GET /api/radios/probe?ip=…` — unicast discovery for an HL2 on another subnet (VPN/Tailscale, routed LAN). When connecting, the engine then also asks the radio directly, so board, firmware and busy state are known. |
| `03-webroot.diff` | `--webroot <folder>` — the engine optionally serves the browser build of BoltStation. The access token check always stays active. |
| `04-af-gain-range.diff` | AF volume up to +50 dB instead of +20 dB (no limiter: high volume can distort; the RX leveler is the safe way). |
| `05-egress-guard.diff` | Blocks all traffic to the internet. Only local destinations (loopback, LAN, link-local, Tailscale 100.64.0.0/10 and `*.ts.net`, `.local`/`.lan`) are reachable. Extra hosts only via `BOLTSTATION_EGRESS_ALLOW` (empty by default). Blocked attempts appear as `boltstation.egress blocked host=…` in the engine console. |
| `06-own-data-folders.diff` | All engine data (settings, logbook, logs, WDSP wisdom, certificates, plugins) in `<installation folder>/data` instead of `%LOCALAPPDATA%\Zeus`, `%APPDATA%\Zeus` or `%PROGRAMDATA%\ZeusSDR` (Linux: `~/.local/share`). Subfolders `local`, `roaming`, `common`. Can be overridden with `BOLTSTATION_DATA_DIR`. That way it can never get mixed up with a Zeus installation. |
| `08-web-access.diff` | Web access: optional access code (`BOLTSTATION_WEB_CODE`) for requests on the HTTPS port (`--lan-https-port`); cookie after a correct code, at most 5 attempts per 30 s. The desktop app (loopback HTTP) notices nothing of it. Tailscale addresses (100.64.0.0/10, `*.ts.net`) count as LAN for the browser origin. |
| `09-opus-audio.diff` | Opus for web access: the client asks with `0xB0` for RX audio as Opus (bitrate, frames of 2.5/5/10/20 ms; shorter than 20 ms = CELT only, low delay) and gets `0xB1` packets; microphone as Opus via `0xB2` is converted to ordinary `0x20` frames. One encoder per setting, shared by all clients. Opus via [Concentus](https://github.com/lostromb/concentus) (BSD). |
| `10-dvk-http.diff` | Voice memories (DVK) also over HTTP for web access: `GET/PUT/DELETE /api/boltstation/dvk/{1…8}` and `/api/boltstation/dvk-labels`, on the same files as the desktop app (`<data>/dvk`). Falls under the access code of patch 08. |
| `11-host-audio-mute.diff` | Mute only the sound card of the host (`GET/POST /api/boltstation/host-audio`), for the tray state: the audio to the browser continues. The ordinary RX mute of the engine would silence that too. |
| `12-boltstation-ca.diff` | Certificate for web access: your own `web.pfx` or `web.crt`+`web.key` in `<data>/certs` takes precedence (e.g. `tailscale cert`); otherwise a BoltStation CA (10 years, once) that signs the web certificate (at most 800 days, renews itself with new IP addresses). Also Tailscale addresses and extra names (`BOLTSTATION_CERT_NAMES`) in the certificate. `GET /boltstation-ca.crt` (public) and `GET /api/boltstation/cert` (status). |
| `13-cat-macros.diff` | Starting macros from external software. CAT server: `PB1;`…`PB8;` voice memory (`PB0;` stop), `KY text;` CW, and `BSDVn;` / `BSCMn;` (CW macro) / `BSCWtext;` / `BSRMn;` (RTTY macro) / `BSRTtext;` / `BSST;` (stop everything). Also `POST /api/boltstation/macros {kind, arg}`. The engine puts them in a queue (`GET /api/boltstation/macros?after=n`); BoltStation carries them out. |
| `14-tci-cw-text.diff` | CW text via TCI like ExpertSDR3, Not1MM and other TCI loggers: `cw_macros:rx,text;` transmits the text (commas in the text are kept); `cw_macros:n;` is still the macro slot. `cw_terminate;` and `cw_macros_stop;` stop transmitting and empty the queue. |
| `15-tci-rtty-cw.diff` | RTTY from the engine: ITA2/Baudot with exact bit timing (phase continuous, 5 ms transition), via the WAV input in the TX chain (microphone silent, audio packet skipped). TCI with the commands of deskHPSDR (`rtty_enable`, `rtty_text:[…]` may contain `;` `,` `:`, `rtty_start/stop/drain`, `rtty_baud/shift/reverse/stop_bits/uos/fill/start_crlf/idle_timeout/line_length`, message `rtty_buffer_empty`), off per connection until `rtty_enable:1`; one owner, hard back to RX when the connection drops, on a mode change or on external MOX. HTTP `GET /api/boltstation/rtty`, `POST …/rtty/send`, `…/rtty/stop`, `…/rtty/settings` for the app. New MOX source `Rtty`. CW: the transmitter stays on between consecutive messages (`BOLTSTATION_CW_HOLD=0` switches that off), `cw_terminal`, `cw_macros_delay`, `cw_macros_speed_up/down`, `[+` `[-` `]` in the text, `cw_msg:rx,prefix,call,suffix` with callsign correction (`cw_msg:CALL`) and `callsign_send`. |
| `16-spots-to-app.diff` | DX spots that TCI programs send with `spot:` (the engine already kept them) also for the app: `GET /api/boltstation/spots?since=n` (call, mode, frequency, colour as `#rrggbb`, comment, age; the list only if something changed), old spots disappear after `BOLTSTATION_SPOT_MAX_AGE_MIN` minutes (default 60). `POST /api/boltstation/spots/click` reports a click to all TCI programs (`clicked_on_spot:CALL,FREQ;` and `rx_clicked_on_spot:0,0,CALL,FREQ;`). |
| `17-connect-waits-for-dsp.diff` | `POST /api/connect` waits (at most 60 s) until the DSP is ready for a radio. The HTTP port already answers a few seconds earlier; connecting then gave a connected radio without reception. |
| `07-rx-eq.diff` | RX equaliser (preamp, low, mid, high; −12…+12 dB) on the main receiver via `GET/POST /api/rx/eq`. The DSP already had this, but only for listening receivers. Is applied again when a new receive channel opens; the app stores the values and restores them after a restart of the engine. |

`--bind loopback|lan` has been part of the engine since v2 and no longer needs a patch.

## New engine version

```bash
git clone https://github.com/pe5jw/station-engine /tmp/se && cd /tmp/se
git checkout <new-commit>
for p in <path>/engine-patches/0*.diff; do git apply --check "$p" && echo "OK $p" || echo "CONFLICT $p"; done
```

Everything OK → put the commit hash in `engine.lock`, build, test, commit.
Conflict → make the patch again with `git apply --3way`, resolve, `git diff > engine-patches/0x-….diff`.
