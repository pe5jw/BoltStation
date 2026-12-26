# Suite test

[Nederlands](README.md) · **English** · [Deutsch](README.de.md)

Really starts all apps of the BoltContestSuite, sets them up and replays a PACC as multi-multi:
six stations, one per band (160 to 10 m), with twelve operators who relieve each other and work in CW and
SSB. The test presses the same keys as an operator and then compares everything with what
it should have been. Takes one to two minutes.

The [contest simulator](../simulator/README.en.md) checks the count of all contests without the
windows. This test checks whether the apps work together.

## What runs

| App | How |
| --- | --- |
| Not1MM-plus, six times | the real program with its own data folder; windows invisible, or visible with `--vensters` |
| Renfield-plus | the real program with the contest monitor, without a terminal |
| BoltCluster | the real program, with an imitated DX cluster as source |
| BoltStation engine | with `--engine`: the real engine, on the voice folder of station 1 |
| Radio | imitated per station: without a radio the engine refuses to transmit. `--engine` checks that the modes behave as with the real one |

The test uses its own ports, temporary folders and a different multicast group (239.1.1.77) from the
real apps. So your real log is not touched, even if Not1MM or Renfield runs on your network.

## What is checked

- **Starting:** station details and PACC through the windows of the first start, *Setup BoltStation
  (local)*, the link with Renfield and BoltCluster, and a spot that arrives everywhere.
- **Operator change** (Ctrl+O and `OPON`): operator in Not1MM and in `data/dvk/operator.txt`, the right
  voice folder, the message for an operator without recordings, and the engine changing along.
- **Macros:** every key in Run and S&P. In CW the text must be right. In SSB every voice file is
  recognisable, so the test hears whose recording it is. An operator without (all) their own recordings must
  get the shared ones.
- **VPN stations:** the last two stations dial in to Renfield-plus over TCP, the others use
  multicast. All checks apply to both.
- **QSOs:** what is in Not1MM and in Renfield, with operator, band, mode and station, and the
  Dupe message, also when another station already had the call. In the last shift the
  160 and 10 m stations swap bands for that.
- **Serial numbers** (`--land DL` or another country): Renfield hands them out across all stations. What was
  sent or spoken must be in the log, and no number may occur twice. In
  some of the QSOs the operator already presses F2 before the number is there, or the first request
  gets lost. The report says how long the wait for the number was.
- **What can go wrong:** after the contest a callsign in the log changes into one of another country. Then
  Renfield stops, logging goes on (with a serial number typed by hand), and two of the three Not1MMs are closed
  and opened again. Everything must arrive in Renfield automatically and exactly once.
- **Score:** after every QSO in Not1MM and after every shift in Renfield, against the rules in
  `../simulator/rules/pacc.toml`. Also the Cabrillo and the ADIF of
  Renfield, and the operator in the ADIF of Not1MM.

## On GitHub

Actions, *suitetest*, *Run workflow*. It also runs with a pull request that changes the contest
apps. The report is in the summary; logs and screenshots are a download. The report is in Dutch.

## On your own computer

Python 3.12 or newer and Git Bash (Windows) or an ordinary terminal, from the folder of the repo:

```
bash contest/fetch.sh not1mm sim/not1mm
bash contest/fetch.sh renfield sim/renfield
python -m venv sim/venv && . sim/venv/bin/activate     # Windows: . sim/venv/Scripts/activate
pip install ./sim/not1mm ./sim/renfield ./contest/renfield/plus websockets
cd contest/suitetest
python -m suitetest                          # six stations, 288 QSOs
python -m suitetest --land DL                # a German station: gives serial numbers, works PA
python -m suitetest --vensters               # watch the windows
python -m suitetest --rapport uit            # save report, logs and screenshots in the folder uit
```

More options: `--stations 2`, `--diensten 6` (shifts), `--qso 1000`, `--zaad 7` (seed: a different log), `--engine <path to
StationEngine>`. The error code is 1 if something is wrong.

## Limits

- These are the programs from the source code, not the built `.exe` files.
- Nothing is really transmitted and the sound does not go through a sound card.
- In Not1MM, CW macros belong to the contest, not to the operator. They stay the same after a change.
