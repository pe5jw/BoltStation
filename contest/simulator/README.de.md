# Contestsimulator

[Nederlands](README.md) · [English](README.en.md) · **Deutsch**

Spielt einen Contest mit mehreren Arbeitsplätzen nach und prüft, ob Not1MM-plus und Renfield-plus das
Ergebnis berechnen, das die Ausschreibung vorschreibt.

1. Eine Ausschreibung steht in `rules/<contest>.toml`: Quelle, Lesedatum, Punkte, Multiplikatoren, Dupes und
   Ergebnis, wo möglich mit einem wörtlichen Zitat.
2. Der Simulator erfindet ein Log: Stationen aus der ganzen Welt, drei Arbeitsplätze, doppelte QSOs und
   Multiplikatoren, die an mehreren Arbeitsplätzen vorkommen.
3. Das Log geht durch den echten Code von Not1MM (`MainWindow.save_contact`, eine Datenbank je
   Arbeitsplatz). Bei Multi gehen die Pakete, die Not1MM selbst erzeugt, an die Paketverarbeitung von
   Renfield-plus. Nur die Fenster und das Netzwerk sind ersetzt.
4. Eine getrennte Berechnung (`contestsim/rules.py`) kennt nur die Ausschreibung und eine eigene
   Stationstabelle und benutzt nichts aus den Apps. Punkte, Multiplikatoren und Ergebnis müssen gleich sein.

## Auf GitHub

Actions, *contestsimulator*, *Run workflow*: Wähle einen Contest oder `alles`. Das Ergebnis steht in der
Zusammenfassung des Laufs; der vollständige Bericht (HTML) ist ein Download. Die Berichte sind niederländisch.

## Auf deinem eigenen Computer

Python 3.12 oder neuer und Git Bash (Windows) oder ein gewöhnliches Terminal, aus dem Ordner des Repos:

```
bash contest/fetch.sh not1mm sim/not1mm
bash contest/fetch.sh renfield sim/renfield
python -m venv sim/venv && . sim/venv/bin/activate     # Windows: . sim/venv/Scripts/activate
pip install ./sim/not1mm ./sim/renfield ./contest/renfield/plus pypdf
cd contest/simulator
python -m contestsim --lijst                 # welche Conteste
python -m contestsim pacc                    # ein Contest, mit Erklärung je Abweichung
python -m contestsim pacc --regels           # welche Regeln gelten
python -m contestsim alles --rapport uit     # alles, Bericht im Ordner uit
python -m contestsim --controleer-regels     # stehen die Zitate noch auf den Regelseiten
```

Weitere Optionen: `--kant DL` (eigenes Land), `--scenario gewoon|bijzonder|dubbel` (gewöhnlich, besonders, doppelt), `--werkplekken 5` (Arbeitsplätze), `--qso 1000`,
`--zaad 7` (Startwert: ein anderes Log), `--streng` (Fehlercode bei einer Abweichung).

## Einen Contest hinzufügen

Erstelle `rules/<Name>.toml` nach dem Beispiel von `rules/pacc.toml`. `contests.id` ist der Name des
Plug-ins in Not1MM. Lies die Ausschreibung selbst; übernimm nichts aus dem Plug-in, denn sonst prüft
der Simulator den Fehler mit dem Fehler. Stationsmerkmale (`he.prov`, `he.dok`, ...) stehen in
`contestsim/world.py`.

Die Zählung bei Multi steht in `contest/renfield/plus/src/renfield_plus/scoring.py`. Ohne Regel dort
zählt das Plug-in des originalen Renfield, und das zählt oft je Arbeitsplatz.

Für besondere Zählungen gibt es Felder in `contestsim/rules.py`: `period` (Zeitabschnitte), `interval`
(erneut arbeiten nach so vielen Minuten), `mode_groups` (FM wie SSB), `best` (nur die beste Betriebsart zählt),
`bonus` (Zusatzpunkte für die ersten QSOs) und `split` (Teile des Logs getrennt zählen).

## Grenzen

- Eine Abweichung ist so gut wie die Regeln in `rules/`. Unklare Punkte stehen unter `notes`
  und sind nicht im Test.
- Für dxpedition und randomgram gibt es keine Ausschreibung mit einem Ergebnis, und für vhf_tour wurde keine
  gefunden. Die Regeln von vhf_tour sind von FD-SRR abgeleitet; das steht in der Datei.
- Conteste ohne Regeldatei werden nur auf die Verbindung zwischen den beiden Apps geprüft.
- Den Faktor für die Leistung der Gegenstation (Stew Perry) und die Prüfung der empfangenen
  Daten übernimmt der Veranstalter; das rechnet der Simulator nicht nach.
