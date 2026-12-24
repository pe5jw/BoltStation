# Vertraging zenden en ontvangen

Hoe lang duurt het van spreken tot uitzenden, en van antenne tot luidspreker? En hoe houden we dat laag?
Onderzocht in de broncode van station-engine v2.0.85 (december 2026).

**In BoltStation:** Instellingen → Audio → **Vertraging** toont beide richtingen per stap. Naast de
MON-knop staat "TX ≈ … ms" zolang MON aan staat.

## Waar de vertraging zit

### Zenden (spraak → zender)

| Stap | Typisch | Instelbaar? |
|---|---|---|
| Microfoon: opnameblokken van 20 ms (ASIO: de driverbuffer) | 20 ms | ASIO-buffer kleiner |
| Wachtrij naar de radio (P1-ring of P2-pakketten) | 10–80 ms | De engine regelt dit zelf: hij kort spreekpauzes in tot ongeveer 10 ms reserve over is (TxLatencyGovernor). Na haperingen groeit de reserve tijdelijk. |
| TX-filter, **lineair**: (taps−1)/2 per filtertrap | 4096 taps: 43 ms per trap bij 48 kHz | Minimale fase (≈ 21 ms), of minder taps |
| Extra filtertrappen: de compressor voegt een trap toe, CESSB nog een | +43 ms per trap | — |
| **CFC** (als hij aan staat): FFT-lengte min één blok | FFT 16384: **331 ms** bij 48 kHz (165 ms bij 96 kHz) | FFT 4096: 75 ms, FFT 2048: 32 ms |
| DEXP vooruitkijken (als het aan staat) | 60 ms | Uit of korter |
| Vaste verwerking (WDSP-blokken, resamplers, ALC); de engine mat 20–31 ms | 25 ms | — |

Met de standaardinstellingen (lineair, 4096 taps, geen compressor, CFC uit) is dat ongeveer **100 ms**.
Met compressor en CFC op 16384 loopt het op tot bijna **0,5 s**. **De CFC is verreweg de grootste post.**

MON hoort de demodulatie van de zend-IQ uit de engine. Daar komt de monitoruitgang bij (ongeveer 25 ms), dus
in MON hoor je iets meer vertraging dan er op de zender zit.

### Ontvangen (antenne → luidspreker)

| Stap | Typisch | Instelbaar? |
|---|---|---|
| Verwerking in blokken: de RX-DSP levert in pakketten van ongeveer 33 ms, met een blok van 512 samples | ≈ 28 ms | — |
| RX-filter, **lineair** | 4096 taps: 43 ms | Minimale fase (≈ 11 ms), of minder taps |
| Buffer voor de geluidskaart: vaste reserve in de engine tegen haperen | 90 ms (wordt groter als de geluidskaart grote blokken vraagt) | Alleen in de engine (PlaybackPrebufferSamples) |
| Geluidskaart zelf (WASAPI/ALSA) of ASIO-uitgang | ≈ 10 ms | ASIO-buffer |

Samen ongeveer **170 ms**, waarvan de helft de buffer voor de geluidskaart is.

## Zo laag mogelijk houden

1. **CFC: FFT 4096 in plaats van 16384.** Dat scheelt 255 ms. De frequentieresolutie wordt grover
   (11,7 Hz per bin in plaats van 2,9 Hz); voor spraakcompressie is dat ruim genoeg.
2. **TX-filter op minimale fase.** Spraak klinkt hetzelfde. Dat scheelt 22 ms per filtertrap, met
   compressor en CESSB dus tot 85 ms. Voor PSK en andere fasegevoelige digimodes is lineair beter.
3. **TX-filter 2048 taps in plaats van 4096**, als het lineair moet blijven: de helft minder filtervertraging,
   met iets minder steile flanken.
4. **DEXP vooruitkijken** alleen aan als je de noise gate echt gebruikt.
5. **RX-filter op minimale fase** voor spraak, als je bij het luisteren en afstemmen weinig vertraging wilt.
   Voor RTTY, PSK en FT8 lineair laten.
6. **ASIO** (Windows), als je die hebt: kleinere buffers dan WASAPI aan beide kanten.

De knop **"zenden: lage vertraging"** doet 1, 2 en 3 in één keer (minimale fase, 2048 taps, en de CFC op 4096
als die aan staat). Ontvangen laat hij met rust, vanwege de digimodes.

**De verhouding goed houden:** met minimale fase en de CFC op 4096 blijft de klank gelijk. De verhouding
tussen zenden en ontvangen blijft ook redelijk: allebei rond 100–170 ms. Wat we liever niet doen, is de
90 ms reserve voor de geluidskaart kleiner maken: de engine-makers hebben 20 ms en 60 ms geprobeerd, en dat
gaf hoorbaar geknetter onder belasting (issues #733 en #742 in station-engine).

## Elke keer testen

Vertraging moet bij elke release laag blijven. Wat je test:

1. Instellingen → Audio → Vertraging: zenden en ontvangen noteren met je gewone instellingen.
2. MON aan, kort zenden in een dummyload of met laag vermogen: klopt wat je hoort met "TX ≈ … ms" (plus ongeveer 25 ms)?
3. Ontvangen: een tijdsein of CW-signaal, en kijken of het geluid gelijk loopt met de waterval.

Richtwaarden: **zenden onder 150 ms**, **ontvangen onder 200 ms**. Komt een release daarboven, dan zoeken we uit
welke stap gegroeid is (de tabel in BoltStation laat het zien).

## Wat nog beter kan (later)

- **Echt meten in plaats van schatten.** Bij webtoegang komen microfoon en luidspreker uit dezelfde browser.
  Daar kan BoltStation een tik in de microfoon zetten, de preview-monitor aanzetten en meten wanneer de tik
  terugkomt. Dat geeft de werkelijke vertraging van mic → TXA → monitor, zonder te zenden.
- **De reserve voor de geluidskaart laten meeschalen:** een engine-patch die hem bij een rustige computer
  naar 60 ms laat zakken en bij haperingen weer laat groeien, zoals de zendkant al doet.
- **De mic-blokken van 20 ms kleiner maken** (bv. 10 ms) via een engine-patch, als de computer dat aankan.
