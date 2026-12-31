# BoltSimBridge: andere Funkgeräte in BoltStation

[Nederlands](https://github.com/pe5jw/BoltStation/blob/main/boltsimbridge/LEES-MIJ.md) · [English](https://github.com/pe5jw/BoltStation/blob/main/boltsimbridge/LEES-MIJ.en.md) · **Deutsch**

BoltSimBridge ist ein eigenständiges Programm, das sich als Hermes-Lite 2 ausgibt, aber einen gewöhnlichen Transceiver steuert: CAT und
PTT laufen über [Hamlib](https://hamlib.github.io/), der Ton über die Soundkarte. BoltStation und andere SDR-Programme für den
Hermes-Lite 2 (openHPSDR-Protokoll 1) sehen also ein Funkgerät, das sie schon kennen.

**Erste Version.** Getestet mit BoltStation v0.4.4 und Quisk 4.2, mit dem Testgerät von Hamlib und einer virtuellen Soundkarte,
auch mit BoltStation und Funkgerät auf zwei (nachgebildeten) Computern. Noch nicht mit einem echten Funkgerät getestet. Beginne das Senden an einer Dummyload mit kleiner Leistung.

## Was du brauchst

- Ein Funkgerät, das Hamlib kennt, mit CAT-Verbindung (USB, seriell oder Netzwerk).
- Ton vom und zum Funkgerät: die eingebaute USB-Soundkarte oder ein Interface wie ein SignaLink.
- Linux: `sudo apt install libhamlib-utils`. Im Windows-Paket ist Hamlib schon enthalten.

## Einrichten

Die Oberfläche gibt es nur auf Niederländisch; die Namen der Schaltflächen stehen unten.

1. Starte `BoltSimBridge`. Die Seite http://127.0.0.1:4060 öffnet sich im Browser.
2. Wähle unter **Radio (Hamlib)** dein Modell und den Port. Baudrate 0 ist der Standard von Hamlib; sie muss zum Menü des
   Funkgeräts passen. Verweigert das Gerät PTT über CAT, wähle RTS oder DTR.
3. Wähle unter **Audio** den Eingang (**Ingang**) und Ausgang (**Uitgang**) des Funkgeräts. Nicht den normalen Lautsprecher wählen.
4. Klicke auf **Opslaan** (Speichern) und dann auf **Start**.
5. BoltStation: Trage bei **IP-Adresse HL2** `127.0.0.1` ein und verbinde. Startest du BoltSimBridge neu, verbinde auch neu.
6. Stelle den Pegel ein: **Ontvangst, piek** (Empfang, Spitze) etwa -20 dB und nie nahe 0 dB.

## Senden

Senden ist aus, bis du **Zenden toestaan** (Senden erlauben) einschaltest. Stelle den Sendepegel so ein, dass die ALC des Funkgeräts
kaum ausschlägt, und schalte den Kompressor des Geräts aus, wenn du den von BoltStation benutzt. Kommt kein Ton aus dem Gerät,
nutze den Datenmodus (**Datamode gebruiken**) oder wähle im Menü des Geräts USB als Modulationsquelle.

BoltSimBridge schaltet den Sender aus, wenn das SDR-Programm stoppt oder wegfällt, und nach der **Maximale zendtijd** (maximale
Sendezeit). Stelle auch den eigenen Time-out-Timer (TOT) des Funkgeräts ein: Hängt der PC selbst, kann BoltSimBridge nichts mehr abschalten.

## Betriebsart und VFO

BoltSimBridge tauscht Betriebsart und VFO in beide Richtungen aus. Du kannst also im Programm und am Funkgerät selbst abstimmen
oder das Seitenband wechseln. Auch Split und CTUN funktionieren. **Mode en VFO** auf der Seite zeigt, ob die Kopplung steht.

- **BoltStation auf demselben PC:** geht von selbst.
- **BoltStation auf einem anderen PC oder ein anderes Programm:** über TCI, siehe unten.
- **SparkSDR oder ein anderes Programm mit CAT-Port (rigctl):** Schalte in SparkSDR in den Einstellungen des Empfängers CAT ein. SparkSDR zeigt dann
  die Portnummer; trage sie bei **CAT-poort van het SDR-programma** (CAT-Port des SDR-Programms) ein. Mit SparkSDR selbst noch nicht getestet.
- **Programm ohne TCI oder CAT-Port:** Die Frequenz geht vom Programm an das Funkgerät, aber USB oder LSB stellst du selbst am Gerät ein, und der
  Knopf des Geräts wird nicht zurückgemeldet. Das Gerät folgt dem VFO, auch wenn dieser nicht in der Mitte des Spektrums steht.
  Bei Split innerhalb des sichtbaren Spektrums schalte **Zonder koppeling: radio volgt de VFO** (ohne Kopplung: Gerät folgt dem VFO) aus.

## Im Netzwerk, wie ein HL2

Der PC mit Funkgerät und BoltSimBridge kann ein anderer sein als der mit BoltStation:

1. Schalte in BoltSimBridge **Ook programma's op andere computers toelaten** (andere Computer zulassen) ein und drücke **Start**.
   Die Adresse steht unter Meldingen (Meldungen).
2. Lass BoltSimBridge in der Firewall dieses PCs zu (UDP-Port 1024), nur für dein privates Netzwerk.
3. Schalte in BoltStation unter **Einstellungen → Verbindungen** TCI mit **auch aus dem LAN erreichbar** ein und klicke auf **Engine neu starten**. Auch dort muss die
   Firewall den Port (TCP 40001) durchlassen. Einen anderen Port trägst du bei **TCI-poort van het SDR-programma** ein.
4. Suche das Funkgerät in BoltStation oder trage die Adresse bei **IP-Adresse HL2** ein. Es erscheint als Hermes-Lite 2.

Empfang, Sendeton und PTT laufen über die HL2-Verbindung. Fällt das Netzwerk beim Senden aus, geht der Sender nach etwa einer
Sekunde aus. Nimm möglichst ein Netzwerkkabel; WLAN kann stocken. HPSDR und TCI kennen kein Passwort: Jeder in deinem Netzwerk
hat Zugang. Öffne diese Ports nie zum Internet.

## Andere SDR-Programme

Wähle einen Hermes-Lite 2 mit der Adresse `127.0.0.1` oder der Adresse des PCs mit dem Funkgerät. Es kann nur ein Programm
gleichzeitig verbunden sein. Nur Quisk ist getestet, ohne TCI; in Quisk muss **IP change** (`rx_udp_ip`) leer sein.

## S-Meter und Signalstärke

Das S-Meter und das Spektrum in BoltStation zeigen die Stärke, die das Funkgerät selbst anzeigt. Bei **Signaalsterkte** (Signalstärke) wählst du wie:

- **S-meter van de radio volgen** (S-Meter des Geräts folgen, Standard): BoltSimBridge liest das S-Meter über CAT und passt den Pegel selbst an. Das ist
  die beste Wahl beim Empfang über Audio, denn die AGC des Geräts macht alles gleich laut.
- **Vaste ijking** (feste Kalibrierung): Stimme auf ein konstantes Signal ab und klicke auf **Gelijkzetten met de radio** (an das Gerät angleichen). Das ist beim
  Empfang auf der ZF ruhiger und nötig, wenn das Gerät kein S-Meter über CAT liefert (trage die Kalibrierung dann selbst ein). Stelle die Verstärkung des RTL-SDR dann nicht auf automatisch.

Mit dem Regler **Inkomende signalen versterken of verzwakken** (ankommende Signale verstärken oder abschwächen) änderst du den Pegel beim Hören, von -40 bis
+40 dB. S-Meter und Spektrum in BoltStation gehen mit. Der Abschwächer in BoltStation selbst lässt das S-Meter gleich, wie bei einem echten HL2. Die Genauigkeit
hängt vom S-Meter des Geräts ab; oft weicht es einige dB ab.

## Empfang auf der Zwischenfrequenz (ZF)

Empfängst du die Zwischenfrequenz statt Audio, dann kommen Filter, AGC und NR von BoltStation. Gesendet wird weiterhin über Audio.
Nur mit BoltTRXsim getestet. Du siehst nur den Teil, den das Funkgerät durchlässt, also rund um den VFO, auch in einem breiteren Spektrum.

**IC-7300, über das USB-Kabel**

1. Stelle im Menü des Geräts **ACC/USB Output Select** auf **IF**. Die USB-Soundkarte liefert dann eine ZF von 12 kHz.
2. Wähle in BoltSimBridge bei **Ontvangst van** (Empfang von) **IF via USB-geluidskaart (IC-7300)** und bei **Ingang** (Eingang) die Soundkarte des Geräts.

Wie breit diese ZF ist und ob das Gerätefilter mitwirkt, steht nicht in der Icom-Anleitung und ist noch nicht nachgemessen.
Stelle **Breedte van de IF** (Breite der ZF) bei Bedarf selbst ein.

**FT-897, FT-950 und andere Geräte, mit einem RTL-SDR**

1. Schließe den RTL-SDR an die erste ZF des Geräts an (über einen Puffer oder einen kleinen Kondensator).
2. Wähle bei **Ontvangst van** **IF via RTL-SDR** und bei **Voorinstelling** (Voreinstellung) dein Gerät: 68,33 MHz für das FT-897,
   69,45 MHz für das FT-950. Bei anderen Geräten trägst du die erste ZF selbst ein.

Die Breite hängt vom Abgriff ab: vor dem Roofingfilter siehst du einen breiten Bereich, dahinter etwa so viel, wie das Filter durchlässt.

**Treiber für den RTL-SDR.** Das Programm `rtl_tcp` ist im Paket und BoltSimBridge startet es selbst. Einmal nötig:

- **Windows:** Hole [Zadig](https://zadig.akeo.ie/), stecke den Stick ein und schalte in Zadig **Options > List All Devices** ein. Wähle
  **Bulk-In, Interface (Interface 0)** (manchmal **RTL2838UHIDIR**), wähle rechts **WinUSB** und klicke auf **Replace Driver**. Wähle nicht versehentlich ein anderes Gerät.
- **Linux:** Kopiere im Ordner von BoltSimBridge die Rechte und stecke den Stick neu ein:
  `sudo cp rtl-sdr/rtl-sdr.rules /etc/udev/rules.d/ && sudo udevadm control --reload`. Der TV-Treiber von Linux macht von selbst Platz.
  Bei einer Meldung über libusb: `sudo apt install libusb-1.0-0`.

Klicke danach auf **Sticks zoeken** (Sticks suchen). Bei mehreren Sticks wählst du einen aus. **Afwijking van de stick (ppm)** (Abweichung des Sticks) gleicht den Fehler des
Quarzes aus: Auf 69 MHz ist 1 ppm 69 Hz. Schließe andere SDR-Programme, die den Stick benutzen. Steckt der Stick in einem anderen PC, starte dort `rtl_tcp -a 0.0.0.0` und
wähle **BoltTRXsim, of rtl_tcp in het netwerk** (BoltTRXsim oder rtl_tcp im Netzwerk).

**Steht das Rauschen in BoltStation hoch im Bild?** Die ZF ist schmal, und außerhalb davon ist das Spektrum leer. **Auto** und **folgen** im Spektrummenü
von BoltStation legen den Boden dann auf diesen leeren Teil, und die ZF steigt als hoher Block auf. Schalte **folgen** aus und stelle **Boden** selbst ein, auf etwa -120 dB.
Das S-Meter stimmt auch ohne diese Änderung.

**Siehst du ein abgeschnittenes oder seltsames Spektrum?** Dann liefert das Gerät wahrscheinlich Audio, während BoltSimBridge ZF erwartet, oder umgekehrt. Zusammen gehören:

| Gerät (USB-Ausgang) | BoltSimBridge, Ontvangst van (Empfang von) |
|---|---|
| Audio (**AF**) | **Geluidskaart** (Soundkarte) |
| ZF (in BoltTRXsim: **USB geeft IF in plaats van audio** ein) | **IF via USB-geluidskaart (IC-7300)** |

**Stimmt das Spektrum nicht?** Erscheint USB, wo LSB sein sollte, schalte **Spectrum staat gespiegeld** (Spektrum gespiegelt) um; am echten
Gerät ist das noch nicht nachgemessen. Liegen Signale neben ihrer Frequenz, trage die **Correctie** (Korrektur) ein. Sie kann je Seitenband verschieden sein.

Ein RTL-SDR direkt an einer Antenne geht auch (**Geen IF: RTL-SDR aan een antenne**), dafür ist es aber nicht gedacht. Schalte ihn nie ohne
Schutz in die Antennenleitung des Senders: Er geht dann kaputt.

## Testen ohne Funkgerät: BoltTRXsim

BoltTRXsim bildet ein FT-897, ein FT-950 und einen IC-7300 nach, mit CAT, Audio und ZF. Siehe
[BoltTRXsim](https://github.com/pe5jw/BoltStation/blob/main/boltsimbridge/BoltTRXsim.de.md).

## Grenzen

- Du siehst nur, was das Funkgerät als Ton liefert, etwa 3 kHz breit, außer beim Empfang
  auf der Zwischenfrequenz.
- Filter und AGC des Funkgeräts liegen vor BoltStation. Stelle das Filter breit und die NR des Geräts aus, um die beste NR in BoltStation zu bekommen.
- Senden geht in SSB und in Digimodes über SSB. Nicht in CW, AM oder FM.
- Empfang geht nur mit dem Gerät in USB, LSB, CW oder einem Datenmodus davon; in AM und FM bleibt es still.
- PureSignal sowie Leistungs- und SWR-Messung über den HL2 funktionieren nicht.
- Was über CAT geht, ist je nach Funkgerät verschieden.

## Technik

.NET 10. Einstellungen: `data/config.json` neben dem Programm oder im Ordner aus `BOLTSIMBRIDGE_DATA`.
Optionen: `--port 4060`, `--no-browser`, `--start`. BoltSimBridge benutzt UDP-Port 1024 und startet selbst `rigctld` auf Port 4632.

    cd boltsimbridge
    dotnet test tests/BoltSimBridge.Tests
    dotnet publish src/BoltSimBridge -c Release -r win-x64 --self-contained -o uit

`src/BoltCat.Core` stammt aus [BoltCatControl](https://github.com/pe5jw/BoltCatControl). Lizenz: MIT; Teile von Dritten stehen in
[NOTICE.md](https://github.com/pe5jw/BoltStation/blob/main/NOTICE.md).
