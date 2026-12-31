# BoltSimBridge: andere radio's in BoltStation

**Nederlands** · [English](https://github.com/pe5jw/BoltStation/blob/main/boltsimbridge/LEES-MIJ.en.md) · [Deutsch](https://github.com/pe5jw/BoltStation/blob/main/boltsimbridge/LEES-MIJ.de.md)

BoltSimBridge is een los programma dat zich voordoet als een Hermes-Lite 2, maar een gewone transceiver bedient:
CAT en PTT gaan via [Hamlib](https://hamlib.github.io/) en het geluid via de geluidskaart. BoltStation en andere
SDR-programma's voor de Hermes-Lite 2 (openHPSDR protocol 1) zien dus een radio die ze al kennen.

**Eerste versie.** Getest met BoltStation v0.4.4 en Quisk 4.2, met de testradio van Hamlib, de radio's van BoltTRXsim en een virtuele
geluidskaart, ook met BoltStation en radio op twee (nagebootste) computers. Nog niet getest met een echte radio. Begin met zenden op een dummyload en met laag vermogen.

## Wat je nodig hebt

- Een radio die Hamlib kent, met een CAT-verbinding (USB, serieel of netwerk).
- Audio van en naar de radio: de ingebouwde USB-geluidskaart, of een interface zoals een SignaLink.
- Linux: `sudo apt install libhamlib-utils`. In het Windows-pakket zit Hamlib al.

## Instellen

1. Start `BoltSimBridge`. De pagina http://127.0.0.1:4060 opent in de browser.
2. Kies onder **Radio (Hamlib)** je model en de poort. Baudrate 0 is de standaard van Hamlib; hij moet gelijk zijn aan
   het menu van de radio. Weigert de radio PTT via CAT, kies dan RTS of DTR.
3. Kies onder **Audio** de ingang en de uitgang van de radio. Kies niet de gewone luidspreker.
4. Klik op **Opslaan** en dan op **Start**.
5. BoltStation: vul bij **IP-adres HL2** `127.0.0.1` in en verbind. Start je BoltSimBridge opnieuw, verbind dan ook opnieuw.
6. Stel het niveau in: **Ontvangst, piek** rond -20 dB en nooit bij 0 dB, met de volumeregeling van de radio of de geluidskaart.

## Zenden

Zenden staat uit tot je **Zenden toestaan** aanzet. Regel het zendniveau zo dat de ALC van de radio niet of nauwelijks
uitslaat, en zet de compressor van de radio uit als je die van BoltStation gebruikt. Komt er geen audio uit de radio, zet hem dan
in datamode (**Datamode gebruiken**) of kies in het menu van de radio USB als modulatiebron.

BoltSimBridge schakelt de zender uit als het SDR-programma stopt of wegvalt, en na de **Maximale zendtijd**. Stel ook de
eigen time-out (TOT) van de radio in: als de pc zelf vastloopt, kan BoltSimBridge niets meer uitschakelen.

## Mode en VFO

BoltSimBridge wisselt mode en VFO in twee richtingen uit. Afstemmen of van zijband wisselen kan dus in het programma en op de
radio zelf. Ook split en CTUN werken. Bij **Mode en VFO** op de pagina staat of de koppeling er is.

- **BoltStation op dezelfde pc:** werkt vanzelf.
- **BoltStation op een andere pc, of een ander programma:** via TCI, zie hieronder.
- **SparkSDR, of een ander programma met een CAT-poort (rigctl):** zet in SparkSDR bij de instellingen van de ontvanger CAT aan. SparkSDR
  toont dan het poortnummer; vul dat in bij **CAT-poort van het SDR-programma**. Nog niet met SparkSDR zelf getest.
- **Programma zonder TCI of CAT-poort:** de frequentie gaat van het programma naar de radio, maar USB of LSB zet je zelf op de radio en
  de knop van de radio wordt niet teruggemeld. De radio volgt de VFO, ook als die niet in het midden van het spectrum staat.
  Werk je met split binnen het zichtbare spectrum, zet dan **Zonder koppeling: radio volgt de VFO** uit.

## In het netwerk, zoals een HL2

De pc met de radio en BoltSimBridge kan een andere zijn dan die met BoltStation:

1. Zet in BoltSimBridge **Ook programma's op andere computers toelaten** aan en druk op **Start**. Bij Meldingen staat het adres.
2. Laat BoltSimBridge toe in de firewall van die pc (UDP-poort 1024), alleen voor je privénetwerk.
3. Zet in BoltStation onder **Instellingen → Koppelingen** TCI aan met **ook bereikbaar vanaf het LAN**, en klik op **engine herstarten**.
   Ook daar moet de firewall de poort (TCP 40001) doorlaten. Een andere poort vul je in bij **TCI-poort van het SDR-programma**.
4. Zoek de radio in BoltStation, of vul het adres in bij **IP-adres HL2**. Hij verschijnt als een Hermes-Lite 2.

Ontvangst, zendaudio en PTT gaan via de HL2-verbinding. Valt het netwerk weg tijdens het zenden, dan gaat de zender na
ongeveer een seconde uit. Gebruik bij voorkeur een netwerkkabel; wifi kan haperen. HPSDR en TCI kennen geen wachtwoord:
iedereen in je netwerk kan erbij. Zet deze poorten nooit open naar internet.

## Andere SDR-programma's

Kies een Hermes-Lite 2 op adres `127.0.0.1`, of op het adres van de pc met de radio. Er kan één programma tegelijk verbonden
zijn. Alleen Quisk is getest, zonder TCI; in Quisk moet **IP change** (`rx_udp_ip`) leeg zijn.

## S-meter en signaalsterkte

De S-meter en het spectrum in BoltStation tonen de sterkte die de radio zelf aangeeft. Bij **Signaalsterkte** kies je hoe:

- **S-meter van de radio volgen** (standaard): BoltSimBridge leest de S-meter via CAT en past het niveau vanzelf aan. Gaat de ontvangst via audio,
  dan is dit de beste keuze, want de AGC van de radio maakt alles even hard.
- **Vaste ijking:** stem af op een constant signaal en klik op **Gelijkzetten met de radio**. Dit is rustiger bij ontvangst op de IF, en nodig als de
  radio geen S-meter via CAT geeft (vul de ijking dan zelf in). Zet de versterking van de RTL-SDR in dat geval niet op automatisch.

Met de schuif **Inkomende signalen versterken of verzwakken** verander je het niveau tijdens het luisteren, van -40 tot +40 dB. De S-meter en het
spectrum in BoltStation schuiven mee. De demping in BoltStation zelf laat de S-meter gelijk, zoals bij een echte HL2. Hoe goed het klopt, hangt af van
de S-meter van de radio; die is vaak een paar dB onnauwkeurig.

## Ontvangen op de middenfrequentie (IF)

Ontvang je de middenfrequentie in plaats van audio, dan komen filter, AGC en NR van BoltStation. Zenden gaat nog steeds via de
audio. Dit is alleen getest met BoltTRXsim. Je ziet alleen het stuk dat de radio doorlaat; rond de VFO dus, ook in een breder spectrum.

**IC-7300, via de USB-kabel**

1. Zet in het menu van de radio **ACC/USB Output Select** op **IF**. De USB-geluidskaart geeft dan een IF van 12 kHz.
2. Kies in BoltSimBridge bij **Ontvangst van** **IF via USB-geluidskaart (IC-7300)**, en bij **Ingang** de geluidskaart van de radio.

Hoe breed die IF is en of het radiofilter meetelt, staat niet in de handleiding van Icom en is nog niet nagemeten.
Stel daarom zo nodig **Breedte van de IF** zelf in.

**FT-897, FT-950 en andere radio's, met een RTL-SDR**

1. Sluit de RTL-SDR aan op de eerste IF van de radio (via een buffer of een kleine condensator).
2. Kies bij **Ontvangst van** **IF via RTL-SDR**, en bij **Voorinstelling** je radio: 68,33 MHz voor de FT-897 en 69,45 MHz
   voor de FT-950. Voor een andere radio vul je de eerste IF zelf in.

De breedte hangt af van het aftakpunt: vóór het roofingfilter zie je een breed stuk, erachter ongeveer zoveel als het filter doorlaat.

**Driver voor de RTL-SDR.** Het programma `rtl_tcp` zit in het pakket en BoltSimBridge start het zelf. Eén keer nodig:

- **Windows:** haal [Zadig](https://zadig.akeo.ie/), steek de stick in de pc en zet in Zadig **Options > List All Devices** aan. Kies
  **Bulk-In, Interface (Interface 0)** (soms **RTL2838UHIDIR**), kies rechts **WinUSB** en klik op **Replace Driver**. Kies niet per ongeluk een ander apparaat.
- **Linux:** kopieer in de map van BoltSimBridge de rechten en steek de stick opnieuw in:
  `sudo cp rtl-sdr/rtl-sdr.rules /etc/udev/rules.d/ && sudo udevadm control --reload`. De tv-driver van Linux gaat vanzelf opzij.
  Komt er een melding over libusb: `sudo apt install libusb-1.0-0`.

Klik daarna op **Sticks zoeken**. Bij meer sticks kies je er een. **Afwijking van de stick (ppm)** haalt de fout van het kristal eruit: op
69 MHz is 1 ppm 69 Hz. Sluit andere SDR-programma's die de stick gebruiken. Zit de stick in een andere pc, start daar dan `rtl_tcp -a 0.0.0.0` en
kies **BoltTRXsim, of rtl_tcp in het netwerk**.

**Staat de ruis hoog in beeld in BoltStation?** De IF is smal, en daarbuiten is het spectrum leeg. **Auto** en **volg** in het spectrummenu van
BoltStation leggen de vloer dan bij dat lege deel, en de IF komt als een hoog blok omhoog. Zet **volg** uit en stel **vloer** zelf in, op ongeveer -120 dB.
De S-meter klopt ook zonder deze aanpassing.

**Zie je een afgekapt of vreemd spectrum?** Dan geeft de radio waarschijnlijk audio, terwijl BoltSimBridge IF verwacht, of andersom. Bij elkaar horen:

| Radio (USB-uitgang) | BoltSimBridge, Ontvangst van |
|---|---|
| audio (**AF**) | **Geluidskaart** |
| IF (bij BoltTRXsim **USB geeft IF in plaats van audio** aan) | **IF via USB-geluidskaart (IC-7300)** |

**Klopt het spectrum niet?** Staat USB waar LSB hoort, zet dan **Spectrum staat gespiegeld** om; of een echte radio spiegelt, is nog niet
nagemeten. Staan signalen naast hun frequentie, vul dan de **Correctie** in. Die kan per zijband verschillen.

Een RTL-SDR rechtstreeks aan een antenne kan ook (**Geen IF: RTL-SDR aan een antenne**), maar daar is dit niet voor bedoeld. Zet hem nooit
zonder beveiliging in de antennelijn van de zender: dan gaat hij stuk.

## Testen zonder radio: BoltTRXsim

BoltTRXsim bootst een FT-897, FT-950 en IC-7300 na, met CAT, audio en IF. Zie
[BoltTRXsim](https://github.com/pe5jw/BoltStation/blob/main/boltsimbridge/BoltTRXsim.md).

## Grenzen

- Je ziet alleen wat de radio als audio geeft, ongeveer 3 kHz breed, tenzij je op de
  middenfrequentie ontvangt.
- Filter en AGC van de radio zitten vóór BoltStation. Zet het filter breed en de NR van de radio uit voor de beste NR in BoltStation.
- Zenden kan in SSB en digimodes via SSB. Niet in CW, AM of FM.
- Ontvangen kan alleen met de radio in USB, LSB, CW of een datamode daarvan; in AM en FM blijft het stil.
- PureSignal, vermogens- en SWR-meting via de HL2 werken niet.
- Wat er via CAT kan, verschilt per radio. De bediening is alleen in het Nederlands.

## Techniek

.NET 10. Instellingen: `data/config.json` naast het programma, of in de map uit `BOLTSIMBRIDGE_DATA`.
Opties: `--port 4060`, `--no-browser`, `--start`. BoltSimBridge gebruikt UDP-poort 1024 en start zelf `rigctld` op poort 4632.

    cd boltsimbridge
    dotnet test tests/BoltSimBridge.Tests
    dotnet publish src/BoltSimBridge -c Release -r win-x64 --self-contained -o uit

`src/BoltCat.Core` komt uit [BoltCatControl](https://github.com/pe5jw/BoltCatControl). Licentie: MIT; onderdelen van derden staan in
[NOTICE.md](https://github.com/pe5jw/BoltStation/blob/main/NOTICE.md).
