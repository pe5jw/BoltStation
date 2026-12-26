# Renfield-plus koppelen aan een N1MM Logger+-netwerk

**Nederlands** · [English](https://github.com/pe5jw/BoltStation/blob/main/contest/renfield/N1MM-KOPPELEN.en.md) · [Deutsch](https://github.com/pe5jw/BoltStation/blob/main/contest/renfield/N1MM-KOPPELEN.de.md)

Met deze koppeling luistert Renfield-plus mee op een multi-op-netwerk van N1MM Logger+. Je hebt er
één extra pc voor nodig, of één van de N1MM-pc's zelf. Op die pc krijg je de contest-monitor
(kaart, grayline, rates per werkplek, operators, banden per uur), realtime en voor het hele team.

N1MM stuurt elk contact via UDP naar Renfield-plus: nieuw, gewijzigd en gewist. Daarnaast stuurt het
de stand van elke radio: band, mode en operator. Renfield-plus luistert alleen en stuurt niets terug,
dus het N1MM-netwerk zelf verandert niet. Het logboek dat je inzendt komt gewoon uit N1MM.

## 1. Renfield-plus starten

Op de pc die de monitor draait, in de map `C:\BoltStation\renfield-plus`:

```
renfield-plus.exe --n1mm --monitor 0.0.0.0 8100
```

Makkelijker: het script `snelkoppelingen` in die map maakt in het Startmenu **Renfield-plus (N1MM)**, met
precies deze opties.

- `--n1mm` luistert op UDP-poort **12060**, op alle netwerkkaarten. Een andere poort geef je op met
  `--n1mm 12070`.
- `--monitor 0.0.0.0 8100` maakt de monitor bereikbaar voor het hele LAN op
  `http://<deze-pc>:8100`. Laat je `--monitor` weg, dan start de monitor alleen op deze pc
  (`http://127.0.0.1:8100`).
- In het Renfield-scherm verschijnt: *N1MM: luistert op UDP 0.0.0.0:12060 …*

**Windows Firewall.** De eerste keer vraagt Windows of Renfield-plus het netwerk op mag. Kies
*Privé netwerk* en *Toegang toestaan*. Heb je die vraag gemist, voer dan als beheerder uit:

```
netsh advfirewall firewall add rule name="Renfield-plus N1MM" dir=in action=allow protocol=UDP localport=12060
netsh advfirewall firewall add rule name="Renfield-plus monitor" dir=in action=allow protocol=TCP localport=8100
```

**IP-adres opzoeken.** Typ `ipconfig` in een opdrachtprompt en noteer het *IPv4-adres* van de
netwerkkaart van het contestnetwerk, bijvoorbeeld `192.168.1.50`. Geef deze pc liefst een vast
IP-adres of een vaste DHCP-reservering, dan hoef je N1MM niet bij elke contest aan te passen.

## 2. N1MM Logger+ instellen (op elke N1MM-pc)

1. Open in het hoofdvenster (Entry Window) het menu **Config** en kies
   **Configure Ports, Mode Control, Winkey, etc…**
2. Ga naar het tabblad **Broadcast Data**.
3. Vink **Contacts** aan en vul ernaast het adres van de Renfield-pc in, met de poort:
   `192.168.1.50:12060`
4. Vink **Radio** aan, met hetzelfde adres `192.168.1.50:12060`. Dit is niet verplicht, maar dan
   ziet de monitor een operatorwissel (Ctrl+O / OPON) of een bandwissel meteen, en niet pas bij het
   volgende QSO.
5. De overige vinkjes (Score, Spots, Lookup enz.) zijn niet nodig.
6. Klik op **OK**.

Stuurt N1MM al gegevens naar een ander programma, bijvoorbeeld een scoreboard of een logbridge?
Zet de adressen dan met een spatie ertussen in hetzelfde vak:
`127.0.0.1:12060 192.168.1.50:12060`

Draait Renfield-plus op dezelfde pc als N1MM, dan gebruik je `127.0.0.1:12060`. Luistert daar al een
ander programma op poort 12060, kies dan een andere poort voor Renfield-plus. Bijvoorbeeld
`--n1mm 12070` in Renfield en `127.0.0.1:12070` in N1MM.

**Waarom op elke pc?** Elke N1MM-pc stuurt de contacten die op die pc gelogd worden. Zet je de
broadcast op alle pc's aan, dan mis je niets, ook niet als er één pc uitvalt. Elk contact heeft in
N1MM een uniek ID. Komt hetzelfde contact van twee pc's binnen, dan bewaart Renfield-plus het één
keer.

## 3. Werkplekken, operators en contest

- **Werkplek.** De monitor gebruikt de computernaam (NetBIOS-naam) van de N1MM-pc als naam van de
  werkplek. Geef je pc's herkenbare namen, zoals `RUN`, `MULT` of `TENT`, dan lees je de monitor
  makkelijker.
- **Operator.** De operator komt uit N1MM: wissel met **Ctrl+O** of typ `OPON` in het callveld. De
  monitor toont per werkplek wie er zit en sinds wanneer, en per operator het aantal QSO's en de rate.
- **Contest.** Renfield-plus volgt de contest die in N1MM openstaat. `CQWWCW` wordt bijvoorbeeld
  `cq_ww_cw`, `CQWPXSSB` wordt `cq_wpx_ssb` en `ALLASIACW` wordt `aadx_cw`. In het Renfield-scherm zie je welke contest gekozen
  is. Kent Renfield-plus de N1MM-naam niet, dan meldt het *geen Renfield-contest voor …*. Kaart,
  rates en operators werken dan wel, maar de score niet. Geef de contest dan zelf op voordat je start:

  ```
  set RENFIELD_N1MM_CONTEST=cq_ww_cw
  renfield-plus.exe --n1mm --monitor 0.0.0.0 8100
  ```

## 4. Belangrijk om te weten

- **Start Renfield-plus vóór de contest.** N1MM stuurt een contact één keer, op het moment dat het
  gelogd wordt. QSO's van vóór de start van Renfield-plus komen niet vanzelf binnen.
- **QSO's gemist?** Maak in N1MM een ADIF-bestand van de contest (menu **File**, bij **Export**), zet het op de Renfield-pc en druk
  in Renfield-plus op `i`. Plak het pad van het bestand en druk op Enter. Alleen de QSO's die ontbreken komen erbij, dus je
  kunt dit ook tijdens de contest doen, en vaker. Staat het bestand in de map `data` van Renfield-plus, dan is het pad al ingevuld.
- **Locator en vermogen.** N1MM stuurt die niet mee. Druk één keer op `s` en vul ze in: dan sta je op de juiste plek op de
  kaart, en klopt de score in contests waar het vermogen meetelt (zoals Stew Perry).
- **Herstart?** Renfield-plus gaat verder met de contest die liep; kaart en score staan er meteen weer.
- **Zelfde contest als vorig jaar?** De oude QSO's tellen dan mee. Renfield-plus waarschuwt daarvoor: bewaar het
  oude log (`c` en `a`) en maak de database leeg met `R`.
- Een gewijzigd contact (call verbeterd, band aangepast) en een gewist contact neemt Renfield-plus
  direct over.
- Renfield-plus bewaart alles in zijn eigen database (`data\server_database.db`). Daardoor werkt de
  ADIF-export (toets `a`) ook op de QSO's uit N1MM.

## 5. Testen zonder contest

Je kunt de koppeling testen zonder dat N1MM draait. Op een willekeurige pc in het netwerk start je:

```
renfield-plus.exe --n1mm-test 192.168.1.50
```

Dit speelt drie N1MM-pc's na (RUN, MULT, TENT) in CQ WW CW. Er zitten operatorwissels in, af en toe
een verbeterd of gewist contact, radio-informatie, en contacten die door een tweede pc nog eens
worden doorgestuurd. Op dezelfde pc als Renfield-plus is het gewoon `renfield-plus.exe --n1mm-test`.
Stoppen doe je met Ctrl+C.

De proef-QSO's gaan vanzelf weg: zodra de echte N1MM iets stuurt, of als je Renfield-plus opnieuw start.

## Komt er niets binnen?

1. Zie je in het Renfield-scherm *N1MM: luistert op UDP …*? Zo niet, dan staat er waarom niet. Vaak
   gebruikt een ander programma de poort al; er staat dan bij welke poort je kunt nemen.
2. Draai `renfield-plus.exe --n1mm-test <ip>` vanaf een N1MM-pc. Komt er dan wel iets binnen, kijk
   dan nog eens naar de instelling in N1MM (stap 2). Komt er niets binnen, controleer dan de firewall
   op de Renfield-pc en het IP-adres.
3. Controleer of het adres in N1MM een **dubbele punt** voor de poort heeft (`192.168.1.50:12060`)
   en geen spatie.
