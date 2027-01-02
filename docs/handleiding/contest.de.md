# Contest-Anleitung: Not1MM-plus und Renfield-plus

[Nederlands](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/contest.md) · [English](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/contest.en.md) · **Deutsch**

**Not1MM-plus** ist der Logger: Jeder Operator hat einen. **Renfield-plus** ist der Server für ein Team; du
brauchst ihn nicht, wenn du allein arbeitest. Beide sind angepasste Versionen von Programmen von K6GTE.
Die neueste Fassung dieser Anleitung steht auf
[GitHub](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/contest.de.md). Was genau angepasst wurde,
steht in [LEES-MIJ.de.md](https://github.com/pe5jw/BoltStation/blob/main/contest/LEES-MIJ.de.md).

## 1. Installieren

Entpacke die Zips in einen Ordner, neben oder in den BoltStation-Ordner. Alles, was ein Programm speichert, kommt in den
Ordner `data` daneben. Zum Aktualisieren die neue Version darüber entpacken; `data` bleibt erhalten.

Das Skript `snelkoppelingen` (niederländisch für Verknüpfungen) erstellt Verknüpfungen. Es steckt in den Paketen von BoltStation, Not1MM-plus und Renfield-plus. **BoltContest** öffnet BoltStation,
BoltCluster und Not1MM-plus auf einmal. **BoltMMContest** (Multi-Op) startet zuerst Renfield-plus in einem eigenen Fenster, mit dem
Monitor im Browser. Lass das Fenster von Renfield-plus offen: Das ist der Logserver. **BoltTest** startet auch BoltTRXsim und BoltSimBridge.

Die Symbole erkennst du so: Not1MM-plus hat grüne Logzeilen hinter dem Blitz, Renfield-plus rote Fledermausflügel und
BoltCluster einen blauen Ring aus Spots.

## 2. Not1MM-plus einrichten

1. Starte zuerst BoltStation, danach Not1MM-plus. Trage deine Stationsdaten ein, auch deine Adresse: Manche Conteste
   verlangen sie im Log.
2. Wähle **File → Setup BoltStation (local)**. Das stellt Funkgerät, CW und Sprache richtig ein. Fragt es, ob TCI eingeschaltet
   werden darf, sag ja und starte danach einmal die Engine neu (Tray-Symbol von BoltStation).
3. Wähle **File → New Contest** und trage Kategorie und Austausch ein.

Läuft BoltCluster, verbindet sich das Clusterfenster von selbst und die Bandmap füllt sich.

### Ohne BoltStation: ein anderer Transceiver

Not1MM-plus arbeitet auch mit einem gewöhnlichen Transceiver, über **flrig** oder **rigctld** (Hamlib). Starte dieses Programm zuerst und
prüfe, ob es das Funkgerät steuert. Danach in *File → Configuration Settings*:

| Reiter | Einstellen |
|---|---|
| CAT | Wähle *flrig* (Port 12345) oder *rigctld* (Port 4532), mit Adresse `127.0.0.1`, wenn es auf demselben PC läuft |
| CW | *CAT* lässt das Funkgerät selbst tasten; für einen WinKeyer: *Winkeyer (Serial)* steuert ihn direkt über einen COM-Port an (seit Not1MM 27.1.1), *Winkeyer (RPC)* über das Programm PyWinkeyer |
| Sound | Die Soundkarte, über die Sprachmakros zum Funkgerät gehen |

RTTY senden und empfangen geht dann mit fldigi.

Fällt die Verbindung zum Funkgerät aus, wird die Funkgerätelampe rot und du kannst einfach weiterloggen: Tippe die Frequenz in kHz
oder die Betriebsart ins Rufzeichenfeld. Not1MM-plus verbindet sich von selbst wieder.

Ohne BoltStation legt BoltVoice seine Aufnahmen in den Ordner des Operators in Not1MM-plus; trage in BoltVoice dein Rufzeichen ein.
In BoltCluster funktioniert *nur das Band des Radios* nicht ohne TCI; wähle dort die Bänder selbst.

## 3. Arbeiten

| Taste | Was |
|---|---|
| F1 – F12 | Makros |
| Strg+R | Zwischen Run und S&P wechseln |
| Esc | Felder löschen; stoppt auch RTTY und ein Makro, das auf eine laufende Nummer wartet |
| Strg+W | Felder löschen |
| Bild auf / Bild ab | CW schneller oder langsamer |
| Pfeil auf / ab | Nächster Spot in der Bandmap |
| Strg+= | Loggen, ohne zu senden (bei ESM) |
| Strg+O | Operator wechseln |

Im Rufzeichenfeld kannst du auch eine Betriebsart eingeben (`CW`, `SSB`, `RTTY`), oder `OPON`, um den Operator zu wechseln; schließe mit
einem Leerzeichen ab. **ESM** (Enter macht den nächsten Schritt) schaltest du unter *Options* ein.

**Makros.** CW-Makros gehören zum Contest und sind für alle Operatoren gleich. In Sprache spielt `[f1]` bis
`[f8]` die Sprachspeicher von BoltStation ab. Ein Rufzeichen oder eine laufende Nummer (`{HISCALL}`, `{SNT}`) wird aus einzelnen
Buchstaben buchstabiert; erstelle sie in BoltStation mit *DVK → Buchstaben und Ziffern erstellen*. Beispiel: `{HISCALL} [f2] {SNT}`.

**RTTY** erzeugt die Engine von BoltStation selbst. Empfangen geht im Decoder-Fenster oder mit fldigi.

## 4. Im Team

### Einmal einrichten

1. Installiere Renfield-plus auf einem PC im selben Netzwerk und starte `renfield-plus`.
2. Schalte auf jedem Logger-PC unter *File → Configuration Settings → Group* **Connect to server** ein. Das Serversymbol wird grün,
   sobald der Server gefunden ist, und blau auf dem Master.
3. Schalte auf genau einem PC auch **Be the master** ein. Er sagt dem Server, welcher Contest es ist.
4. Wähle in den Contest-Einstellungen auf jedem PC Operator **MULTI-OP** und eine Senderkategorie, die nicht *ONE* ist. Nur
   dann vergibt der Server laufende Nummern und prüft doppelte Stationen über alle PCs.
5. Gib den PCs einen erkennbaren Namen. Der Computername ist der Name des Arbeitsplatzes.
6. Mach ein paar Test-QSOs auf jedem PC und schau, ob sie in Renfield-plus erscheinen. Lösche sie vor dem Contest: `R` in
   Renfield-plus leert die Datenbank.

Kommt nichts an, prüfe die Firewall. Unter Windows stellt BoltStation sie für alle Programme richtig ein, mit *Einstellungen → Web → alle Ports öffnen*. Ohne BoltStation auf diesem PC: `firewall-renfield.cmd` im Ordner von Renfield-plus. Die Programme sprechen über Multicast (239.1.1.1, UDP 2239), und das geht
nicht über ein VPN oder ein Gastnetzwerk. Für eine entfernte Station gibt es den nächsten Abschnitt.

### Stationen über ein VPN

Eine entfernte Station wählt sich über TCP bei Renfield-plus ein. Die Stationen im eigenen Netzwerk bleiben bei Multicast;
beides geht gleichzeitig.

1. **Auf dem Renfield-PC:** Drücke `v` (oder starte mit `--vpn`). Renfield-plus merkt sich das. Eine Liste mit
   IP-Adressen ist nicht nötig. Die Firewall muss TCP-Port 2239 durchlassen:
   - `install.ps1` prüft das unter Windows und fügt die Regel selbst hinzu.
   - Hast du das Zip entpackt, doppelklicke auf `firewall-renfield.cmd` im Ordner von Renfield-plus.
   - Unter Linux mit ufw: `sudo ufw allow 2239/tcp`. Ohne Firewall brauchst du nichts zu tun.
2. **Auf der Station:** Trage unter *File → Configuration Settings → Group* bei **Multicast Group** die IP-Adresse des
   Renfield-PCs ein, lass den Port auf 2239 und schalte **Connect to server** ein.
3. Das Serversymbol wird grün. Renfield-plus meldet, welche Station verbunden ist, und zeigt die Namen oben an.

Welche Adresse du einträgst, hängt vom VPN ab:

| Verbindung | Adresse auf der Station |
|---|---|
| Tailscale auf dem Renfield-PC | die 100.x-Adresse dieses PCs |
| Tailscale über einen Router (Subnet Router) | die gewöhnliche LAN-Adresse des Renfield-PCs, z. B. 192.168.8.x |
| Bolttunnel | `127.0.0.1` |

- **Über einen Router:** Auf einer Linux-Station musst du einmal `sudo tailscale set --accept-routes` ausführen. Das Netzwerk,
  in dem die Station steht, darf nicht dieselben Adressen benutzen wie das Netzwerk von Renfield.
- **Bolttunnel:** Trage in `start-server.bat` `Renfield:2239` bei `SERVER_TUNNELS` und `Renfield:2239:2239` bei
  `CLIENT_TUNNELS` ein. Läuft der Bolttunnel-Server auf einem anderen PC als Renfield-plus, nimm
  `Renfield:2239:<IP des Renfield-PCs>:2239`. Gib jeder Station einen eigenen `HOSTNAME`.
- **Computername:** Gib jedem PC einen eigenen Namen. Renfield-plus erkennt Stationen daran, nicht an der IP-Adresse.
- **Fällt die Verbindung weg:** einfach weiterloggen. Not1MM-plus wählt sich von selbst wieder ein und schickt nach, was fehlt.
- **Sicherheit:** Renfield-plus nimmt nur Verbindungen aus eigenen Netzwerken und VPNs an. Es gibt kein Passwort, und
  die Verschlüsselung kommt vom VPN, also öffne Port 2239 in deinem Router nie zum Internet.
- Das funktioniert nur mit Not1MM-plus und Renfield-plus. Das originale Not1MM kann im eigenen Netzwerk einfach mitmachen.

### Port 2239 ist reserviert

Meldet Renfield-plus nach `v`, dass Windows den Port reserviert hat (ältere Versionen: *WinError 10013*), dann hat
Hyper-V, WSL oder Docker einen Portbereich belegt, in dem 2239 liegt. Es ist nicht die Firewall. Öffne PowerShell **als
Administrator** und führe dies einmal aus:

```
net stop winnat
netsh int ipv4 add excludedportrange protocol=tcp startport=2239 numberofports=1
net start winnat
```

Danach vergibt Windows 2239 nicht mehr und Renfield-plus kann ihn öffnen, auch nach einem Neustart. Die erste Zeile
unterbricht kurz das Netzwerk von WSL, Docker und virtuellen Maschinen. Klappt das Hinzufügen nicht, starte den PC neu
und führe die drei Zeilen gleich danach aus.

### Dieselben Spots auf jedem PC

Lass einen BoltCluster die Spots aus dem Internet holen und starte auf jedem Logger-PC einen eigenen BoltCluster, der nur auf
diesen einen schaut. Dann gibt es eine Verbindung ins Internet, und jeder Operator behält eigene Filter und Spots im Spektrum. So richtest du es ein:
[BoltCluster, zentral und lokal](https://github.com/pe5jw/BoltStation/blob/main/contest/boltcluster/LEES-MIJ.de.md#mehrere-stationen-zentral-und-lokal).

### Während des Contests

- **Operatorwechsel:** immer mit Strg+O oder `OPON`. Nur dann stimmen die Zahlen je Operator, und nur dann wechseln die
  Sprachaufnahmen mit. Hat der neue Operator keine eigenen Aufnahmen, meldet Not1MM-plus das und es werden
  die gemeinsamen Aufnahmen gespielt.
- **Laufende Nummern** kommen vom Server, meist innerhalb von 0,2 Sekunden. Ein Makro mit einer laufenden Nummer wartet darauf.
  Ist nach 3 Sekunden keine Nummer da, sendet und loggt Not1MM-plus nichts und zeigt das im Fenster an. Trage dann
  selbst eine Nummer in das Feld für die gegebene Nummer ein; sie wird gesendet und geloggt. Renfield-plus kennt
  diese Nummern nicht, also vereinbart je Arbeitsplatz eine eigene Reihe, zum Beispiel ab 2001 und ab 3001.
- **Server weg?** Einfach weiterloggen. Not1MM-plus führt auch selbst alles mit und schickt unbestätigte QSOs
  von selbst nach, sobald der Server wieder da ist, auch wenn du Not1MM-plus inzwischen neu gestartet hast. Nur ein
  QSO, das du während der Störung löschst, musst du nach so einem Neustart auch in Renfield-plus löschen.
- **Falsches Rufzeichen geloggt?** Ändere es im Logfenster. Land, Multiplikator und Punkte ziehen mit, auch in
  Renfield-plus.

### Tasten in Renfield-plus

| Taste | Was |
|---|---|
| `h` | Hilfe, auf Niederländisch: Tasten, neuen Contest starten, Log speichern und einsenden, Probleme lösen (auch `?` oder `F1`) |
| `m` | Contest-Monitor ein oder aus |
| `v` | Stationen über ein VPN zulassen oder nicht |
| `c` | Cabrillo speichern, zum Einsenden |
| `a` | ADIF speichern, für dein Logbuch und zur Analyse |
| `i` | ADIF von N1MM einlesen: ergänzt verpasste QSOs |
| `s` | Eigener Locator und eigene Leistung, wenn kein Not1MM-plus mitmacht |
| `R` | Datenbank leeren, nach einer Rückfrage; die laufenden Nummern beginnen dann auch wieder von vorn |
| `q` | Beenden |

`R` ist ein Großbuchstabe. Drücke ihn nicht während des Contests.

## 5. Mitschauen: der Contest-Monitor

Schalte ihn mit `m` ein, oder starte mit `renfield-plus --monitor 0.0.0.0 8100`. Öffne danach auf jedem PC, Tablet oder Fernseher im
Netzwerk `http://<Server>:8100`. Die Seite liest nur und braucht kein Internet. Ihre Texte sind niederländisch.

| Adresse | Was du siehst |
|---|---|
| `/` | Punktestand, Rate, erwarteter Endstand, Weltkarte mit Grayline, Arbeitsplätze, Operatoren, Bänder je Stunde |
| `/kaart` | Nur die Karte, im Vollbild |
| `/analyse` | Analyse des laufenden Logs |

Die Karte kannst du nach Band und Betriebsart filtern. Mit den Knöpfen bei *Tonen* (anzeigen) schaltest du Fenster ein oder aus. Der Monitor
warnt, wenn ein Arbeitsplatz 15 Minuten still ist oder wenn zwei Arbeitsplätze auf demselben Band und in derselben Betriebsart sind.

**Analyse** aktualisiert sich alle 5 Sekunden und zeigt je Stunde, Operator, Arbeitsplatz, Band und Betriebsart: QSOs, Punkte, neue
Multiplikatoren, aktive Zeit, beste Stunde, Run oder S&P, doppelte QSOs und Bandwechsel. Du siehst auch, wer wann gearbeitet hat und
wo Pausen von 30 Minuten oder länger waren. Ein Multiplikator zählt bei dem, der ihn zuerst gearbeitet hat.

Willst du dich erst umsehen, starte `renfield-plus --demo`. Das spielt einen PACC in einem eigenen Datenordner nach.

Arbeitet dein Team mit **N1MM Logger+**, kann der Monitor dort mithören:
[N1MM anbinden](https://github.com/pe5jw/BoltStation/blob/main/contest/renfield/N1MM-KOPPELEN.de.md).

## 6. Nach dem Contest

**Allein:** *File → Generate Cabrillo ASCII* und *File → Generate ADIF* in Not1MM-plus.

**Im Team:** Drücke in Renfield-plus `c` und `a`. Die Dateien kommen in den Ordner `data` von Renfield-plus.

- Die **Cabrillo**-Datei sendest du ein. Beim PACC steht bei mehreren Arbeitsplätzen die Sendernummer hinter jedem QSO; bei CQ WW
  geschieht das bei Multi-One und Multi-Two. Das Fenster meldet, welcher PC welche Nummer bekam. Bei Multi-One bekommt der
  PC mit den meisten Run-QSOs die Nummer 0. Stimmt das nicht, ändere es vor dem Einsenden.
- Prüfe den Kopf: Kategorie, Club, Operatoren und Adresse.
- Die **ADIF**-Datei enthält auch Operator, Arbeitsplatz, Run oder S&P und Punkte je QSO. Zum Vergleich mit anderen Stationen kannst du
  die Datei in [SH6](https://s53m.com/SH6/) öffnen.
- Bewahre eine Kopie von `data` auf.

**Punkte.** Die Zählung wurde mit einem [Simulator](https://github.com/pe5jw/BoltStation/blob/main/contest/simulator/README.de.md)
gegen die Ausschreibungen nachgerechnet. Bonuspunkte, die du auf einem Formular einträgst, wie beim ARRL Field Day, sind nicht
enthalten. Es zählt das Ergebnis des Veranstalters.

## 7. Probleme

| Was du siehst | Versuche |
|---|---|
| Keine Sprache | Sind die Aufnahmen in BoltStation, und ist der richtige Operator gewählt? *File → BoltStation voice folder…* gibt den Ordner an |
| Not1MM-plus findet BoltStation nicht | Läuft BoltStation, und ist TCI ein? Wähle noch einmal *Setup BoltStation (local)* |
| Funkgerätelampe rot (flrig oder rigctld) | Läuft das Programm, und stimmen Adresse und Port im Reiter *CAT*? |
| Laufende Nummer bleibt aus | Ist *Connect to server* ein, gibt es einen Master, und ist die Kategorie MULTI-OP? |
| Punktestand in Renfield-plus bleibt 0 | Ist der Master-PC verbunden und dort der richtige Contest geöffnet? |
| Station über ein VPN verbindet sich nicht | Ist `v` in Renfield-plus ein, lässt die Firewall TCP 2239 durch, und steht bei *Multicast Group* die richtige Adresse? |
| Renfield-plus meldet, dass Port 2239 nicht geht | Siehe *Port 2239 ist reserviert* in Kapitel 4 |
| Mit Renfield-plus scheint etwas nicht zu stimmen | `renfield-plus --origineel` startet das unveränderte Renfield mit denselben Daten. Logdatei: `data\renfield_plus.log` |

Melde Probleme bei [BoltStation](https://github.com/pe5jw/BoltStation/issues), nicht bei K6GTE.
