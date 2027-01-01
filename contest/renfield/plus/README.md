# renfield-plus

**Nederlands** · [English](README.en.md) · [Deutsch](README.de.md)

Een veiligere en snellere variant van [renfield](https://github.com/mbridak/renfield), de contest-aggregatieserver voor Not1MM, met een live contest-monitor (webpagina).

renfield-plus is **een laag bovenop het originele renfield**, geen kopie van de broncode. Het pakket heeft `renfield` als dependency, erft alles daarvan (scherm, plug-ins, Cabrillo) en vervangt alleen wat nodig is. Zo kun je mee blijven gaan met updates van het origineel.

## In BoltStation

Dit is de Renfield van de BoltContestSuite. De contest-build haalt Renfield uit de fork
`pe5jw/renfield`, zet de patches uit `contest/renfield/patches/` erop (R1 t/m R5) en installeert
daar renfield-plus bovenop. `renfield-plus.exe` start renfield-plus; `renfield-plus.exe --origineel` start het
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

## Contests die alleen Not1MM heeft (0.5.0)

Not1MM kent 35 contests die het originele Renfield niet heeft. Renfield-plus kan ze allemaal laden:
11 telden al via `scoring.py` (met een sjabloon voor de Cabrillo), de andere 24 staan in
`src/renfield_plus/not1mm_contests.py`, overgenomen uit de plug-ins van Not1MM: dupe-regel,
multipliers, score en de vorm van de Cabrillo-regels. `plus_plugin.py` is de plug-in waarin die
definitie komt. Contests met een eigen dupe-regel (tijdvakken, drie uur, per mode) tellen een dupe
tussen werkplekken één keer; waar Not1MM per werkplek een bonus geeft (RSGB Commonwealth, NAC), telt
Renfield-plus die opnieuw over het hele log. dxpedition en randomgram hebben ook in Not1MM geen Cabrillo.

Sinds 0.5.1 zijn ze nagerekend tegen de reglementen met `contest/simulator`. Dat gaf andere tellingen
voor CQWS, ES Field Day, ES Manual Key, John Moyle, NAC, RSGB Commonwealth, TA VHF UHF, Trans Tasman
en WIA Remembrance. Gebruik op de werkplekken Not1MM-plus met patch N18: die zet de deelstaat (CQWS)
en de bonus per vak (NAC) in het log.

## ADIF-export (0.6.0)

Toets `a` schrijft het log van alle werkplekken als ADIF 3.1.6 naar de thuismap (in de gebouwde versie: de map `data`; `adif.py`), met `OPERATOR` en
in eigen velden de computernaam, het zendernummer, Run of S&P en de punten. In welke kolommen Not1MM de ontvangen
uitwisseling zet, verschilt per contest; dat staat in `RECEIVED`. Voeg een nieuwe contest daar toe als hij niet
gewoon `NR` gebruikt. De punten zijn die per QSO, zonder de bonussen die een contest over het hele log telt.

## Zonder Not1MM: ADIF inlezen en eigen station (0.9.0)

Toets `i` (`adif_import.py`) leest de ADIF-export van N1MM Logger+ in en voegt alleen toe wat ontbreekt: een QSO is er al
bij hetzelfde N1MM-ID, of bij dezelfde call, band en mode binnen 60 seconden. Een bestand van een andere contest dan
de lopende wordt geweigerd. Toets `s` (`own_station.py`) bewaart de eigen locator en het vermogen in `station.json`; die gelden
zolang geen Not1MM-master ze meldt. De N1MM-poort wordt nooit gedeeld met een ander programma: is hij bezet, dan staat dat
in het scherm.

## Volgnummers op nul (0.10.2)

Toets `Z` zet de volgnummers voor alle werkplekken terug, na een bevestigingsvraag; het volgende nummer is dan 1. In het
originele Renfield doet deze toets niets.

## Helpscherm (0.11.0)

Toets `h` (ook `?` of `F1`) opent een helpscherm met vier tabbladen: toetsen, nieuwe contest, opslaan en insturen, en problemen
oplossen. Zolang het open is, doen de toetsen van het hoofdscherm niets. De tekst staat in `help.py`; een nieuwe toets
hoort daar ook in (`test_help.py` let erop). Toets `R` vraagt nu eerst of het log echt weg mag. Toets `c` zonder contest geeft nu een melding; het origineel stopt dan.

## Contest-monitor (0.4.0)

`renfield-plus --monitor` start naast het scherm een webpagina op `http://localhost:8100`
(`--monitor 0.0.0.0 8100` voor het LAN; mag samen met `--web`). Op de pagina:

- wereldkaart met elke gewerkte QSO als stip, gekleurd per band (filter per band, tooltip), de eigen
  locatie en de grayline: dag, schemering en nacht, elke minuut bijgewerkt;
- kopregel met score, QSO's, punten, mults, rate van het laatste uur, contesttijd (verstreken en
  resterend) en een geschatte eindscore bij de huidige rate;
- per werkplek: operator, band en mode nu, rate over 10 en 60 minuten, totaal, laatste QSO, met een
  melding als een werkplek 15 minuten stil is (`?stil=30` in de URL) of twee werkplekken op dezelfde
  band en mode zitten;
- operators: wie op welke werkplek zit en sinds wanneer (operatorwissel met Ctrl+O / OPON in Not1MM),
  QSO's en rate per operator, en wie pauze heeft;
- rate per werkplek in de tijd, QSO's per band per uur en de laatste QSO's.

`/analyse` (0.7.0) analyseert het lopende log en ververst elke 5 seconden (`monitor/analysis.py`): per uur,
operator, werkplek, band en mode de QSO's, punten en nieuwe multipliers, actieve tijd, beste 60 minuten, Run of S&P,
landen, dubbele QSO's en bandwissels; wie wanneer werkte, en de pauzes van 30 minuten of langer per werkplek. Bovenaan
filter je op werkplek, operator, band en mode. De telling is die van de score: een multiplier hoort bij het QSO dat
hem als eerste gaf. Voor contests waarvan de plug-in zelf telt, staan de regels daarvoor in `scoring.PLUGIN_MULTS`.

Met de knoppen bij *Tonen* zet je elk venster aan of uit; de rest verdeelt zich vanzelf over de kolommen (de browser onthoudt het). `/kaart` is een pagina met
alleen de kaart en de band- en modeknoppen, schermvullend.

### Meeluisteren op een N1MM Logger+-netwerk

`renfield-plus --n1mm [host] [poort]` (standaard 0.0.0.0 12060, of `RENFIELD_N1MM="host:poort"`) luistert
naar de UDP-broadcast van N1MM Logger+ (*Broadcast Data*: Contacts en Radio). `contactinfo`,
`contactreplace`, `contactdelete` en `RadioInfo` worden omgezet in de pakketten die Not1MM stuurt en gaan
door dezelfde verwerking: de QSO's komen in de Renfield-database (ontdubbeld op het ID van N1MM) en de
monitor, score en ADIF-export werken zoals bij Not1MM. De contest volgt de `contestname` van N1MM
(`CQWWCW` -> `cq_ww_cw`); anders `RENFIELD_N1MM_CONTEST=<plug-in>`. `renfield-plus --n1mm-test [host] [poort]`
speelt een N1MM-netwerk na. Code in `n1mm.py` en `n1mm_sim.py`; instellen in N1MM:
[`../N1MM-KOPPELEN.md`](../N1MM-KOPPELEN.md). Contacten van `--n1mm-test` zijn herkenbaar aan hun ID en worden
gewist zodra de echte N1MM iets stuurt, en bij elke start.

### Stations via een VPN

`stations.py` is een TCP-server naast de multicast (toets `v`, `--vpn [poort]` of `RENFIELD_VPN`; standaard uit). Een
Not1MM-plus op afstand (patch N23) belt in, meldt zich met `HELLO` en stuurt daarna dezelfde JSON-pakketten, één per
regel. Antwoorden gaan naar de multicast en naar het station dat ze vroeg; chat gaat beide kanten op. Een station dat
35 seconden zwijgt, is weg. Alleen privé- en tailnet-adressen komen erin.

### Herstart en netwerk

`resume.py` bewaart de lopende contest in `last_contest.json` en zet hem bij de volgende start terug (laatste QSO
hooguit vier dagen oud), en waarschuwt voor QSO's van een vorige keer. `network.py` opent de multicast-socket ook
zonder netwerk en probeert het elke 5 seconden opnieuw; `--interface <ip>` (of `RENFIELD_INTERFACE`) kiest de netwerkkaart.

De pagina leest alleen (eigen databaseverbinding, alleen GET) en komt helemaal uit het pakket: geen
internet nodig. Land en positie komen uit de locator of anders uit cty.dat (AD1C, via Not1MM);
de kaart is Natural Earth (publiek domein). `scripts/make_monitor_data.py` maakt beide bestanden
opnieuw. De contestduur staat in `monitor/data.py` (andere contests: `?duur=24` in de URL of
`RENFIELD_MONITOR_HOURS`). Is het log ouder dan 12 uur (simulator, oud log), dan kijkt de pagina terug
vanaf de laatste QSO.

`renfield-plus --demo` speelt een PACC in CW en SSB na (`monitor/demo.py`): 18 uur log met drie werkplekken
en daarna live QSO's, als dezelfde pakketten die Not1MM stuurt. Eigen datamap (`data-demo`).

## Roadmap

1. Dataveiligheid (klaar)
2. Netwerk en performance (klaar, 0.2.0)
3. Tests en CI (klaar)
4. Contest-monitoring webpagina (stap 1 klaar, 0.4.0; loganalyse klaar, 0.7.0; stap 2: mults in de tijd, continenten,
   onbewerkte clusterspots op de kaart, kioskmodus)
5. Plug-ins en protocol, deels met Not1MM (serienummer-retry klaar, 0.5.2; ADIF 0.6.0; N1MM-koppeling klaar; open: reverse feed)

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
| `test_cabrillo_golden.py` | het log dat je instuurt (`tests/golden/plus_*.log`) voor PACC (PA en buitenland), CQ WW, WPX, CQ 160, ARRL DX, IARU HF, velddag, SAC, WAG, SPDX, ARI 40/80 en Stew Perry: score nagerekend uit het reglement, elk QSO met de ontvangen uitwisseling. Opnieuw maken: `UPDATE_GOLDEN=1 pytest tests/test_cabrillo_golden.py` |
| `test_analysis.py` | Analysepagina: cijfers per groep, pauzes, filters, multipliers gelijk aan de score per contest |
| `test_n1mm.py` | N1MM-koppeling: pakketten omzetten, ontdubbelen, wijzigen en wissen |
| `test_resume_network.py` | Contest terug na een herstart, waarschuwing voor oude QSO's, proef-QSO's, starten zonder netwerk |
| `test_monitor.py` | Contest-monitor: gegevens, pagina's, kaart en operators |
| `test_adif.py` | ADIF-export: velden, uitwisseling per contest, zendernummer, punten bij een dupe |
| `test_stations.py` | Stations via TCP: aanmelden, antwoorden, chat, opnieuw inbellen, weigeren, samen met de multicast |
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

GPL-3.0-or-later, net als renfield; zie [LICENSE](LICENSE). De landenlijst is © Jim Reisert AD1C (MIT), de kaart Natural
Earth (publiek domein).
