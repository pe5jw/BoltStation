# BoltTRXsim: radio's nabootsen om te testen

**Nederlands** · [English](https://github.com/pe5jw/BoltStation/blob/main/boltsimbridge/BoltTRXsim.en.md) · [Deutsch](https://github.com/pe5jw/BoltStation/blob/main/boltsimbridge/BoltTRXsim.de.md)

BoltTRXsim doet zich voor als een Yaesu FT-897, een Yaesu FT-950 of een Icom IC-7300. Zo test je
[BoltSimBridge](https://github.com/pe5jw/BoltStation/blob/main/boltsimbridge/LEES-MIJ.md) en BoltStation zonder echte radio en zonder geluidskabels.
Hij zendt niets uit.

## Aan de slag

1. Start `BoltTRXsim`. De pagina http://127.0.0.1:4061 opent in de browser. Kies de radio.
2. Start BoltSimBridge en vul in:
   - **Model:** dezelfde radio (FT-897 is 1023, FT-950 is 1028, IC-7300 is 3073).
   - **Poort:** `127.0.0.1:4711`.
   - **Ingang** en **Uitgang:** **BoltTRXsim (netwerk)**.
   - **Zenden toestaan:** aan.
3. Wil je de RTL-SDR testen, kies dan bij **Ontvangst van** **RTL-SDR op de middenfrequentie** en bij **Voorinstelling** dezelfde radio.
4. Klik op **Opslaan** en **Start**, en verbind BoltStation met `127.0.0.1`.

## Wat je hoort en ziet

Op elke band herhalen de signalen zich elke 100 kHz, ook buiten de amateurbanden:

| Laatste cijfers | Signaal |
|---|---|
| x00 kHz | draaggolf |
| x25 kHz | CW, 20 woorden per minuut |
| x50 kHz | spraakachtig SSB (LSB onder 10 MHz, anders USB) |
| x75 kHz | RTTY, 170 Hz |

Bij **Zender** zie je het niveau en de sterkste toon van wat je uitzendt, en kun je de laatste zending terugluisteren.
Met **Storingen** laat je CAT wegvallen, PTT weigeren of de middenfrequentie verlopen.

## De RTL-SDR

De nagebootste RTL-SDR werkt als `rtl_tcp` op poort 1234, dus ook andere programma's die `rtl_tcp` kennen kunnen verbinden. Hij zit op
de eerste middenfrequentie: 68,33 MHz bij de FT-897 en 69,45 MHz bij de FT-950, met gespiegeld spectrum. Dat spiegelen is een aanname.
De IC-7300 heeft geen analoge middenfrequentie; daar hangt de RTL-SDR aan de antenne.

## Grenzen

- Alleen de CAT-commando's die Hamlib voor frequentie, mode, VFO, split en PTT gebruikt. De S-meter staat vast.
- FM geeft alleen ruis. Filterbreedte, AGC en vermogen worden niet nagebootst.
- Een test met BoltTRXsim vervangt geen test met de echte radio: kabels, instroming en timing blijven buiten beeld.

## Opties

`--radio ft897|ft950|ic7300`, `--port 4061`, `--cat 4711`, `--audio 4710`, `--rtl 1234`, `--no-browser`, `--lan` (ook bereikbaar vanaf
andere computers) en `--serial COM5` (CAT ook op een COM-poort, bijvoorbeeld van com0com, voor programma's die geen netwerkadres
aankunnen; niet getest). Kies met `--radio` meteen de goede radio, want de baudrate volgt de radio bij het starten.
