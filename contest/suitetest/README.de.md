# Suitetest

[Nederlands](README.md) · [English](README.en.md) · **Deutsch**

Startet alle Apps der BoltContestSuite wirklich, stellt sie ein und spielt einen PACC als Multi-Multi nach:
sechs Arbeitsplätze, einer je Band (160 bis 10 m), mit zwölf Operatoren, die sich ablösen und in CW und
SSB arbeiten. Der Test drückt dieselben Tasten wie ein Operator und vergleicht danach alles mit dem, was
es hätte sein müssen. Dauert ein bis zwei Minuten.

Der [Contestsimulator](../simulator/README.de.md) prüft die Zählung aller Conteste ohne die
Fenster. Dieser Test prüft, ob die Apps zusammenarbeiten.

## Was läuft

| App | Wie |
| --- | --- |
| Not1MM-plus, sechsmal | das echte Programm mit eigenem Datenordner; Fenster unsichtbar, oder sichtbar mit `--vensters` |
| Renfield-plus | das echte Programm mit dem Contest-Monitor, ohne Terminal |
| BoltCluster | das echte Programm, mit einem nachgeahmten DX-Cluster als Quelle |
| BoltStation-Engine | mit `--engine`: die echte Engine, auf dem Sprachordner von Arbeitsplatz 1 |
| Funkgerät | je Arbeitsplatz nachgeahmt: Ohne Funkgerät weigert sich die Engine zu senden. `--engine` prüft, ob die Betriebsarten sich wie beim echten verhalten |

Der Test benutzt eigene Ports, temporäre Ordner und eine andere Multicastgruppe (239.1.1.77) als die
echten Apps. Dein echtes Log bleibt also unberührt, auch wenn Not1MM oder Renfield in deinem Netzwerk läuft.

## Was geprüft wird

- **Starten:** Stationsdaten und PACC über die Fenster des ersten Starts, *Setup BoltStation
  (local)*, die Verbindung mit Renfield und BoltCluster, und ein Spot, der überall ankommt.
- **Operatorwechsel** (Strg+O und `OPON`): Operator in Not1MM und in `data/dvk/operator.txt`, der richtige
  Sprachordner, die Meldung bei einem Operator ohne Aufnahmen, und die Engine, die mitwechselt.
- **Makros:** jede Taste in Run und S&P. In CW muss der Text stimmen. In SSB ist jede Sprachdatei
  erkennbar, der Test hört also, von wem die Aufnahme ist. Ein Operator ohne (alle) eigenen Aufnahmen muss
  die gemeinsamen bekommen.
- **VPN-Stationen:** Die letzten zwei Arbeitsplätze wählen sich über TCP bei Renfield-plus ein, die anderen benutzen
  Multicast. Alle Prüfungen gelten für beide.
- **QSOs:** was in Not1MM und in Renfield steht, mit Operator, Band, Betriebsart und Arbeitsplatz, und die
  Dupe-Meldung, auch wenn ein anderer Arbeitsplatz die Station schon hatte. In der letzten Schicht tauschen die
  Arbeitsplätze von 160 und 10 m dafür das Band.
- **Laufende Nummern** (`--land DL` oder ein anderes Land): Renfield vergibt sie über alle Arbeitsplätze. Was
  gegeben oder gesprochen wurde, muss im Log stehen, und keine Nummer darf zweimal vorkommen. Bei einem
  Teil der QSOs drückt der Operator F2 schon, bevor die Nummer da ist, oder die erste Anfrage
  geht verloren. Der Bericht nennt, wie lange das Warten auf die Nummer dauerte.
- **Was schiefgehen kann:** Nach dem Contest ändert sich ein Rufzeichen im Log in das eines anderen Landes. Danach
  stoppt Renfield, es wird weitergeloggt (mit einer selbst eingetragenen laufenden Nummer), und zwei der drei
  Not1MM werden geschlossen und wieder geöffnet. Alles muss von selbst und genau einmal in Renfield ankommen.
- **Punktestand:** nach jedem QSO in Not1MM und nach jeder Schicht in Renfield, gegen die Regeln in
  `../simulator/rules/pacc.toml`. Auch die Cabrillo- und die ADIF-Datei von
  Renfield, und der Operator in der ADIF-Datei von Not1MM.

## Auf GitHub

Actions, *suitetest*, *Run workflow*. Er läuft auch bei einem Pull Request, der die Contest-Apps
ändert. Der Bericht steht in der Zusammenfassung; Logs und Bildschirmfotos sind ein Download. Der Bericht ist niederländisch.

## Auf deinem eigenen Computer

Python 3.12 oder neuer und Git Bash (Windows) oder ein gewöhnliches Terminal, aus dem Ordner des Repos:

```
bash contest/fetch.sh not1mm sim/not1mm
bash contest/fetch.sh renfield sim/renfield
python -m venv sim/venv && . sim/venv/bin/activate     # Windows: . sim/venv/Scripts/activate
pip install ./sim/not1mm ./sim/renfield ./contest/renfield/plus websockets
cd contest/suitetest
python -m suitetest                          # sechs Arbeitsplätze, 288 QSOs
python -m suitetest --land DL                # eine deutsche Station: gibt laufende Nummern, arbeitet PA
python -m suitetest --vensters               # zuschauen
python -m suitetest --rapport uit            # Bericht, Logs und Bildschirmfotos im Ordner uit speichern
```

Weitere Optionen: `--stations 2`, `--diensten 6` (Schichten), `--qso 1000`, `--zaad 7` (Startwert: ein anderes Log), `--engine <Pfad zur
StationEngine>`. Der Fehlercode ist 1, wenn etwas nicht stimmt.

## Grenzen

- Es sind die Programme aus dem Quellcode, nicht die gebauten `.exe`-Dateien.
- Es wird nichts wirklich gesendet, und der Ton geht nicht durch eine Soundkarte.
- CW-Makros gehören in Not1MM zum Contest, nicht zum Operator. Nach einem Wechsel bleiben sie gleich.
