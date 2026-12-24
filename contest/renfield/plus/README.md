# renfield-plus

Een veiligere en snellere variant van [renfield](https://github.com/mbridak/renfield), de contest-aggregatieserver voor Not1MM, met (binnenkort) een live monitoringpagina.

renfield-plus is **een laag bovenop het originele renfield**, geen kopie van de broncode. Het pakket heeft `renfield` als dependency, erft alles daarvan (scherm, plug-ins, Cabrillo) en vervangt alleen wat nodig is. Zo kun je mee blijven gaan met updates van het origineel.

## In BoltStation

Dit is de Renfield van de BoltContestSuite. De contest-build haalt Renfield uit de fork
`pe5jw/renfield`, zet de patches uit `contest/renfield/patches/` erop (R1: data-map) en installeert
daar renfield-plus bovenop. `renfield.exe` start renfield-plus; `renfield.exe --origineel` start het
ongewijzigde Renfield (met dezelfde data-map), voor als er iets mis lijkt.

Los draaien vanuit de repo:

```sh
bash contest/fetch.sh renfield src && pip install ./src
pip install --no-deps -e "contest/renfield/plus[dev]" && pytest contest/renfield/plus
python -m renfield_plus
```

Not1MM hoeft niet aangepast te worden: het UDP-protocol is ongewijzigd.

## Wat is er anders (fase 1 en 2, klaar)

| Onderwerp | renfield | renfield-plus |
| --- | --- | --- |
| ACK naar de client | Altijd, ook als opslaan mislukt | Alleen na een geslaagde write |
| SQL | f-strings met invoer uit het netwerk | Overal `?`-placeholders |
| Opslaan | Eerst tellen, dan invoegen | Upsert op `ID` |
| Twee QSO's, zelfde call, zelfde seconde | Tweede verdwijnt stil | Beide bewaard |
| Onbekend veld in een pakket | Write mislukt, ACK gaat toch | Veld genegeerd |
| Kapot pakket of `ISDUPE` zonder contest | App kan crashen | Genegeerd en gelogd |
| Contestnaam uit het netwerk | Direct in `import_module` | Alleen `A-Z a-z 0-9 _ -` |
| Database | Verbinding per query, geen indexen | WAL, indexen, één vaste verbinding |
| Ontvangen (fase 2) | `recv` in de interface-loop, ~5 pakketten/s, `recv(2048)` | Eigen thread met wachtrij, 4 MB buffer, `recv(65535)` |
| Verwerken (fase 2) | Elk pakket een eigen transactie | Tot 200 pakketten per transactie; ACK's na de commit |
| Scherm (fase 2) | Statistieken en score bij elk pakket, in de interface | Hooguit 2× per seconde, uitgerekend in een achtergrond-thread |
| Dubbel QSO op twee werkplekken | Telt twee keer | Telt één keer (0.3.0) |
| Multipliers | Per plug-in, vaak per werkplek geteld | Volgens het reglement over alle werkplekken samen, `scoring.py` (0.3.0) |
| Contestnaam anders dan in Not1MM | Score blijft 0 | Zelfde naam (0.3.0) |
| Contests | 64 | Ook All Asian, ARI, EUHFC, HA-DX, King of Spain, Oceania, RDXC en WAG (0.3.0) |
| Schermlog | Groeit eindeloos, alles opnieuw getekend per regel | 300 regels, één keer per tik getekend |

**Gemeten** (`scripts/bench_fase2.py`: 1.000 POST's in 10 s via multicast, database met 50.000 QSO's,
CQ WW CW actief):

| | renfield | renfield-plus 0.2.0 |
| --- | --- | --- |
| Opgeslagen en bevestigd | 111 van 1.000 (na 30 s) | 1.000 van 1.000 (meteen) |
| Grootste hapering van de interface | 284 ms | 30 tot 45 ms (doel: onder 50 ms) |
| Verwerking per POST | | ongeveer 0,1 ms |

Een batch die als geheel mislukt, wordt opnieuw één voor één verwerkt (alle writes zijn idempotent op
`ID`); pas daarna gaan de ACK's eruit.

Een bestaande database wordt bij de eerste start omgebouwd; vooraf komt er een back-up naast (`server_database.db.pre-plus.bak`).

## Scoretelling (0.3.0)

`src/renfield_plus/scoring.py` bevat per contest de multipliers als SQL over het gezamenlijke log, de naam
die Not1MM gebruikt en de dupe-regel. Een contest die daar niet in staat, telt met de plug-in van het
origineel. De telling wordt nagerekend door `contest/simulator`; de punten per QSO komen van Not1MM.

## Roadmap

1. Dataveiligheid (klaar)
2. Netwerk en performance (klaar, 0.2.0)
3. Tests en CI (klaar)
4. Contest-monitoring webpagina
5. Plug-ins en protocol (serienummer-retry, reverse feed), deels met Not1MM

## Ontwikkelen en testen

```sh
bash contest/fetch.sh renfield src                       # Renfield uit de fork, met onze patches
pip install -c contest/renfield/constraints.txt ./src pytest pytest-cov ruff
pip install --no-deps -e contest/renfield/plus
pytest contest/renfield/plus --cov=renfield_plus         # ~140 tests, ~20 s
ruff check contest/renfield/plus
```

| Test | Wat |
| --- | --- |
| `test_db.py`, `test_dispatch.py` | Database (upsert, injectie, batch, cache) en elk commando, ook kapotte pakketten |
| `test_app.py` | Ontvanger-thread, batches, ACK na commit, vertraagd verversen, score op de achtergrond |
| `test_plugins.py` | Elke contest-plug-in rekent met onze database precies zoals met het origineel; vaste scores voor CWT, CQ WW CW en ARRL Field Day |
| `test_cabrillo.py` | Cabrillo van die drie contests gelijk aan het origineel en aan `tests/golden/*.log` |
| `test_integration.py` | De echte app zonder scherm, via multicast: NEWDB, POST, ISDUPE, CONTACTCHANGED, GET_SN, DELETE (overgeslagen zonder multicast) |
| `test_upstream_drift.py` | Waarschuwt als upstream iets verandert waar we op steunen |
| `scripts/bench_fase2.py` | Meting: 1.000 QSO's in 10 s op een log van 50.000 |

CI: `.github/workflows/renfield-plus.yml` (ruff, en pytest op Python 3.11–3.13, Linux en Windows,
dekking minstens 80%). De build gebruikt de vaste versies uit `contest/renfield/constraints.txt`;
na een Renfield-update met nieuwe afhankelijkheden: `scripts/update_constraints.sh`.

Gevonden bij het testen, in het origineel (26.10.4), en opgelost met patches in `contest/renfield/patches/`:
R3 laat de plug-ins `es_open`, `eudx`, `helvetia` en `weekly_rtty` weer laden (verkeerde import of een
`assert` op iets dat niet bestaat); R4 laat ARRL Field Day punten × vermenigvuldiger voor zendvermogen
rekenen in plaats van × het aantal band-mode-combinaties.

## Mee blijven met upstream

Zie [UPSTREAM.md](UPSTREAM.md): wat we overschrijven, hoe de waarschuwing bij een upstream-wijziging werkt, en wanneer je beter naar een volledige fork overstapt.

## Licentie

GPL-3.0-or-later, net als renfield.
