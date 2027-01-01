# Handleiding BoltStation

**Nederlands** · [English](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/boltstation.en.md) · [Deutsch](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/boltstation.de.md)

BoltStation bedient een Hermes-Lite 2 (HL2). Deze handleiding volgt de volgorde waarin je het programma
leert kennen. Alles draait op je eigen pc; wat internet gebruikt staat uit tot je het zelf aanzet.
De nieuwste versie staat op [GitHub](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/boltstation.md).

## 1. Eerste start

1. Pak de download uit, bijvoorbeeld in `C:\BoltStation` of `/opt/boltstation`, en start `start.cmd`
   (Windows) of `./start.sh` (Linux). Waarschuwt Windows voor een onbekende uitgever, kies dan
   *Meer info → Toch uitvoeren*.
2. De eerste keer bereidt de engine de DSP voor (FFTW). Dat is eenmalig na een nieuwe installatie of
   update; je ziet de voortgang in beeld.
3. Klik op **Zoek HL2** en daarna op **Verbind**. Zit de radio in een ander subnet, bijvoorbeeld via een
   VPN, vul dan het IP-adres in en klik op **Probe**.
4. Vul bij **Instellingen → Station** je roepnaam, locator, naam en woonplaats in. Macro's, het log en
   WSPR gebruiken die.
5. Kies bij **Instellingen → Audio** je luidspreker en microfoon.

Taal (Nederlands, Engels, Duits) en kleurthema kies je bij **Instellingen → Weergave**.

**Bijwerken:** pak de nieuwe versie uit over de oude. De map `data` blijft staan. Een kopie van `data` is
een volledige back-up.

## 2. Het TRX-scherm

| Wat | Hoe |
|---|---|
| Afstemmen | Muiswiel op een cijfer van de VFO, of klikken en wielen in het spectrum |
| Grotere stap | Shift + muiswiel in het spectrum |
| Frequentie typen | Dubbelklik op de VFO: `7.074` is MHz, `7074` is kHz |
| Filter breder of smaller | Sleep de filterrand in het spectrum |
| Notch zetten of weghalen | Rechtsklik in het spectrum; Alt + muiswiel erop verandert de breedte |
| Split | Knop **SPLIT**, of Shift + klik in het spectrum op je zendfrequentie. De rode streep kun je slepen |
| Schuif terugzetten | Dubbelklik op de schuif |
| Venster verschalen | Slepen; de inhoud schaalt mee. Ctrl + muiswiel zoomt, Ctrl 0 zet terug |

**Compact of uitgebreid.** Bij *Weergave → Hoofdscherm* kies je of band, mode, filter, AGC en stap als één
regel staan die je openklapt, of altijd zichtbaar zijn. Achter *stap* staan **NR** (met ANF) en **NB** (met SNB):
klik erop voor dezelfde opties als bij *Instellingen → DSP*. De knop is geel als er iets aan staat.

**Spectrummenu.** Onder het tandwiel (compact) of naast het spectrum (uitgebreid) staan zoom, notch, spots en:

- **vloer** en **top**: onder- en bovenkant van spectrum en waterval in dB. **Auto** zet de vloer net onder
  de ruis, **volg** houdt hem daar.
- **waterval**: snelheid, van 10 tot 300%.

Kleuren van waterval en spectrumlijn staan bij *Weergave*. Op een trage computer helpt daar de stand
**Zuinig**: minder beelden per seconde en minder rekenwerk.

**Zenden.** MOX en TUNE zitten op het TRX-scherm. Bovengrens van de drive en het tune-vermogen staan bij
*Instellingen → Hardware*. Bij *Bandplan (zendcontrole)* op dezelfde pagina kies je hoe streng de engine
controleert waar je mag zenden.

**MON** laat je tijdens zenden je eigen zendaudio horen, zoals die de lucht in gaat. Ernaast staat hoeveel
milliseconden vertraging er tussen je stem en de zender zit.

**PureSignal** maakt je zendsignaal schoner: BoltStation meet het terug en vervormt het vooraf, zodat er minder
splatter naast je signaal komt. Zet het aan met **PS** naast MON (alleen als je niet zendt). De knop wordt groen
zodra er een correctie is. De eerste keer:

1. Sluit een dummyload aan of kies een vrije frequentie, en zet de drive zoals je normaal zendt.
2. Open *Instellingen → PureSignal*, zet PureSignal aan en start de **tweetoontest**. Die zendt hooguit 20 seconden.
3. Wacht tot er *corrigeert* staat en de balk *terugkoppeling* in het omrande vak zit. Daarna kun je gewoon zenden.

Een externe eindtrap valt buiten de meting, tenzij je daarvan een sterk verzwakt signaal naar de ontvanger terugvoert.

## 3. Geluid en ruis

- **Instellingen → Audio:** apparaten, equalizer voor ontvangen en zenden, CFC (compressor) en Leveler.
- **Vertraging** (op dezelfde pagina) toont per stap waar de tijd blijft. De knop **zenden: lage
  vertraging** zet het zendfilter en de CFC op snelle waarden. Uitleg:
  [vertraging.md](https://github.com/pe5jw/BoltStation/blob/main/docs/vertraging.md).
- **Instellingen → DSP:** ruisonderdrukking. NR1 is licht, NR2 is de gewone keuze voor SSB, NR3 en NR4
  werken anders op dezelfde ruis, en **NNR** gebruikt een neuraal netwerk voor spraak of CW. *Premium* klinkt
  iets schoner dan *Standard* en kost ongeveer twee keer zoveel rekenkracht. Verder NB en SNB tegen
  pulsstoring en ANF tegen fluittonen.
- **Extra audio in/uit** (Audio) stuurt geluid naar een ander programma via een virtuele kabel.

## 4. Decoders

Het venster **Decoder** heeft een tabblad per mode:

| Tabblad | Goed om te weten |
|---|---|
| CW | *Klassiek* is direct; *DeepCW* is beter bij zwakke signalen en loopt ongeveer 2 seconden achter |
| RTTY | *Klassiek*, *slim* of *diep* (DeepRTTY, alleen 45,45 Bd met 170 Hz shift). De engine maakt de RTTY bij zenden zelf |
| PSK | PSK31, 63, 125 en QPSK31. Klik op een signaal om het te kiezen |
| Hell | Feld Hell, Slow Hell, x5, x9, FSK Hell en Hell 80 |
| SSTV | Start vanzelf op de VIS-kop. Beelden komen in `data/sstv`; sleep een plaatje erin om te zenden |
| WSPR | Ontvangen en zenden, volledig lokaal. De pc-klok moet op een seconde kloppen |
| FT8/FT4 | Start een WSJT-X dat je zelf hebt geïnstalleerd en stelt het in. QSO's komen vanzelf in het log |
| Analyse | Opnemen, afspelen en **Herken signaal** voor onbekende signalen |

Dubbelklik op een call in de ontvangen tekst om hem in het log te zetten. Esc stopt het zenden.

**Klok controleren:** *Instellingen → Koppelingen → Tijd (NTP)*. Dat staat uit, want het maakt verbinding met
een tijdserver. Het adres van je eigen router mag ook, als die tijd aanbiedt.

## 5. Macro's en spraakgeheugens

- **Instellingen → Macro's:** teksten voor CW, RTTY, PSK, Hell en het log. `{MYCALL}`, `{CALL}`, `{RST}` en
  dergelijke worden ingevuld. Per mode kun je ze exporteren en importeren.
- **Instellingen → DVK:** spraakgeheugens F1 tot en met F8. Klik op **● opnemen**, laad een WAV of MP3, of
  laat de tekst uitspreken met **tekst…** (Piper; eenmalig downloaden, daarna offline).
- **Operator** (op de DVK-pagina): bij meer operators heeft ieder zijn eigen opnames. Wat iemand niet zelf
  heeft, komt uit de gewone opnames. Not1MM-plus wisselt mee bij Ctrl+O of `OPON`.
- **Letters en cijfers maken** geeft Not1MM-plus de losse letters om roepnamen en nummers uit te spreken.

Let bij Piper op de licentie die bij elke stem staat: stemmen met *CC BY-NC* zijn alleen voor
niet-commercieel gebruik.

## 6. Geheugens

*Instellingen → Geheugen* bewaart frequentie, mode en filter. Filter de lijst op groep, band en mode en
klik op een kolomkop om te sorteren. Met vinkjes verplaats, exporteer of wis je er meer tegelijk. Laden kan
**erbij** of **vervangen per band en mode**, ook uit een CSV van Zeus of CHIRP.

## 7. Log

Het venster **Log** houdt een gewoon logboek bij, of een contest voor één operator. Maak er een met
**nieuw log / contest**. In een contest doet **Enter** de volgende stap (in Run: CQ, uitwisseling, loggen en
TU). **Ctrl+Enter** logt zonder te seinen, **spatie** gaat naar het volgende veld, **Alt+W** wist en **Esc**
stopt. **ADIF** en **Cabrillo** komen in `data\log\export`.

Voor een grotere contest of een team is er [Not1MM-plus met Renfield-plus](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/contest.md).

## 8. DX-spots

Spots komen van BoltCluster of van een logger, via TCI. De knop **spots** zet ze in het spectrum aan of uit;
een klik stemt af en kiest de mode. Wil je het spectrum rustig houden, open dan bij *Weergave* de
**Bandmap**: die toont de spots van een band als lijst.
[BoltCluster](https://github.com/pe5jw/BoltStation/blob/main/contest/boltcluster/LEES-MIJ.md) is een los programma.

## 9. Andere programma's koppelen

Alles staat bij **Instellingen → Koppelingen** en is standaard uit.

| Koppeling | Voor |
|---|---|
| CAT (Kenwood TS-2000 via TCP) | N1MM+, Log4OM, WSJT-X en de meeste loggers |
| TCI | Not1MM-plus, BoltCluster, WSJT-X: bediening, CW, RTTY, geluid en spots over één verbinding |
| Winkeyer (TCP) | Loggers die CW via een K1EL Winkeyer sturen |
| N1MM-berichten (UDP) | Scoreborden en schakelaars die N1MM-pakketten lezen |
| WSJT-X | QSO's uit WSJT-X in het log |

Na een wijziging vraagt BoltStation soms om de engine te herstarten. Onderaan dezelfde pagina staan de
CAT-commando's waarmee andere software macro's start, zoals `PB1;` voor spraakgeheugen 1.

**CW-sleutel:** een handsleutel, bug of externe keyer gaat in de KEY-aansluiting van de HL2. Een paddle
direct op de HL2 werkt niet, want de standaardfirmware heeft geen keyer. Dat kan wel via MIDI
(*Instellingen → CW*).

**MIDI:** *Instellingen → MIDI*. Klik bij een actie op **Leer** en draai aan of druk op de knop.

## 10. Bediening in de browser

Zet bij **Instellingen → Web** de webtoegang aan en kies een toegangscode. Zonder code kan iedereen op je
netwerk de radio bedienen en zenden. Op dezelfde pagina staan het adres, een QR-code en de stappen om het
certificaat te vertrouwen op Windows, Android, iPhone en Linux.

**Windows-firewall.** Op dezelfde pagina zet **alle poorten openzetten** de firewall goed voor alle programma's van de
suite op deze pc: BoltStation, Not1MM-plus, Renfield-plus, BoltCluster en BoltVoice. Windows vraagt één keer om
toestemming. Installeer je later een programma erbij, klik dan nog een keer. Je router verandert niet.

Luisteren, zenden, MIDI en spraakgeheugens werken ook in de browser. Alleen in het programma zelf: het
logboek, WSJT-X, MIDI aan de pc en de CW-sleutel.

Sluit je het TRX-venster, dan kan BoltStation in het systeemvak doorlopen, zodat de webtoegang blijft werken.

## 11. Problemen

| Wat je ziet | Probeer |
|---|---|
| Geen radio gevonden | IP-adres invullen en **Probe**. Staat er *BEZET*, dan gebruikt een ander programma de radio; met **Overnemen** stop je dat |
| Webtoegang of een ander station komt er niet in (Windows) | *Instellingen → Web → alle poorten openzetten* |
| PureSignal blijft op *meet…* | Meer drive, of *Geavanceerd → HW-piek* iets boven de gemeten piek |
| ADC overstuurd | *Hardware → LNA* lager, of *auto* aan |
| Geluid vervormt bij hoog volume | Volume onder +30 dB en de **Leveler** aan |
| CW-decoder of RTTY toont niets | Staat de radio in de juiste mode? De decoder biedt een knop om hem goed te zetten |
| Koppeling zegt *poort bezet* | Een ander programma gebruikt die poort: kies een andere |
| Trage computer, haperend beeld | *Weergave → Zuinig*, NNR op *Standard* |
| De engine stopt ineens | BoltStation herstart hem vanzelf en verbindt de radio weer (hooguit drie keer per tien minuten). Er wordt nooit iets opnieuw uitgezonden. Het log van vóór de storing staat in `data/logs/engine-gestopt-….log` |

Het logbestand van de engine is `data/logs/engine-console.log`. Meld een probleem met dat bestand erbij op
[GitHub](https://github.com/pe5jw/BoltStation/issues); kijk vooraf of er niets in staat wat je niet wilt delen.
