# BoltCluster

**Nederlands** · [English](https://github.com/pe5jw/BoltStation/blob/main/contest/boltcluster/LEES-MIJ.en.md) · [Deutsch](https://github.com/pe5jw/BoltStation/blob/main/contest/boltcluster/LEES-MIJ.de.md)

BoltCluster is een los programma. Het haalt DX-spots op, filtert ze en zet ze via TCI in het spectrum van BoltStation. Een klik op een spot in BoltStation stemt de radio af en zet de juiste mode.

```
DX-cluster / RBN / skimmer op je LAN  →  BoltCluster (filters)  →  TCI  →  station-engine  →  BoltStation-spectrum
```

## Starten

Pak het bestand uit en start `boltcluster` (Windows: `boltcluster.exe`). De browser opent dan http://127.0.0.1:8075, waar je alles instelt (Nederlands, Engels of Duits).

De vensters links (Filters, Station en radio, Telnet-cluster en Bronnen) klap je in en uit met een klik op de titel. Standaard staat alleen Filters open; zonder roepnaam ook Station en radio. BoltCluster onthoudt je keuze in de browser. Een ingeklapt venster toont kort de stand, bijvoorbeeld hoeveel bronnen verbonden zijn.

De lijsten "Op de radio" en "Binnengekomen" hebben een vaste hoogte en vaste kolommen, zodat het scherm niet verspringt bij een nieuwe spot. Afgekapte tekst lees je helemaal door de muis erop te houden. Scrol je omlaag, dan blijf je op dezelfde regel staan.

Alle instellingen en het logboek komen in de map `data` naast het programma.

Opties:

| optie | betekenis |
|---|---|
| `--port 8075` | poort van het webscherm |
| `--host 127.0.0.1` | adres van het webscherm (standaard alleen deze pc) |
| `--no-browser` | geen browser openen bij het starten |

## Internet

Alle bronnen staan standaard **uit**. BoltCluster maakt alleen verbinding met de servers die je zelf invult en aanzet, en met dxcluster.info en clusters in de buurt als je op **Lijst bijwerken** klikt:

- **DX-cluster:** telnet naar een cluster naar keuze (DXSpider, AR-Cluster, CC-Cluster).
- **RBN CW/RTTY** (`telnet.reversebeacon.net:7000`) en **RBN FT8/FT4** (poort 7001): de Reverse Beacon Network-skimmers. Inloggen gaat met je roepnaam.
- **Skimmer (LAN):** een CW Skimmer Server, een eigen cluster of een andere bron op je eigen netwerk. Daarvoor is geen internet nodig.
- **Centrale BoltCluster:** de BoltCluster op een andere pc, zie [Meer stations](#meer-stations-centraal-en-lokaal).

Bij elke bron kies je een cluster uit de **clusterlijst**. **Klik de eerste keer op Lijst bijwerken**: de lijst zit niet in het programma, alleen het RBN staat er al in. Vul eerst je roepnaam en locator in en klik op Opslaan. De lijst staat op afstand van jouw locator (Station en radio). Zonder locator rekent BoltCluster vanaf het midden van het land van je roepnaam, en zonder roepnaam per continent. Bovenaan staan onder **★ aanbevolen** de dichtstbijzijnde nodes die nu antwoorden en bij minstens 80% van hun laatste controles (hooguit 12) antwoordden. Binnen 150 km gaat de stabielste voor.

Bij elke node zie je plaats, afstand, stabiliteit (het percentage van de controles vanaf jouw pc waarbij hij antwoordde), software en of er een skimmer op zit. De tekens betekenen:

- ✓ = antwoordde bij de laatste controle;
- ✗ = antwoordde niet;
- · = nog niet gecontroleerd.

Met "alleen werkende" verberg je de clusters die niet antwoordden. **Test nu** controleert host en poort vanaf jouw eigen verbinding: BoltCluster maakt verbinding, wacht op de eerste tekst (meestal de login-vraag) en stuurt zelf niets. Staat het cluster in de lijst, dan telt de uitslag mee voor de stabiliteit.

**Lijst bijwerken** haalt de actieve nodes rechtstreeks op uit de DX Cluster Node Directory van AD1C (dxcluster.info). Daarna test BoltCluster vanaf jouw verbinding het RBN en de 40 dichtstbijzijnde nodes; dat duurt hooguit een minuut of twee. Zonder roepnaam en locator test hij alleen het RBN. Dit gebeurt alleen als je op de knop drukt, en je roepnaam gaat niet mee. De lijst en de uitslagen komen in `data/clusters.json`; namen en e-mailadressen bewaart BoltCluster niet. Hoe vaker je de lijst bijwerkt, hoe meer het stabiliteitscijfer zegt.

Het webscherm, TCI en de telnet-cluster blijven op deze pc (de telnet-cluster alleen op het LAN als je dat zelf aanzet). Er is geen login, geen account en geen telemetrie.

## Filters

- **Band en mode:** bijvoorbeeld alleen 20 en 40 m, of alleen CW. Met "alleen de band van de radio" zie je alleen spots op de band waar BoltStation op staat. Dat werkt alleen met een radio op TCI; anders is het vakje grijs en kies je zelf de banden.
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

## Telnet-cluster voor loggers

BoltCluster is zelf ook een eenvoudig DX-cluster. Loggers zoals **Not1MM**, N1MM of andere programma's verbinden ermee zoals met elk ander telnet-cluster en krijgen **dezelfde gefilterde spots** als het spectrum van BoltStation.

- Standaard staat hij **aan** op poort **7373**, alleen voor deze pc (`127.0.0.1`).
- Met "ook voor andere pc's op het LAN" luistert hij op alle netwerkkaarten, zodat een logger op een andere pc in huis ook kan verbinden. Er is geen wachtwoord, zet dit dus alleen aan op je eigen netwerk.
- Inloggen gaat zoals bij elk cluster: op `login:` geef je je roepnaam. Daarna krijg je eerst de spots die nu op de radio staan, en daarna elke nieuwe spot die door het filter komt.
- Een eigen spot van de logger (`dx CALL frequentie`, in Not1MM **Ctrl+S**) gaat naar alle loggers en stations die verbonden zijn, niet naar het DX-cluster op internet.
- Andere commando's van de logger (filters, `set/dx`, `sh/wwv`) negeert BoltCluster: het filteren doe je in het webscherm. `sh/dx` geeft de spots die nu op de radio staan, `bye` sluit af.
- In het webscherm zie je onder "Telnet-cluster voor loggers" welke loggers verbonden zijn.

**Not1MM:** zet in de instellingen op het tabblad **Cluster** de server op `127.0.0.1` en de poort op `7373` (dat is ook de standaardpoort van Not1MM), en de mode op OPEN. Login mag leeg blijven, dan gebruikt Not1MM de operator. Open daarna het clustervenster en klik op Connect. De bandmap van Not1MM vult zich met dezelfde spots.

## Meer stations: centraal en lokaal

Met meer stations, bijvoorbeeld bij een contest met een team, hoeft maar één BoltCluster het internet op. De andere halen hun spots daar.

```
DX-cluster / RBN  →  centrale BoltCluster  →  poort 7373 op het LAN  →  BoltCluster per station  →  eigen radio en logger
```

**Op de centrale pc** (dat mag ook een van de stations zijn):

1. Zet bij **Bronnen** het DX-cluster en het RBN aan.
2. Zet bij **Telnet-cluster voor loggers** het vakje **ook voor andere pc's op het LAN** aan.
3. Houd de filters ruim en laat *alleen de band van de radio* uit. Een spot die hier wordt tegengehouden, komt bij geen enkel station.
4. Hangt er geen radio aan deze pc, zet dan bij **Station en radio** het vakje achter *TCI van de radio* uit.
5. Klik op **Opslaan**. Laat de firewall BoltCluster toe op TCP-poort 7373; op Windows komt die vraag meestal vanzelf, of gebruik in BoltStation *Instellingen → Web → alle poorten openzetten*.

**Op elk station:**

1. Vul bij **Bronnen** onder **Centrale BoltCluster** het IP-adres van de centrale pc in; de bron gaat dan vanzelf aan. Staat die bron er niet (na een update), klik dan op **+ centrale BoltCluster**. De andere bronnen blijven uit.
2. Vul je roepnaam in bij **Station en radio**. Stel de filters in zoals deze operator ze wil en klik op **Opslaan**.
3. BoltStation en Not1MM op deze pc blijven zoals ze zijn: ze gebruiken de eigen BoltCluster (`127.0.0.1`).

In het webscherm van de centrale pc zie je welke stations verbonden zijn.

Goed om te weten:

- **Blijft een station gespot worden,** dan geeft de centrale dat elke minuut door. De spot blijft dan ook op de stations staan.
- **Was de centrale even weg,** dan probeert een station het elke 5 seconden opnieuw.
- **Eigen spots** (Ctrl+S in Not1MM) gaan via de centrale naar alle stations, ook als je eigen filter ze tegenhoudt. De filters van de centrale en van elk ander station gelden wel. Ze gaan nooit naar internet.
- **Staat een call op twee banden,** dan toont de radio de spot op de band waar hij op staat. TCI kent maar één spot per call.
- Zet op alle pc's dezelfde versie van BoltCluster (0.5.0 of nieuwer).
- Er is geen wachtwoord: gebruik dit alleen op je eigen netwerk of via een VPN.

## Landenlijst

`cty.json` is de landenlijst van de AD1C Country Files (Jim Reisert, https://www.country-files.com), in de vorm die Not1MM meelevert. Wil je een nieuwere lijst, zet dan `cty.dat` van country-files.com in de map `data`. Die wordt dan gebruikt.

## Clusterlijst

De nodes komen uit de DX Cluster Node Directory van Jim Reisert AD1C (https://dxcluster.info/telnet/), aangevuld met het RBN. BoltCluster levert die lijst niet mee: je pc haalt hem daar zelf op.

## Licentie

MIT, net als BoltStation (zie `LICENSE`). De landenlijst is © Jim Reisert AD1C, ook onder de MIT-licentie. De onderdelen van
derden in het gebouwde programma, met hun licenties, staan in `THIRD-PARTY-NOTICES.txt`.
