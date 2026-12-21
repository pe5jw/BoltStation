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

## Roadmap

1. Dataveiligheid (klaar)
2. Netwerk en performance (klaar, 0.2.0)
3. Tests en CI uitbreiden (de basis staat er al)
4. Contest-monitoring webpagina
5. Plug-ins en protocol (serienummer-retry, reverse feed), deels met Not1MM

## Ontwikkelen

```sh
pip install -e ".[dev]"
pytest
```

## Mee blijven met upstream

Zie [UPSTREAM.md](UPSTREAM.md): wat we overschrijven, hoe de waarschuwing bij een upstream-wijziging werkt, en wanneer je beter naar een volledige fork overstapt.

## Licentie

GPL-3.0-or-later, net als renfield.
