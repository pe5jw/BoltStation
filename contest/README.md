# contest/ — BoltContestSuite: Not1MM, Renfield en BoltCluster voor BoltStation

Los van de BoltStation-app: eigen patches, eigen build (`.github/workflows/contest.yml`) en eigen
releases (tags `contest-v…`, niet als "latest"). Elke BoltStation-release bouwt de contest-suite
ook en zet de zips erbij (`release.yml` → job `contest`). Voor gebruikers: zie [LEES-MIJ.md](LEES-MIJ.md).

| Map | Inhoud |
|---|---|
| `not1mm/lock` | upstream-commit van mbridak/not1mm (ook in de fork pe5jw/not1mm) |
| `not1mm/patches/` | N1 data-map, N2 spraak via TCI-audio, N3 geen automatisch internet, N4 spraakbestanden uit BoltStation, N5 menu Setup BoltStation (local), N6 RTTY via TCI (`rtty_text`) |
| `renfield/lock` | upstream-commit van mbridak/renfield |
| `renfield/patches/` | R1 data-map |
| `*/launcher.py` | startpunt voor PyInstaller (Renfield: ook `--web`) |
| `boltcluster/` | BoltCluster: eigen code (geen upstream), build `.github/workflows/cluster.yml`, uitleg [boltcluster/LEES-MIJ.md](boltcluster/LEES-MIJ.md) |
| `fetch.sh` | `bash contest/fetch.sh not1mm|renfield <map>`: ophalen + patchen |

Bijwerken naar een nieuwe upstream-versie: commit in `lock` aanpassen, `fetch.sh` draaien; als een
patch niet meer past, opnieuw maken in de fork en de `.diff` vervangen.

BoltStation zelf heeft hiervoor engine-patch 14 (CW-tekst en stoppen via TCI) en 15 (RTTY uit de engine
met de `rtty_*`-commando's van deskHPSDR, en de CW-uitbreidingen); TCI-zendaudio zat al in de engine.
