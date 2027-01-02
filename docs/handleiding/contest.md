# Handleiding contesten met Not1MM-plus en Renfield-plus

**Nederlands** · [English](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/contest.en.md) · [Deutsch](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/contest.de.md)

**Not1MM-plus** is de logger: elke operator heeft er een. **Renfield-plus** is de server voor een team; je hebt
hem niet nodig als je alleen werkt. Beide zijn aangepaste versies van programma's van K6GTE.
De nieuwste versie van deze handleiding staat op
[GitHub](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/contest.md). Wat er precies is aangepast,
staat in [LEES-MIJ.md](https://github.com/pe5jw/BoltStation/blob/main/contest/LEES-MIJ.md).

## 1. Installeren

Pak de zips uit in één map, naast of in de BoltStation-map. Alles wat een programma opslaat komt in de map
`data` ernaast. Bijwerken is de nieuwe versie eroverheen uitpakken; `data` blijft staan.

Het script `snelkoppelingen` maakt snelkoppelingen. Het zit in het pakket van BoltStation, Not1MM-plus en Renfield-plus. **BoltContest** opent BoltStation,
BoltCluster en Not1MM-plus in één keer. **BoltMMContest** (multi-op) start eerst Renfield-plus in een eigen venster, met de
monitor in de browser. Laat het venster van Renfield-plus open: dat is de logserver. **BoltTest** start ook BoltTRXsim en BoltSimBridge.

De iconen herken je zo: Not1MM-plus heeft groene logregels achter de bliksem, Renfield-plus rode vleermuisvleugels en
BoltCluster een blauwe ring van spots.

## 2. Not1MM-plus instellen

1. Start eerst BoltStation, daarna Not1MM-plus. Vul je stationsgegevens in, ook je adres: sommige contesten
   vragen dat in het log.
2. Kies **File → Setup BoltStation (local)**. Dat zet radio, CW en spraak goed. Vraagt hij of TCI aan mag,
   zeg dan ja en herstart daarna één keer de engine (tray-icoon van BoltStation).
3. Kies **File → New Contest** en vul categorie en uitwisseling in.
4. Nederlands: menu *Language → Nederlands*.

Draait BoltCluster, dan verbindt het clustervenster vanzelf en vult de bandmap zich.

### Zonder BoltStation: een andere transceiver

Not1MM-plus werkt ook met een gewone transceiver, via **flrig** of **rigctld** (Hamlib). Start dat programma eerst en
controleer dat het de radio bestuurt. Daarna in *File → Configuration Settings*:

| Tabblad | Instellen |
|---|---|
| CAT | Kies *flrig* (poort 12345) of *rigctld* (poort 4532), met adres `127.0.0.1` als het op dezelfde pc draait |
| CW | *CAT* laat de radio zelf seinen; voor een WinKeyer: *Winkeyer (serieel)* stuurt hem rechtstreeks aan via een COM-poort (sinds Not1MM 27.1.1), *Winkeyer (RPC)* via het programma PyWinkeyer |
| Sound | De geluidskaart waarmee spraakmacro's naar de radio gaan |

RTTY zenden en ontvangen gaat dan met fldigi.

Valt de verbinding met de radio weg, dan wordt het radiolampje rood en kun je gewoon doorloggen: typ de frequentie in kHz
of de mode in het callveld. Not1MM-plus verbindt vanzelf opnieuw.

BoltVoice zet zijn opnames zonder BoltStation in de map van de operator in Not1MM-plus; vul in BoltVoice je roepnaam in.
In BoltCluster werkt *alleen de band van de radio* niet zonder TCI; kies daar zelf de banden.

## 3. Werken

| Toets | Wat |
|---|---|
| F1 – F12 | Macro's |
| Ctrl+R | Wisselen tussen Run en S&P |
| Esc | Velden wissen; stopt ook RTTY en een macro die op een volgnummer wacht |
| Ctrl+W | Velden wissen |
| PgUp / PgDn | CW sneller of langzamer |
| Pijl omhoog / omlaag | Volgende spot in de bandmap |
| Ctrl+= | Loggen zonder te zenden (bij ESM) |
| Ctrl+O | Operator wisselen |

In het callveld kun je ook een mode typen (`CW`, `SSB`, `RTTY`), of `OPON` om van operator te wisselen; sluit af met
een spatie. **ESM** (Enter doet de volgende stap) zet je aan bij *Options*.

**Macro's.** CW-macro's horen bij de contest en zijn voor alle operators gelijk. In spraak speelt `[f1]` tot en met
`[f8]` de spraakgeheugens van BoltStation. Een call of volgnummer (`{HISCALL}`, `{SNT}`) wordt gespeld uit losse
letters; maak die in BoltStation met *DVK → Letters en cijfers maken*. Voorbeeld: `{HISCALL} [f2] {SNT}`.

**RTTY** maakt de engine van BoltStation zelf. Ontvangen doe je in het Decoder-venster of met fldigi.

## 4. Met een team

### Eén keer instellen

1. Zet Renfield-plus op één pc in hetzelfde netwerk en start `renfield-plus`.
2. Zet op elke logger-pc bij *File → Configuration Settings → Group* **Connect to server** aan. Het servericoon wordt groen
   zodra de server gevonden is, en blauw op de master.
3. Zet op precies één pc ook **Be the master** aan. Die vertelt de server welke contest het is.
4. Kies in de contestinstellingen op elke pc operator **MULTI-OP** en een zendercategorie die niet *ONE* is. Alleen
   dan deelt de server volgnummers uit en controleert hij dubbele stations over alle pc's.
5. Geef de pc's een herkenbare naam. De computernaam is de naam van de werkplek.
6. Maak een paar proef-QSO's op elke pc en kijk of ze in Renfield-plus verschijnen. Wis ze voor de contest: `R` in
   Renfield-plus maakt de database leeg.

Komt er niets aan, kijk dan naar de firewall. Op Windows zet BoltStation die goed voor alle programma's, met *Instellingen → Web → alle poorten openzetten*. Zonder BoltStation op die pc: `firewall-renfield.cmd` in de map van Renfield-plus. De programma's praten via multicast (239.1.1.1, UDP 2239), en dat gaat
niet over een VPN of een gastnetwerk. Voor een station op afstand is er de volgende paragraaf.

### Stations via een VPN

Een station op afstand belt met TCP in bij Renfield-plus. De stations op het eigen netwerk blijven op multicast; dat
kan door elkaar.

1. **Op de Renfield-pc:** druk op `v` (of start met `--vpn`). Renfield-plus onthoudt dit. Er is geen lijst met
   IP-adressen nodig. De firewall moet TCP-poort 2239 doorlaten:
   - `install.ps1` controleert dat op Windows en voegt de regel zelf toe.
   - Heb je de zip uitgepakt, dubbelklik dan op `firewall-renfield.cmd` in de map van Renfield-plus.
   - Op Linux met ufw: `sudo ufw allow 2239/tcp`. Zonder firewall hoef je niets te doen.
2. **Op het station:** vul bij *File → Configuration Settings → Group* bij **Multicast Group** het IP-adres van de
   Renfield-pc in, laat de poort op 2239 staan en zet **Connect to server** aan.
3. Het servericoon wordt groen. Renfield-plus meldt welk station er verbonden is en zet de namen bovenin.

Welk adres je invult, hangt af van de VPN:

| Verbinding | Adres op het station |
|---|---|
| Tailscale op de Renfield-pc | het 100.x-adres van die pc |
| Tailscale via een router (subnet router) | het gewone LAN-adres van de Renfield-pc, bv. 192.168.8.x |
| Bolttunnel | `127.0.0.1` |

- **Via een router:** op een Linux-station moet je één keer `sudo tailscale set --accept-routes` doen. Het netwerk
  waar het station staat, mag niet dezelfde adressen gebruiken als het netwerk van Renfield.
- **Bolttunnel:** zet in `start-server.bat` `Renfield:2239` bij `SERVER_TUNNELS` en `Renfield:2239:2239` bij
  `CLIENT_TUNNELS`. Draait de Bolttunnel-server op een andere pc dan Renfield-plus, gebruik dan
  `Renfield:2239:<IP van de Renfield-pc>:2239`. Geef elk station een eigen `HOSTNAME`.
- **Computernaam:** geef elke pc een eigen naam. Renfield-plus herkent stations daaraan, niet aan het IP-adres.
- **Valt de verbinding weg:** log gewoon door. Not1MM-plus belt vanzelf opnieuw in en stuurt na wat ontbreekt.
- **Beveiliging:** Renfield-plus neemt alleen verbindingen aan van eigen netwerken en VPN's. Er is geen wachtwoord en
  de versleuteling komt van de VPN, dus zet poort 2239 in je router nooit open naar internet.
- Dit werkt alleen met Not1MM-plus en Renfield-plus. Het originele Not1MM kan op het eigen netwerk gewoon meedoen.

### Poort 2239 is gereserveerd

Meldt Renfield-plus na `v` dat Windows de poort heeft gereserveerd (oudere versies: *WinError 10013*), dan heeft
Hyper-V, WSL of Docker een reeks poorten gepakt waar 2239 in valt. Het is niet de firewall. Open PowerShell **als
administrator** en voer dit één keer uit:

```
net stop winnat
netsh int ipv4 add excludedportrange protocol=tcp startport=2239 numberofports=1
net start winnat
```

Daarna mag Windows 2239 niet meer uitdelen en kan Renfield-plus hem gewoon openen, ook na een herstart. De eerste regel
onderbreekt even het netwerk van WSL, Docker en virtuele machines. Lukt het toevoegen niet, herstart de pc dan en
voer de drie regels meteen daarna uit.

### Dezelfde spots op elke pc

Laat één BoltCluster de spots van internet halen en start op elke logger-pc een eigen BoltCluster die alleen naar die ene
kijkt. Dan is er één verbinding met internet, en houdt iedere operator eigen filters en spots in het spectrum. Zo stel je het in:
[BoltCluster, centraal en lokaal](https://github.com/pe5jw/BoltStation/blob/main/contest/boltcluster/LEES-MIJ.md#meer-stations-centraal-en-lokaal).

### Tijdens de contest

- **Operatorwissel:** altijd met Ctrl+O of `OPON`. Alleen dan kloppen de cijfers per operator, en gaan de
  spraakopnames van de nieuwe operator mee. Heeft die geen eigen opnames, dan meldt Not1MM-plus dat en klinken
  de gewone opnames.
- **Volgnummers** komen van de server, meestal binnen 0,2 seconde. Een macro met een volgnummer wacht daarop.
  Is er na 3 seconden geen nummer, dan zendt en logt Not1MM-plus niets en staat dat in het venster. Typ dan zelf
  een nummer in het vak voor het gegeven nummer; dat wordt uitgezonden en gelogd. Renfield-plus kent die nummers
  niet, dus spreek per werkplek een eigen reeks af, bijvoorbeeld vanaf 2001 en vanaf 3001.
- **Valt de server weg?** Log gewoon door. Not1MM-plus houdt alles ook zelf bij en stuurt onbevestigde QSO's
  vanzelf na zodra de server er weer is, ook als je Not1MM-plus intussen opnieuw hebt gestart. Alleen een QSO dat
  je tijdens de storing wist, moet je na zo'n herstart ook in Renfield-plus wissen.
- **Verkeerde roepnaam gelogd?** Wijzig hem in het logvenster. Land, multiplier en punten gaan mee, ook in
  Renfield-plus.

### Toetsen in Renfield-plus

| Toets | Wat |
|---|---|
| `h` | Help: toetsen, nieuwe contest starten, log opslaan en insturen, problemen oplossen (ook `?` of `F1`) |
| `m` | Contest-monitor aan of uit |
| `v` | Stations via een VPN toelaten of niet |
| `c` | Cabrillo opslaan, om in te sturen |
| `a` | ADIF opslaan, voor je logboek en analyse |
| `i` | ADIF van N1MM inlezen: vult gemiste QSO's aan |
| `s` | Eigen locator en vermogen, als er geen Not1MM-plus meedoet |
| `R` | Database leegmaken, na een vraag; de volgnummers beginnen dan ook weer vooraan |
| `q` | Stoppen |

`R` is een hoofdletter. Druk hem niet tijdens de contest.

## 5. Meekijken: de contest-monitor

Zet hem aan met `m`, of start met `renfield-plus --monitor 0.0.0.0 8100`. Open daarna op elke pc, tablet of tv in
het netwerk `http://<server>:8100`. De pagina leest alleen en heeft geen internet nodig.

| Adres | Wat je ziet |
|---|---|
| `/` | Score, rate, verwachte eindscore, wereldkaart met grayline, werkplekken, operators, banden per uur |
| `/kaart` | Alleen de kaart, schermvullend |
| `/analyse` | Analyse van het lopende log |

De kaart kun je per band en mode filteren. Met de knoppen bij *Tonen* zet je vensters aan of uit. De monitor
waarschuwt als een werkplek 15 minuten stil is of als twee werkplekken op dezelfde band en mode zitten.

**Analyse** ververst elke 5 seconden en laat per uur, operator, werkplek, band en mode zien: QSO's, punten, nieuwe
multipliers, actieve tijd, beste uur, Run of S&P, dubbele QSO's en bandwissels. Je ziet ook wie wanneer werkte en
waar pauzes van 30 minuten of langer zaten. Een multiplier telt bij wie hem als eerste werkte.

Wil je eerst rondkijken, start dan `renfield-plus --demo`. Dat speelt een PACC na in een eigen datamap.

Werkt je team met **N1MM Logger+**, dan kan de monitor daarop meeluisteren:
[N1MM koppelen](https://github.com/pe5jw/BoltStation/blob/main/contest/renfield/N1MM-KOPPELEN.md).

## 6. Na de contest

**Alleen:** *File → Generate Cabrillo ASCII* en *File → Generate ADIF* in Not1MM-plus.

**Met een team:** druk in Renfield-plus op `c` en `a`. De bestanden komen in de map `data` van Renfield-plus.

- De **Cabrillo** stuur je in. Bij de PACC staat bij meer werkplekken het zendernummer achter elk QSO; bij CQ WW
  gebeurt dat bij multi-one en multi-two. Het venster meldt welke pc welk nummer kreeg. Bij multi-one krijgt de
  pc met de meeste Run-QSO's nummer 0. Klopt dat niet, pas het dan aan voor je instuurt.
- Kijk de kop na: categorie, club, operators en adres.
- De **ADIF** bevat ook operator, werkplek, Run of S&P en punten per QSO. Vergelijken met andere stations kan door
  het bestand te openen in [SH6](https://s53m.com/SH6/).
- Bewaar een kopie van `data`.

**Scores.** De telling is met een [simulator](https://github.com/pe5jw/BoltStation/blob/main/contest/simulator/README.md)
nagerekend tegen de reglementen. Bonuspunten die je op een formulier invult, zoals bij ARRL Field Day, zitten er niet
in. De uitslag van de organisatie telt.

## 7. Problemen

| Wat je ziet | Probeer |
|---|---|
| Geen spraak | Staan de opnames in BoltStation, en is de juiste operator gekozen? *File → BoltStation voice folder…* wijst de map aan |
| Not1MM-plus vindt BoltStation niet | Draait BoltStation, en staat TCI aan? Kies opnieuw *Setup BoltStation (local)* |
| Radiolampje rood (flrig of rigctld) | Draait dat programma, en kloppen adres en poort op het tabblad *CAT*? |
| Volgnummer blijft uit | Staat *Connect to server* aan, is er één master, en is de categorie MULTI-OP? |
| Score in Renfield-plus blijft 0 | Is de master-pc verbonden en staat daar de juiste contest open? |
| Station via een VPN verbindt niet | Staat `v` aan in Renfield-plus, laat de firewall TCP 2239 door, en staat bij *Multicast Group* het juiste adres? |
| Renfield-plus meldt dat poort 2239 niet lukt | Zie *Poort 2239 is gereserveerd* in hoofdstuk 4 |
| Er lijkt iets mis met Renfield-plus | `renfield-plus --origineel` start het ongewijzigde Renfield op dezelfde data. Logbestand: `data\renfield_plus.log` |

Meld problemen bij [BoltStation](https://github.com/pe5jw/BoltStation/issues), niet bij K6GTE.
