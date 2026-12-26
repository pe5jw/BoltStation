# Contest simulator

[Nederlands](README.md) · **English** · [Deutsch](README.de.md)

Replays a contest with several stations and checks whether Not1MM-plus and Renfield-plus calculate the
score that the contest rules prescribe.

1. The rules are in `rules/<contest>.toml`: source, date read, points, multipliers, dupes and
   score, with a literal quote where possible.
2. The simulator makes up a log: stations from all over the world, three operating positions, duplicate QSOs and
   multipliers that come by at several positions.
3. The log goes through the real code of Not1MM (`MainWindow.save_contact`, one database per
   position). In multi the packets that Not1MM itself makes go to the packet processing of
   Renfield-plus. Only the windows and the network are replaced.
4. A separate calculation (`contestsim/rules.py`) knows only the rules and its own
   station table, and uses nothing from the apps. Points, multipliers and score must be equal.

## On GitHub

Actions, *contestsimulator*, *Run workflow*: choose a contest or `alles` (all). The result is in the
summary of the run; the full report (HTML) is a download. The reports are in Dutch.

## On your own computer

Python 3.12 or newer and Git Bash (Windows) or an ordinary terminal, from the folder of the repo:

```
bash contest/fetch.sh not1mm sim/not1mm
bash contest/fetch.sh renfield sim/renfield
python -m venv sim/venv && . sim/venv/bin/activate     # Windows: . sim/venv/Scripts/activate
pip install ./sim/not1mm ./sim/renfield ./contest/renfield/plus pypdf
cd contest/simulator
python -m contestsim --lijst                 # which contests
python -m contestsim pacc                    # one contest, with an explanation per difference
python -m contestsim pacc --regels           # which rules apply
python -m contestsim alles --rapport uit     # everything, report in the folder uit
python -m contestsim --controleer-regels     # are the quotes still on the rules pages
```

More options: `--kant DL` (own country), `--scenario gewoon|bijzonder|dubbel` (ordinary, special, duplicate), `--werkplekken 5` (positions), `--qso 1000`,
`--zaad 7` (seed: a different log), `--streng` (strict: error code on a difference).

## Adding a contest

Make `rules/<name>.toml` following the example of `rules/pacc.toml`. `contests.id` is the name of the
plug-in in Not1MM. Read the rules yourself; take nothing from the plug-in, because then
the simulator checks the error against the error. Station properties (`he.prov`, `he.dok`, ...) are in
`contestsim/world.py`.

The count in multi is in `contest/renfield/plus/src/renfield_plus/scoring.py`. Without a rule there
the plug-in of the original Renfield does the counting, and it often counts per position.

For special counts there are fields in `contestsim/rules.py`: `period` (time periods), `interval`
(working again after so many minutes), `mode_groups` (FM as SSB), `best` (only the best mode counts),
`bonus` (extra points for the first QSOs) and `split` (count parts of the log separately).

## Limits

- A difference is only as good as the rules in `rules/`. Unclear points are under `notes`
  and are not in the test.
- For dxpedition and randomgram there are no rules with a score, and none were found for
  vhf_tour. The rules of vhf_tour are derived from FD-SRR; the file says so.
- Contests without a rules file are only checked for the link between the two apps.
- The factor for the power of the other station (Stew Perry) and the check of received
  data are done by the organiser; the simulator does not calculate those.
