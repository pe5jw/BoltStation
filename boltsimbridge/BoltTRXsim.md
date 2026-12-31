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
3. Wil je de middenfrequentie (IF) testen:
   - FT-897 en FT-950: kies bij **Ontvangst van** **IF via RTL-SDR** en bij **Voorinstelling** dezelfde radio.
     Kies bij **Waar zit de RTL-SDR?** **BoltTRXsim, of rtl_tcp in het netwerk**.
   - IC-7300: zet in BoltTRXsim **USB geeft IF in plaats van audio** aan, en kies bij **Ontvangst van** **IF via USB-geluidskaart (IC-7300)**.
4. Klik op **Opslaan** en **Start**, en verbind BoltStation met `127.0.0.1`.

## Wat je hoort en ziet

Op elke band herhalen de signalen zich elke 100 kHz, ook buiten de amateurbanden:

| Laatste cijfers | Signaal |
|---|---|
| x00 kHz | draaggolf |
| x25 kHz | CW, 20 woorden per minuut |
| x50 kHz | spraakachtig SSB (LSB onder 10 MHz, anders USB) |
| x75 kHz | RTTY, 170 Hz |

De signalen hebben vijf sterktes, van S5 tot S9+10, met bandruis op S5. Onder **Niveaus** zie je de S-meter en stel je in:

- **Uitgangsniveau:** hoe hard audio en IF naar BoltSimBridge gaan. De S-meter verandert niet mee, dus zo test je de ijking.
- **Sterkte van de signalen uit de ether:** alle stations sterker of zwakker. De S-meter gaat mee.

Bij **Zender** zie je het niveau en de sterkste toon van wat je uitzendt, en kun je de laatste zending terugluisteren.
Met **Storingen** laat je CAT wegvallen, PTT weigeren of de middenfrequentie verlopen.

## De middenfrequentie (IF)

- **FT-897 (68,33 MHz) en FT-950 (69,45 MHz):** via een nagebootste RTL-SDR, die werkt als `rtl_tcp` op poort 1234. Hij laat 15 kHz rond de VFO
  door, zoals achter een roofingfilter, met gespiegeld spectrum.
- **IC-7300:** een IF van 12 kHz via de USB-audio, 10 kHz breed. Een RTL-SDR heeft hier geen IF om op te zitten; die
  ontvangt dan de antenne.

Breedte en spiegeling zijn aannames. Onder **Middenfrequentie (IF)** stel je per radio de frequentie, de breedte en de spiegeling in; breedte 0 is
onbeperkt, zoals bij aftakken vóór het roofingfilter. De instellingen blijven bewaard in `data/if.json`. Vul in BoltSimBridge dezelfde frequentie en
spiegeling in.

## Grenzen

- Alleen de CAT-commando's die Hamlib voor frequentie, mode, VFO, split, PTT en S-meter gebruikt.
- FM geeft alleen ruis. Filterbreedte en zendvermogen worden niet nagebootst.
- Een test met BoltTRXsim vervangt geen test met de echte radio: kabels, instroming en timing blijven buiten beeld.

## Opties

`--radio ft897|ft950|ic7300`, `--port 4061`, `--cat 4711`, `--audio 4710`, `--rtl 1234`, `--no-browser`, `--lan` (ook bereikbaar vanaf
andere computers) en `--serial COM5` (CAT ook op een COM-poort, bijvoorbeeld van com0com, voor programma's die geen netwerkadres
aankunnen; niet getest). Kies met `--radio` meteen de goede radio, want de baudrate volgt de radio bij het starten.
