# BoltBridge: andere radio's in BoltStation

**Nederlands** · [English](https://github.com/pe5jw/BoltStation/blob/main/boltbridge/LEES-MIJ.en.md) · [Deutsch](https://github.com/pe5jw/BoltStation/blob/main/boltbridge/LEES-MIJ.de.md)

BoltBridge is een los programma dat zich voordoet als een Hermes-Lite 2, maar een gewone transceiver bedient:
CAT en PTT gaan via [Hamlib](https://hamlib.github.io/) en het geluid via de geluidskaart. BoltStation en andere
SDR-programma's voor de Hermes-Lite 2 (openHPSDR protocol 1) zien dus een radio die ze al kennen.

**Eerste versie.** Getest met BoltStation v0.4.4 en Quisk 4.2, met de testradio van Hamlib en een virtuele
geluidskaart. Nog niet getest met een echte radio. Begin met zenden op een dummyload en met laag vermogen.

## Wat je nodig hebt

- Een radio die Hamlib kent, met een CAT-verbinding (USB, serieel of netwerk).
- Audio van en naar de radio: de ingebouwde USB-geluidskaart, of een interface zoals een SignaLink.
- Linux: `sudo apt install libhamlib-utils`. In het Windows-pakket zit Hamlib al.

## Instellen

1. Start `BoltBridge`. De pagina http://127.0.0.1:4060 opent in de browser.
2. Kies onder **Radio (Hamlib)** je model en de poort. Baudrate 0 is de standaard van Hamlib; hij moet gelijk zijn aan
   het menu van de radio. Weigert de radio PTT via CAT, kies dan RTS of DTR.
3. Kies onder **Audio** de ingang en de uitgang van de radio. Kies niet de gewone luidspreker.
4. Klik op **Opslaan** en dan op **Start**.
5. BoltStation: vul bij **IP-adres HL2** `127.0.0.1` in en verbind. Start je BoltBridge opnieuw, verbind dan ook opnieuw.
6. Stel het niveau in: **Ontvangst, piek** rond -20 dB en nooit bij 0 dB.

## Zenden

Zenden staat uit tot je **Zenden toestaan** aanzet. Regel het zendniveau zo dat de ALC van de radio niet of nauwelijks
uitslaat, en zet de compressor van de radio uit als je die van BoltStation gebruikt. Komt er geen audio uit de radio, zet hem dan
in datamode (**Datamode gebruiken**) of kies in het menu van de radio USB als modulatiebron.

BoltBridge schakelt de zender uit als het SDR-programma stopt of wegvalt, en na de **Maximale zendtijd**. Stel ook de
eigen time-out (TOT) van de radio in: als de pc zelf vastloopt, kan BoltBridge niets meer uitschakelen.

## Met BoltStation

Mode en frequentie gaan naar de radio, en draaien aan de knop van de radio verzet de VFO van BoltStation. Ook split en CTUN werken.

## Met andere SDR-programma's

Kies in dat programma een Hermes-Lite 2 op adres `127.0.0.1`. De HPSDR-verbinding geeft de mode niet door: zet USB of LSB
zelf op de radio, gelijk aan het programma. De knop van de radio wordt niet teruggemeld. De radio volgt de VFO, ook als
die niet in het midden van het spectrum staat. Werk je met split binnen het zichtbare spectrum, zet dan **Ander
SDR-programma: radio volgt de VFO** uit en laat het programma in het midden afstemmen.

Er kan één programma tegelijk verbonden zijn. Alleen Quisk is getest; in Quisk moet **IP change** (`rx_udp_ip`) leeg zijn.

## Grenzen

- Je ziet alleen wat de radio als audio geeft, ongeveer 3 kHz breed. Een breed spectrum vraagt ontvangst op de
  middenfrequentie, bijvoorbeeld met een RTL-SDR; dat zit hier nog niet in.
- Filter en AGC van de radio zitten vóór BoltStation. Zet het filter breed en de NR van de radio uit voor de beste NR in BoltStation.
- Zenden kan in SSB en digimodes via SSB. Niet in CW, AM of FM.
- Ontvangen kan alleen met de radio in USB, LSB, CW of een datamode daarvan; in AM en FM blijft het stil.
- PureSignal, vermogens- en SWR-meting via de HL2 werken niet.
- Wat er via CAT kan, verschilt per radio. De bediening is alleen in het Nederlands.
- **Ook programma's op andere computers toelaten** geeft iedereen in je netwerk toegang tot je zender, want HPSDR kent geen wachtwoord.

## Techniek

.NET 10. Instellingen: `data/config.json` naast het programma, of in de map uit `BOLTBRIDGE_DATA`.
Opties: `--port 4060`, `--no-browser`, `--start`. BoltBridge gebruikt UDP-poort 1024 en start zelf `rigctld` op poort 4632.

    cd boltbridge
    dotnet test tests/BoltBridge.Tests
    dotnet publish src/BoltBridge -c Release -r win-x64 --self-contained -o uit

`src/BoltCat.Core` komt uit [BoltCatControl](https://github.com/pe5jw/BoltCatControl). Licentie: MIT; onderdelen van derden staan in
[NOTICE.md](https://github.com/pe5jw/BoltStation/blob/main/NOTICE.md).
