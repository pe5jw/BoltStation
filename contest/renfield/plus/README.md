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

## Wat is er anders (fase 1, klaar)

| Onderwerp | renfield | renfield-plus |
| --- | --- | --- |
| ACK naar de client | Altijd, ook als opslaan mislukt | Alleen na een geslaagde write |
| SQL | f-strings met invoer uit het netwerk | Overal `?`-placeholders |
| Opslaan | Eerst tellen, dan invoegen | Upsert op `ID` |
| Twee QSO's, zelfde call, zelfde seconde | Tweede verdwijnt stil | Beide bewaard |
| Onbekend veld in een pakket | Write mislukt, ACK gaat toch | Veld genegeerd |
| Kapot pakket of `ISDUPE` zonder contest | App kan crashen | Genegeerd en gelogd |
| Contestnaam uit het netwerk | Direct in `import_module` | Alleen `A-Z a-z 0-9 _ -` |
| Database | Verbinding per query, geen indexen | WAL en indexen |

Een bestaande database wordt bij de eerste start omgebouwd; vooraf komt er een back-up naast (`server_database.db.pre-plus.bak`).

## Roadmap

1. Dataveiligheid (klaar)
2. Netwerk en performance: ontvanger buiten de UI-loop, batchen, gecachete statistieken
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
