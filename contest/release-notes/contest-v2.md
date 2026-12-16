Not1MM gebruikt nu de spraakbestanden van BoltStation: alle spraak beheer je op één plek.

## Downloaden

| Bestand | Wat |
|---|---|
| `not1mm-26.12.13-boltstation-windows-x64.zip` | Not1MM voor Windows 10/11 x64 |
| `not1mm-26.12.13-boltstation-linux-x64.tar.gz` | Not1MM voor Linux x64 |
| `renfield-26.10.4-boltstation-windows-x64.zip` | Renfield voor Windows 10/11 x64 (ongewijzigd sinds contest-v1) |
| `renfield-26.10.4-boltstation-linux-x64.tar.gz` | Renfield voor Linux x64 (ongewijzigd sinds contest-v1) |

Bijwerken: pak de nieuwe zip uit over de oude; de map `data` blijft staan. Hoort bij BoltStation v0.3.6 (knop "Letters en cijfers maken").

## Nieuw: N4, spraakbestanden uit BoltStation

- `[f1]` … `[f8]` in een spraakmacro van Not1MM speelt je BoltStation-spraakgeheugen F1 … F8 af (`<BoltStation>\data\dvk`).
- Roepnamen en volgnummers spelt Not1MM uit `data\dvk\letters` van BoltStation (`a.wav` … `z.wav`, `0.wav` … `9.wav`). Die maak je in BoltStation: Instellingen → DVK → Tekst → spraak → **Letters en cijfers maken**.
- Heeft BoltStation een bestand niet, dan kijkt Not1MM in zijn eigen map (`data\<roepnaam>\`). Hoofdletters maken niet uit, ook op Linux.
- De BoltStation-map zoekt Not1MM zelf (naast de Not1MM-map, `C:\BoltStation`, of `~/BoltStation` op Linux). Vindt hij hem niet, dan vraagt hij bij het starten één keer om de map. Wijzigen: **File → BoltStation voice folder…**.

Voorbeeld-macro's: CQ = `[f1]`, uitwisseling = `{HISCALL} [f2] {SNT}`.

## Alles in deze builds

- **N1** — alle data in `data\` naast het programma, ook de vensterindeling.
- **N2** — spraakmacro's als TCI-zendaudio (`NOT1MM_TCI_VOICE=0` = toch een geluidskaart).
- **N3** — geen automatische versiecontrole bij het starten.
- **N4** — spraakbestanden uit BoltStation (nieuw).
- **R1** — Renfield: database en exports in `data\`; `renfield --web 0.0.0.0 8000` als webpagina.

## Getest

Automatisch op Windows en Linux: Not1MM start en schrijft alleen in `data\`; het webscherm van Renfield komt op. N4: het zoeken van `[f1]` en de letters is getest met losse bestanden; spraak via TCI tegen een nagebootste radio. Nog niet in de lucht.

## Licentie en bron

Not1MM en Renfield: GNU GPL v3, © Michael Bridak (K6GTE) en bijdragers. Elke zip bevat `BRON.txt`, de patches (`*.diff`) en de licentie. Bouwstappen: map `contest/` en `.github/workflows/contest.yml` in deze repo. Geen officiële releases van Not1MM of Renfield; meld problemen met deze builds bij BoltStation.

Controleer je download met `SHA256SUMS.txt`.
