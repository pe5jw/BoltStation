# BoltContestSuite: Not1MM-plus, Renfield-plus und BoltCluster für BoltStation

[Nederlands](https://github.com/pe5jw/BoltStation/blob/main/contest/LEES-MIJ.md) · [English](https://github.com/pe5jw/BoltStation/blob/main/contest/LEES-MIJ.en.md) · **Deutsch**

Eigene Builds des Contest-Loggers **Not1MM** und des Multi-OP-Servers **Renfield** (beide von K6GTE,
GPL-3), zum Einsatz zusammen mit BoltStation. Um den Unterschied zu den Originalen deutlich zu machen,
heißen unsere Builds **Not1MM-plus** (Not1MM mit den BoltStation-Patches unten) und **Renfield-plus**
(Renfield mit der sicheren renfield-plus-Schicht). BoltStation verhält sich wie ein gewöhnliches Funkgerät: Not1MM
bedient es über TCI, genau wie ein ExpertSDR-Gerät. Nichts davon steckt in der BoltStation-App selbst.

Diese Datei ist zum Nachschlagen: installieren, alle Anpassungen und Optionen. Willst du wissen, wie du einen Contest fährst, allein oder
im Team, lies die [Contest-Anleitung](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/contest.de.md)
(auch als `HANDBUCH.de.md` in jedem Zip).

## Installieren

Entpacke das Zip, wo du willst; das ergibt die Ordner `not1mm-plus\` und `renfield-plus\` mit
`not1mm-plus.exe` und `renfield-plus.exe` (Linux: ohne `.exe`). Kein Python nötig.
Alles, was das Programm speichert (Einstellungen, Logbücher, Sprachdateien, Fensteranordnung), kommt in
den Ordner **`data`** neben dem Programm, genau wie bei BoltStation. Nichts in AppData, der Registry oder deinem
Benutzerprofil. Zum Aktualisieren das neue Zip über das alte entpacken; `data` bleibt erhalten.

Kommst du von einem älteren Build mit den Ordnern `not1mm\` und `renfield\`: Entpacke den neuen daneben. Beim
ersten Start kopiert Not1MM-plus/Renfield-plus den Ordner `data` aus dem alten Ordner daneben; danach darf der
alte Ordner weg.

### Verknüpfungen

Entpacke alle Zips in denselben Ordner, wo du willst (z. B. ergibt `D:\Radio\` dann `D:\Radio\BoltStation\`,
`D:\Radio\not1mm-plus\`, …), oder die Contest-Programme in den BoltStation-Ordner. Ein Skript im
BoltStation-Ordner erstellt dann die Verknüpfungen, mit den Pfaden, wo alles steht:

- **Windows:** Doppelklick auf `snelkoppelingen.cmd` im BoltStation-Ordner, oder ohne BoltStation im Ordner von
  Not1MM-plus oder Renfield-plus (eine Installation mit `install.ps1`
  bekommt sie von selbst).
  Startmenü-Ordner *BoltContestSuite* und der Desktop.
- **Linux:** `./snelkoppelingen.sh` in einem dieser Ordner (oder `--dir ORDNER`). Menüeinträge und der Desktop,
  nur in deinem eigenen Profil. Renfield-plus, BoltSimBridge und BoltTRXsim öffnen sich in einem Terminalfenster.

Du bekommst eine Verknüpfung pro Programm und drei, die mehrere Programme in der richtigen Reihenfolge starten:

- **BoltContest:** BoltStation, BoltCluster und Not1MM-plus.
- **BoltMMContest:** zuerst Renfield-plus (in einem eigenen Fenster, mit dem Contest-Monitor im Browser), dann dasselbe wie BoltContest.
- **BoltTest:** zuerst BoltTRXsim und BoltSimBridge, dann dasselbe wie BoltMMContest.

Was schon läuft oder nicht da ist, wird übersprungen. Lass das Fenster von Renfield-plus offen: Das ist der Logserver. Der Monitor
(Port 8100, auch für andere Computer) darf geschlossen werden. Starte Renfield-plus während eines Contests nicht mit `--web`: Dann
stoppt der Logserver, sobald du die Webseite schließt oder neu lädst.

Im Menü steht auch **Renfield-plus (N1MM)**: der Contest-Monitor für ein N1MM-Logger+-Netzwerk.
Sind BoltSimBridge und BoltTRXsim auch da, bekommen sie eine eigene Verknüpfung.
`-GeenBureaublad` / `--geen-bureaublad`: nur das Menü, kein Desktop. `-Verwijder` / `--verwijder`: alles wieder entfernen.

## Not1MM mit BoltStation

Am schnellsten: BoltStation starten, dann in Not1MM **File → Setup BoltStation (local)**. Not1MM fragt den
TCI-Port bei BoltStation auf diesem PC ab und stellt alles richtig ein: Funkgerät TCI `127.0.0.1:<Port>`, CW über CAT,
Sprache über TCI aus dem BoltStation-Ordner. Ist TCI in BoltStation aus, bietet Not1MM an, es
einzuschalten (danach einmal die Engine neu starten: Tray-Symbol → Engine neu starten).

Oder von Hand:

1. BoltStation: Einstellungen → Verbindungen → **TCI ein** (Port 40001).
2. Not1MM: Settings → **Radio** → Reiter *Radio 1*: CAT-Methode TCI, Adresse `127.0.0.1`, Port `40001`.
3. Gleicher Reiter: CW-Tastmethode **CAT**. CW geht dann über TCI an BoltStation.
4. Sprachmakros: Not1MM schickt die Sprachdateien über TCI an das Funkgerät, nicht an eine Soundkarte.
   Kein virtuelles Kabel nötig. Willst du doch eine Soundkarte, starte mit `NOT1MM_TCI_VOICE=0`.

### Sprache an einer Stelle: in BoltStation

Not1MM benutzt die Sprachdateien von BoltStation (`<BoltStation>\data\dvk`):

- `[f1]` … `[f8]` in einem Sprachmakro spielt deinen BoltStation-Sprachspeicher F1 … F8 ab.
- Rufzeichen und laufende Nummern (`{HISCALL}`, `{SNT}` …) buchstabiert Not1MM aus den Buchstaben und Ziffern in
  `data\dvk\letters` (`a.wav` … `z.wav`, `0.wav` … `9.wav`). Die erstellst du in BoltStation: Einstellungen →
  DVK → Text zu Sprache → **Buchstaben und Ziffern erstellen** (NATO-Alphabet oder der Buchstabe selbst, Englisch oder
  Niederländisch).
- Hat BoltStation eine Datei nicht, sucht Not1MM im eigenen Ordner `data\<Rufzeichen>\` (z. B.
  `cq.wav` für `[cq]`).

Not1MM findet den BoltStation-Ordner selbst (neben dem Not1MM-Ordner, `C:\BoltStation`, oder unter Linux
`~/BoltStation`). Kommt BoltStation oder BoltVoice später dazu, findet Not1MM es von selbst.
Selbst wählen oder ändern: **File → BoltStation voice folder…**.

Beispielmakros: CQ = `[f1]`, Austausch = `{HISCALL} [f2] {SNT}`.

Was an Not1MM angepasst wurde (die `.diff`-Dateien liegen im Ordner):

| Patch | Was |
|---|---|
| N1 | Alle Daten in `data\` neben dem Programm (oder in `NOT1MM_HOME`), auch die Fensteranordnung (`not1mm.ini`). |
| N2 | Sprachmakros als TCI-Sendeaudio (`trx:0,true,tci;` + Audio auf die TX_CHRONO-Anfragen des Funkgeräts), sobald das Funkgerät über TCI verbunden ist. |
| N3 | Keine automatische Versionsprüfung bei PyPI beim Start; unter Linux kein Menüeintrag und keine Symbole in deinem Profil. Rufzeichensuche, cty/SCP-Updates und DX-Cluster arbeiten nur, wenn du sie selbst einstellst oder startest. |
| N4 | Sprachdateien aus BoltStation (`data\dvk` und `data\dvk\letters`), vor dem eigenen Ordner; Groß- und Kleinschreibung ist egal. Ordner selbst gefunden oder über das Menü File → BoltStation voice folder… gewählt. |
| N5 | Menü File → Setup BoltStation (local): liest den TCI-Port bei der BoltStation-Engine auf `127.0.0.1` und stellt Funkgerät, CW und Sprache richtig ein. |
| N6 | RTTY über TCI: Mit TCI erzeugt das Funkgerät (BoltStation-Engine oder deskHPSDR) die RTTY selbst; fldigi ist zum Senden nicht mehr nötig (Empfang: fldigi oder das RTTY-Fenster von BoltStation). Esc stoppt. Die Betriebsart RTTY wird DIGL, wenn das Funkgerät keine eigene hat. Aus mit `"rtty_via_tci": false` in den Einstellungen. |
| N7 | BoltStation finden: Suche ohne Proxy, zuerst der Ordner einer laufenden BoltStation, danach die bekannten Stellen. Gelingt das nicht, fragt ein Fenster nach dem BoltStation-Ordner, einem Port oder nur TCI. |
| N8 | PACC: Für eine niederländische Station zählt jedes DXCC-Land (auch PA) als Multiplikator je Band und Betriebsart, und bei UA8/9/0, CE, JA, LU, PY, VE, USA, VK, ZS und ZL jedes Rufzeichengebiet einzeln (wie in der Ausschreibung). Neue Multiplikatoren werden im Log markiert. |
| N9 | Niederländisch als Sprache: Language → Nederlands (oder in den Einstellungen, Options). |
| N10 | BoltCluster: Läuft BoltCluster auf diesem PC, wird es beim Start (und bei Setup BoltStation (local)) automatisch der DX-Cluster und das Clusterfenster verbindet sich. Der Port kommt aus den Einstellungen von BoltCluster (Standard 7373). Aus mit `"boltcluster_auto": false` in den Einstellungen. Not1MM ist immer mit einem Cluster verbunden. Der Beispielcluster von Not1MM (`dxc.nc7j.com`) verschwindet dabei aus der Liste; selbst eingerichtete Cluster bleiben stehen. |
| N11 | ARRL Field Day: Ergebnis = QSO-Punkte × Multiplikator für die Sendeleistung (Regel 7.3), nicht × Anzahl der Band-/Betriebsart-Kombinationen. Aus der Leistungskategorie: HIGH ×1, LOW und QRP ×2 (gleich wie Renfield-plus R4). QRP mit Batterie/Solar: `"fd_power_multiplier": 5` in den Einstellungen. Bonuspunkte kommen auf das ARRL-Formular. |
| N12 | PACC: VO1, VO2, VY0, VY1 und VY2 sind eigene Multiplikatoren neben VE1, VE2 usw. (Regel 9.2, Anmerkung 1), und IT9, IG9 und TA1 zählen als Italien und Türkei, denn sie stehen nicht auf der DXCC-Liste (gleich wie Renfield-plus R5). |
| N13 | Zählung nach den Ausschreibungen, mit dem Contestsimulator nachgerechnet. WAG zählt auch während des Contests je Band und Betriebsart. JIDX zählt aus Japan auch Länder. EUHFC und SAC zählen keinen Multiplikator aus einem QSO ohne Punkte. REF zählt Korsika mit, HA-DX gibt 2 Punkte für /MM und /AM, LZ DX benutzt die empfangene Zone und Stew Perry misst ab der Mitte des Feldes. `lib/country_lists.py` wählt je Contest die DXCC- oder WAE-Liste (IT9, IG9, TA1, 4U1V). |
| N14 | Operator wechseln (Strg+O / OPON) bei Multi-OP: Sprachdateien zuerst aus BoltStation `data\dvk\<CALL>\` (und `letters`), danach die gemeinsamen in `data\dvk`. Not1MM schreibt den Operator auch in `data\dvk\operator.txt`, sodass der Sprachspeicher von BoltStation mitwechselt. Ist der Operator das Stationsrufzeichen, gelten die gemeinsamen Aufnahmen. Der ADIF-Export enthält jetzt auch `OPERATOR`. |
| N15 | CW über TCI mit BoltStation: BoltStation nennt CW `CWU` oder `CWL`. Not1MM erkannte das nicht: `CW` eingeben änderte das Funkgerät nicht, und stand das Funkgerät schon in CW, wählte Not1MM die SSB-Makros und Rapport 59. Jetzt sind beide einfach CW, und `CW` eingeben stellt das Funkgerät auf das zuletzt benutzte Seitenband. |
| N16 | Laufende Nummern bei Multi-OP mit Renfield: Wer einen Spot anklickte oder schnell ein Rufzeichen tippte, bekam das Wort `REQUESTED` als gegebene Nummer ins Log, weil Renfield die Nummer etwas später schickt. Jetzt kommt die Nummer doch noch ins Feld, sobald sie da ist. |
| N17 | Das Fenster wartet nicht mehr auf Rotor, Suchdienst oder Cluster. Ohne Rotorprogramm stand Not1MM unter Windows bei jedem Druck auf Esc eine Sekunde still („reagiert nicht“), auch bei geschlossenem Rotorfenster. Rotor und Online-Suche (QRZ, HamQTH) laufen jetzt im Hintergrund, ein Stapel Clusterspots wird in kleinen Stücken verarbeitet, und das Neuberechnen der Multiplikatoren schreibt das Log auf einmal. |
| N18 | Zählung nach den Ausschreibungen, Teil 2 (gleich wie Renfield-plus 0.5.1). CQWS: Ergebnis ist Punkte × Multiplikatoren, und der brasilianische Bundesstaat folgt aus dem Rufzeichen. DARC Schwaben: DN9 ist eine gewöhnliche Klasse N, und das Neuberechnen bleibt nicht mehr an einer laufenden Nummer hängen. ES Field Day: Jede Region zählt einmal, die eigene nicht, und /QRP gibt keine 5 Punkte mehr. ES Manual Key: keine Multiplikatoren, dafür dreimal die eigene Erfahrung mit Bonus. John Moyle: HF und VHF getrennt gezählt. NAC: angefangene Kilometer und der GHz-Faktor des Bandes des QSOs. RSGB Commonwealth: Der Bonus gilt für die ersten drei QSOs mit jedem Rufzeichengebiet je Band. TA VHF UHF: ein QSO je Band, die beste Betriebsart zählt. Trans Tasman: auch VJ, VL und AX. WIA Remembrance: nur QSOs zwischen VK, ZL und P2, auch auf 6 m, 2 m und 70 cm. |
| N19 | Laufende Nummern bei Multi-OP mit Renfield kommen schneller und gehen nicht mehr verloren. Not1MM schaute nur einmal je Sekunde nach einer Antwort und fragte nicht erneut, wenn eine Nachricht im Netzwerk verschwand; wer schnell F2 drückte, sendete das Wort `REQUESTED`. Jetzt ist die Nummer meist innerhalb von 0,2 Sekunden da, eine Anfrage wird jede Sekunde wiederholt (zusammen mit Renfield-plus 0.5.2 kostet das keine Nummern), und ein Makro mit der laufenden Nummer wartet, bis sie da ist. Kommt sie nach 3 Sekunden noch nicht, sendet Not1MM nichts und zeigt das im Fenster an. Esc verwirft ein wartendes Makro. |
| N20 | Die N1MM-Pakete (XML) erzeugt Not1MM mit eigenem Code statt mit dem Paket dicttoxml. Der Inhalt ist derselbe. Grund: dicttoxml fällt unter GPL Version 2 und darf nicht mit PyQt6 (GPL Version 3) in einem Programm stecken. |
| N21 | Mit flrig oder rigctld wartet das Fenster nicht mehr auf das Funkgerät. War das Funkgeräteprogramm aus, stand Not1MM unter Windows sekundenlang still: beim Start, bei F1, bei Esc und beim Ändern des CW-Tempos. Verbinden und Befehle geben geschieht jetzt im Hintergrund, der Reihe nach; Esc hat Vorrang. Ein Makro, das das Funkgerät nach 3 Sekunden noch nicht hat, wird nicht nachträglich gesendet. Ohne Verbindung stimmt die Funkgerätelampe jetzt, und du kannst Frequenz und Betriebsart von Hand eingeben. Das VFO-Fenster benutzt dieselbe Verbindung wie das Hauptfenster. Seit Not1MM 26.12.31 steckt ein Teil davon in Not1MM selbst; flrig wird mit diesem Patch auch gefunden, wenn es erst später startet. |
| N22 | Not1MM sucht eine laufende BoltStation im Hintergrund. Unter Windows konnte das das Fenster beim Start und bei jedem Operatorwechsel sekundenlang aufhalten. Wer kein BoltStation hat, bekommt beim ersten Start auch keine Frage mehr zu Sprachdateien; kommt BoltStation oder BoltVoice später dazu, findet Not1MM es von selbst. Selbst einen Ordner wählen oder die Sprachdateien abschalten geht mit *File → BoltStation voice folder…*. |
| N23 | Verbinden mit Renfield-plus über ein VPN. Steht bei *Multicast Group* eine gewöhnliche IP-Adresse (oder ein Computername) statt 239.1.1.1, wählt sich Not1MM über TCP bei diesem PC ein. Fällt die Verbindung weg, loggt Not1MM weiter, wählt sich von selbst wieder ein und schickt sofort, was noch nicht bestätigt war. *Interface IP* funktioniert jetzt auch wirklich: Multicast geht über diese Netzwerkkarte. |
| N24 | Störungen und Korrekturen bei Multi-OP. QSOs, die Renfield nicht bestätigt hat, werden von selbst nachgeschickt, sobald Renfield wieder da ist, auch wenn Not1MM inzwischen neu gestartet wurde; das gilt für die letzten vier Tage, für ein älteres Log bleibt *Misc → Debug → Mark Contacts Dirty*. Ohne laufende Nummer von Renfield loggt Not1MM nicht mehr mit einer leeren Nummer: Nach 3 Sekunden bittet es dich, selbst eine Nummer einzutragen, und diese Nummer wird auch gesendet. Änderst du ein Rufzeichen im Log, werden Land, Kontinent, WPX-Präfix, Zone und Punkte neu bestimmt, außer was du selbst änderst oder empfangen hast; Renfield bekommt es auch. Die Wolke wird jetzt immer rot, wenn Renfield weg ist, nicht nur während Auto-CQ. |
| N25 | Der ADIF-Import bricht in 26.12.26 ganz am Ende ab, weil das Fenster kein eigenes Feld für Multiplikatoren mehr hat. Dieser Patch zeigt die Punktzahl auf die neue Art. |
| N26 | Die Lizenz steht in `pyproject.toml` in der neuen Schreibweise. Setuptools unterstützt die alte nach dem 18. Februar 2027 nicht mehr, dann könnte das Bauen fehlschlagen. |
| N27 | Der erste Start mit einem neuen Log ist schneller. Not1MM schrieb die Liste mit 251 Contesten Zeile für Zeile auf die Festplatte; auf einer langsamen Platte stand das Programm dadurch eine halbe bis ganze Minute still. Jetzt geschieht das in einem Zug. Wer Not1MM während dieser Wartezeit schloss, dem fehlten danach Conteste in diesem Log; auch das kann nicht mehr passieren. |
| N28 | Jedes QSO hat sein Band. In 26.12.31 bekam nur das erste QSO nach einem Frequenzwechsel das Band; jedes weitere QSO auf derselben Frequenz kam mit Band 0 ins Log und zu Renfield, und dann stimmen Dupes, Multiplikatoren und Punktzahl nicht. Not1MM 27.1.1 trägt das Band beim Loggen selbst ein; dieser Patch tut das schon während der Eingabe. |
| N29 | Kopie der alten Einstellungen. Not1MM 26.12.31 wandelt Funkgerät, Rotor und Cluster in eine neue Form um, die ältere Versionen nicht kennen. Beim ersten Start bleiben die alten Einstellungen als `data/not1mm-old.json` erhalten. Zurück zu einer älteren Version: Not1MM schließen und diese Datei wieder als `data/not1mm.json` ablegen. Die Logs ändern sich nicht. |
| N30 | Nur ein Test von Not1MM selbst (27.1.1): Er hinterließ einen Befehl für den WinKeyer, wodurch manchmal ein anderer Test abstürzte. Am Programm ändert sich nichts. |

## Renfield (Multi-OP)

Renfield-plus muss nur auf einem PC laufen: dem Master oder einem Server. `install.ps1` installiert es trotzdem überall mit; das schadet nicht.
Willst du auf einem PC nur Renfield-plus, z. B. als Monitor bei N1MM: `.\scripts\install.ps1 -Renfield`.
Die anderen Operator-PCs brauchen nur Not1MM-plus: `.\scripts\install.ps1 -Not1MM`.
Unter Windows stellt `install.ps1` auch die Firewall für Renfield-plus ein. Aus dem Zip machst du das mit `firewall-renfield.cmd`; Windows fragt dann um
Erlaubnis. Die Regel gilt nur für eigene Netzwerke und VPNs.

- `renfield-plus.exe` — der Bildschirm in einem Terminalfenster.
- `renfield-plus.exe --web 0.0.0.0 8000` — derselbe Bildschirm als Webseite, für alle im LAN (und über
  deinen Tailnet-Router auch von außen): `http://<pc>:8000`. Ohne `0.0.0.0` nur auf diesem PC.
- `renfield-plus.exe --monitor 0.0.0.0 8100` — der Contest-Monitor: Weltkarte mit gearbeiteten Stationen und
  Grayline, Punktestand, Rate je Arbeitsplatz, Operatoren (wer sitzt wo, seit wann), Bänder je Stunde und die letzten QSOs: `http://<pc>:8100`. Geht zusammen
  mit `--web` (z. B. `--web 0.0.0.0 8000 --monitor 0.0.0.0 8100`).
  Mit den Knöpfen bei *Tonen* (anzeigen, oben) schaltest du jedes Fenster ein oder aus. `http://<pc>:8100/kaart` zeigt nur die
  Karte, im Vollbild (praktisch für einen zweiten Bildschirm). Die Texte des Monitors sind niederländisch.
- `--interface 192.168.1.50` — die Netzwerkkarte mit dieser Adresse benutzen, wenn Not1MM-plus den Server auf
  einem PC mit mehreren Netzwerken (LAN, WLAN, VPN) nicht findet.
- `renfield-plus.exe --n1mm --monitor 0.0.0.0 8100` — hört in einem **N1MM-Logger+**-Netzwerk mit (UDP-Broadcast
  von N1MM) und zeigt das im Monitor. N1MM einstellen und testen:
  [N1MM-KOPPELEN.de.md](https://github.com/pe5jw/BoltStation/blob/main/contest/renfield/N1MM-KOPPELEN.de.md) (auch im Zip von Renfield-plus).
- Den Monitor kannst du auch im Renfield-Bildschirm mit der Taste `m` ein- und ausschalten (oder Klick auf *Monitor aan/uit*
  unten). Ohne `--monitor` startet er dann auf Port 8100, auch im LAN erreichbar.
- `renfield-plus.exe --demo` — der Monitor mit einem nachgespielten PACC in CW und SSB (drei Arbeitsplätze, dazu Live-QSOs)
  auf `http://localhost:8100`. Benutzt einen eigenen Ordner `data-demo`; dein echtes Log bleibt unberührt.
- `renfield-plus.exe --vpn` (oder die Taste `v`) — lässt auch Not1MM-plus-Stationen über ein VPN zu, auf TCP-Port 2239.
  Stationen im selben LAN benutzen einfach weiter Multicast (239.1.1.1). Einrichten: siehe *Stationen über ein VPN* in der
  [Anleitung](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/contest.de.md).

Nach einem Neustart macht Renfield-plus mit dem laufenden Contest weiter, wenn das letzte QSO höchstens vier Tage alt ist.
Stehen in demselben Contest noch QSOs aus einem früheren Jahr, meldet es, dass sie mitzählen. Ohne Netzwerk startet es
einfach und verbindet sich, sobald eines da ist.

Das ist **renfield-plus**: das originale Renfield mit einer sichereren Verarbeitung darüber.
- Ein QSO wird erst bestätigt, wenn es wirklich gespeichert ist; sonst schickt Not1MM es von selbst noch einmal.
- Kaputte oder bösartige Pakete im LAN können das Log nicht mehr löschen oder den Server abstürzen lassen.
- Zwei Operatoren, die dasselbe Rufzeichen in derselben Sekunde loggen, behalten beide ihr QSO.
- Eine vorhandene Datenbank wird beim ersten Start umgebaut, mit einer Sicherung daneben.
- Kommt auch bei Hochbetrieb mit: 1.000 QSOs in 10 Sekunden werden alle gespeichert und bestätigt, und der
  Bildschirm bleibt flott, auch mit 50.000 QSOs im Log (das Original schaffte 111 der 1.000).
- Logdatei: `data\renfield_plus.log` (mehr Einzelheiten mit `RENFIELD_LOG_LEVEL=DEBUG`).
- `renfield-plus.exe --origineel` startet das unveränderte Renfield mit denselben Daten, falls etwas nicht zu stimmen scheint.
- Not1MM muss dafür nicht angepasst werden.

Anpassung (R1): alle Daten (`server_database.db`, Exporte) in `data\` neben dem Programm oder in
`RENFIELD_HOME`.

Anpassung (R2): PACC zählt die Multiplikatoren wie Not1MM-plus (N8): für eine niederländische Station jedes DXCC-Land
(auch PA) je Band und Betriebsart, und bei UA8/9/0, CE, JA, LU, PY, VE, USA, VK, ZS und ZL jedes Rufzeichengebiet einzeln.
Das Ergebnis ist Punkte × Multiplikatoren (Renfield rechnete × (Multiplikatoren + 1)).

Anpassung (R3): Die Conteste ES Open, EU DX, Helvetia und Weekly RTTY laden wieder (im Original
gaben sie beim Auswählen einen Fehler, wegen eines falschen Imports).

Anpassung (R4): ARRL Field Day rechnet nach den Regeln (7 und 7.2): QSO-Punkte × Multiplikator
für die Sendeleistung, aus der Leistungskategorie: HIGH (mehr als 100 W) × 1, LOW und QRP × 2. Das × 5 für
QRP mit Batterie oder Solarstrom und die Bonuspunkte trägst du selbst im ARRL-Formular ein. Das Original
multiplizierte mit der Anzahl der Band-Betriebsart-Kombinationen.

Anpassung (R5): PACC: Rufzeichengebiete VO und VY einzeln und nur DXCC-Länder, gleich wie N12.

Dupe-Meldung zwischen Arbeitsplätzen: Renfield-plus antwortet jetzt auch in SSB richtig, wenn ein anderer Arbeitsplatz die Station schon
hat. Not1MM fragt mit `LSB` oder `USB`, aber im Log steht `SSB`. Nur die Meldung war falsch, das Ergebnis nicht.

Cabrillo: Sprechfunk steht als `PH` darin, eine lange Liste von Operatoren kommt auf mehrere `OPERATORS`-Zeilen. Beim PACC steht
bei mehreren Arbeitsplätzen hinter jedem QSO die Sendernummer (Regel 11.10): 0, 1, 2, ... in der Reihenfolge der Computernamen.
CQ WW CW, SSB und RTTY bekommen die Sendernummer bei Multi-One und Multi-Two. Bei Multi-One ist 0 die Run-Station und 1 die
Multiplikatorstation: Renfield-plus nimmt den PC mit den meisten QSOs in Run als Run-Station. Bei Multi-Two geht es nach
der Reihenfolge der Computernamen. Beim Speichern steht im Fenster von Renfield, welcher PC welche Nummer bekam.
Laufende Nummern stehen beim PACC als `001` im Log. Trage in Not1MM deine Adresse ein, denn der PACC verlangt sie im Kopf.

Loganalyse (Renfield-plus 0.7.0): Schalte den Monitor ein (Taste `m`) und klicke auf *Analyse*, oder öffne
`http://localhost:8100/analyse`. Die Seite arbeitet ohne Internet und aktualisiert sich alle 5 Sekunden, während und nach dem Contest.
Du siehst je Stunde, Operator, Arbeitsplatz und Band die QSOs, Punkte und neuen Multiplikatoren, die aktive Zeit, die beste Stunde,
Run oder S&P, doppelte QSOs und Bandwechsel, wer wann gearbeitet hat und welcher Arbeitsplatz 30 Minuten oder länger still war. Ein
Multiplikator zählt bei dem, der ihn zuerst gearbeitet hat. Es geht um das eigene Team; zum Vergleich mit anderen Stationen kannst
du die ADIF- oder Cabrillo-Datei in [SH6](https://s53m.com/SH6/) öffnen.

ADIF (Renfield-plus 0.6.0): Drücke im Renfield-Bildschirm `a` für eine `.adi`-Datei mit den QSOs aller
Arbeitsplätze. Sie kommt in den Ordner `data` von Renfield-plus, genau wie die Cabrillo-Datei (Taste `c`). Je QSO enthält sie: Zeit, Station, eigenes Rufzeichen,
Operator, Band, Frequenz, Betriebsart, Rapporte, Austausch, Contest, Land, Zone und den Locator, wenn vorhanden. Computername,
Sendernummer (wie in der Cabrillo-Datei), Run oder S&P und Punkte stehen in eigenen Feldern (`APP_RENFIELD_COMPUTER`,
`_TRANSMITTER`, `_RUN` und `_POINTS`); andere Programme können sie überspringen. Eine Station, die an zwei Arbeitsplätzen doppelt
gearbeitet wurde, hat beim zweiten Mal 0 Punkte. Der Operator stimmt nur, wenn jeder beim Wechsel Strg+O oder `OPON` benutzt.
Die Cabrillo-Datei bleibt die Datei zum Einsenden; die ADIF-Datei ist für Analyse und andere Logprogramme.

Nur N1MM und kein Not1MM (Renfield-plus 0.9.0): Mit `i` liest du den ADIF-Export von N1MM ein, um verpasste QSOs zu
ergänzen, mit `s` gibst du Locator und Leistung an. Siehe
[N1MM-KOPPELEN.de.md](https://github.com/pe5jw/BoltStation/blob/main/contest/renfield/N1MM-KOPPELEN.de.md).

## Quellcode und Lizenz

Not1MM und Renfield: © Michael Bridak (K6GTE) und Mitwirkende, GNU GPL v3 oder später. Die Patches und Renfield-plus sind von
PE5JW und fallen unter dieselbe Lizenz. Not1MM-plus enthält PyQt6 (nur GPL v3), daher fällt dieses Programm als Ganzes unter
GPL v3. Du darfst beide Programme benutzen, ändern und weitergeben, wenn du Lizenz und Quellcode mitgibst.

- `LICENSE-….txt`: der Lizenztext. `BRON.txt`: Version, Commit und Baudatum.
- `THIRD-PARTY-NOTICES.txt`: alle Komponenten Dritter im Programm, mit ihren Lizenzen.
- Der vollständige Quellcode liegt jedem Release als `…-boltstation-source.tar.gz` bei und steht in
  [pe5jw/BoltStation](https://github.com/pe5jw/BoltStation) (Ordner `contest/`, Bauschritte in
  `.github/workflows/contest.yml`).

Das ist kein offizielles Release von Not1MM oder Renfield; melde Probleme mit diesen Builds bei BoltStation, nicht bei K6GTE.

## BoltCluster

Auch BoltCluster gehört zur BoltContestSuite: ein eigenes Programm, das DX-Spots von einem DX-Cluster, dem RBN oder einem Skimmer in deinem LAN filtert und über TCI ins BoltStation-Spektrum bringt. Erklärung:
[boltcluster/LEES-MIJ.de.md](https://github.com/pe5jw/BoltStation/blob/main/contest/boltcluster/LEES-MIJ.de.md).
