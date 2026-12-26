# Renfield-plus an ein N1MM-Logger+-Netzwerk anbinden

[Nederlands](https://github.com/pe5jw/BoltStation/blob/main/contest/renfield/N1MM-KOPPELEN.md) · [English](https://github.com/pe5jw/BoltStation/blob/main/contest/renfield/N1MM-KOPPELEN.en.md) · **Deutsch**

Mit dieser Anbindung hört Renfield-plus in einem Multi-OP-Netzwerk von N1MM Logger+ mit. Du brauchst
dafür einen zusätzlichen PC, oder einen der N1MM-PCs selbst. Auf diesem PC bekommst du den Contest-Monitor
(Karte, Grayline, Raten je Arbeitsplatz, Operatoren, Bänder je Stunde), in Echtzeit und für das ganze Team.

N1MM schickt jeden Kontakt über UDP an Renfield-plus: neu, geändert und gelöscht. Außerdem schickt es
den Stand jedes Funkgeräts: Band, Betriebsart und Operator. Renfield-plus hört nur zu und schickt nichts zurück,
das N1MM-Netzwerk selbst ändert sich also nicht. Das Log, das du einsendest, kommt weiterhin aus N1MM.

Die Texte auf dem Bildschirm von Renfield-plus und im Monitor sind teilweise niederländisch; die wichtigen sind unten zitiert.

## 1. Renfield-plus starten

Auf dem PC, der den Monitor ausführt, im Ordner `C:\BoltStation\renfield-plus`:

```
renfield-plus.exe --n1mm --monitor 0.0.0.0 8100
```

Einfacher: Das Skript `snelkoppelingen` (Verknüpfungen) in diesem Ordner erstellt im Startmenü **Renfield-plus (N1MM)**, mit
genau diesen Optionen.

- `--n1mm` lauscht auf UDP-Port **12060**, auf allen Netzwerkkarten. Einen anderen Port gibst du mit
  `--n1mm 12070` an.
- `--monitor 0.0.0.0 8100` macht den Monitor für das ganze LAN erreichbar auf
  `http://<dieser-pc>:8100`. Lässt du `--monitor` weg, startet der Monitor nur auf diesem PC
  (`http://127.0.0.1:8100`).
- Im Renfield-Bildschirm erscheint: *N1MM: luistert op UDP 0.0.0.0:12060 …* (lauscht auf UDP).

**Windows-Firewall.** Beim ersten Mal fragt Windows, ob Renfield-plus ins Netzwerk darf. Wähle
*Private Netzwerke* und *Zugriff zulassen*. Hast du die Frage verpasst, führe als Administrator aus:

```
netsh advfirewall firewall add rule name="Renfield-plus N1MM" dir=in action=allow protocol=UDP localport=12060
netsh advfirewall firewall add rule name="Renfield-plus monitor" dir=in action=allow protocol=TCP localport=8100
```

**IP-Adresse finden.** Gib `ipconfig` in einer Eingabeaufforderung ein und notiere die *IPv4-Adresse* der
Netzwerkkarte des Contest-Netzwerks, zum Beispiel `192.168.1.50`. Gib diesem PC am besten eine feste
IP-Adresse oder eine feste DHCP-Reservierung, dann musst du N1MM nicht bei jedem Contest anpassen.

## 2. N1MM Logger+ einstellen (auf jedem N1MM-PC)

1. Öffne im Hauptfenster (Entry Window) das Menü **Config** und wähle
   **Configure Ports, Mode Control, Winkey, etc…**
2. Gehe zum Reiter **Broadcast Data**.
3. Setze das Häkchen bei **Contacts** und trage daneben die Adresse des Renfield-PCs mit dem Port ein:
   `192.168.1.50:12060`
4. Setze das Häkchen bei **Radio**, mit derselben Adresse `192.168.1.50:12060`. Das ist nicht Pflicht, aber dann
   sieht der Monitor einen Operatorwechsel (Strg+O / OPON) oder einen Bandwechsel sofort und nicht erst beim
   nächsten QSO.
5. Die übrigen Häkchen (Score, Spots, Lookup usw.) sind nicht nötig.
6. Klicke auf **OK**.

Schickt N1MM schon Daten an ein anderes Programm, zum Beispiel ein Scoreboard oder eine Logbridge?
Dann schreibe die Adressen mit einem Leerzeichen dazwischen in dasselbe Feld:
`127.0.0.1:12060 192.168.1.50:12060`

Läuft Renfield-plus auf demselben PC wie N1MM, benutze `127.0.0.1:12060`. Lauscht dort schon ein
anderes Programm auf Port 12060, wähle für Renfield-plus einen anderen Port. Zum Beispiel
`--n1mm 12070` in Renfield und `127.0.0.1:12070` in N1MM.

**Warum auf jedem PC?** Jeder N1MM-PC schickt die Kontakte, die auf diesem PC geloggt werden. Schaltest du den
Broadcast auf allen PCs ein, verpasst du nichts, auch nicht, wenn ein PC ausfällt. Jeder Kontakt hat in
N1MM eine eindeutige ID. Kommt derselbe Kontakt von zwei PCs an, speichert Renfield-plus ihn
einmal.

## 3. Arbeitsplätze, Operatoren und Contest

- **Arbeitsplatz.** Der Monitor benutzt den Computernamen (NetBIOS-Namen) des N1MM-PCs als Namen des
  Arbeitsplatzes. Gib deinen PCs erkennbare Namen, wie `RUN`, `MULT` oder `TENT`, dann liest sich der Monitor
  leichter.
- **Operator.** Der Operator kommt aus N1MM: Wechsle mit **Strg+O** oder tippe `OPON` ins Rufzeichenfeld. Der
  Monitor zeigt je Arbeitsplatz, wer dort sitzt und seit wann, und je Operator die Anzahl der QSOs und die Rate.
- **Contest.** Renfield-plus folgt dem Contest, der in N1MM geöffnet ist. `CQWWCW` wird zum Beispiel
  `cq_ww_cw`, `CQWPXSSB` wird `cq_wpx_ssb` und `ALLASIACW` wird `aadx_cw`. Im Renfield-Bildschirm siehst du, welcher Contest gewählt
  ist. Kennt Renfield-plus den N1MM-Namen nicht, meldet es *geen Renfield-contest voor …* (kein Renfield-Contest für …). Karte,
  Raten und Operatoren funktionieren dann, der Punktestand aber nicht. Gib den Contest in diesem Fall vor dem Start selbst an:

  ```
  set RENFIELD_N1MM_CONTEST=cq_ww_cw
  renfield-plus.exe --n1mm --monitor 0.0.0.0 8100
  ```

## 4. Wichtig zu wissen

- **Starte Renfield-plus vor dem Contest.** N1MM schickt einen Kontakt einmal, in dem Moment, in dem er
  geloggt wird. QSOs von vor dem Start von Renfield-plus kommen nicht von selbst an.
- **QSOs verpasst?** Erstelle in N1MM eine ADIF-Datei des Contests (Menü **File**, bei **Export**), lege sie auf den Renfield-PC und drücke
  in Renfield-plus `i`. Füge den Pfad der Datei ein und drücke Enter. Nur die fehlenden QSOs kommen dazu, du
  kannst das also auch während des Contests machen, und mehrmals. Liegt die Datei im Ordner `data` von Renfield-plus, ist der Pfad schon eingetragen.
- **Locator und Leistung.** N1MM schickt sie nicht mit. Drücke einmal `s` und trage sie ein: Dann bist du an der richtigen Stelle auf der
  Karte, und das Ergebnis stimmt in Contesten, in denen die Leistung zählt (wie Stew Perry).
- **Neustart?** Renfield-plus macht mit dem laufenden Contest weiter; Karte und Punktestand sind sofort wieder da.
- **Derselbe Contest wie letztes Jahr?** Die alten QSOs zählen dann mit. Renfield-plus warnt davor: Sichere das
  alte Log (`c` und `a`) und leere die Datenbank mit `R`.
- Einen geänderten Kontakt (Rufzeichen korrigiert, Band geändert) und einen gelöschten Kontakt übernimmt Renfield-plus
  direkt.
- Renfield-plus speichert alles in seiner eigenen Datenbank (`data\server_database.db`). Dadurch funktioniert der
  ADIF-Export (Taste `a`) auch mit den QSOs aus N1MM.

## 5. Testen ohne Contest

Du kannst die Anbindung testen, ohne dass N1MM läuft. Auf einem beliebigen PC im Netzwerk startest du:

```
renfield-plus.exe --n1mm-test 192.168.1.50
```

Das ahmt drei N1MM-PCs (RUN, MULT, TENT) in CQ WW CW nach. Dabei sind Operatorwechsel, ab und zu
ein korrigierter oder gelöschter Kontakt, Funkgerätedaten und Kontakte, die ein zweiter PC noch einmal
schickt. Auf demselben PC wie Renfield-plus heißt es einfach `renfield-plus.exe --n1mm-test`.
Beenden kannst du mit Strg+C.

Die Test-QSOs verschwinden von selbst: sobald das echte N1MM etwas schickt, oder wenn du Renfield-plus neu startest.

## Kommt nichts an?

1. Siehst du im Renfield-Bildschirm *N1MM: luistert op UDP …*? Wenn nicht, steht dort der Grund. Oft
   benutzt schon ein anderes Programm den Port; dann steht dabei, welchen Port du nehmen kannst.
2. Führe `renfield-plus.exe --n1mm-test <ip>` von einem N1MM-PC aus. Kommt dann etwas an, prüfe
   noch einmal die Einstellung in N1MM (Schritt 2). Kommt nichts an, prüfe die Firewall
   auf dem Renfield-PC und die IP-Adresse.
3. Prüfe, ob die Adresse in N1MM einen **Doppelpunkt** vor dem Port hat (`192.168.1.50:12060`)
   und kein Leerzeichen.
