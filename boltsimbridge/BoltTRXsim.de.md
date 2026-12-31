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
3. Um die Zwischenfrequenz (ZF) zu testen:
   - FT-897 und FT-950: Wähle bei **Ontvangst van** **IF via RTL-SDR** und bei **Voorinstelling** dasselbe Gerät.
     Wähle bei **Waar zit de RTL-SDR?** (Wo steckt der RTL-SDR?) **BoltTRXsim, of rtl_tcp in het netwerk**.
   - IC-7300: Schalte in BoltTRXsim **USB geeft IF in plaats van audio** (USB liefert ZF statt Audio) ein und wähle bei **Ontvangst van** **IF via USB-geluidskaart (IC-7300)**.
4. Klicke auf **Opslaan** (Speichern) und **Start** und verbinde BoltStation mit `127.0.0.1`.

## Was du hörst und siehst

Die Signale wiederholen sich auf jedem Band alle 100 kHz, auch außerhalb der Amateurbänder:

| Letzte Ziffern | Signal |
|---|---|
| x00 kHz | Träger |
| x25 kHz | CW, 20 Wörter pro Minute |
| x50 kHz | sprachähnliches SSB (LSB unter 10 MHz, sonst USB) |
| x75 kHz | RTTY, 170 Hz |

Die Signale haben fünf Stärken, von S5 bis S9+10, mit Bandrauschen bei S5. Unter **Niveaus** (Pegel) siehst du das S-Meter und stellst ein:

- **Uitgangsniveau** (Ausgangspegel): wie stark Audio und ZF zu BoltSimBridge gehen. Das S-Meter ändert sich nicht, so testest du die Kalibrierung.
- **Sterkte van de signalen uit de ether** (Stärke der Signale aus dem Äther): alle Stationen stärker oder schwächer. Das S-Meter geht mit.

Bei **Zender** (Sender) siehst du Pegel und stärksten Ton deiner Aussendung und kannst die letzte Sendung anhören.
Mit **Storingen** (Störungen) fällt CAT aus, wird PTT verweigert oder verschiebt sich die ZF.

## Die Zwischenfrequenz (ZF)

- **FT-897 (68,33 MHz) und FT-950 (69,45 MHz):** über einen simulierten RTL-SDR, der als `rtl_tcp` auf Port 1234 arbeitet. Er lässt 15 kHz rund um
  den VFO durch, wie hinter einem Roofingfilter, mit gespiegeltem Spektrum.
- **IC-7300:** eine ZF von 12 kHz über das USB-Audio, 10 kHz breit. Ein RTL-SDR hat hier keine ZF zum Anschließen;
  er empfängt dann die Antenne.

Breite und Spiegelung sind Annahmen. Unter **Middenfrequentie (IF)** stellst du je Gerät Frequenz, Breite (**Breedte**) und Spiegelung
(**Spectrum gespiegeld**) ein; Breite 0 ist unbegrenzt, wie beim Abgriff vor dem Roofingfilter. Die Einstellungen bleiben in `data/if.json`
gespeichert. Trage in BoltSimBridge dieselbe Frequenz und Spiegelung ein.

## Grenzen

- Nur die CAT-Befehle, die Hamlib für Frequenz, Betriebsart, VFO, Split, PTT und S-Meter benutzt.
- FM liefert nur Rauschen. Filterbreite und Sendeleistung werden nicht nachgebildet.
- Ein Test mit BoltTRXsim ersetzt keinen Test mit dem echten Gerät: Kabel, Einstrahlung und Timing bleiben außen vor.

## Optionen

`--radio ft897|ft950|ic7300`, `--port 4061`, `--cat 4711`, `--audio 4710`, `--rtl 1234`, `--no-browser`, `--lan` (auch von anderen
Computern erreichbar) und `--serial COM5` (CAT auch auf einem COM-Port, zum Beispiel von com0com, für Programme ohne
Netzwerkadresse; nicht getestet). Wähle mit `--radio` gleich das richtige Gerät, denn die Baudrate richtet sich beim Start danach.
