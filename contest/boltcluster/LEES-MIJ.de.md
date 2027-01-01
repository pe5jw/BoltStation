# BoltCluster

[Nederlands](https://github.com/pe5jw/BoltStation/blob/main/contest/boltcluster/LEES-MIJ.md) · [English](https://github.com/pe5jw/BoltStation/blob/main/contest/boltcluster/LEES-MIJ.en.md) · **Deutsch**

BoltCluster ist ein eigenes Programm. Es holt DX-Spots, filtert sie und bringt sie über TCI ins Spektrum von BoltStation. Ein Klick auf einen Spot in BoltStation stimmt das Funkgerät ab und stellt die richtige Betriebsart ein.

```
DX-Cluster / RBN / Skimmer im LAN  →  BoltCluster (Filter)  →  TCI  →  station-engine  →  BoltStation-Spektrum
```

## Starten

Entpacke die Datei und starte `boltcluster` (Windows: `boltcluster.exe`). Der Browser öffnet dann http://127.0.0.1:8075, wo du alles einstellst (Niederländisch, Englisch oder Deutsch).

Die Fenster links (Filter, Station und Radio, Telnet-Cluster und Quellen) klappst du mit einem Klick auf den Titel ein und aus. Standardmäßig ist nur Filter offen; ohne Rufzeichen auch Station und Radio. BoltCluster merkt sich deine Wahl im Browser. Ein eingeklapptes Fenster zeigt kurz den Stand, zum Beispiel, wie viele Quellen verbunden sind.

Die Listen „Auf dem Radio“ und „Empfangen“ haben eine feste Höhe und feste Spalten, damit der Bildschirm bei einem neuen Spot nicht springt. Abgeschnittenen Text liest du ganz, wenn du die Maus darüber hältst. Scrollst du nach unten, bleibst du auf derselben Zeile.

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
- **Zentraler BoltCluster:** der BoltCluster auf einem anderen PC, siehe [Mehrere Stationen](#mehrere-stationen-zentral-und-lokal).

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
- Ein eigener Spot des Loggers (`dx CALL Frequenz`, in Not1MM **Strg+S**) geht an alle verbundenen Logger und Stationen, nicht an den DX-Cluster im Internet.
- Andere Befehle des Loggers (Filter, `set/dx`, `sh/wwv`) ignoriert BoltCluster: Gefiltert wird in der Weboberfläche. `sh/dx` gibt die Spots, die gerade am Funkgerät stehen, `bye` beendet die Verbindung.
- In der Weboberfläche siehst du unter „Telnet-Cluster für Logger“, welche Logger verbunden sind.

**Not1MM:** Stelle in den Einstellungen im Reiter **Cluster** den Server auf `127.0.0.1` und den Port auf `7373` (das ist auch der Standardport von Not1MM), und den Mode auf OPEN. Login darf leer bleiben, dann benutzt Not1MM den Operator. Öffne danach das Clusterfenster und klicke auf Connect. Die Bandmap von Not1MM füllt sich mit denselben Spots.

## Mehrere Stationen: zentral und lokal

Bei mehreren Stationen, zum Beispiel im Contest mit einem Team, muss nur ein BoltCluster ins Internet. Die anderen holen ihre Spots dort.

```
DX-Cluster / RBN  →  zentraler BoltCluster  →  Port 7373 im LAN  →  BoltCluster je Station  →  eigenes Funkgerät und Logger
```

**Auf dem zentralen PC** (das darf auch eine der Stationen sein):

1. Schalte bei **Quellen** den DX-Cluster und das RBN ein.
2. Setze bei **Telnet-Cluster für Logger** das Häkchen **auch für andere PCs im LAN**.
3. Halte die Filter weit und lass *nur das Band des Radios* aus. Ein Spot, der hier aufgehalten wird, kommt bei keiner Station an.
4. Hängt an diesem PC kein Funkgerät, schalte bei **Station und Radio** das Kästchen hinter *TCI des Radios* aus.
5. Klicke auf **Speichern**. Lass BoltCluster in der Firewall auf TCP-Port 7373 zu; unter Windows kommt diese Frage meist von selbst, oder nimm in BoltStation *Einstellungen → Web → alle Ports öffnen*.

**Auf jeder Station:**

1. Trage bei **Quellen** unter **Centrale BoltCluster** (zentraler BoltCluster) die IP-Adresse des zentralen PCs ein; die Quelle schaltet sich dann von selbst ein. Fehlt diese Quelle (nach einem Update), klicke auf **+ zentraler BoltCluster**. Die anderen Quellen bleiben aus.
2. Trage dein Rufzeichen bei **Station und Radio** ein. Stelle die Filter so ein, wie dieser Operator sie will, und klicke auf **Speichern**.
3. BoltStation und Not1MM auf diesem PC bleiben, wie sie sind: Sie benutzen den eigenen BoltCluster (`127.0.0.1`).

In der Weboberfläche des zentralen PCs siehst du, welche Stationen verbunden sind.

Gut zu wissen:

- **Wird eine Station weiter gespottet,** gibt der zentrale BoltCluster das jede Minute weiter. Der Spot bleibt dann auch auf den Stationen stehen.
- **War der zentrale kurz weg,** versucht eine Station es alle 5 Sekunden erneut.
- **Eigene Spots** (Strg+S in Not1MM) gehen über den zentralen BoltCluster an alle Stationen, auch wenn dein eigener Filter sie aufhält. Die Filter des zentralen und jeder anderen Station gelten aber. Sie gehen nie ins Internet.
- **Steht ein Rufzeichen auf zwei Bändern,** zeigt das Funkgerät den Spot auf dem Band, auf dem es steht. TCI kennt nur einen Spot je Rufzeichen.
- Nimm auf allen PCs dieselbe Version von BoltCluster (0.5.0 oder neuer).
- Es gibt kein Passwort: Benutze das nur in deinem eigenen Netzwerk oder über ein VPN.

## Länderliste

`cty.json` ist die Länderliste der AD1C Country Files (Jim Reisert, https://www.country-files.com), in der Form, die Not1MM mitliefert. Willst du eine neuere Liste, lege `cty.dat` von country-files.com in den Ordner `data`. Sie wird dann benutzt.

## Clusterliste

Die Knoten kommen aus der DX Cluster Node Directory von Jim Reisert AD1C (https://dxcluster.info/telnet/), ergänzt um das RBN. BoltCluster liefert diese Liste nicht mit: Dein PC holt sie dort selbst.

## Lizenz

MIT, wie BoltStation (siehe `LICENSE`). Die Länderliste ist © Jim Reisert AD1C, ebenfalls unter der MIT-Lizenz. Die Komponenten
Dritter im gebauten Programm stehen mit ihren Lizenzen in `THIRD-PARTY-NOTICES.txt`.
