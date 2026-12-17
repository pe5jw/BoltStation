# BoltCluster

BoltCluster is een los programma. Het haalt DX-spots op, filtert ze en zet ze via TCI in het spectrum van BoltStation. Een klik op een spot in BoltStation stemt de radio af en zet de juiste mode.

```
DX-cluster / RBN / skimmer op je LAN  →  BoltCluster (filters)  →  TCI  →  station-engine  →  BoltStation-spectrum
```

## Starten

Pak het bestand uit en start `boltcluster` (Windows: `boltcluster.exe`). De browser opent dan http://127.0.0.1:8075, waar je alles instelt (Nederlands, Engels of Duits).

Alle instellingen en het logboek komen in de map `data` naast het programma.

Opties:

| optie | betekenis |
|---|---|
| `--port 8075` | poort van het webscherm |
| `--host 127.0.0.1` | adres van het webscherm (standaard alleen deze pc) |
| `--no-browser` | geen browser openen bij het starten |

## Internet

Alle bronnen staan standaard **uit**. BoltCluster maakt alleen verbinding met de servers die je zelf invult en aanzet:

- **DX-cluster:** telnet naar een cluster naar keuze (DXSpider, AR-Cluster, CC-Cluster).
- **RBN CW/RTTY** (`telnet.reversebeacon.net:7000`) en **RBN FT8/FT4** (poort 7001): de Reverse Beacon Network-skimmers. Inloggen gaat met je roepnaam.
- **Skimmer (LAN):** een CW Skimmer Server, een eigen cluster of een andere bron op je eigen netwerk. Daarvoor is geen internet nodig.

Bij elke bron kies je een cluster uit de **clusterlijst**, gesorteerd per continent:

- ✓ = antwoordde bij de laatste controle;
- ✗ = antwoordde niet;
- · = nog niet gecontroleerd.

Met "alleen werkende" verberg je de clusters die niet antwoordden. **Test nu** controleert host en poort vanaf jouw eigen verbinding: BoltCluster maakt verbinding, wacht op de eerste tekst (meestal de login-vraag) en stuurt zelf niets.

De lijst zit in het programma. Elke maandag controleert GitHub Actions in de BoltStation-repo welke clusters nog antwoorden. **Lijst bijwerken** haalt die nieuwste lijst op uit de repo (`raw.githubusercontent.com/pe5jw/BoltStation`). Dat gebeurt alleen als je op de knop drukt, en er gaat niets terug. De opgehaalde lijst komt in `data/clusters.json`.

Het webscherm en TCI blijven op deze pc. Er is geen login, geen account en geen telemetrie.

## Filters

- **Band en mode:** bijvoorbeeld alleen 20 en 40 m, of alleen CW. Met "alleen de band van de radio" zie je alleen spots op de band waar BoltStation op staat.
- **DX:** continent, DXCC-land (toestaan of blokkeren) en CQ-zone.
- **Spotter in de buurt:** spotter-continent, zelfde land, zelfde CQ-zone, of binnen een afstand in km van je eigen locator. De locatie van de spotter komt uit de locator in de spotregel als die er is, anders uit het midden van zijn land. Zo zie je wat er bij jou in de buurt te horen is.
- **Calls en woorden:** calls toestaan of blokkeren (met `*` als joker), spotters blokkeren, woorden verplicht of verboden in het commentaar (bijvoorbeeld `POTA`, `IOTA`, `QRT`).
- **Skimmer:** minimale SNR.
- **Leeftijd:** hoe lang een spot blijft staan (standaard 15 minuten).
- **Eigen call:** spots van je eigen roepnaam altijd doorlaten, in een eigen kleur.

In de lijst "Binnengekomen" zie je bij elke spot waarom hij wel of niet is doorgelaten.

## TCI

BoltCluster verbindt standaard met `ws://127.0.0.1:40001`, de TCI-poort van de engine. Het stuurt:

- `spot:CALL,mode,frequentie,kleur,commentaar;` bij een nieuwe spot;
- `spot_delete:CALL;` als een spot te oud is of niet meer door het filter komt.

Andere TCI-programma's krijgen de spots dus ook. Een klik op een spot in BoltStation stuurt `clicked_on_spot:CALL,FREQ;` naar alle TCI-programma's. Een logger kan die call dan meteen invullen.

## Landenlijst

`cty.json` is de landenlijst van de AD1C Country Files (Jim Reisert, https://www.country-files.com), in de vorm die Not1MM meelevert. Wil je een nieuwere lijst, zet dan `cty.dat` van country-files.com in de map `data`. Die wordt dan gebruikt.

## Licentie

MIT, net als BoltStation (zie `LICENSE`). De landenlijst is van country-files.com en is vrij te gebruiken.
