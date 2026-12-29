# BoltBridge: andere Funkgeräte in BoltStation

[Nederlands](https://github.com/pe5jw/BoltStation/blob/main/boltbridge/LEES-MIJ.md) · [English](https://github.com/pe5jw/BoltStation/blob/main/boltbridge/LEES-MIJ.en.md) · **Deutsch**

BoltBridge ist ein eigenständiges Programm, das sich als Hermes-Lite 2 ausgibt, aber einen gewöhnlichen Transceiver steuert: CAT und
PTT laufen über [Hamlib](https://hamlib.github.io/), der Ton über die Soundkarte. BoltStation und andere SDR-Programme für den
Hermes-Lite 2 (openHPSDR-Protokoll 1) sehen also ein Funkgerät, das sie schon kennen.

**Erste Version.** Getestet mit BoltStation v0.4.4 und Quisk 4.2, mit dem Testgerät von Hamlib und einer virtuellen Soundkarte.
Noch nicht mit einem echten Funkgerät getestet. Beginne das Senden an einer Dummyload mit kleiner Leistung.

## Was du brauchst

- Ein Funkgerät, das Hamlib kennt, mit CAT-Verbindung (USB, seriell oder Netzwerk).
- Ton vom und zum Funkgerät: die eingebaute USB-Soundkarte oder ein Interface wie ein SignaLink.
- Linux: `sudo apt install libhamlib-utils`. Im Windows-Paket ist Hamlib schon enthalten.

## Einrichten

Die Oberfläche gibt es nur auf Niederländisch; die Namen der Schaltflächen stehen unten.

1. Starte `BoltBridge`. Die Seite http://127.0.0.1:4060 öffnet sich im Browser.
2. Wähle unter **Radio (Hamlib)** dein Modell und den Port. Baudrate 0 ist der Standard von Hamlib; sie muss zum Menü des
   Funkgeräts passen. Verweigert das Gerät PTT über CAT, wähle RTS oder DTR.
3. Wähle unter **Audio** den Eingang (**Ingang**) und Ausgang (**Uitgang**) des Funkgeräts. Nicht den normalen Lautsprecher wählen.
4. Klicke auf **Opslaan** (Speichern) und dann auf **Start**.
5. BoltStation: Trage bei **IP-Adresse HL2** `127.0.0.1` ein und verbinde. Startest du BoltBridge neu, verbinde auch neu.
6. Stelle den Pegel ein: **Ontvangst, piek** (Empfang, Spitze) etwa -20 dB und nie nahe 0 dB.

## Senden

Senden ist aus, bis du **Zenden toestaan** (Senden erlauben) einschaltest. Stelle den Sendepegel so ein, dass die ALC des Funkgeräts
kaum ausschlägt, und schalte den Kompressor des Geräts aus, wenn du den von BoltStation benutzt. Kommt kein Ton aus dem Gerät,
nutze den Datenmodus (**Datamode gebruiken**) oder wähle im Menü des Geräts USB als Modulationsquelle.

BoltBridge schaltet den Sender aus, wenn das SDR-Programm stoppt oder wegfällt, und nach der **Maximale zendtijd** (maximale
Sendezeit). Stelle auch den eigenen Time-out-Timer (TOT) des Funkgeräts ein: Hängt der PC selbst, kann BoltBridge nichts mehr abschalten.

## Mit BoltStation

Betriebsart und Frequenz gehen an das Funkgerät, und Drehen am Knopf des Geräts verstellt den VFO von BoltStation. Auch Split und CTUN funktionieren.

## Mit anderen SDR-Programmen

Wähle in dem Programm einen Hermes-Lite 2 mit der Adresse `127.0.0.1`. Die HPSDR-Verbindung überträgt die Betriebsart nicht: Stelle USB
oder LSB selbst am Funkgerät ein, passend zum Programm. Der Knopf des Geräts wird nicht zurückgemeldet. Das Funkgerät folgt dem
VFO, auch wenn dieser nicht in der Mitte des Spektrums steht. Arbeitest du mit Split innerhalb des sichtbaren Spektrums, schalte
**Ander SDR-programma: radio volgt de VFO** aus und lass das Programm in der Mitte abstimmen.

Es kann nur ein Programm gleichzeitig verbunden sein. Nur Quisk ist getestet; in Quisk muss **IP change** (`rx_udp_ip`) leer sein.

## Grenzen

- Du siehst nur, was das Funkgerät als Ton liefert, etwa 3 kHz breit. Ein breites Spektrum braucht Empfang auf der
  Zwischenfrequenz, zum Beispiel mit einem RTL-SDR; das ist noch nicht enthalten.
- Filter und AGC des Funkgeräts liegen vor BoltStation. Stelle das Filter breit und die NR des Geräts aus, um die beste NR in BoltStation zu bekommen.
- Senden geht in SSB und in Digimodes über SSB. Nicht in CW, AM oder FM.
- Empfang geht nur mit dem Gerät in USB, LSB, CW oder einem Datenmodus davon; in AM und FM bleibt es still.
- PureSignal sowie Leistungs- und SWR-Messung über den HL2 funktionieren nicht.
- Was über CAT geht, ist je nach Funkgerät verschieden.
- **Ook programma's op andere computers toelaten** (andere Computer zulassen) gibt jedem in deinem Netzwerk Zugang zu deinem
  Sender, denn HPSDR kennt kein Passwort.

## Technik

.NET 10. Einstellungen: `data/config.json` neben dem Programm oder im Ordner aus `BOLTBRIDGE_DATA`.
Optionen: `--port 4060`, `--no-browser`, `--start`. BoltBridge benutzt UDP-Port 1024 und startet selbst `rigctld` auf Port 4632.

    cd boltbridge
    dotnet test tests/BoltBridge.Tests
    dotnet publish src/BoltBridge -c Release -r win-x64 --self-contained -o uit

`src/BoltCat.Core` stammt aus [BoltCatControl](https://github.com/pe5jw/BoltCatControl). Lizenz: MIT; Teile von Dritten stehen in
[NOTICE.md](https://github.com/pe5jw/BoltStation/blob/main/NOTICE.md).
