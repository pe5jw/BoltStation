# engine-patches

**Nederlands** · [English](README.en.md) · [Deutsch](README.de.md)

Kleine wijzigingen op station-engine. Licentie: **GPL-2.0-or-later** (net als de code die ze wijzigen).
Getest tegen de commit in [`../engine.lock`](../engine.lock). Het install-script stopt als een patch niet past.

| Patch | Doel |
|---|---|
| `01-local-origins-only.diff` | Haalt de gehoste web-origins uit de CORS-lijst en staat alleen de lokale Tauri-webview (`http://tauri.localhost`, `tauri://localhost`) en de dev-server toe. Een website in je browser kan dan je radio niet bedienen. |
| `02-probe-endpoint.diff` | `GET /api/radios/probe?ip=…` — unicast discovery voor een HL2 op een ander subnet (VPN/Tailscale, gerouteerd LAN). Ook bij verbinden vraagt de engine de radio dan direct, zodat board, firmware en bezet-status bekend zijn. |
| `03-webroot.diff` | `--webroot <map>` — de engine serveert optioneel de browser-build van BoltStation. Toegangstoken-controle blijft altijd actief. |
| `04-af-gain-range.diff` | AF-volume tot +50 dB i.p.v. +20 dB (geen limiter: hoog volume kan vervormen; de RX-leveler is de veilige weg). |
| `05-egress-guard.diff` | Blokkeert al het verkeer naar internet. Alleen lokale bestemmingen (loopback, LAN, link-local, Tailscale 100.64.0.0/10 en `*.ts.net`, `.local`/`.lan`) zijn bereikbaar. Extra hosts alleen via `BOLTSTATION_EGRESS_ALLOW` (standaard leeg). Geblokkeerde pogingen staan als `boltstation.egress blocked host=…` in de engine-console. |
| `06-own-data-folders.diff` | Alle engine-data (instellingen, logboek, logs, WDSP-wisdom, certificaten, plugins) in `<installatiemap>/data` in plaats van `%LOCALAPPDATA%\Zeus`, `%APPDATA%\Zeus` of `%PROGRAMDATA%\ZeusSDR` (Linux: `~/.local/share`). Submappen `local`, `roaming`, `common`. Te overschrijven met `BOLTSTATION_DATA_DIR`. Zo kan er nooit een mix ontstaan met een Zeus-installatie. |
| `08-web-access.diff` | Webtoegang: optionele toegangscode (`BOLTSTATION_WEB_CODE`) voor verzoeken op de HTTPS-poort (`--lan-https-port`); cookie na een goede code, max. 5 pogingen per 30 s. De desktop-app (loopback-HTTP) merkt er niets van. Tailscale-adressen (100.64.0.0/10, `*.ts.net`) tellen als LAN voor de browser-origin. |
| `09-opus-audio.diff` | Opus voor de webtoegang: client vraagt met `0xB0` RX-audio als Opus (bitrate, frames van 2,5/5/10/20 ms; korter dan 20 ms = alleen CELT, lage vertraging) en krijgt `0xB1`-pakketten; microfoon als Opus via `0xB2` wordt omgezet naar gewone `0x20`-frames. Eén encoder per instelling, gedeeld door alle clients. Opus via [Concentus](https://github.com/lostromb/concentus) (BSD). |
| `10-dvk-http.diff` | Spraakgeheugens (DVK) ook via HTTP voor de webtoegang: `GET/PUT/DELETE /api/boltstation/dvk/{1…8}` en `/api/boltstation/dvk-labels`, op dezelfde bestanden als de desktop-app (`<data>/dvk`). Valt onder de toegangscode van patch 08. |
| `11-host-audio-mute.diff` | Alleen de geluidskaart van de host dempen (`GET/POST /api/boltstation/host-audio`), voor de tray-stand: de audio naar de browser loopt door. De gewone RX-mute van de engine zou die ook stilzetten. |
| `12-boltstation-ca.diff` | Certificaat voor de webtoegang: eigen `web.pfx` of `web.crt`+`web.key` in `<data>/certs` heeft voorrang (bv. `tailscale cert`); anders een BoltStation-CA (10 jaar, eenmalig) die het webcertificaat ondertekent (max. 800 dagen, vernieuwt vanzelf bij nieuwe IP-adressen). Ook Tailscale-adressen en extra namen (`BOLTSTATION_CERT_NAMES`) in het certificaat. `GET /boltstation-ca.crt` (openbaar) en `GET /api/boltstation/cert` (status). |
| `13-cat-macros.diff` | Macro's starten vanuit externe software. CAT-server: `PB1;`…`PB8;` spraakgeheugen (`PB0;` stop), `KY tekst;` CW, en `BSDVn;` / `BSCMn;` (CW-macro) / `BSCWtekst;` / `BSRMn;` (RTTY-macro) / `BSRTtekst;` / `BSST;` (alles stoppen). Ook `POST /api/boltstation/macros {kind, arg}`. De engine zet ze in een wachtrij (`GET /api/boltstation/macros?after=n`); BoltStation voert ze uit. |
| `14-tci-cw-text.diff` | CW-tekst via TCI zoals ExpertSDR3, Not1MM en andere TCI-loggers: `cw_macros:rx,tekst;` zendt de tekst (komma's in de tekst blijven behouden); `cw_macros:n;` blijft het macro-slot. `cw_terminate;` en `cw_macros_stop;` stoppen het zenden en legen de wachtrij. |
| `15-tci-rtty-cw.diff` | RTTY uit de engine: ITA2/Baudot met exacte bit-timing (fasecontinu, 5 ms overgang), via de WAV-ingang in de TX-keten (microfoon stil, audiopakket overgeslagen). TCI met de commando's van deskHPSDR (`rtty_enable`, `rtty_text:[…]` mag `;` `,` `:` bevatten, `rtty_start/stop/drain`, `rtty_baud/shift/reverse/stop_bits/uos/fill/start_crlf/idle_timeout/line_length`, melding `rtty_buffer_empty`), per verbinding uit tot `rtty_enable:1`; één eigenaar, hard naar RX bij verbinding weg, modewissel of MOX van buitenaf. HTTP `GET /api/boltstation/rtty`, `POST …/rtty/send`, `…/rtty/stop`, `…/rtty/settings` voor de app. Nieuwe MOX-bron `Rtty`. CW: zender blijft aan tussen opeenvolgende berichten (`BOLTSTATION_CW_HOLD=0` zet dat uit), `cw_terminal`, `cw_macros_delay`, `cw_macros_speed_up/down`, `[+` `[-` `]` in de tekst, `cw_msg:rx,prefix,call,suffix` met callcorrectie (`cw_msg:CALL`) en `callsign_send`. |
| `16-spots-to-app.diff` | DX-spots die TCI-programma's met `spot:` sturen (de engine bewaarde ze al) ook voor de app: `GET /api/boltstation/spots?since=n` (call, mode, frequentie, kleur als `#rrggbb`, commentaar, leeftijd; alleen de lijst als er iets veranderd is), oude spots vallen weg na `BOLTSTATION_SPOT_MAX_AGE_MIN` minuten (standaard 60). `POST /api/boltstation/spots/click` meldt een klik aan alle TCI-programma's (`clicked_on_spot:CALL,FREQ;` en `rx_clicked_on_spot:0,0,CALL,FREQ;`). |
| `17-connect-waits-for-dsp.diff` | `POST /api/connect` wacht (hooguit 60 s) tot de DSP klaar is om een radio te ontvangen. De HTTP-poort antwoordt al een paar seconden eerder; wie dan verbond, kreeg een verbonden radio zonder ontvangst. |
| `07-rx-eq.diff` | RX-equalizer (preamp, laag, midden, hoog; −12…+12 dB) op de hoofdontvanger via `GET/POST /api/rx/eq`. De DSP had dit al, maar alleen voor luister-ontvangers. Wordt opnieuw toegepast als er een nieuw ontvangstkanaal opent; de app bewaart de waarden en zet ze terug na een herstart van de engine. |

`--bind loopback|lan` zit sinds v2 standaard in de engine en heeft geen patch meer nodig.

## Nieuwe engine-versie

```bash
git clone https://github.com/pe5jw/station-engine /tmp/se && cd /tmp/se
git checkout <nieuwe-commit>
for p in <pad>/engine-patches/0*.diff; do git apply --check "$p" && echo "OK $p" || echo "CONFLICT $p"; done
```

Alles OK → commit-hash in `engine.lock` zetten, bouwen, testen, committen.
Conflict → patch opnieuw maken met `git apply --3way`, oplossen, `git diff > engine-patches/0x-….diff`.
