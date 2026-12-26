# BoltCluster

[Nederlands](https://github.com/pe5jw/BoltStation/blob/main/contest/boltcluster/LEES-MIJ.md) · [English](https://github.com/pe5jw/BoltStation/blob/main/contest/boltcluster/LEES-MIJ.en.md) · **Deutsch**

BoltCluster ist ein eigenes Programm. Es holt DX-Spots, filtert sie und bringt sie über TCI ins Spektrum von BoltStation. Ein Klick auf einen Spot in BoltStation stimmt das Funkgerät ab und stellt die richtige Betriebsart ein.

```
DX-Cluster / RBN / Skimmer im LAN  →  BoltCluster (Filter)  →  TCI  →  station-engine  →  BoltStation-Spektrum
```

## Starten

Entpacke die Datei und starte `boltcluster` (Windows: `boltcluster.exe`). Der Browser öffnet dann http://127.0.0.1:8075, wo du alles einstellst (Niederländisch, Englisch oder Deutsch).

Die Fenster links (Station und Radio, Telnet-Cluster, Filter und Quellen) klappst du mit einem Klick auf den Titel ein und aus. Standardmäßig ist nur Filter offen; ohne Rufzeichen auch Station und Radio. BoltCluster merkt sich deine Wahl im Browser. Ein eingeklapptes Fenster zeigt kurz den Stand, zum Beispiel, wie viele Quellen verbunden sind.

Alle Einstellungen und die Logdatei kommen in den Ordner `data` neben dem Programm.

Optionen:

| Option | Bedeutung |
|---|---|
| `--port 8075` | Port der Weboberfläche |
| `--host 127.0.0.1` | Adresse der Weboberfläche (Standard: nur dieser PC) |
| `--no-browser` | beim Start keinen Browser öffnen |

## Internet

Alle Quellen sind standardmäßig **aus**. BoltCluster verbindet sich nur mit den Servern, die du selbst einträgst und einschaltest, und mit dxcluster.info und Clustern in der Nähe, wenn du auf **Liste aktualisieren** klickst:

- **DX-Cluster:** Telnet zu einem Cluster deiner Wahl (DXSpider, AR-Cluster, CC-Cluster).
- **RBN CW/RTTY** (`telnet.reversebeacon.net:7000`) und **RBN FT8/FT4** (Port 7001): die Skimmer des Reverse Beacon Network. Die Anmeldung erfolgt mit deinem Rufzeichen.
- **Skimmer (LAN):** ein CW Skimmer Server, ein eigener Cluster oder eine andere Quelle in deinem eigenen Netzwerk. Dafür ist kein Internet nötig.

Bei jeder Quelle wählst du einen Cluster aus der **Clusterliste**. **Klicke beim ersten Mal auf Liste aktualisieren**: Die Liste steckt nicht im Programm, nur das RBN ist schon enthalten. Trage vorher dein Rufzeichen und deinen Locator ein und klicke auf Speichern. Die Liste ist nach Entfernung von deinem Locator sortiert (Station und Radio). Ohne Locator rechnet BoltCluster ab der Mitte des Landes deines Rufzeichens, und ohne Rufzeichen nach Kontinent. Oben stehen unter **★ empfohlen** die nächsten Knoten, die jetzt antworten und bei mindestens 80 % ihrer letzten Prüfungen (höchstens 12) geantwortet haben. Innerhalb von 150 km geht der stabilste vor.

Bei jedem Knoten siehst du Ort, Entfernung, Stabilität (den Prozentsatz der Prüfungen von deinem PC aus, bei denen er antwortete), Software und ob er einen Skimmer hat. Die Zeichen bedeuten:

- ✓ = antwortete bei der letzten Prüfung;
- ✗ = antwortete nicht;
- · = noch nicht geprüft.

Mit „nur funktionierende“ blendest du die Cluster aus, die nicht antworteten. **Jetzt testen** prüft Host und Port von deiner eigenen Verbindung aus: BoltCluster verbindet sich, wartet auf den ersten Text (meist die Login-Frage) und sendet selbst nichts. Steht der Cluster in der Liste, zählt das Ergebnis für die Stabilität mit.

**Liste aktualisieren** holt die aktiven Knoten direkt aus der DX Cluster Node Directory von AD1C (dxcluster.info). Danach testet BoltCluster von deiner Verbindung aus das RBN und die 40 nächsten Knoten; das dauert höchstens ein bis zwei Minuten. Ohne Rufzeichen und Locator testet es nur das RBN. Das geschieht nur, wenn du auf den Knopf drückst, und dein Rufzeichen wird nicht mitgeschickt. Die Liste und die Ergebnisse kommen in `data/clusters.json`; Namen und E-Mail-Adressen speichert BoltCluster nicht. Je öfter du die Liste aktualisierst, desto mehr sagt die Stabilitätszahl aus.

Weboberfläche, TCI und Telnet-Cluster bleiben auf diesem PC (der Telnet-Cluster ist nur dann im LAN, wenn du das selbst einschaltest). Es gibt keinen Login, kein Konto und keine Telemetrie.

## Filter

- **Band und Betriebsart:** zum Beispiel nur 20 und 40 m, oder nur CW. Mit „nur das Band des Radios“ siehst du nur Spots auf dem Band, auf dem BoltStation steht. Das geht nur mit einem Funkgerät an TCI; sonst ist das Kästchen grau und du wählst die Bänder selbst.
- **DX:** Kontinent, DXCC-Land (erlauben oder sperren) und CQ-Zone.
- **Spotter in der Nähe:** Kontinent des Spotters, gleiches Land, gleiche CQ-Zone, oder innerhalb einer Entfernung in km von deinem eigenen Locator. Der Standort des Spotters kommt aus dem Locator in der Spotzeile, wenn es ihn gibt, sonst aus der Mitte seines Landes. So siehst du, was in deiner Gegend zu hören ist.
- **Rufzeichen und Wörter:** Rufzeichen erlauben oder sperren (mit `*` als Platzhalter), Spotter sperren, Wörter im Kommentar verlangen oder verbieten (zum Beispiel `POTA`, `IOTA`, `QRT`).
- **Skimmer:** minimales SNR.
- **Alter:** wie lange ein Spot stehen bleibt (Standard 15 Minuten).
- **Eigenes Rufzeichen:** Spots deines eigenen Rufzeichens immer durchlassen, in einer eigenen Farbe.

In der Liste „Empfangen“ siehst du bei jedem Spot, warum er durchgelassen wurde oder nicht.

## TCI

BoltCluster verbindet sich standardmäßig mit `ws://127.0.0.1:40001`, dem TCI-Port der Engine. Es sendet:

- `spot:CALL,Betriebsart,Frequenz,Farbe,Kommentar;` bei einem neuen Spot;
- `spot_delete:CALL;` wenn ein Spot zu alt ist oder nicht mehr durch den Filter kommt.

Andere TCI-Programme bekommen die Spots also auch. Ein Klick auf einen Spot in BoltStation schickt `clicked_on_spot:CALL,FREQ;` an alle TCI-Programme. Ein Logger kann das Rufzeichen dann gleich übernehmen.

## Telnet-Cluster für Logger

BoltCluster ist selbst auch ein einfacher DX-Cluster. Logger wie **Not1MM**, N1MM oder andere Programme verbinden sich damit wie mit jedem anderen Telnet-Cluster und bekommen **dieselben gefilterten Spots** wie das Spektrum von BoltStation.

- Standardmäßig ist er **ein**, auf Port **7373**, nur für diesen PC (`127.0.0.1`).
- Mit „auch für andere PCs im LAN“ lauscht er auf allen Netzwerkkarten, sodass sich auch ein Logger auf einem anderen PC im Haus verbinden kann. Es gibt kein Passwort, schalte das also nur in deinem eigenen Netzwerk ein.
- Die Anmeldung geht wie bei jedem Cluster: Bei `login:` gibst du dein Rufzeichen ein. Danach bekommst du zuerst die Spots, die gerade am Funkgerät stehen, und dann jeden neuen Spot, der durch den Filter kommt.
- Befehle des Loggers (Filter, `set/dx`, `sh/wwv`) ignoriert BoltCluster: Gefiltert wird in der Weboberfläche. `sh/dx` gibt die Spots, die gerade am Funkgerät stehen, `bye` beendet die Verbindung.
- In der Weboberfläche siehst du unter „Telnet-Cluster für Logger“, welche Logger verbunden sind.

**Not1MM:** Stelle in den Einstellungen im Reiter **Cluster** den Server auf `127.0.0.1` und den Port auf `7373` (das ist auch der Standardport von Not1MM), und den Mode auf OPEN. Login darf leer bleiben, dann benutzt Not1MM den Operator. Öffne danach das Clusterfenster und klicke auf Connect. Die Bandmap von Not1MM füllt sich mit denselben Spots.

## Länderliste

`cty.json` ist die Länderliste der AD1C Country Files (Jim Reisert, https://www.country-files.com), in der Form, die Not1MM mitliefert. Willst du eine neuere Liste, lege `cty.dat` von country-files.com in den Ordner `data`. Sie wird dann benutzt.

## Clusterliste

Die Knoten kommen aus der DX Cluster Node Directory von Jim Reisert AD1C (https://dxcluster.info/telnet/), ergänzt um das RBN. BoltCluster liefert diese Liste nicht mit: Dein PC holt sie dort selbst.

## Lizenz

MIT, wie BoltStation (siehe `LICENSE`). Die Länderliste ist © Jim Reisert AD1C, ebenfalls unter der MIT-Lizenz. Die Komponenten
Dritter im gebauten Programm stehen mit ihren Lizenzen in `THIRD-PARTY-NOTICES.txt`.
