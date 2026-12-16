Eerste losse builds van **Not1MM** (contest-logger) en **Renfield** (multi-op-server), om samen met BoltStation te gebruiken. Uitpakken en starten: geen Python nodig, alles in een `data`-map naast het programma.

## Downloaden

| Bestand | Wat |
|---|---|
| `not1mm-26.12.13-boltstation-windows-x64.zip` | Not1MM voor Windows 10/11 x64 |
| `not1mm-26.12.13-boltstation-linux-x64.tar.gz` | Not1MM voor Linux x64 |
| `renfield-26.10.4-boltstation-windows-x64.zip` | Renfield voor Windows 10/11 x64 |
| `renfield-26.10.4-boltstation-linux-x64.tar.gz` | Renfield voor Linux x64 |

Gebouwd uit Not1MM 26.12.13 (commit `adfc34b`) en Renfield 26.10.4 (commit `102f9b4`) van K6GTE, met de patches hieronder. Werkt het best met BoltStation v0.3.5 of nieuwer (CW-tekst via TCI).

## Not1MM met BoltStation

1. BoltStation: Instellingen → Koppelingen → **TCI aan** (poort 40001).
2. Not1MM: Settings → Radio: **TCI**, `127.0.0.1`, poort `40001`.
3. Not1MM: Settings → CW: CW-type **CAT**.
4. Spraak: zet je WAV-bestanden in `data\<roepnaam>\` (`cq.wav`, `a.wav` … `z.wav`, `0.wav` … `9.wav`). Not1MM stuurt ze als TCI-zendaudio naar BoltStation; geen virtuele kabel nodig.

## Aanpassingen

- **N1** — alle data in `data\` naast het programma, ook de vensterindeling (niet meer in AppData of het register).
- **N2** — spraakmacro's als TCI-zendaudio zodra de radio via TCI verbonden is (`NOT1MM_TCI_VOICE=0` = toch een geluidskaart).
- **N3** — geen automatische versiecontrole bij het starten; op Linux geen menu-item of iconen in je profiel.
- **R1** — Renfield: database en exports in `data\` naast het programma.
- Renfield als webpagina: `renfield --web 0.0.0.0 8000` (ook via je tailnet). De Not1MM-stations en Renfield moeten op hetzelfde LAN zitten (multicast).

## Getest

Automatisch op Windows en Linux: Not1MM start en schrijft alleen in `data\`; het webscherm van Renfield komt op. Spraak via TCI is getest tegen een nagebootste TCI-radio die werkt zoals de engine van BoltStation; nog niet met een echte radio.

## Licentie en bron

Not1MM en Renfield: GNU GPL v3, © Michael Bridak (K6GTE) en bijdragers. Elke zip bevat `BRON.txt`, de patches (`*.diff`) en de licentie. Bouwstappen: map `contest/` en `.github/workflows/contest.yml` in deze repo. Dit zijn geen officiële releases van Not1MM of Renfield; meld problemen met deze builds bij BoltStation.

Controleer je download met `SHA256SUMS.txt`.
