Not1MM instellen voor BoltStation met één klik: File → Setup BoltStation (local).

## Downloaden

| Bestand | Wat |
|---|---|
| `not1mm-26.12.13-boltstation-windows-x64.zip` | Not1MM voor Windows 10/11 x64 |
| `not1mm-26.12.13-boltstation-linux-x64.tar.gz` | Not1MM voor Linux x64 |
| `renfield-26.10.4-boltstation-windows-x64.zip` | Renfield voor Windows 10/11 x64 (ongewijzigd) |
| `renfield-26.10.4-boltstation-linux-x64.tar.gz` | Renfield voor Linux x64 (ongewijzigd) |

Bijwerken: pak de nieuwe zip uit over de oude; de map `data` blijft staan. Hoort bij BoltStation v0.3.6 of nieuwer.

## Nieuw: N5, Setup BoltStation (local)

Start BoltStation, dan in Not1MM **File → Setup BoltStation (local)**. Not1MM zoekt de BoltStation-engine op deze pc (`127.0.0.1`, ook als die op een andere poort draait), vraagt de TCI-poort op en zet alles goed:

- Radio: TCI `127.0.0.1:<poort>`
- CW: via CAT (TCI)
- Spraak: via TCI-audio, met de spraakbestanden uit `data\dvk` van BoltStation (`[f1]` … `[f8]` en de letters en cijfers)

Staat TCI in BoltStation uit, dan vraagt Not1MM of hij het aan moet zetten; daarna één keer de engine herstarten (BoltStation-tray → Engine herstarten). Draait BoltStation niet, dan krijg je een melding en verandert er niets.

## Alles in deze builds

- **N1** — alle data in `data\` naast het programma, ook de vensterindeling.
- **N2** — spraakmacro's als TCI-zendaudio (`NOT1MM_TCI_VOICE=0` = toch een geluidskaart).
- **N3** — geen automatische versiecontrole bij het starten.
- **N4** — spraakbestanden uit BoltStation.
- **N5** — menu File → Setup BoltStation (local) (nieuw).
- **R1** — Renfield: database en exports in `data\`; `renfield --web 0.0.0.0 8000` als webpagina.

## Getest

Automatisch op Windows en Linux: Not1MM start en schrijft alleen in `data\`; het webscherm van Renfield komt op. N5 is getest tegen een nagebootste BoltStation-engine (TCI uit → aangezet, instellingen overgenomen); N4 met losse bestanden; spraak via TCI tegen een nagebootste radio. Nog niet in de lucht.

## Licentie en bron

Not1MM en Renfield: GNU GPL v3, © Michael Bridak (K6GTE) en bijdragers. Elke zip bevat `BRON.txt`, de patches (`*.diff`) en de licentie. Bouwstappen: map `contest/` en `.github/workflows/contest.yml` in deze repo. Geen officiële releases van Not1MM of Renfield; meld problemen met deze builds bij BoltStation.

Controleer je download met `SHA256SUMS.txt`.
