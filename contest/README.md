# contest/ — BoltContestSuite: Not1MM-plus, Renfield-plus, BoltCluster en BoltVoice voor BoltStation

Not1MM-plus en Renfield-plus zijn versies van Not1MM en Renfield (K6GTE), aangepast voor gebruik met
BoltStation: de originele code uit de forks, met de patches hieronder (en voor Renfield de laag `plus/`).

Los van de BoltStation-app: eigen patches, eigen build (`.github/workflows/contest.yml`) en eigen
releases (tags `contest-v…`, niet als "latest"). Elke BoltStation-release bouwt de contest-suite
ook en zet de zips erbij (`release.yml` → job `contest`). Voor gebruikers: zie [LEES-MIJ.md](LEES-MIJ.md).

| Map | Inhoud |
|---|---|
| `not1mm/lock` | commit van Not1MM; opgehaald uit de fork pe5jw/not1mm, met mbridak/not1mm als terugval |
| `not1mm/patches/` | N1 data-map, N2 spraak via TCI-audio, N3 geen automatisch internet, N4 spraakbestanden uit BoltStation, N5 menu Setup BoltStation (local), N6 RTTY via TCI (`rtty_text`), N7 BoltStation-engine vinden, N8 PACC-multipliers (NL: land/call-area per band en mode), N9 Nederlandse vertaling, N10 BoltCluster automatisch als DX-cluster, N11 ARRL Field Day: punten × vermogensvermenigvuldiger, N12 PACC: VO/VY apart, alleen DXCC-landen, N13 telling volgens de reglementen (WAG, JIDX, EUHFC, SAC, REF, ARI, HA-DX, LZ DX, Stew Perry; landenlijst per contest), N14 spraak per operator (OPON) + OPERATOR in ADIF, N15 CW-mode via TCI (CWU/CWL van BoltStation), N16 volgnummer van Renfield in het log, N17 venster wacht niet meer op rotor, opzoekdienst of cluster, N18 telling volgens de reglementen, deel 2 (CQWS, Schwaben, ES Field Day, ES Manual Key, John Moyle, NAC, RSGB Commonwealth, TA VHF UHF, Trans Tasman, WIA Remembrance), N19 volgnummer van Renfield zonder vertraging, herhaald als het verloren gaat |
| `renfield/lock` | commit van Renfield; opgehaald uit de fork pe5jw/renfield, met mbridak/renfield als terugval |
| `renfield/patches/` | R1 data-map, R2 PACC-multipliers (zelfde regels als N8; score punten × mults), R3 ES Open, EU DX, Helvetia en Weekly RTTY laden weer, R4 ARRL Field Day: punten × vermenigvuldiger voor zendvermogen, R5 PACC: VO/VY apart, alleen DXCC-landen (zelfde als N12) |
| `renfield/plus/` | renfield-plus: laag bovenop Renfield (veilige database, ACK pas na opslaan, scoretelling volgens de reglementen over alle werkplekken, tests met upstream-vingerafdruk); zit in de build |
| `migrate_data.py` | neemt bij de eerste start de `data`-map over uit een oude `not1mm`/`renfield`-map ernaast (de builds heten sinds 21 dec 2026 `not1mm-plus`/`renfield-plus`) |
| `*/launcher.py` | startpunt voor PyInstaller (Renfield: start renfield-plus; ook `--web`, `--monitor` en `--origineel`) |
| `boltcluster/` | BoltCluster: eigen code (geen upstream), build `.github/workflows/cluster.yml`, uitleg [boltcluster/LEES-MIJ.md](boltcluster/LEES-MIJ.md) |
| `simulator/` | contestsimulator: speelt een contest met meerdere werkplekken na en controleert de scores van beide apps tegen het reglement; Actions → contestsimulator, uitleg [simulator/README.md](simulator/README.md) |
| `suitetest/` | test van de hele suite: start alle apps echt en speelt een PACC multi-multi na met zes werkplekken en wisselende operators; Actions → suitetest, uitleg [suitetest/README.md](suitetest/README.md) |
| `boltvoice/` | BoltVoice: Chatterbox-spraak (Engels, eigen stem) voor de DVK van BoltStation en de letters van Not1MM. Eigen code, geen PyInstaller (PyTorch is te groot): `install.ps1 -Voice` zet een venv in `<Dir>\boltvoice`. Tests: `.github/workflows/boltvoice.yml`. Uitleg [boltvoice/LEES-MIJ.md](boltvoice/LEES-MIJ.md) |
| `fetch.sh` | `bash contest/fetch.sh not1mm|renfield <map> [--no-patches]`: ophalen (uit de fork) + patchen |

Na de maandagcontrole zet `.github/workflows/upstream-status.yml` een rode melding met de status per upstream in
het issue met label `upstream-check`. Past alles, dan staat er ook een testversie (`test-not1mm-<versie>` of
`test-renfield-<versie>`, pre-release) op de releases-pagina. Eerst die proberen en samenvoegen, dan pas verder ontwikkelen.

Bijwerken naar een nieuwe upstream-versie gaat voor Not1MM automatisch, net als bij de engine:
`.github/workflows/not1mm-update.yml` kijkt elke maandag of mbridak/not1mm een nieuwere tag heeft.
Passen alle patches, dan komt er een branch `not1mm/<versie>` met een pull request (rapport:
patches, veranderde bestanden die wij patchen, nieuwe netwerkcode, afhankelijkheden) en draait de
contest-build erop. Passen ze niet, dan een issue met het rapport. Daarna de fork `pe5jw/not1mm`
op GitHub syncen (*Sync fork*); tot die tijd halen de builds de commit bij upstream, met een waarschuwing.
Met de hand: Actions → not1mm-update → Run workflow (met een tag), of commit in `lock` aanpassen en
`fetch.sh` draaien.

Renfield gaat op dezelfde manier met `.github/workflows/renfield-update.yml` (maandag). Renfield heeft
geen git-tags: de check kijkt naar de versie in `pyproject.toml` op main van mbridak/renfield en stelt
alleen iets voor als die hoger is dan in `renfield/lock` (branch `renfield/<versie>`). Daarna de fork
`pe5jw/renfield` syncen. Met de hand: Actions → renfield-update → Run workflow (met een commit of branch). Past een patch niet meer, opnieuw maken en de `.diff` vervangen.

BoltStation zelf heeft hiervoor engine-patch 14 (CW-tekst en stoppen via TCI) en 15 (RTTY uit de engine
met de `rtty_*`-commando's van deskHPSDR, en de CW-uitbreidingen); TCI-zendaudio zat al in de engine.
