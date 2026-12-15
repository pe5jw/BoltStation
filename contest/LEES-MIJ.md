# Not1MM en Renfield voor BoltStation

Losse builds van de contest-logger **Not1MM** en de multi-op-server **Renfield** (beide van K6GTE,
GPL-3), om samen met BoltStation te gebruiken. BoltStation gedraagt zich als een gewone radio: Not1MM
bedient hem via TCI, net als een ExpertSDR-radio. Niets hiervan zit in de BoltStation-app zelf.

## Installeren

Pak de zip uit waar je wilt, bv. `C:\Contest\not1mm\` en `C:\Contest\renfield\`. Geen Python nodig.
Alles wat het programma opslaat (instellingen, logboeken, spraakbestanden, vensterindeling) komt in
de map **`data`** naast het programma, net als bij BoltStation. Niets in AppData, het register of je
gebruikersprofiel. Bijwerken: nieuwe zip uitpakken over de oude; `data` blijft staan.

## Not1MM met BoltStation

1. BoltStation: Instellingen → Koppelingen → **TCI aan** (poort 40001).
2. Not1MM: Settings → **Radio**: TCI, host `127.0.0.1`, poort `40001`.
3. Not1MM: Settings → **CW**: CW-type **CAT**. CW gaat dan via TCI naar BoltStation.
4. Spraakmacro's: Not1MM speelt de WAV-bestanden uit `data\<roepnaam>\` (`cq.wav`, `a.wav` … `z.wav`,
   `0.wav` … `9.wav`) niet op een geluidskaart af maar stuurt ze via TCI naar de radio. Geen
   virtuele kabel nodig. Wil je toch een geluidskaart, start dan met `NOT1MM_TCI_VOICE=0`.

Wat er aan Not1MM is aangepast (de `.diff`-bestanden staan in de map):

| Patch | Wat |
|---|---|
| N1 | Alle data in `data\` naast het programma (of in `NOT1MM_HOME`), ook de vensterindeling (`not1mm.ini`). |
| N2 | Spraakmacro's als TCI-zendaudio (`trx:0,true,tci;` + audio op de TX_CHRONO-verzoeken van de radio) zodra de radio via TCI verbonden is. |
| N3 | Geen automatische versiecontrole bij PyPI bij het starten; op Linux geen menu-item of iconen in je profiel. Callsign-opzoeken, cty/SCP-updates en DX-cluster werken alleen als je ze zelf instelt of start. |

## Renfield (multi-op)

- `renfield.exe` — het scherm in een terminalvenster.
- `renfield.exe --web 0.0.0.0 8000` — hetzelfde scherm als webpagina, voor iedereen op het LAN (en via
  je tailnet-router ook van buiten): `http://<pc>:8000`. Zonder `0.0.0.0` alleen op deze pc.
- De Not1MM-stations en Renfield moeten op hetzelfde LAN zitten (multicast 239.1.1.1). Het webscherm
  kan wel via het tailnet.

Aanpassing (R1): alle data (`server_database.db`, exports) in `data\` naast het programma of in
`RENFIELD_HOME`.

## Broncode en licentie

Not1MM en Renfield: GNU GPL v3, © Michael Bridak (K6GTE) en bijdragers. Bron: de commit in `BRON.txt`
plus de `.diff`-bestanden; de bouwstappen staan in `.github/workflows/contest.yml` van
[pe5jw/BoltStation](https://github.com/pe5jw/BoltStation) (map `contest/`). Dit is geen officiële
release van Not1MM of Renfield; meld problemen met deze builds bij BoltStation, niet bij K6GTE.
