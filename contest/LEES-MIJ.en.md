# BoltContestSuite: Not1MM-plus, Renfield-plus and BoltCluster for BoltStation

[Nederlands](https://github.com/pe5jw/BoltStation/blob/main/contest/LEES-MIJ.md) · **English** · [Deutsch](https://github.com/pe5jw/BoltStation/blob/main/contest/LEES-MIJ.de.md)

Separate builds of the contest logger **Not1MM** and the multi-op server **Renfield** (both by K6GTE,
GPL-3), for use together with BoltStation. To make the difference from the originals clear,
our builds are called **Not1MM-plus** (Not1MM with the BoltStation patches below) and **Renfield-plus**
(Renfield with the safe renfield-plus layer). BoltStation behaves like an ordinary radio: Not1MM
controls it via TCI, just like an ExpertSDR radio. None of this is in the BoltStation app itself.

This file is a reference: installing, all changes and options. If you want to know how to run a contest, alone or with
a team, read the [contest manual](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/contest.en.md)
(also as `MANUAL.en.md` in every zip).

## Installing

Unpack the zip where you like; that gives the folders `not1mm-plus\` and `renfield-plus\` with
`not1mm-plus.exe` and `renfield-plus.exe` (Linux: without `.exe`). No Python needed.
Everything the program saves (settings, logbooks, voice files, window layout) goes into
the **`data`** folder next to the program, just as with BoltStation. Nothing in AppData, the registry or your
user profile. To update, unpack the new zip over the old one; `data` stays.

Coming from an older build with the folders `not1mm\` and `renfield\`: unpack the new one next to it. At the
first start Not1MM-plus/Renfield-plus copies the `data` folder from the old folder next to it; after that the
old folder can go.

### Shortcuts

Unpack all zips in the same folder, wherever you like (e.g. `D:\Radio\` gives `D:\Radio\BoltStation\`,
`D:\Radio\not1mm-plus\`, …), or the contest programs inside the BoltStation folder. One script in the
BoltStation folder then makes the shortcuts, with the paths of where everything is:

- **Windows:** double-click `snelkoppelingen.cmd` in the BoltStation folder, or without BoltStation in the folder of
  Not1MM-plus or Renfield-plus (an installation with `install.ps1`
  gets them automatically).
  Start menu folder *BoltContestSuite* and the desktop.
- **Linux:** `./snelkoppelingen.sh` in one of those folders (or `--dir FOLDER`). Menu items and the desktop,
  only in your own profile. Renfield-plus, BoltSimBridge and BoltTRXsim open in a terminal window.

You get a shortcut per program, and three that start several programs in the right order:

- **BoltContest:** BoltStation, BoltCluster and Not1MM-plus.
- **BoltMMContest:** first Renfield-plus (in its own window, with the contest monitor in the browser), then the same as BoltContest.
- **BoltTest:** first BoltTRXsim and BoltSimBridge, then the same as BoltMMContest.

Whatever is already running or not there is skipped. Keep the window of Renfield-plus open: that is the log server. The monitor
(port 8100, also for other computers) can be closed. Do not start Renfield-plus with `--web` during a contest: the
log server then stops as soon as you close or refresh the web page.

The menu also has **Renfield-plus (N1MM)**: the contest monitor for an N1MM Logger+ network.
If BoltSimBridge and BoltTRXsim are there too, they get their own shortcut.
`-GeenBureaublad` / `--geen-bureaublad`: only the menu, no desktop. `-Verwijder` / `--verwijder`: remove everything again.

## Not1MM with BoltStation

Quickest: start BoltStation, then in Not1MM **File → Setup BoltStation (local)**. Not1MM asks BoltStation on this PC for the
TCI port and sets everything correctly: radio TCI `127.0.0.1:<port>`, CW via CAT,
voice via TCI from the BoltStation folder. If TCI is off in BoltStation, Not1MM offers to switch it
on (then restart the engine once: tray icon → Restart engine).

Or by hand:

1. BoltStation: Settings → Links → **TCI on** (port 40001).
2. Not1MM: Settings → **Radio** → tab *Radio 1*: CAT method TCI, address `127.0.0.1`, port `40001`.
3. Same tab: CW keying method **CAT**. CW then goes to BoltStation via TCI.
4. Voice macros: Not1MM sends the voice files to the radio via TCI, not to a sound card.
   No virtual cable needed. If you do want a sound card, start with `NOT1MM_TCI_VOICE=0`.

### Voice in one place: in BoltStation

Not1MM uses the voice files of BoltStation (`<BoltStation>\data\dvk`):

- `[f1]` … `[f8]` in a voice macro plays your BoltStation voice memory F1 … F8.
- Not1MM spells callsigns and serial numbers (`{HISCALL}`, `{SNT}` …) from the letters and digits in
  `data\dvk\letters` (`a.wav` … `z.wav`, `0.wav` … `9.wav`). You make those in BoltStation: Settings →
  DVK → text to speech → **Make letters and digits** (NATO alphabet or the letter itself, English or
  Dutch).
- If BoltStation does not have a file, Not1MM looks in its own folder `data\<callsign>\` (e.g.
  `cq.wav` for `[cq]`).

Not1MM finds the BoltStation folder itself (next to the Not1MM folder, `C:\BoltStation`, or on Linux
`~/BoltStation`). If BoltStation or BoltVoice is added later, Not1MM finds it automatically.
To choose or change it yourself: **File → BoltStation voice folder…**.

Example macros: CQ = `[f1]`, exchange = `{HISCALL} [f2] {SNT}`.

What was changed in Not1MM (the `.diff` files are in the folder):

| Patch | What |
|---|---|
| N1 | All data in `data\` next to the program (or in `NOT1MM_HOME`), including the window layout (`not1mm.ini`). |
| N2 | Voice macros as TCI transmit audio (`trx:0,true,tci;` + audio on the radio's TX_CHRONO requests) as soon as the radio is connected via TCI. |
| N3 | No automatic version check with PyPI at the start; on Linux no menu item or icons in your profile. Callsign lookup, cty/SCP updates and DX cluster only work when you set them up or start them yourself. |
| N4 | Voice files from BoltStation (`data\dvk` and `data\dvk\letters`), before its own folder; upper and lower case do not matter. Folder found automatically or chosen with the menu File → BoltStation voice folder…. |
| N5 | Menu File → Setup BoltStation (local): reads the TCI port from the BoltStation engine on `127.0.0.1` and sets radio, CW and voice correctly. |
| N6 | RTTY via TCI: with TCI the radio (BoltStation engine or deskHPSDR) generates the RTTY itself; fldigi is no longer needed to transmit (receiving: fldigi or the RTTY window of BoltStation). Esc stops. RTTY mode becomes DIGL if the radio has no rtty mode of its own. Off with `"rtty_via_tci": false` in the settings. |
| N7 | Finding BoltStation: searches without a proxy, first the folder of a running BoltStation and then the known places. If that fails, a window asks for the BoltStation folder, a port, or TCI only. |
| N8 | PACC: for a Dutch station every DXCC entity (including PA) counts as a multiplier per band and mode, and for UA8/9/0, CE, JA, LU, PY, VE, USA, VK, ZS and ZL every call area separately (as in the rules). New multipliers are marked in the log. |
| N9 | Dutch as a language: Language → Nederlands (or in the settings, Options). |
| N10 | BoltCluster: if BoltCluster runs on this PC, it automatically becomes the DX cluster at the start (and with Setup BoltStation (local)) and the cluster window connects. The port comes from the BoltCluster settings (default 7373). Off with `"boltcluster_auto": false` in the settings. Not1MM is always connected to one cluster. The example cluster of Not1MM (`dxc.nc7j.com`) then goes from the list; clusters that you set up yourself stay. |
| N11 | ARRL Field Day: score = QSO points × the multiplier for transmit power (rule 7.3), not × the number of band/mode combinations. From the power category: HIGH ×1, LOW and QRP ×2 (same as Renfield-plus R4). QRP on battery/solar: `"fd_power_multiplier": 5` in the settings. Bonus points go on the ARRL form. |
| N12 | PACC: VO1, VO2, VY0, VY1 and VY2 are separate multipliers next to VE1, VE2 etc. (rule 9.2, note 1), and IT9, IG9 and TA1 count as Italy and Turkey, because they are not on the DXCC list (same as Renfield-plus R5). |
| N13 | Counting according to the rules, checked with the contest simulator. WAG also counts per band and mode during the contest. JIDX from Japan also counts countries. EUHFC and SAC count no multiplier from a QSO without points. REF counts Corsica, HA-DX gives 2 points for /MM and /AM, LZ DX uses the received zone and Stew Perry measures from the centre of the square. `lib/country_lists.py` chooses the DXCC or WAE list per contest (IT9, IG9, TA1, 4U1V). |
| N14 | Changing operator (Ctrl+O / OPON) in multi-op: voice files first from BoltStation `data\dvk\<CALL>\` (and `letters`), then the shared `data\dvk`. Not1MM also puts the operator in `data\dvk\operator.txt`, so the voice memories of BoltStation change along. If the operator is the station call, the shared recordings apply. The ADIF export now also contains `OPERATOR`. |
| N15 | CW via TCI with BoltStation: BoltStation calls CW `CWU` or `CWL`. Not1MM did not recognise that: typing `CW` did not change the radio, and if the radio was already in CW, Not1MM chose the SSB macros and report 59. Now both are simply CW, and typing `CW` puts the radio in the sideband it used last. |
| N16 | Serial numbers in multi-op with Renfield: if you clicked a spot or typed a callsign quickly, the word `REQUESTED` ended up in the log as the sent number, because Renfield sends the number just a little later. Now the number still goes into the field as soon as it is there. |
| N17 | The window no longer waits for rotator, lookup service or cluster. Without a rotator program Not1MM on Windows stood still for a second at every press of Esc ("not responding"), even with the rotator window closed. Rotator and online lookup (QRZ, HamQTH) now run in the background, a pile of cluster spots is processed in small pieces, and recalculating multipliers writes the log in one go. |
| N18 | Counting according to the rules, part 2 (same as Renfield-plus 0.5.1). CQWS: score is points × multipliers, and the Brazilian state follows from the callsign. DARC Schwaben: DN9 is an ordinary class N, and recalculating no longer gets stuck on a serial number. ES Field Day: every region counts once, your own does not, and /QRP no longer gives 5 points. ES Manual Key: no multipliers, but three times your own experience with a bonus. John Moyle: HF and VHF counted separately. NAC: started kilometres and the GHz factor of the band of the QSO. RSGB Commonwealth: the bonus applies to the first three QSOs with each call area per band. TA VHF UHF: one QSO per band, the best mode counts. Trans Tasman: also VJ, VL and AX. WIA Remembrance: only QSOs between VK, ZL and P2, also on 6 m, 2 m and 70 cm. |
| N19 | Serial numbers in multi-op with Renfield arrive faster and no longer get lost. Not1MM only looked once per second whether there was an answer, and did not ask again if a message was lost on the network; if you pressed F2 quickly it transmitted the word `REQUESTED`. Now the number is usually there within 0.2 seconds, a request is repeated every second (together with Renfield-plus 0.5.2 that costs no numbers), and a macro with the serial number waits until it is there. If it has not arrived after 3 seconds, Not1MM transmits nothing and says so in the window. Esc drops a waiting macro. |
| N20 | Not1MM makes the N1MM packets (XML) with its own code instead of the package dicttoxml. The content is the same. Reason: dicttoxml falls under GPL version 2 and may not be combined with PyQt6 (GPL version 3) in one program. |
| N21 | With flrig or rigctld the window no longer waits for the radio. If the radio program was not running, Not1MM on Windows stood still for seconds at the start, at F1, at Esc and when changing the CW speed. Connecting and giving commands now happens in the background, in order; Esc goes first. A macro that the radio does not have after 3 seconds is not transmitted later. Without a connection the radio lamp is now right, and you can type frequency and mode by hand. The VFO window uses the same connection as the main window. Since Not1MM 26.12.31 part of this is in Not1MM itself; with this patch flrig is also found when it is started later. |
| N22 | Not1MM searches for a running BoltStation in the background. On Windows that could hold up the window for seconds at the start and at every operator change. If you do not have BoltStation, you no longer get a question about voice files at the first start; if BoltStation or BoltVoice is added later, Not1MM finds it automatically. You can choose a folder yourself, or switch the voice files off, with *File → BoltStation voice folder…*. |
| N23 | Connecting to Renfield-plus through a VPN. If *Multicast Group* contains an ordinary IP address (or a computer name) instead of 239.1.1.1, Not1MM dials in to that PC over TCP. If the connection drops, Not1MM keeps logging, dials in again by itself and immediately sends what was not confirmed yet. *Interface IP* now really works too: multicast goes through that network card. |
| N24 | Outages and corrections in multi-op. QSOs that Renfield has not confirmed are sent automatically as soon as Renfield is back, even if Not1MM was started again in the meantime; this covers the last four days, for an older log there is still *Misc → Debug → Mark Contacts Dirty*. Without a serial number from Renfield, Not1MM no longer logs an empty number: after 3 seconds it asks you to fill in a number yourself, and that number goes on the air too. If you change a callsign in the log, the country, continent, WPX prefix, zone and points are worked out again, except what you change yourself or received; Renfield gets it too. The cloud now always turns red when Renfield is gone, not only during auto CQ. |
| N25 | Importing ADIF fails at the very end in 26.12.26, because the window no longer has a separate field for multipliers. This patch shows the score the new way. |
| N26 | The licence in `pyproject.toml` uses the new notation. Setuptools stops supporting the old one after 18 February 2027, and building could then fail. |
| N27 | The first start with a new log is faster. Not1MM wrote the list of 251 contests to disk line by line; on a slow disk the program froze for half a minute to a full minute. Now it is done in one go. If you closed Not1MM during that wait, contests were missing from that log afterwards; that can no longer happen either. |
| N28 | Every QSO has its band. In 26.12.31 only the first QSO after a change of frequency got the band; every next QSO on the same frequency went into the log and to Renfield with band 0, and then dupes, multipliers and score are wrong. Not1MM 27.1.1 fills in the band itself when logging; this patch already does so while you type. |
| N29 | Copy of the old settings. Not1MM 26.12.31 converts radio, rotator and cluster to a new form that older versions do not know. At the first start the old settings are kept as `data/not1mm-old.json`. To go back to an older version: close Not1MM and put that file back as `data/not1mm.json`. The logs do not change. |
| N30 | Only a test of Not1MM itself (27.1.1): it left a command for the WinKeyer behind, which sometimes crashed another test. Nothing changes in the program. |

## Renfield (multi-op)

Renfield-plus only has to run on one PC: the master or a server. `install.ps1` installs it everywhere along with the rest; that does no harm.
If you want only Renfield-plus on a PC, e.g. as a monitor for N1MM: `.\scripts\install.ps1 -Renfield`.
The other operator PCs only need Not1MM-plus: `.\scripts\install.ps1 -Not1MM`.
On Windows, `install.ps1` also sets up the firewall for Renfield-plus. From the zip you do that with `firewall-renfield.cmd`; Windows then asks for
permission. The rule only covers your own networks and VPNs.

- `renfield-plus.exe` — the screen in a terminal window.
- `renfield-plus.exe --web 0.0.0.0 8000` — the same screen as a web page, for everyone on the LAN (and from
  outside via your tailnet router): `http://<pc>:8000`. Without `0.0.0.0` only on this PC.
- `renfield-plus.exe --monitor 0.0.0.0 8100` — the contest monitor: world map with worked stations and
  grayline, score, rate per station, operators (who sits where, since when), bands per hour and the latest QSOs: `http://<pc>:8100`. Can be combined
  with `--web` (e.g. `--web 0.0.0.0 8000 --monitor 0.0.0.0 8100`).
  The buttons at *Tonen* (show, at the top) switch every panel on or off. `http://<pc>:8100/kaart` shows only the
  map, full screen (handy for a second screen). The texts of the monitor are in Dutch.
- `--interface 192.168.1.50` — use the network card with this address, if Not1MM-plus does not find the server on
  a PC with several networks (LAN, Wi-Fi, VPN).
- `renfield-plus.exe --n1mm --monitor 0.0.0.0 8100` — listens in on an **N1MM Logger+** network (UDP broadcast
  from N1MM) and shows it in the monitor. Setting up N1MM and testing:
  [N1MM-KOPPELEN.en.md](https://github.com/pe5jw/BoltStation/blob/main/contest/renfield/N1MM-KOPPELEN.en.md) (also in the zip of Renfield-plus).
- You can also switch the monitor on and off in the Renfield screen with the `m` key (or click *Monitor aan/uit*
  at the bottom). Without `--monitor` it then starts on port 8100, also reachable on the LAN.
- `renfield-plus.exe --demo` — the monitor with a replayed PACC in CW and SSB (three stations, live QSOs added)
  at `http://localhost:8100`. Uses its own folder `data-demo`; your real log is not touched.
- `renfield-plus.exe --vpn` (or the `v` key) — also lets in Not1MM-plus stations through a VPN, on TCP port 2239.
  Stations on the same LAN simply keep using multicast (239.1.1.1). Setting up: see *Stations through a VPN* in the
  [manual](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/contest.en.md).

After a restart Renfield-plus continues with the contest that was running, if the last QSO is no more than four days old.
If the same contest still has QSOs from an earlier year, it reports that they count too. Without a network it simply
starts, and connects once there is one.

This is **renfield-plus**: the original Renfield with safer processing on top.
- A QSO is only confirmed once it has really been saved; otherwise Not1MM sends it again automatically.
- Broken or malicious packets on the LAN can no longer erase the log or crash the server.
- Two operators who log the same call in the same second both keep their QSO.
- An existing database is converted at the first start, with a backup next to it.
- Keeps up when it is busy: 1,000 QSOs in 10 seconds are all saved and confirmed, and the
  screen stays smooth, even with 50,000 QSOs in the log (the original managed 111 of the 1,000).
- Log file: `data\renfield_plus.log` (more detail with `RENFIELD_LOG_LEVEL=DEBUG`).
- `renfield-plus.exe --origineel` starts the unmodified Renfield on the same data, in case something seems wrong.
- Not1MM does not need to be changed for this.

Change (R1): all data (`server_database.db`, exports) in `data\` next to the program or in
`RENFIELD_HOME`.

Change (R2): PACC counts multipliers like Not1MM-plus (N8): for a Dutch station every DXCC entity
(including PA) per band and mode, and for UA8/9/0, CE, JA, LU, PY, VE, USA, VK, ZS and ZL every call area separately.
The score is points × multipliers (Renfield calculated × (multipliers + 1)).

Change (R3): the contests ES Open, EU DX, Helvetia and Weekly RTTY load again (in the original
they gave an error when selected, because of a wrong import).

Change (R4): ARRL Field Day calculates according to the rules (7 and 7.2): QSO points × the multiplier
for transmit power, from the power category: HIGH (more than 100 W) × 1, LOW and QRP × 2. You enter the × 5 for
QRP on battery or solar power and the bonus points yourself on the ARRL form. The original
multiplied by the number of band-mode combinations.

Change (R5): PACC: VO and VY call areas counted separately and only DXCC entities, the same as N12.

Dupe message between stations: Renfield-plus now also answers correctly in SSB when another station already has the
call. Not1MM asks with `LSB` or `USB`, but the log says `SSB`. Only the message was wrong, not the score.

Cabrillo: phone is written as `PH`, and a long list of operators is spread over several `OPERATORS` lines. In the PACC with
several stations every QSO is followed by the transmitter number (rule 11.10): 0, 1, 2, ... in order of computer name.
CQ WW CW, SSB and RTTY get the transmitter number in multi-one and multi-two. In multi-one 0 is the run station and 1 the
multiplier station: Renfield-plus takes the PC with the most QSOs in Run as the run station. In multi-two it goes in
order of computer name. When saving, the Renfield window shows which PC got which number.
Serial numbers appear as `001` in the log for the PACC. Enter your address in Not1MM, because the PACC asks for it in the header.

Log analysis (Renfield-plus 0.7.0): switch the monitor on (`m` key) and click *Analyse*, or open
`http://localhost:8100/analyse`. The page works without internet and refreshes every 5 seconds, during and after the contest.
Per hour, operator, station and band you see the QSOs, points and new multipliers, the active time, the best hour,
Run or S&P, duplicate QSOs and band changes, who worked when and which station was silent for 30 minutes or longer. A
multiplier counts for whoever worked it first. It is about your own team; to compare with other stations you can
open the ADIF or Cabrillo file in [SH6](https://s53m.com/SH6/).

ADIF (Renfield-plus 0.6.0): press `a` in the Renfield screen for one `.adi` file with the QSOs of all
stations. It goes into the `data` folder of Renfield-plus, just like the Cabrillo (`c` key). Per QSO it contains: time, station, own call,
operator, band, frequency, mode, reports, exchange, contest, country, zone and the locator if there is one. Computer name,
transmitter number (as in the Cabrillo), Run or S&P and points are in separate fields (`APP_RENFIELD_COMPUTER`,
`_TRANSMITTER`, `_RUN` and `_POINTS`); other programs can skip those. A call worked twice at two stations
has 0 points the second time. The operator is only right if everyone uses Ctrl+O or `OPON` at a change.
The Cabrillo remains the file to submit; the ADIF is for analysis and other logging programs.

Only N1MM and no Not1MM (Renfield-plus 0.9.0): with `i` you import the ADIF export of N1MM to add missed QSOs,
with `s` you enter your locator and power. See
[N1MM-KOPPELEN.en.md](https://github.com/pe5jw/BoltStation/blob/main/contest/renfield/N1MM-KOPPELEN.en.md).

## Source code and licence

Not1MM and Renfield: © Michael Bridak (K6GTE) and contributors, GNU GPL v3 or later. The patches and Renfield-plus are by
PE5JW and fall under the same licence. Not1MM-plus contains PyQt6 (GPL v3 only), so that program as a whole falls under
GPL v3. You may use, change and pass on both programs, as long as you include the licence and the source code.

- `LICENSE-….txt`: the licence text. `BRON.txt`: version, commit and build date.
- `THIRD-PARTY-NOTICES.txt`: all third-party components in the program, with their licences.
- The full source is with every release as `…-boltstation-source.tar.gz`, and in
  [pe5jw/BoltStation](https://github.com/pe5jw/BoltStation) (folder `contest/`, build steps in
  `.github/workflows/contest.yml`).

This is not an official release of Not1MM or Renfield; report problems with these builds to BoltStation, not to K6GTE.

## BoltCluster

BoltCluster is part of the BoltContestSuite too: a separate program that filters DX spots from a DX cluster, the RBN or a skimmer on your LAN and puts them in the BoltStation spectrum via TCI. Explanation:
[boltcluster/LEES-MIJ.en.md](https://github.com/pe5jw/BoltStation/blob/main/contest/boltcluster/LEES-MIJ.en.md).
