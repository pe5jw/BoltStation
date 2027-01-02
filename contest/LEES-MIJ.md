# BoltContestSuite: Not1MM-plus, Renfield-plus en BoltCluster voor BoltStation

**Nederlands** · [English](https://github.com/pe5jw/BoltStation/blob/main/contest/LEES-MIJ.en.md) · [Deutsch](https://github.com/pe5jw/BoltStation/blob/main/contest/LEES-MIJ.de.md)

Losse builds van de contest-logger **Not1MM** en de multi-op-server **Renfield** (beide van K6GTE,
GPL-3), om samen met BoltStation te gebruiken. Om het verschil met de originelen duidelijk te maken
heten onze builds **Not1MM-plus** (Not1MM met de BoltStation-patches hieronder) en **Renfield-plus**
(Renfield met de veilige renfield-plus-laag). BoltStation gedraagt zich als een gewone radio: Not1MM
bedient hem via TCI, net als een ExpertSDR-radio. Niets hiervan zit in de BoltStation-app zelf.

Dit bestand is naslag: installeren, alle aanpassingen en opties. Wil je weten hoe je een contest draait, alleen of met
een team, lees dan de [handleiding contesten](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/contest.md)
(ook als `HANDLEIDING.md` in elke zip).

## Installeren

Pak de zip uit waar je wilt; dat geeft de mappen `not1mm-plus\` en `renfield-plus\` met
`not1mm-plus.exe` en `renfield-plus.exe` (Linux: zonder `.exe`). Geen Python nodig.
Alles wat het programma opslaat (instellingen, logboeken, spraakbestanden, vensterindeling) komt in
de map **`data`** naast het programma, net als bij BoltStation. Niets in AppData, het register of je
gebruikersprofiel. Bijwerken: nieuwe zip uitpakken over de oude; `data` blijft staan.

Kwam je van een oudere build met de mappen `not1mm\` en `renfield\`: pak de nieuwe ernaast uit. Bij de
eerste start kopieert Not1MM-plus/Renfield-plus de `data`-map uit de oude map ernaast; daarna mag de
oude map weg.

### Snelkoppelingen

Pak alle zips uit in dezelfde map, waar je maar wilt (bv. `D:\Radio\` geeft `D:\Radio\BoltStation\`,
`D:\Radio\not1mm-plus\`, …), of de contest-programma's ín de BoltStation-map. Eén script in de
BoltStation-map maakt dan de snelkoppelingen, met de paden van waar alles staat:

- **Windows:** dubbelklik `snelkoppelingen.cmd` in de BoltStation-map, of zonder BoltStation in de map van
  Not1MM-plus of Renfield-plus (een installatie met `install.ps1`
  krijgt ze vanzelf).
  Startmenu-map *BoltContestSuite* en het bureaublad.
- **Linux:** `./snelkoppelingen.sh` in een van die mappen (of `--dir MAP`). Menu-items en het bureaublad,
  alleen in je eigen profiel. Renfield-plus, BoltSimBridge en BoltTRXsim openen in een terminalvenster.

Je krijgt een snelkoppeling per programma, en drie die meer programma's in de juiste volgorde starten:

- **BoltContest:** BoltStation, BoltCluster en Not1MM-plus.
- **BoltMMContest:** eerst Renfield-plus (in een eigen venster, met de contest-monitor in de browser), dan hetzelfde als BoltContest.
- **BoltTest:** eerst BoltTRXsim en BoltSimBridge, dan hetzelfde als BoltMMContest.

Wat al draait of er niet staat, wordt overgeslagen. Laat het venster van Renfield-plus open: dat is de logserver. De monitor
(poort 8100, ook voor andere computers) mag dicht. Start Renfield-plus tijdens een contest niet met `--web`: dan stopt de
logserver zodra je de webpagina sluit of ververst.

In het menu staat ook **Renfield-plus (N1MM)**: de contest-monitor voor een N1MM Logger+-netwerk.
Staan BoltSimBridge en BoltTRXsim er ook, dan krijgen die een eigen snelkoppeling.
`-GeenBureaublad` / `--geen-bureaublad`: alleen het menu. `-Verwijder` / `--verwijder`: alles weer weg.

## Not1MM met BoltStation

Snelst: start BoltStation, dan in Not1MM **File → Setup BoltStation (local)**. Not1MM vraagt de
TCI-poort op bij BoltStation op deze pc en zet alles goed: radio TCI `127.0.0.1:<poort>`, CW via CAT,
spraak via TCI uit de BoltStation-map. Staat TCI in BoltStation uit, dan biedt Not1MM aan het aan te
zetten (daarna één keer de engine herstarten: tray-icoon → Engine herstarten).

Of met de hand:

1. BoltStation: Instellingen → Koppelingen → **TCI aan** (poort 40001).
2. Not1MM: Settings → **Radio** → tabblad *Radio 1*: CAT-methode TCI, adres `127.0.0.1`, poort `40001`.
3. Zelfde tabblad: CW-seinmethode **CAT**. CW gaat dan via TCI naar BoltStation.
4. Spraakmacro's: Not1MM stuurt de spraakbestanden via TCI naar de radio, niet naar een geluidskaart.
   Geen virtuele kabel nodig. Wil je toch een geluidskaart, start dan met `NOT1MM_TCI_VOICE=0`.

### Spraak op één plek: in BoltStation

Not1MM gebruikt de spraakbestanden van BoltStation (`<BoltStation>\data\dvk`):

- `[f1]` … `[f8]` in een spraakmacro speelt je BoltStation-spraakgeheugen F1 … F8 af.
- Roepnamen en volgnummers (`{HISCALL}`, `{SNT}` …) spelt Not1MM uit de letters en cijfers in
  `data\dvk\letters` (`a.wav` … `z.wav`, `0.wav` … `9.wav`). Die maak je in BoltStation: Instellingen →
  DVK → Tekst → spraak → **Letters en cijfers maken** (NAVO-alfabet of de letter zelf, Engels of
  Nederlands).
- Heeft BoltStation een bestand niet, dan kijkt Not1MM in zijn eigen map `data\<roepnaam>\` (bv.
  `cq.wav` voor `[cq]`).

Not1MM zoekt de BoltStation-map zelf (naast de Not1MM-map, `C:\BoltStation`, of op Linux
`~/BoltStation`). Komt BoltStation of BoltVoice er later bij, dan vindt Not1MM het vanzelf.
Zelf kiezen of wijzigen: **File → BoltStation voice folder…**.

Voorbeeld-macro's: CQ = `[f1]`, uitwisseling = `{HISCALL} [f2] {SNT}`.

Wat er aan Not1MM is aangepast (de `.diff`-bestanden staan in de map):

| Patch | Wat |
|---|---|
| N1 | Alle data in `data\` naast het programma (of in `NOT1MM_HOME`), ook de vensterindeling (`not1mm.ini`). |
| N2 | Spraakmacro's als TCI-zendaudio (`trx:0,true,tci;` + audio op de TX_CHRONO-verzoeken van de radio) zodra de radio via TCI verbonden is. |
| N3 | Geen automatische versiecontrole bij PyPI bij het starten; op Linux geen menu-item of iconen in je profiel. Callsign-opzoeken, cty/SCP-updates en DX-cluster werken alleen als je ze zelf instelt of start. |
| N4 | Spraakbestanden uit BoltStation (`data\dvk` en `data\dvk\letters`), vóór de eigen map; hoofdletters maken niet uit. Map zelf gevonden of gekozen met het menu File → BoltStation voice folder…. |
| N5 | Menu File → Setup BoltStation (local): leest de TCI-poort bij de BoltStation-engine op `127.0.0.1` en zet radio, CW en spraak goed. |
| N6 | RTTY via TCI: met TCI maakt de radio (BoltStation-engine of deskHPSDR) de RTTY zelf; fldigi is niet meer nodig om te zenden (ontvangen: fldigi of het RTTY-venster van BoltStation). Esc stopt. RTTY-mode wordt DIGL als de radio geen eigen rtty-mode heeft. Uit met `"rtty_via_tci": false` in de instellingen. |
| N7 | BoltStation vinden: zoeken zonder proxy, eerst de map van een draaiende BoltStation en daarna de bekende plekken. Lukt het niet, dan vraagt een venster om de BoltStation-map, een poort, of alleen TCI. |
| N8 | PACC: als Nederlands station telt elk DXCC-land (ook PA) als multiplier per band en mode, en bij UA8/9/0, CE, JA, LU, PY, VE, USA, VK, ZS en ZL elk call-gebied apart (zoals het reglement). Nieuwe multipliers worden in het log gemarkeerd. |
| N9 | Nederlands als taal: Language → Nederlands (of in de instellingen, Options). |
| N10 | BoltCluster: draait BoltCluster op deze pc, dan wordt het bij het starten (en bij Setup BoltStation (local)) automatisch de DX-cluster en verbindt het clustervenster. De poort komt uit de instellingen van BoltCluster (standaard 7373). Uit met `"boltcluster_auto": false` in de instellingen. Not1MM is altijd met één cluster verbonden. Het voorbeeldcluster van Not1MM (`dxc.nc7j.com`) gaat daarbij uit de lijst; clusters die je zelf hebt ingesteld, blijven staan. |
| N11 | ARRL Field Day: score = QSO-punten × vermenigvuldiger voor zendvermogen (regel 7.3), niet × het aantal band/mode-combinaties. Uit de vermogenscategorie: HIGH ×1, LOW en QRP ×2 (zelfde als Renfield-plus R4). QRP op batterij/zon: `"fd_power_multiplier": 5` in de instellingen. Bonuspunten komen op het ARRL-formulier. |
| N12 | PACC: VO1, VO2, VY0, VY1 en VY2 zijn eigen multipliers naast VE1, VE2 enz. (regel 9.2, noot 1), en IT9, IG9 en TA1 tellen als Italië en Turkije, want ze staan niet op de DXCC-lijst (zelfde als Renfield-plus R5). |
| N13 | Telling volgens de reglementen, nagerekend met de contestsimulator. WAG telt ook tijdens de contest per band en mode. JIDX telt vanuit Japan ook landen. EUHFC en SAC tellen geen multiplier uit een QSO zonder punten. REF telt Corsica mee, HA-DX geeft 2 punten voor /MM en /AM, LZ DX gebruikt de ontvangen zone en Stew Perry meet vanaf het midden van het vak. `lib/country_lists.py` kiest per contest de DXCC- of WAE-lijst (IT9, IG9, TA1, 4U1V). |
| N14 | Operator wisselen (Ctrl+O / OPON) bij multi-op: spraakbestanden eerst uit BoltStation `data\dvk\<CALL>\` (en `letters`), daarna de gewone `data\dvk`. Not1MM zet de operator ook in `data\dvk\operator.txt`, zodat BoltStation's spraakgeheugen meewisselt. Is de operator de stationscall, dan gelden de gewone opnames. De ADIF-export bevat nu ook `OPERATOR`. |
| N15 | CW via TCI met BoltStation: BoltStation noemt CW `CWU` of `CWL`. Not1MM herkende dat niet: `CW` typen veranderde de radio niet, en stond de radio al in CW, dan koos Not1MM de SSB-macro's en rapport 59. Nu zijn beide gewoon CW, en zet `CW` typen de radio in de zijband die hij het laatst gebruikte. |
| N16 | Volgnummers bij multi-op met Renfield: wie een spot aanklikte of snel een roepnaam typte, kreeg het woord `REQUESTED` als gegeven nummer in het log, omdat Renfield het nummer net iets later stuurt. Nu komt het nummer alsnog in het veld zodra het er is. |
| N17 | Het venster wacht niet meer op rotor, opzoekdienst of cluster. Zonder rotorprogramma stond Not1MM op Windows bij elke druk op Esc een seconde stil ("reageert niet"), ook met het rotorvenster dicht. Rotor en online opzoeken (QRZ, HamQTH) draaien nu op de achtergrond, een stapel clusterspots wordt in kleine stukjes verwerkt, en multipliers herberekenen schrijft het log in één keer weg. |
| N18 | Telling volgens de reglementen, deel 2 (zelfde als Renfield-plus 0.5.1). CQWS: score is punten × multipliers, en de Braziliaanse deelstaat volgt uit de roepnaam. DARC Schwaben: DN9 is een gewone klasse N, en herberekenen loopt niet meer vast op een volgnummer. ES Field Day: elke regio telt één keer, de eigen niet, en /QRP geeft geen 5 punten meer. ES Manual Key: geen multipliers, wel drie keer de eigen ervaring met bonus. John Moyle: HF en VHF apart geteld. NAC: begonnen kilometers en de GHz-factor van de band van het QSO. RSGB Commonwealth: de bonus geldt voor de eerste drie QSO's met elke call area per band. TA VHF UHF: één QSO per band, de beste mode telt. Trans Tasman: ook VJ, VL en AX. WIA Remembrance: alleen QSO's tussen VK, ZL en P2, ook op 6 m, 2 m en 70 cm. |
| N19 | Volgnummers bij multi-op met Renfield komen sneller en gaan niet meer verloren. Not1MM keek maar één keer per seconde of er antwoord was, en vroeg niet opnieuw als een bericht op het netwerk verdween; wie snel F2 drukte zond dan het woord `REQUESTED` uit. Nu is het nummer er meestal binnen 0,2 seconde, wordt een aanvraag elke seconde herhaald (samen met Renfield-plus 0.5.2 kost dat geen nummers), en wacht een macro met het volgnummer tot het er is. Komt het na 3 seconden nog niet, dan zendt Not1MM niets uit en staat dat in het venster. Esc vergeet een wachtende macro. |
| N20 | De N1MM-pakketten (XML) maakt Not1MM met eigen code in plaats van met het pakket dicttoxml. De inhoud is hetzelfde. Reden: dicttoxml valt onder GPL versie 2 en mag niet samen met PyQt6 (GPL versie 3) in één programma. |
| N21 | Met flrig of rigctld wacht het venster niet meer op de radio. Stond het radioprogramma uit, dan stond Not1MM op Windows seconden stil bij het starten, bij F1, bij Esc en bij het veranderen van de CW-snelheid. Verbinden en opdrachten geven gebeurt nu op de achtergrond, in volgorde; Esc gaat voor. Een macro die de radio na 3 seconden nog niet heeft, wordt niet alsnog uitgezonden. Zonder verbinding klopt het radiolampje nu, en kun je frequentie en mode met de hand intypen. Het VFO-venster gebruikt dezelfde verbinding als het hoofdvenster. Sinds Not1MM 26.12.31 zit een deel hiervan in Not1MM zelf; flrig dat pas later start, wordt met deze patch ook gevonden. |
| N22 | Not1MM zoekt een draaiende BoltStation op de achtergrond. Op Windows kon dat het venster bij het starten en bij elke operatorwissel seconden ophouden. Wie geen BoltStation heeft, krijgt bij de eerste start ook geen vraag meer over spraakbestanden; komt BoltStation of BoltVoice er later bij, dan vindt Not1MM het vanzelf. Zelf een map kiezen, of de spraakbestanden uitzetten, kan met *File → BoltStation voice folder…*. |
| N23 | Verbinden met Renfield-plus via een VPN. Staat bij *Multicast Group* een gewoon IP-adres (of een computernaam) in plaats van 239.1.1.1, dan belt Not1MM via TCP in bij die pc. Valt de verbinding weg, dan logt Not1MM door, belt vanzelf opnieuw in en stuurt meteen wat nog niet bevestigd was. *Interface IP* werkt nu ook echt: multicast gaat via die netwerkkaart. |
| N24 | Storingen en correcties bij multi-op. QSO's die Renfield niet heeft bevestigd gaan vanzelf mee zodra Renfield er weer is, ook als Not1MM intussen opnieuw gestart is; dat geldt voor de laatste vier dagen, voor een ouder log blijft *Misc → Debug → Mark Contacts Dirty*. Zonder volgnummer van Renfield logt Not1MM niet meer met een leeg nummer: na 3 seconden vraagt het om zelf een nummer in te vullen, en dat nummer gaat ook de lucht in. Wijzig je een roepnaam in het log, dan worden land, continent, WPX-prefix, zone en punten opnieuw bepaald, behalve wat je zelf aanpast of ontvangen hebt; Renfield krijgt het ook. Het wolkje wordt nu altijd rood als Renfield weg is, niet alleen tijdens auto-CQ. |
| N25 | ADIF importeren loopt in 26.12.26 aan het eind vast, omdat het venster geen apart veld voor multipliers meer heeft. Deze patch toont de score op de nieuwe manier. |
| N26 | De licentie staat in `pyproject.toml` in de nieuwe schrijfwijze. De oude wordt na 18 februari 2027 niet meer ondersteund door setuptools, en dan zou het bouwen kunnen mislukken. |
| N27 | De eerste start met een nieuw log is sneller. Not1MM zette de lijst met 251 contesten regel voor regel op schijf; op een trage schijf bleef het programma daardoor een halve tot hele minuut stil staan. Nu gaat dat in één keer. Sloot je Not1MM tijdens dat wachten af, dan ontbraken er daarna contesten in dat log; ook dat kan niet meer. |
| N28 | De band staat in elk QSO. In 26.12.31 kreeg alleen het eerste QSO na een frequentiewijziging de band mee; elk volgend QSO op dezelfde frequentie kwam met band 0 in het log en in Renfield, en dan kloppen dupes, multipliers en score niet. Not1MM 27.1.1 vult de band zelf in bij het loggen; deze patch doet dat al tijdens het typen. |
| N29 | Kopie van de oude instellingen. Not1MM 26.12.31 zet radio, rotor en cluster om naar een nieuwe vorm die oudere versies niet kennen. Bij de eerste start blijven de oude instellingen bewaard als `data/not1mm-old.json`. Terug naar een oudere versie: sluit Not1MM en zet dat bestand terug als `data/not1mm.json`. De logboeken veranderen niet. |
| N30 | Alleen een test van Not1MM zelf (27.1.1): die liet een opdracht voor de WinKeyer achter, waardoor soms een andere test crashte. Aan het programma verandert niets. |

## Renfield (multi-op)

Renfield-plus hoeft maar op één pc te draaien: de master of een server. `install.ps1` installeert hem wel overal mee; dat kan geen kwaad.
Wil je op een pc alleen Renfield-plus, bv. als monitor bij N1MM: `.\scripts\install.ps1 -Renfield`.
De andere operator-pc's hebben genoeg aan Not1MM-plus: `.\scripts\install.ps1 -Not1MM`.
Op Windows zet `install.ps1` ook de firewall voor Renfield-plus goed. Uit de zip doe je dat met `firewall-renfield.cmd`; Windows vraagt dan om
toestemming. De regel geldt alleen voor eigen netwerken en VPN's.

- `renfield-plus.exe` — het scherm in een terminalvenster.
- `renfield-plus.exe --web 0.0.0.0 8000` — hetzelfde scherm als webpagina, voor iedereen op het LAN (en via
  je tailnet-router ook van buiten): `http://<pc>:8000`. Zonder `0.0.0.0` alleen op deze pc.
- `renfield-plus.exe --monitor 0.0.0.0 8100` — de contest-monitor: wereldkaart met gewerkte stations en
  grayline, score, rate per werkplek, operators (wie zit waar, sinds wanneer), banden per uur en de laatste QSO's: `http://<pc>:8100`. Kan samen
  met `--web` (bv. `--web 0.0.0.0 8000 --monitor 0.0.0.0 8100`).
  Met de knoppen bij *Tonen* (bovenin) zet je elk venster aan of uit. `http://<pc>:8100/kaart` toont alleen de
  kaart, schermvullend (handig voor een tweede scherm).
- `--interface 192.168.1.50` — gebruik de netwerkkaart met dit adres, als Not1MM-plus de server niet vindt op
  een pc met meer netwerken (LAN, wifi, VPN).
- `renfield-plus.exe --n1mm --monitor 0.0.0.0 8100` — luistert mee op een **N1MM Logger+**-netwerk (UDP-broadcast
  van N1MM) en toont dat in de monitor. Instellen in N1MM en testen:
  [N1MM-KOPPELEN.md](https://github.com/pe5jw/BoltStation/blob/main/contest/renfield/N1MM-KOPPELEN.md) (ook in de zip van Renfield-plus).
- De monitor kun je ook in het Renfield-scherm aan- en uitzetten met de toets `m` (of klik op *Monitor aan/uit*
  onderin). Zonder `--monitor` start hij dan op poort 8100, ook bereikbaar op het LAN.
- `renfield-plus.exe --demo` — de monitor met een nagespeelde PACC in CW en SSB (drie werkplekken, live QSO's erbij)
  op `http://localhost:8100`. Gebruikt een eigen map `data-demo`; je echte log blijft onaangeroerd.
- `renfield-plus.exe --vpn` (of de toets `v`) — laat ook Not1MM-plus-stations via een VPN toe, met TCP-poort 2239.
  Stations op hetzelfde LAN blijven gewoon multicast (239.1.1.1) gebruiken. Instellen: zie *Stations via een VPN* in de
  [handleiding](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/contest.md).

Na een herstart gaat Renfield-plus verder met de contest die liep, als het laatste QSO hooguit vier dagen oud is.
Staan er in dezelfde contest nog QSO's van een vorig jaar, dan meldt hij dat ze meetellen. Zonder netwerk start hij
gewoon en verbindt zodra het er is.

Dit is **renfield-plus**: het originele Renfield met een veiligere verwerking erbovenop.
- Een QSO wordt pas bevestigd als het echt is opgeslagen; anders stuurt Not1MM het vanzelf opnieuw.
- Kapotte of kwaadaardige pakketten op het LAN kunnen het log niet meer wissen of de server laten crashen.
- Twee operators die dezelfde call in dezelfde seconde loggen houden allebei hun QSO.
- Een bestaande database wordt bij de eerste start omgebouwd, met een back-up ernaast.
- Ook bij drukte bijhouden: 1.000 QSO's in 10 seconden worden allemaal opgeslagen en bevestigd, en het
  scherm blijft vlot, ook met 50.000 QSO's in het log (het origineel haalde er 111 van de 1.000).
- Logbestand: `data\renfield_plus.log` (meer detail met `RENFIELD_LOG_LEVEL=DEBUG`).
- `renfield-plus.exe --origineel` start het ongewijzigde Renfield op dezelfde data, voor als er iets mis lijkt.
- Not1MM hoeft hiervoor niet aangepast te worden.

Aanpassing (R1): alle data (`server_database.db`, exports) in `data\` naast het programma of in
`RENFIELD_HOME`.

Aanpassing (R2): PACC telt de multipliers zoals Not1MM-plus (N8): als Nederlands station elk DXCC-land
(ook PA) per band en mode, en bij UA8/9/0, CE, JA, LU, PY, VE, USA, VK, ZS en ZL elk call-gebied apart.
De score is punten × multipliers (Renfield rekende × (multipliers + 1)).

Aanpassing (R3): de contests ES Open, EU DX, Helvetia en Weekly RTTY laden weer (in het origineel
gaven ze een fout bij het kiezen, door een verkeerde import).

Aanpassing (R4): ARRL Field Day rekent volgens de regels (7 en 7.2): QSO-punten × de vermenigvuldiger
voor zendvermogen, uit de vermogenscategorie: HIGH (meer dan 100 W) × 1, LOW en QRP × 2. De × 5 voor
QRP op batterij of zonne-energie en de bonuspunten vul je zelf in op het ARRL-formulier. Het origineel
vermenigvuldigde met het aantal band-mode-combinaties.

Aanpassing (R5): PACC: de call-gebieden van VO en VY apart en alleen DXCC-landen, zelfde als N12.

Dupe-melding tussen werkplekken: Renfield-plus antwoordt nu ook in SSB goed als een andere werkplek het station al
heeft. Not1MM vraagt met `LSB` of `USB`, maar in het log staat `SSB`. Alleen de melding was fout, de score niet.

Cabrillo: spraak staat er als `PH` in, een lange lijst operators komt op meer `OPERATORS`-regels. Bij de PACC staat
bij meer werkplekken achter elk QSO het zendernummer (reglement 11.10): 0, 1, 2, ... op volgorde van de computernaam.
CQ WW CW, SSB en RTTY krijgen het zendernummer bij multi-one en multi-two. Bij multi-one is 0 het run-station en 1 het
multiplier-station: Renfield-plus neemt de pc met de meeste QSO's in Run als run-station. Bij multi-two gaat het op
volgorde van de computernaam. Bij het opslaan staat in het venster van Renfield welke pc welk nummer kreeg.
Volgnummers staan bij de PACC als `001` in het log. Vul in Not1MM je adres in, want de PACC vraagt dat in de kop.

Loganalyse (Renfield-plus 0.7.0): zet de monitor aan (toets `m`) en klik op *Analyse*, of open
`http://localhost:8100/analyse`. De pagina werkt zonder internet en ververst elke 5 seconden, tijdens en na de contest.
Je ziet per uur, operator, werkplek en band de QSO's, punten en nieuwe multipliers, de actieve tijd, het beste uur,
Run of S&P, dubbele QSO's en bandwissels, wie wanneer werkte en welke werkplek 30 minuten of langer stil was. Een
multiplier telt bij wie hem als eerste werkte. Het gaat over het eigen team; om met andere stations te vergelijken kun
je het ADIF- of Cabrillo-bestand openen in [SH6](https://s53m.com/SH6/).

ADIF (Renfield-plus 0.6.0): druk in het Renfield-scherm op `a` voor één `.adi`-bestand met de QSO's van alle
werkplekken. Het komt in de map `data` van Renfield-plus, net als de Cabrillo (toets `c`). Per QSO staan erin: tijd, station, eigen call,
operator, band, frequentie, mode, rapporten, uitwisseling, contest, land, zone en de locator als die er is. Computernaam,
zendernummer (zoals in de Cabrillo), Run of S&P en punten staan in eigen velden (`APP_RENFIELD_COMPUTER`,
`_TRANSMITTER`, `_RUN` en `_POINTS`); andere programma's kunnen die overslaan. Een station dat op twee werkplekken dubbel
is gewerkt heeft de tweede keer 0 punten. De operator klopt alleen als iedereen bij een wissel Ctrl+O of `OPON` gebruikt.
De Cabrillo blijft het bestand om in te sturen; de ADIF is voor analyse en andere logprogramma's.

Alleen N1MM en geen Not1MM (Renfield-plus 0.9.0): met `i` lees je de ADIF-export van N1MM in om gemiste QSO's aan te
vullen, met `s` geef je je locator en vermogen op. Zie
[N1MM-KOPPELEN.md](https://github.com/pe5jw/BoltStation/blob/main/contest/renfield/N1MM-KOPPELEN.md).

## Broncode en licentie

Not1MM en Renfield: © Michael Bridak (K6GTE) en bijdragers, GNU GPL v3 of later. De patches en Renfield-plus zijn van
PE5JW en vallen onder dezelfde licentie. Not1MM-plus bevat PyQt6 (alleen GPL v3), dus dat programma als geheel valt onder
GPL v3. Je mag beide programma's gebruiken, aanpassen en doorgeven, als je de licentie en de broncode meegeeft.

- `LICENSE-….txt`: de licentietekst. `BRON.txt`: versie, commit en bouwdatum.
- `THIRD-PARTY-NOTICES.txt`: alle onderdelen van derden in het programma, met hun licenties.
- De volledige broncode staat bij elke release als `…-boltstation-source.tar.gz`, en in
  [pe5jw/BoltStation](https://github.com/pe5jw/BoltStation) (map `contest/`, bouwstappen in
  `.github/workflows/contest.yml`).

Dit is geen officiële release van Not1MM of Renfield; meld problemen met deze builds bij BoltStation, niet bij K6GTE.

## BoltCluster

BoltCluster hoort ook bij de BoltContestSuite: een los programma dat DX-spots van een DX-cluster, het RBN of een skimmer op je LAN filtert en via TCI in het BoltStation-spectrum zet. Uitleg:
[boltcluster/LEES-MIJ.md](https://github.com/pe5jw/BoltStation/blob/main/contest/boltcluster/LEES-MIJ.md).
