# BoltTRXsim: Funkgeräte zum Testen nachbilden

[Nederlands](https://github.com/pe5jw/BoltStation/blob/main/boltsimbridge/BoltTRXsim.md) · [English](https://github.com/pe5jw/BoltStation/blob/main/boltsimbridge/BoltTRXsim.en.md) · **Deutsch**

BoltTRXsim gibt sich als Yaesu FT-897, Yaesu FT-950 oder Icom IC-7300 aus. So testest du
[BoltSimBridge](https://github.com/pe5jw/BoltStation/blob/main/boltsimbridge/LEES-MIJ.de.md) und BoltStation ohne echtes Funkgerät und ohne Audiokabel.
Es sendet nichts aus. Die Oberfläche gibt es nur auf Niederländisch.

## Loslegen

1. Starte `BoltTRXsim`. Die Seite http://127.0.0.1:4061 öffnet sich im Browser. Wähle das Funkgerät.
2. Starte BoltSimBridge und trage ein:
   - **Model:** dasselbe Gerät (FT-897 ist 1023, FT-950 ist 1028, IC-7300 ist 3073).
   - **Poort** (Port): `127.0.0.1:4711`.
   - **Ingang** und **Uitgang** (Eingang und Ausgang): **BoltTRXsim (netwerk)**.
   - **Zenden toestaan** (Senden erlauben): ein.
3. Um den RTL-SDR zu testen, wähle bei **Ontvangst van** **RTL-SDR op de middenfrequentie** und bei **Voorinstelling** dasselbe Gerät.
4. Klicke auf **Opslaan** (Speichern) und **Start** und verbinde BoltStation mit `127.0.0.1`.

## Was du hörst und siehst

Die Signale wiederholen sich auf jedem Band alle 100 kHz, auch außerhalb der Amateurbänder:

| Letzte Ziffern | Signal |
|---|---|
| x00 kHz | Träger |
| x25 kHz | CW, 20 Wörter pro Minute |
| x50 kHz | sprachähnliches SSB (LSB unter 10 MHz, sonst USB) |
| x75 kHz | RTTY, 170 Hz |

Bei **Zender** (Sender) siehst du Pegel und stärksten Ton deiner Aussendung und kannst die letzte Sendung anhören.
Mit **Storingen** (Störungen) fällt CAT aus, wird PTT verweigert oder verschiebt sich die ZF.

## Der RTL-SDR

Der simulierte RTL-SDR arbeitet als `rtl_tcp` auf Port 1234; auch andere Programme mit `rtl_tcp` können sich also verbinden. Er sitzt auf
der ersten ZF: 68,33 MHz beim FT-897 und 69,45 MHz beim FT-950, mit gespiegeltem Spektrum. Die Spiegelung ist eine Annahme.
Der IC-7300 hat keine analoge ZF; dort hängt der RTL-SDR an der Antenne.

## Grenzen

- Nur die CAT-Befehle, die Hamlib für Frequenz, Betriebsart, VFO, Split und PTT benutzt. Das S-Meter steht fest.
- FM liefert nur Rauschen. Filterbreite, AGC und Leistung werden nicht nachgebildet.
- Ein Test mit BoltTRXsim ersetzt keinen Test mit dem echten Gerät: Kabel, Einstrahlung und Timing bleiben außen vor.

## Optionen

`--radio ft897|ft950|ic7300`, `--port 4061`, `--cat 4711`, `--audio 4710`, `--rtl 1234`, `--no-browser`, `--lan` (auch von anderen
Computern erreichbar) und `--serial COM5` (CAT auch auf einem COM-Port, zum Beispiel von com0com, für Programme ohne
Netzwerkadresse; nicht getestet). Wähle mit `--radio` gleich das richtige Gerät, denn die Baudrate richtet sich beim Start danach.
