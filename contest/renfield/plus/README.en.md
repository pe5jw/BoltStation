# renfield-plus

[Nederlands](README.md) · **English** · [Deutsch](README.de.md)

A safer and faster variant of [renfield](https://github.com/mbridak/renfield), the contest aggregation server for Not1MM, with a live contest monitor (web page).

renfield-plus is **a layer on top of the original renfield**, not a copy of the source code. The package has `renfield` as a dependency, inherits everything from it (screen, plug-ins, Cabrillo) and replaces only what is needed. That way it can keep up with updates of the original.

## In BoltStation

This is the Renfield of the BoltContestSuite. The contest build fetches Renfield from the fork
`pe5jw/renfield`, applies the patches from `contest/renfield/patches/` (R1 to R5) and installs
renfield-plus on top. `renfield-plus.exe` starts renfield-plus; `renfield-plus.exe --origineel` starts the
unmodified Renfield (with the same data folder), in case something seems wrong.

Running it from the repo:

```sh
bash contest/fetch.sh renfield src && pip install ./src
pip install --no-deps -e "contest/renfield/plus[dev]" && pytest contest/renfield/plus
python -m renfield_plus
```

Not1MM does not need to be changed: the UDP protocol is the same.

## What is different (phases 1 and 2, done)

| Subject | renfield | renfield-plus |
| --- | --- | --- |
| ACK to the client | Always, even if saving fails | Only after a successful write |
| SQL | f-strings with input from the network | `?` placeholders everywhere |
| Saving | First count, then insert | Upsert on `ID` |
| Two QSOs, same call, same second | Second one silently disappears | Both kept |
| Unknown field in a packet | Write fails, ACK is sent anyway | Field ignored |
| Broken packet or `ISDUPE` without a contest | App can crash | Ignored and logged |
| Contest name from the network | Straight into `import_module` | Only `A-Z a-z 0-9 _ -` |
| Database | Connection per query, no indexes | WAL, indexes, one fixed connection |
| Receiving (phase 2) | `recv` in the interface loop, ~5 packets/s, `recv(2048)` | Own thread with a queue, 4 MB buffer, `recv(65535)` |
| Processing (phase 2) | Every packet its own transaction | Up to 200 packets per transaction; ACKs after the commit |
| Screen (phase 2) | Statistics and score with every packet, in the interface | At most 2× per second, calculated in a background thread |
| Duplicate QSO at two stations | Counts twice | Counts once (0.3.0) |
| Multipliers | Per plug-in, often counted per station | According to the rules across all stations together, `scoring.py` (0.3.0) |
| Contest name different from Not1MM | Score stays 0 | Same name (0.3.0) |
| Contests | 64 | Also All Asian, ARI, EUHFC, HA-DX, King of Spain, Oceania, RDXC and WAG (0.3.0) |
| Screen log | Grows endlessly, everything redrawn per line | 300 lines, drawn once per tick |

**Measured** (`scripts/bench_fase2.py`: 1,000 POSTs in 10 s via multicast, database with 50,000 QSOs,
CQ WW CW active):

| | renfield | renfield-plus 0.2.0 |
| --- | --- | --- |
| Saved and confirmed | 111 of 1,000 (after 30 s) | 1,000 of 1,000 (at once) |
| Longest stutter of the interface | 284 ms | 30 to 45 ms (goal: under 50 ms) |
| Processing per POST | | about 0.1 ms |

A batch that fails as a whole is processed again one by one (all writes are idempotent on
`ID`); only then are the ACKs sent.

An existing database is converted at the first start; a backup is made next to it first (`server_database.db.pre-plus.bak`).

## Scoring (0.3.0)

`src/renfield_plus/scoring.py` contains per contest the multipliers as SQL over the common log, the name
Not1MM uses and the dupe rule. A contest that is not in there is counted with the plug-in of the
original. The count is checked by `contest/simulator`; the points per QSO come from Not1MM.

## Contests that only Not1MM has (0.5.0)

Not1MM knows 35 contests that the original Renfield does not have. Renfield-plus can load all of them:
11 were already counted by `scoring.py` (with a template for the Cabrillo), the other 24 are in
`src/renfield_plus/not1mm_contests.py`, taken over from the plug-ins of Not1MM: dupe rule,
multipliers, score and the form of the Cabrillo lines. `plus_plugin.py` is the plug-in that takes that
definition. Contests with their own dupe rule (time periods, three hours, per mode) count a dupe
between stations once; where Not1MM gives a bonus per station (RSGB Commonwealth, NAC),
Renfield-plus counts it again over the whole log. dxpedition and randomgram have no Cabrillo in Not1MM either.

Since 0.5.1 they have been checked against the rules with `contest/simulator`. That gave different counts
for CQWS, ES Field Day, ES Manual Key, John Moyle, NAC, RSGB Commonwealth, TA VHF UHF, Trans Tasman
and WIA Remembrance. Use Not1MM-plus with patch N18 at the stations: it puts the state (CQWS)
and the bonus per square (NAC) in the log.

## ADIF export (0.6.0)

The `a` key writes the log of all stations as ADIF 3.1.6 to the home folder (in the built version: the `data` folder; `adif.py`), with `OPERATOR` and,
in separate fields, the computer name, transmitter number, Run or S&P and the points. The columns in which Not1MM puts the received
exchange differ per contest; that is in `RECEIVED`. Add a new contest there if it does not
simply use `NR`. The points are those per QSO, without the bonuses a contest counts over the whole log.

## Without Not1MM: importing ADIF and own station (0.9.0)

The `i` key (`adif_import.py`) reads the ADIF export of N1MM Logger+ and only adds what is missing: a QSO is already there
with the same N1MM ID, or with the same call, band and mode within 60 seconds. A file from a different contest than
the running one is refused. The `s` key (`own_station.py`) stores your own locator and power in `station.json`; they apply
as long as no Not1MM master reports them. The N1MM port is never shared with another program: if it is in use, the
screen says so.

## Resetting the serial numbers (0.10.2)

Key `Z` resets the serial numbers for all stations, after asking for confirmation; the next number is then 1. In the
original Renfield this key does nothing.

## Help screen (0.11.0)

The `h` key (also `?` or `F1`) opens a help screen, in Dutch, with four tabs: keys, new contest, saving and submitting, and solving
problems. While it is open, the keys of the main screen do nothing. The text is in `help.py`; a new key must be added there
too (`test_help.py` checks this). The `R` key now asks first before it wipes the log. The `c` key without a contest now gives a message; the original stops in that case.

## Contest monitor (0.4.0)

`renfield-plus --monitor` starts a web page at `http://localhost:8100` next to the screen
(`--monitor 0.0.0.0 8100` for the LAN; may be combined with `--web`). On the page (texts in Dutch):

- world map with every worked QSO as a dot, coloured per band (filter per band, tooltip), your own
  location and the grayline: day, twilight and night, updated every minute;
- header with score, QSOs, points, mults, rate of the last hour, contest time (elapsed and
  remaining) and an estimated final score at the current rate;
- per station: operator, band and mode now, rate over 10 and 60 minutes, total, last QSO, with a
  warning when a station has been silent for 15 minutes (`?stil=30` in the URL) or two stations are on the same
  band and mode;
- operators: who is at which station and since when (operator change with Ctrl+O / OPON in Not1MM),
  QSOs and rate per operator, and who has a break;
- rate per station over time, QSOs per band per hour and the latest QSOs.

`/analyse` (0.7.0) analyses the running log and refreshes every 5 seconds (`monitor/analysis.py`): per hour,
operator, station, band and mode the QSOs, points and new multipliers, active time, best 60 minutes, Run or S&P,
countries, duplicate QSOs and band changes; who worked when, and the breaks of 30 minutes or longer per station. At the top
you filter by station, operator, band and mode. The count is that of the score: a multiplier belongs to the QSO that
gave it first. For contests whose plug-in does its own counting, the rules for this are in `scoring.PLUGIN_MULTS`.

The buttons at *Tonen* (show) switch every panel on or off; the rest spreads itself over the columns (the browser remembers it). `/kaart` is a page with
only the map and the band and mode buttons, full screen.

### Listening in on an N1MM Logger+ network

`renfield-plus --n1mm [host] [port]` (default 0.0.0.0 12060, or `RENFIELD_N1MM="host:port"`) listens
to the UDP broadcast of N1MM Logger+ (*Broadcast Data*: Contacts and Radio). `contactinfo`,
`contactreplace`, `contactdelete` and `RadioInfo` are converted into the packets Not1MM sends and go
through the same processing: the QSOs go into the Renfield database (deduplicated on the ID of N1MM) and the
monitor, score and ADIF export work as with Not1MM. The contest follows the `contestname` of N1MM
(`CQWWCW` -> `cq_ww_cw`); otherwise `RENFIELD_N1MM_CONTEST=<plug-in>`. `renfield-plus --n1mm-test [host] [port]`
imitates an N1MM network. Code in `n1mm.py` and `n1mm_sim.py`; setting up N1MM:
[`../N1MM-KOPPELEN.en.md`](../N1MM-KOPPELEN.en.md). Contacts from `--n1mm-test` are recognisable by their ID and are
deleted as soon as the real N1MM sends something, and at every start.

### Stations through a VPN

`stations.py` is a TCP server next to the multicast (`v` key, `--vpn [port]` or `RENFIELD_VPN`; off by default). A remote
Not1MM-plus (patch N23) dials in, announces itself with `HELLO` and then sends the same JSON packets, one per
line. Answers go to the multicast and to the station that asked; chat goes both ways. A station that is silent for
35 seconds is gone. Only private and tailnet addresses get in.

### Restart and network

`resume.py` stores the running contest in `last_contest.json` and restores it at the next start (last QSO
no more than four days old), and warns about QSOs from an earlier time. `network.py` also opens the multicast socket
without a network and tries again every 5 seconds; `--interface <ip>` (or `RENFIELD_INTERFACE`) selects the network card.

The page is read-only (own database connection, only GET) and comes entirely from the package: no
internet needed. Country and position come from the locator or otherwise from cty.dat (AD1C, via Not1MM);
the map is Natural Earth (public domain). `scripts/make_monitor_data.py` makes both files
again. The contest duration is in `monitor/data.py` (other contests: `?duur=24` in the URL or
`RENFIELD_MONITOR_HOURS`). If the log is older than 12 hours (simulator, old log), the page looks back
from the last QSO.

`renfield-plus --demo` replays a PACC in CW and SSB (`monitor/demo.py`): 18 hours of log with three stations
and then live QSOs, as the same packets that Not1MM sends. Own data folder (`data-demo`).

## Roadmap

1. Data safety (done)
2. Network and performance (done, 0.2.0)
3. Tests and CI (done)
4. Contest monitoring web page (step 1 done, 0.4.0; log analysis done, 0.7.0; step 2: mults over time, continents,
   unworked cluster spots on the map, kiosk mode)
5. Plug-ins and protocol, partly with Not1MM (serial number retry done, 0.5.2; ADIF 0.6.0; N1MM link done; open: reverse feed)

## Development and testing

```sh
bash contest/fetch.sh renfield src                       # Renfield from the fork, with our patches
pip install -c contest/renfield/constraints.txt ./src pytest pytest-cov ruff
pip install --no-deps -e contest/renfield/plus
pytest contest/renfield/plus --cov=renfield_plus         # ~140 tests, ~20 s
ruff check contest/renfield/plus
```

| Test | What |
| --- | --- |
| `test_db.py`, `test_dispatch.py` | Database (upsert, injection, batch, cache) and every command, including broken packets |
| `test_app.py` | Receiver thread, batches, ACK after commit, delayed refresh, score in the background |
| `test_plugins.py` | Every contest plug-in calculates with our database exactly as with the original; fixed scores for CWT, CQ WW CW and ARRL Field Day |
| `test_cabrillo.py` | Cabrillo of those three contests equal to the original and to `tests/golden/*.log` |
| `test_cabrillo_golden.py` | the log you submit (`tests/golden/plus_*.log`) for PACC (PA and abroad), CQ WW, WPX, CQ 160, ARRL DX, IARU HF, field day, SAC, WAG, SPDX, ARI 40/80 and Stew Perry: score worked out from the rules, every QSO with the received exchange. To regenerate: `UPDATE_GOLDEN=1 pytest tests/test_cabrillo_golden.py` |
| `test_analysis.py` | Analysis page: figures per group, breaks, filters, multipliers equal to the score per contest |
| `test_n1mm.py` | N1MM link: converting packets, deduplicating, changing and deleting |
| `test_resume_network.py` | Contest back after a restart, warning about old QSOs, test QSOs, starting without a network |
| `test_monitor.py` | Contest monitor: data, pages, map and operators |
| `test_adif.py` | ADIF export: fields, exchange per contest, transmitter number, points for a dupe |
| `test_stations.py` | Stations over TCP: announcing, answers, chat, dialling in again, refusing, together with the multicast |
| `test_integration.py` | The real app without a screen, via multicast: NEWDB, POST, ISDUPE, CONTACTCHANGED, GET_SN, DELETE (skipped without multicast) |
| `test_upstream_drift.py` | Warns when upstream changes something we rely on |
| `scripts/bench_fase2.py` | Measurement: 1,000 QSOs in 10 s on a log of 50,000 |

CI: `.github/workflows/renfield-plus.yml` (ruff, and pytest on Python 3.11–3.13, Linux and Windows,
coverage at least 80%). The build uses the fixed versions from `contest/renfield/constraints.txt`;
after a Renfield update with new dependencies: `scripts/update_constraints.sh`.

Found while testing, in the original (26.10.4), and solved with patches in `contest/renfield/patches/`:
R3 makes the plug-ins `es_open`, `eudx`, `helvetia` and `weekly_rtty` load again (wrong import or an
`assert` on something that does not exist); R4 makes ARRL Field Day calculate points × multiplier for transmit power
instead of × the number of band-mode combinations.

## Keeping up with upstream

See [UPSTREAM.md](UPSTREAM.md) (in Dutch): what we override, how the warning about an upstream change works, and when it is better to move to a full fork.

## Licence

GPL-3.0-or-later, like renfield; see [LICENSE](LICENSE). The country list is © Jim Reisert AD1C (MIT), the map Natural
Earth (public domain).
