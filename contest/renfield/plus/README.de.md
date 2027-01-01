# renfield-plus

[Nederlands](README.md) · [English](README.en.md) · **Deutsch**

Eine sicherere und schnellere Variante von [renfield](https://github.com/mbridak/renfield), dem Contest-Sammelserver für Not1MM, mit einem Live-Contest-Monitor (Webseite).

renfield-plus ist **eine Schicht über dem originalen renfield**, keine Kopie des Quellcodes. Das Paket hat `renfield` als Abhängigkeit, erbt alles davon (Bildschirm, Plug-ins, Cabrillo) und ersetzt nur, was nötig ist. So kann es mit Updates des Originals Schritt halten.

## In BoltStation

Das ist das Renfield der BoltContestSuite. Der Contest-Build holt Renfield aus dem Fork
`pe5jw/renfield`, wendet die Patches aus `contest/renfield/patches/` an (R1 bis R5) und installiert
renfield-plus darüber. `renfield-plus.exe` startet renfield-plus; `renfield-plus.exe --origineel` startet das
unveränderte Renfield (mit demselben Datenordner), falls etwas nicht zu stimmen scheint.

Direkt aus dem Repo ausführen:

```sh
bash contest/fetch.sh renfield src && pip install ./src
pip install --no-deps -e "contest/renfield/plus[dev]" && pytest contest/renfield/plus
python -m renfield_plus
```

Not1MM muss nicht angepasst werden: Das UDP-Protokoll ist unverändert.

## Was ist anders (Phase 1 und 2, fertig)

| Thema | renfield | renfield-plus |
| --- | --- | --- |
| ACK an den Client | Immer, auch wenn das Speichern misslingt | Nur nach erfolgreichem Schreiben |
| SQL | f-Strings mit Eingaben aus dem Netzwerk | Überall `?`-Platzhalter |
| Speichern | Erst zählen, dann einfügen | Upsert auf `ID` |
| Zwei QSOs, gleiches Rufzeichen, gleiche Sekunde | Zweites verschwindet still | Beide behalten |
| Unbekanntes Feld in einem Paket | Schreiben misslingt, ACK geht trotzdem raus | Feld ignoriert |
| Kaputtes Paket oder `ISDUPE` ohne Contest | App kann abstürzen | Ignoriert und protokolliert |
| Contestname aus dem Netzwerk | Direkt in `import_module` | Nur `A-Z a-z 0-9 _ -` |
| Datenbank | Verbindung je Abfrage, keine Indizes | WAL, Indizes, eine feste Verbindung |
| Empfang (Phase 2) | `recv` in der Oberflächenschleife, ~5 Pakete/s, `recv(2048)` | Eigener Thread mit Warteschlange, 4 MB Puffer, `recv(65535)` |
| Verarbeitung (Phase 2) | Jedes Paket eine eigene Transaktion | Bis zu 200 Pakete je Transaktion; ACKs nach dem Commit |
| Bildschirm (Phase 2) | Statistik und Punktestand bei jedem Paket, in der Oberfläche | Höchstens 2× je Sekunde, in einem Hintergrund-Thread berechnet |
| Doppeltes QSO an zwei Arbeitsplätzen | Zählt zweimal | Zählt einmal (0.3.0) |
| Multiplikatoren | Je Plug-in, oft je Arbeitsplatz gezählt | Nach der Ausschreibung über alle Arbeitsplätze zusammen, `scoring.py` (0.3.0) |
| Contestname anders als in Not1MM | Punktestand bleibt 0 | Gleicher Name (0.3.0) |
| Conteste | 64 | Auch All Asian, ARI, EUHFC, HA-DX, King of Spain, Oceania, RDXC und WAG (0.3.0) |
| Bildschirmprotokoll | Wächst endlos, je Zeile alles neu gezeichnet | 300 Zeilen, einmal je Takt gezeichnet |

**Gemessen** (`scripts/bench_fase2.py`: 1.000 POSTs in 10 s über Multicast, Datenbank mit 50.000 QSOs,
CQ WW CW aktiv):

| | renfield | renfield-plus 0.2.0 |
| --- | --- | --- |
| Gespeichert und bestätigt | 111 von 1.000 (nach 30 s) | 1.000 von 1.000 (sofort) |
| Längster Ruckler der Oberfläche | 284 ms | 30 bis 45 ms (Ziel: unter 50 ms) |
| Verarbeitung je POST | | ungefähr 0,1 ms |

Ein Stapel, der als Ganzes misslingt, wird noch einmal einzeln verarbeitet (alle Schreibvorgänge sind idempotent auf
`ID`); erst danach gehen die ACKs raus.

Eine vorhandene Datenbank wird beim ersten Start umgebaut; vorher wird daneben eine Sicherung angelegt (`server_database.db.pre-plus.bak`).

## Zählung (0.3.0)

`src/renfield_plus/scoring.py` enthält je Contest die Multiplikatoren als SQL über das gemeinsame Log, den Namen,
den Not1MM benutzt, und die Dupe-Regel. Ein Contest, der dort nicht steht, zählt mit dem Plug-in des
Originals. Die Zählung wird von `contest/simulator` nachgerechnet; die Punkte je QSO kommen von Not1MM.

## Conteste, die nur Not1MM hat (0.5.0)

Not1MM kennt 35 Conteste, die das originale Renfield nicht hat. Renfield-plus kann sie alle laden:
11 zählten schon über `scoring.py` (mit einer Vorlage für die Cabrillo-Datei), die anderen 24 stehen in
`src/renfield_plus/not1mm_contests.py`, übernommen aus den Plug-ins von Not1MM: Dupe-Regel,
Multiplikatoren, Ergebnis und die Form der Cabrillo-Zeilen. `plus_plugin.py` ist das Plug-in, in das diese
Definition kommt. Conteste mit eigener Dupe-Regel (Zeitabschnitte, drei Stunden, je Betriebsart) zählen ein Dupe
zwischen Arbeitsplätzen einmal; wo Not1MM je Arbeitsplatz einen Bonus gibt (RSGB Commonwealth, NAC), zählt
Renfield-plus ihn neu über das ganze Log. dxpedition und randomgram haben auch in Not1MM kein Cabrillo.

Seit 0.5.1 sind sie mit `contest/simulator` gegen die Ausschreibungen nachgerechnet. Das ergab andere Zählungen
für CQWS, ES Field Day, ES Manual Key, John Moyle, NAC, RSGB Commonwealth, TA VHF UHF, Trans Tasman
und WIA Remembrance. Benutze an den Arbeitsplätzen Not1MM-plus mit Patch N18: Er schreibt den Bundesstaat (CQWS)
und den Bonus je Feld (NAC) ins Log.

## ADIF-Export (0.6.0)

Die Taste `a` schreibt das Log aller Arbeitsplätze als ADIF 3.1.6 in den Benutzerordner (in der gebauten Version: den Ordner `data`; `adif.py`), mit `OPERATOR` und
in eigenen Feldern dem Computernamen, der Sendernummer, Run oder S&P und den Punkten. In welche Spalten Not1MM den empfangenen
Austausch schreibt, ist je Contest verschieden; das steht in `RECEIVED`. Füge einen neuen Contest dort hinzu, wenn er nicht
einfach `NR` benutzt. Die Punkte sind die je QSO, ohne die Boni, die ein Contest über das ganze Log zählt.

## Ohne Not1MM: ADIF einlesen und eigene Station (0.9.0)

Die Taste `i` (`adif_import.py`) liest den ADIF-Export von N1MM Logger+ ein und fügt nur hinzu, was fehlt: Ein QSO ist schon da
bei gleicher N1MM-ID, oder bei gleichem Rufzeichen, Band und gleicher Betriebsart innerhalb von 60 Sekunden. Eine Datei eines anderen Contests als
des laufenden wird abgelehnt. Die Taste `s` (`own_station.py`) speichert den eigenen Locator und die Leistung in `station.json`; sie gelten,
solange kein Not1MM-Master sie meldet. Der N1MM-Port wird nie mit einem anderen Programm geteilt: Ist er belegt, steht das
auf dem Bildschirm.

## Laufende Nummern auf null (0.10.2)

Die Taste `Z` setzt die laufenden Nummern für alle Arbeitsplätze zurück, nach einer Rückfrage; die nächste Nummer ist dann 1. Im
originalen Renfield tut diese Taste nichts.

## Hilfe (0.11.0)

Die Taste `h` (auch `?` oder `F1`) öffnet eine Hilfe auf Niederländisch mit vier Reitern: Tasten, neuer Contest, Speichern und Einsenden,
und Probleme lösen. Solange sie offen ist, tun die Tasten des Hauptfensters nichts. Der Text steht in `help.py`; eine neue
Taste gehört auch dorthin (`test_help.py` achtet darauf). Die Taste `R` fragt jetzt erst nach, bevor sie das Log löscht. Die Taste `c` ohne Contest gibt jetzt eine Meldung; das Original
beendet sich dann.

## Contest-Monitor (0.4.0)

`renfield-plus --monitor` startet neben dem Bildschirm eine Webseite auf `http://localhost:8100`
(`--monitor 0.0.0.0 8100` für das LAN; auch zusammen mit `--web`). Auf der Seite (Texte niederländisch):

- Weltkarte mit jedem gearbeiteten QSO als Punkt, je Band gefärbt (Filter je Band, Tooltip), der eigene
  Standort und die Grayline: Tag, Dämmerung und Nacht, jede Minute aktualisiert;
- Kopfzeile mit Punktestand, QSOs, Punkten, Mults, Rate der letzten Stunde, Contestzeit (vergangen und
  verbleibend) und einem geschätzten Endstand bei der jetzigen Rate;
- je Arbeitsplatz: Operator, Band und Betriebsart jetzt, Rate über 10 und 60 Minuten, Summe, letztes QSO, mit einer
  Warnung, wenn ein Arbeitsplatz 15 Minuten still ist (`?stil=30` in der URL) oder zwei Arbeitsplätze auf demselben
  Band und in derselben Betriebsart sind;
- Operatoren: wer an welchem Arbeitsplatz sitzt und seit wann (Operatorwechsel mit Strg+O / OPON in Not1MM),
  QSOs und Rate je Operator, und wer Pause hat;
- Rate je Arbeitsplatz im Zeitverlauf, QSOs je Band je Stunde und die letzten QSOs.

`/analyse` (0.7.0) analysiert das laufende Log und aktualisiert sich alle 5 Sekunden (`monitor/analysis.py`): je Stunde,
Operator, Arbeitsplatz, Band und Betriebsart die QSOs, Punkte und neuen Multiplikatoren, aktive Zeit, beste 60 Minuten, Run oder S&P,
Länder, doppelte QSOs und Bandwechsel; wer wann gearbeitet hat, und die Pausen von 30 Minuten oder länger je Arbeitsplatz. Oben
filterst du nach Arbeitsplatz, Operator, Band und Betriebsart. Die Zählung ist die des Punktestands: Ein Multiplikator gehört zu dem QSO, das
ihn zuerst brachte. Für Conteste, deren Plug-in selbst zählt, stehen die Regeln dafür in `scoring.PLUGIN_MULTS`.

Mit den Knöpfen bei *Tonen* (anzeigen) schaltest du jedes Fenster ein oder aus; der Rest verteilt sich von selbst auf die Spalten (der Browser merkt es sich). `/kaart` ist eine Seite mit
nur der Karte und den Band- und Betriebsartknöpfen, im Vollbild.

### Mithören in einem N1MM-Logger+-Netzwerk

`renfield-plus --n1mm [Host] [Port]` (Standard 0.0.0.0 12060, oder `RENFIELD_N1MM="host:port"`) lauscht
auf den UDP-Broadcast von N1MM Logger+ (*Broadcast Data*: Contacts und Radio). `contactinfo`,
`contactreplace`, `contactdelete` und `RadioInfo` werden in die Pakete umgewandelt, die Not1MM schickt, und gehen
durch dieselbe Verarbeitung: Die QSOs kommen in die Renfield-Datenbank (dedupliziert über die ID von N1MM), und
Monitor, Punktestand und ADIF-Export funktionieren wie bei Not1MM. Der Contest folgt dem `contestname` von N1MM
(`CQWWCW` -> `cq_ww_cw`); sonst `RENFIELD_N1MM_CONTEST=<Plug-in>`. `renfield-plus --n1mm-test [Host] [Port]`
ahmt ein N1MM-Netzwerk nach. Code in `n1mm.py` und `n1mm_sim.py`; N1MM einstellen:
[`../N1MM-KOPPELEN.de.md`](../N1MM-KOPPELEN.de.md). Kontakte von `--n1mm-test` sind an ihrer ID erkennbar und werden
gelöscht, sobald das echte N1MM etwas schickt, und bei jedem Start.

### Stationen über ein VPN

`stations.py` ist ein TCP-Server neben dem Multicast (Taste `v`, `--vpn [Port]` oder `RENFIELD_VPN`; standardmäßig aus). Ein
entferntes Not1MM-plus (Patch N23) wählt sich ein, meldet sich mit `HELLO` und schickt danach dieselben JSON-Pakete, eines je
Zeile. Antworten gehen an den Multicast und an die Station, die gefragt hat; Chat geht in beide Richtungen. Eine Station, die
35 Sekunden schweigt, ist weg. Nur private und Tailnet-Adressen kommen herein.

### Neustart und Netzwerk

`resume.py` speichert den laufenden Contest in `last_contest.json` und stellt ihn beim nächsten Start wieder her (letztes QSO
höchstens vier Tage alt), und warnt vor QSOs von einem früheren Mal. `network.py` öffnet den Multicast-Socket auch
ohne Netzwerk und versucht es alle 5 Sekunden erneut; `--interface <ip>` (oder `RENFIELD_INTERFACE`) wählt die Netzwerkkarte.

Die Seite liest nur (eigene Datenbankverbindung, nur GET) und kommt ganz aus dem Paket: kein
Internet nötig. Land und Position kommen aus dem Locator oder sonst aus cty.dat (AD1C, über Not1MM);
die Karte ist Natural Earth (gemeinfrei). `scripts/make_monitor_data.py` erstellt beide Dateien
neu. Die Contestdauer steht in `monitor/data.py` (andere Conteste: `?duur=24` in der URL oder
`RENFIELD_MONITOR_HOURS`). Ist das Log älter als 12 Stunden (Simulator, altes Log), schaut die Seite ab dem letzten QSO
zurück.

`renfield-plus --demo` spielt einen PACC in CW und SSB nach (`monitor/demo.py`): 18 Stunden Log mit drei Arbeitsplätzen
und danach Live-QSOs, als dieselben Pakete, die Not1MM schickt. Eigener Datenordner (`data-demo`).

## Roadmap

1. Datensicherheit (fertig)
2. Netzwerk und Leistung (fertig, 0.2.0)
3. Tests und CI (fertig)
4. Webseite zur Contest-Überwachung (Schritt 1 fertig, 0.4.0; Loganalyse fertig, 0.7.0; Schritt 2: Mults im Zeitverlauf, Kontinente,
   nicht gearbeitete Clusterspots auf der Karte, Kioskmodus)
5. Plug-ins und Protokoll, teils mit Not1MM (Wiederholung der laufenden Nummer fertig, 0.5.2; ADIF 0.6.0; N1MM-Anbindung fertig; offen: Reverse Feed)

## Entwickeln und testen

```sh
bash contest/fetch.sh renfield src                       # Renfield aus dem Fork, mit unseren Patches
pip install -c contest/renfield/constraints.txt ./src pytest pytest-cov ruff
pip install --no-deps -e contest/renfield/plus
pytest contest/renfield/plus --cov=renfield_plus         # ~140 Tests, ~20 s
ruff check contest/renfield/plus
```

| Test | Was |
| --- | --- |
| `test_db.py`, `test_dispatch.py` | Datenbank (Upsert, Injection, Stapel, Cache) und jeder Befehl, auch kaputte Pakete |
| `test_app.py` | Empfänger-Thread, Stapel, ACK nach Commit, verzögertes Aktualisieren, Punktestand im Hintergrund |
| `test_plugins.py` | Jedes Contest-Plug-in rechnet mit unserer Datenbank genau wie mit dem Original; feste Ergebnisse für CWT, CQ WW CW und ARRL Field Day |
| `test_cabrillo.py` | Cabrillo dieser drei Conteste gleich dem Original und `tests/golden/*.log` |
| `test_cabrillo_golden.py` | das Log, das man einreicht (`tests/golden/plus_*.log`), für PACC (PA und Ausland), CQ WW, WPX, CQ 160, ARRL DX, IARU HF, Fieldday, SAC, WAG, SPDX, ARI 40/80 und Stew Perry: Ergebnis nach den Regeln nachgerechnet, jedes QSO mit dem empfangenen Austausch. Neu erzeugen: `UPDATE_GOLDEN=1 pytest tests/test_cabrillo_golden.py` |
| `test_analysis.py` | Analyseseite: Zahlen je Gruppe, Pausen, Filter, Multiplikatoren gleich dem Punktestand je Contest |
| `test_n1mm.py` | N1MM-Anbindung: Pakete umwandeln, deduplizieren, ändern und löschen |
| `test_resume_network.py` | Contest zurück nach einem Neustart, Warnung vor alten QSOs, Test-QSOs, Start ohne Netzwerk |
| `test_monitor.py` | Contest-Monitor: Daten, Seiten, Karte und Operatoren |
| `test_adif.py` | ADIF-Export: Felder, Austausch je Contest, Sendernummer, Punkte bei einem Dupe |
| `test_stations.py` | Stationen über TCP: Anmelden, Antworten, Chat, erneutes Einwählen, Ablehnen, zusammen mit dem Multicast |
| `test_integration.py` | Die echte App ohne Bildschirm, über Multicast: NEWDB, POST, ISDUPE, CONTACTCHANGED, GET_SN, DELETE (übersprungen ohne Multicast) |
| `test_upstream_drift.py` | Warnt, wenn Upstream etwas ändert, worauf wir uns stützen |
| `scripts/bench_fase2.py` | Messung: 1.000 QSOs in 10 s auf ein Log mit 50.000 |

CI: `.github/workflows/renfield-plus.yml` (ruff, und pytest mit Python 3.11–3.13, Linux und Windows,
Abdeckung mindestens 80 %). Der Build benutzt die festen Versionen aus `contest/renfield/constraints.txt`;
nach einem Renfield-Update mit neuen Abhängigkeiten: `scripts/update_constraints.sh`.

Beim Testen im Original (26.10.4) gefunden und mit Patches in `contest/renfield/patches/` gelöst:
R3 lässt die Plug-ins `es_open`, `eudx`, `helvetia` und `weekly_rtty` wieder laden (falscher Import oder ein
`assert` auf etwas, das es nicht gibt); R4 lässt ARRL Field Day Punkte × Multiplikator für die Sendeleistung
rechnen statt × Anzahl der Band-Betriebsart-Kombinationen.

## Mit Upstream Schritt halten

Siehe [UPSTREAM.md](UPSTREAM.md) (niederländisch): was wir überschreiben, wie die Warnung bei einer Upstream-Änderung funktioniert, und wann ein Umstieg auf einen vollständigen Fork besser ist.

## Lizenz

GPL-3.0-or-later, wie renfield; siehe [LICENSE](LICENSE). Die Länderliste ist © Jim Reisert AD1C (MIT), die Karte Natural
Earth (gemeinfrei).
