# Anleitung BoltStation

[Nederlands](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/boltstation.md) · [English](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/boltstation.en.md) · **Deutsch**

BoltStation bedient einen Hermes-Lite 2 (HL2). Diese Anleitung folgt der Reihenfolge, in der du das Programm
kennenlernst. Alles läuft auf deinem eigenen PC; was das Internet benutzt, ist aus, bis du es selbst einschaltest.
Die neueste Fassung steht auf [GitHub](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/boltstation.de.md).

## 1. Erster Start

1. Entpacke den Download, zum Beispiel nach `C:\BoltStation` oder `/opt/boltstation`, und starte `start.cmd`
   (Windows) oder `./start.sh` (Linux). Warnt Windows vor einem unbekannten Herausgeber, wähle
   *Weitere Informationen → Trotzdem ausführen*.
2. Das Programm startet auf Niederländisch. Für Deutsch öffne **Instellingen → Weergave** und wähle *Deutsch* als
   Sprache (*taal*). Diese Anleitung benutzt die deutschen Bezeichnungen. Das Farbthema wählst du auf derselben Seite.
3. Beim ersten Mal bereitet die Engine die DSP vor (FFTW). Das passiert einmal nach einer neuen Installation oder
   einem Update; du siehst den Fortschritt auf dem Bildschirm.
4. Klicke auf **HL2 suchen** und danach auf **Verbinden**. Ist das Funkgerät in einem anderen Subnetz, zum Beispiel über ein
   VPN, trage die IP-Adresse ein und klicke auf **Probe**.
5. Trage unter **Einstellungen → Station** dein Rufzeichen, Locator, Name und Wohnort ein. Makros, Log und
   WSPR benutzen sie.
6. Wähle unter **Einstellungen → Audio** deinen Lautsprecher und dein Mikrofon.

**Aktualisieren:** Entpacke die neue Version über die alte. Der Ordner `data` bleibt erhalten. Eine Kopie von `data` ist
eine vollständige Sicherung.

## 2. Das TRX-Fenster

| Was | Wie |
|---|---|
| Abstimmen | Mausrad auf einer Ziffer des VFO, oder Klick und Mausrad im Spektrum |
| Größerer Schritt | Umschalt + Mausrad im Spektrum |
| Frequenz eingeben | Doppelklick auf den VFO: `7.074` ist MHz, `7074` ist kHz |
| Filter breiter oder schmaler | Filterkante im Spektrum ziehen |
| Notch setzen oder entfernen | Rechtsklick im Spektrum; Alt + Mausrad darauf ändert die Breite |
| Split | Knopf **SPLIT**, oder Umschalt + Klick im Spektrum auf deine Sendefrequenz. Die rote Linie kannst du ziehen |
| Regler zurücksetzen | Doppelklick auf den Regler |
| Fenster skalieren | Ziehen; der Inhalt skaliert mit. Strg + Mausrad zoomt, Strg 0 setzt zurück |

**Kompakt oder ausführlich.** Unter *Darstellung → Hauptfenster* wählst du, ob Band, Betriebsart, Filter, AGC und Schritt als eine
Zeile zum Aufklappen dastehen oder immer sichtbar sind. Hinter *Schritt* stehen **NR** (mit ANF) und **NB** (mit SNB):
Klicke darauf für dieselben Optionen wie unter *Einstellungen → DSP*. Der Knopf ist gelb, wenn etwas an ist.

**Spektrummenü.** Unter dem Zahnrad (kompakt) oder neben dem Spektrum (ausführlich) stehen Zoom, Notch, Spots und:

- **Boden** und **Oberkante** (top): Unter- und Obergrenze von Spektrum und Wasserfall in dB. **Auto** setzt den Boden knapp unter
  das Rauschen, **folgen** hält ihn dort.
- **Wasserfall**: Tempo, von 10 bis 300 %.

Die Farben von Wasserfall und Spektrumlinie stehen unter *Darstellung*. Auf einem langsamen Computer hilft dort die Einstellung
**Sparsam**: weniger Bilder pro Sekunde und weniger Rechenarbeit.

**Senden.** MOX und TUNE sind im TRX-Fenster. Die Obergrenze des Drive und die Tune-Leistung stehen unter
*Einstellungen → Hardware*. Bei *Bandplan (Sendeprüfung)* auf derselben Seite wählst du, wie streng die Engine
prüft, wo du senden darfst.

**MON** lässt dich beim Senden dein eigenes Sendeaudio hören, so wie es in die Luft geht. Daneben steht, wie viele
Millisekunden Verzögerung zwischen deiner Stimme und dem Sender liegen.

**PureSignal** macht dein Sendesignal sauberer: BoltStation misst es zurück und verzerrt es vor, damit weniger
Splatter neben deinem Signal entsteht. Schalte es mit **PS** neben MON ein (nur, wenn du nicht sendest). Der Knopf wird
grün, sobald es eine Korrektur gibt. Beim ersten Mal:

1. Schließe eine Dummyload an oder wähle eine freie Frequenz, und stelle den Drive wie beim normalen Senden ein.
2. Öffne *Einstellungen → PureSignal*, schalte PureSignal ein und starte den **Zweitontest**. Er sendet höchstens 20 Sekunden.
3. Warte, bis *korrigiert* erscheint und der Balken *Rückkopplung* im umrandeten Feld steht. Danach sendest du wie gewohnt.

Eine externe Endstufe wird nicht mitgemessen, außer du führst ein stark gedämpftes Signal davon zum Empfänger zurück.

## 3. Ton und Rauschen

- **Einstellungen → Audio:** Geräte, Equalizer für Empfang und Senden, CFC (Kompressor) und Leveler.
- **Verzögerung** (auf derselben Seite) zeigt je Schritt, wo die Zeit bleibt. Der Knopf **Senden: geringe
  Verzögerung** stellt Sendefilter und CFC auf schnelle Werte. Erklärung (niederländisch):
  [vertraging.md](https://github.com/pe5jw/BoltStation/blob/main/docs/vertraging.md).
- **Einstellungen → DSP:** Rauschunterdrückung. NR1 ist leicht, NR2 ist die übliche Wahl für SSB, NR3 und NR4
  wirken anders auf dasselbe Rauschen, und **NNR** benutzt ein neuronales Netz für Sprache oder CW. *Premium* klingt
  etwas sauberer als *Standard* und kostet ungefähr doppelt so viel Rechenleistung. Außerdem NB und SNB gegen
  Impulsstörungen und ANF gegen Pfeiftöne.
- **Extra Audio ein/aus** (Audio) schickt Ton über ein virtuelles Kabel an ein anderes Programm.

## 4. Decoder

Das Fenster **Decoder** hat einen Reiter je Betriebsart:

| Reiter | Gut zu wissen |
|---|---|
| CW | *Klassisch* ist sofort da; *DeepCW* ist besser bei schwachen Signalen und läuft etwa 2 Sekunden hinterher |
| RTTY | *Klassisch*, *intelligent* oder *tief* (DeepRTTY, nur 45,45 Bd mit 170 Hz Shift). Beim Senden erzeugt die Engine die RTTY selbst |
| PSK | PSK31, 63, 125 und QPSK31. Klicke auf ein Signal, um es auszuwählen |
| Hell | Feld-Hell, Slow Hell, x5, x9, FSK-Hell und Hell 80 |
| SSTV | Startet von selbst beim VIS-Kopf. Bilder kommen nach `data/sstv`; zieh ein Bild hinein, um es zu senden |
| WSPR | Empfangen und senden, vollständig lokal. Die PC-Uhr muss auf eine Sekunde genau gehen |
| FT8/FT4 | Startet ein WSJT-X, das du selbst installiert hast, und stellt es ein. QSOs kommen von selbst ins Log |
| Analyse | Aufnehmen, abspielen und **Signal erkennen** für unbekannte Signale |

Doppelklick auf ein Rufzeichen im empfangenen Text übernimmt es ins Log. Esc stoppt das Senden.

**Uhr prüfen:** *Einstellungen → Verbindungen → Zeit (NTP)*. Das ist aus, denn es verbindet sich mit
einem Zeitserver. Die Adresse deines eigenen Routers geht auch, wenn er die Zeit anbietet.

## 5. Makros und Sprachspeicher

- **Einstellungen → Makros:** Texte für CW, RTTY, PSK, Hell und das Log. `{MYCALL}`, `{CALL}`, `{RST}` und
  Ähnliches werden ausgefüllt. Je Betriebsart kannst du sie exportieren und importieren.
- **Einstellungen → DVK:** Sprachspeicher F1 bis F8. Klicke auf **● aufnehmen**, lade eine WAV- oder MP3-Datei, oder
  lass den Text mit **Text…** sprechen (Piper; einmal herunterladen, danach offline).
- **Operator** (auf der DVK-Seite): Bei mehreren Operatoren hat jeder seine eigenen Aufnahmen. Was jemand nicht selbst
  hat, kommt aus den gemeinsamen Aufnahmen. Not1MM-plus wechselt bei Strg+O oder `OPON` mit.
- **Buchstaben und Ziffern erstellen** gibt Not1MM-plus die einzelnen Buchstaben, um Rufzeichen und Nummern zu sprechen.

Achte bei Piper auf die Lizenz, die bei jeder Stimme steht: Stimmen mit *CC BY-NC* sind nur für
nichtkommerzielle Nutzung.

## 6. Speicher

*Einstellungen → Speicher* bewahrt Frequenz, Betriebsart und Filter auf. Filtere die Liste nach Gruppe, Band und Betriebsart und
klicke auf einen Spaltenkopf, um zu sortieren. Mit den Häkchen verschiebst, exportierst oder löschst du mehrere zugleich. Beim Laden kannst du
**hinzufügen** oder **pro Band und Betriebsart ersetzen**, auch aus einer CSV von Zeus oder CHIRP.

## 7. Log

Das Fenster **Log** führt ein normales Logbuch oder einen Contest für einen Operator. Erstelle eines mit
**neues Log / Contest**. Im Contest macht **Enter** den nächsten Schritt (in Run: CQ, Austausch, loggen und
TU). **Strg+Enter** loggt, ohne zu senden, die **Leertaste** geht zum nächsten Feld, **Alt+W** löscht und **Esc**
stoppt. **ADIF** und **Cabrillo** kommen nach `data\log\export`.

Für einen größeren Contest oder ein Team gibt es [Not1MM-plus mit Renfield-plus](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/contest.de.md).

## 8. DX-Spots

Spots kommen von BoltCluster oder von einem Logger, über TCI. Der Knopf **Spots** schaltet sie im Spektrum ein oder aus;
ein Klick stimmt ab und wählt die Betriebsart. Willst du das Spektrum ruhig halten, öffne unter *Darstellung* die
**Bandmap**: Sie zeigt die Spots eines Bandes als Liste.
[BoltCluster](https://github.com/pe5jw/BoltStation/blob/main/contest/boltcluster/LEES-MIJ.de.md) ist ein eigenes Programm.

## 9. Andere Programme anbinden

Alles steht unter **Einstellungen → Verbindungen** und ist standardmäßig aus.

| Verbindung | Für |
|---|---|
| CAT (Kenwood TS-2000 über TCP) | N1MM+, Log4OM, WSJT-X und die meisten Logger |
| TCI | Not1MM-plus, BoltCluster, WSJT-X: Bedienung, CW, RTTY, Ton und Spots über eine Verbindung |
| Winkeyer (TCP) | Logger, die CW über einen K1EL Winkeyer senden |
| N1MM-Nachrichten (UDP) | Scoreboards und Umschalter, die N1MM-Pakete lesen |
| WSJT-X | QSOs aus WSJT-X ins Log |

Nach einer Änderung bittet BoltStation manchmal darum, die Engine neu zu starten. Unten auf derselben Seite stehen die
CAT-Befehle, mit denen andere Software Makros startet, wie `PB1;` für Sprachspeicher 1.

**CW-Taste:** Eine Handtaste, ein Bug oder ein externer Keyer kommt an den KEY-Anschluss des HL2. Ein Paddle
direkt am HL2 funktioniert nicht, denn die Standardfirmware hat keinen Keyer. Über MIDI geht es
(*Einstellungen → CW*).

**MIDI:** *Einstellungen → MIDI*. Klicke bei einer Aktion auf **Lernen** und drehe oder drücke den Regler.

## 10. Bedienung im Browser

Schalte unter **Einstellungen → Web** den Webzugang ein und wähle einen Zugangscode. Ohne Code kann jeder in deinem
Netzwerk das Funkgerät bedienen und senden. Auf derselben Seite stehen die Adresse, ein QR-Code und die Schritte, um dem
Zertifikat unter Windows, Android, iPhone und Linux zu vertrauen.

**Windows-Firewall.** Auf derselben Seite stellt **alle Ports öffnen** die Firewall für alle Programme der Suite auf
diesem PC ein: BoltStation, Not1MM-plus, Renfield-plus, BoltCluster und BoltVoice. Windows fragt einmal um Erlaubnis.
Installierst du später ein weiteres Programm, klicke noch einmal. Dein Router ändert sich nicht.

Hören, Senden, MIDI und Sprachspeicher funktionieren auch im Browser. Nur im Programm selbst: das
Logbuch, WSJT-X, MIDI am PC und die CW-Taste.

Schließt du das TRX-Fenster, kann BoltStation im Infobereich weiterlaufen, sodass der Webzugang erhalten bleibt.

## 11. Probleme

| Was du siehst | Versuche |
|---|---|
| Webzugang oder eine andere Station kommt nicht herein (Windows) | *Einstellungen → Web → alle Ports öffnen* |
| PureSignal bleibt bei *misst…* | Mehr Drive, oder *Erweitert → HW-Spitzenwert* knapp über den gemessenen Spitzenwert |
| Kein Funkgerät gefunden | IP-Adresse eintragen und **Probe**. Steht dort *BELEGT*, benutzt ein anderes Programm das Funkgerät; mit **Übernehmen** beendest du das |
| ADC übersteuert | *Hardware → LNA* niedriger, oder *auto* ein |
| Ton verzerrt bei hoher Lautstärke | Lautstärke unter +30 dB und den **Leveler** ein |
| CW-Decoder oder RTTY zeigt nichts | Steht das Funkgerät in der richtigen Betriebsart? Der Decoder bietet einen Knopf, um sie richtig einzustellen |
| Verbindung meldet *Port belegt* | Ein anderes Programm benutzt diesen Port: wähle einen anderen |
| Langsamer Computer, ruckelndes Bild | *Darstellung → Sparsam*, NNR auf *Standard* |
| Die Engine fällt plötzlich aus | BoltStation startet sie selbst neu und verbindet das Funkgerät wieder (höchstens dreimal in zehn Minuten). Es wird nie etwas erneut gesendet. Das Log von vor der Störung steht in `data/logs/engine-gestopt-….log` |

Die Logdatei der Engine ist `data/logs/engine-console.log`. Melde ein Problem mit dieser Datei auf
[GitHub](https://github.com/pe5jw/BoltStation/issues); schau vorher nach, ob nichts darin steht, was du nicht teilen willst.
