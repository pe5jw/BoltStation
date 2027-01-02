# contest/ — BoltContestSuite: Not1MM-plus, Renfield-plus, BoltCluster and BoltVoice for BoltStation

[Nederlands](README.md) · **English** · [Deutsch](README.de.md)

Not1MM-plus and Renfield-plus are versions of Not1MM and Renfield (K6GTE), adapted for use with
BoltStation: the original code from the forks, with the patches below (and for Renfield the `plus/` layer).

Separate from the BoltStation app: own patches, own build (`.github/workflows/contest.yml`) and own
releases (tags `contest-v…`, not marked "latest"). Every BoltStation release also builds the contest suite
and adds the zips (`release.yml` → job `contest`). For users: the [contest manual](../docs/handleiding/contest.en.md) and as a reference [LEES-MIJ.en.md](LEES-MIJ.en.md).

| Folder | Contents |
|---|---|
| `not1mm/lock` | commit of Not1MM; fetched from the fork pe5jw/not1mm, with mbridak/not1mm as fallback |
| `not1mm/patches/` | N1 data folder, N2 voice via TCI audio, N3 no automatic internet, N4 voice files from BoltStation, N5 menu Setup BoltStation (local), N6 RTTY via TCI (`rtty_text`), N7 finding the BoltStation engine, N8 PACC multipliers (NL: country/call area per band and mode), N9 Dutch translation, N10 BoltCluster automatically as DX cluster, N11 ARRL Field Day: points × power multiplier, N12 PACC: VO/VY separate, only DXCC entities, N13 counting according to the rules (WAG, JIDX, EUHFC, SAC, REF, ARI, HA-DX, LZ DX, Stew Perry; country list per contest), N14 voice per operator (OPON) + OPERATOR in ADIF, N15 CW mode via TCI (CWU/CWL from BoltStation), N16 serial number from Renfield in the log, N17 window no longer waits for rotator, lookup service or cluster, N18 counting according to the rules, part 2 (CQWS, Schwaben, ES Field Day, ES Manual Key, John Moyle, NAC, RSGB Commonwealth, TA VHF UHF, Trans Tasman, WIA Remembrance), N19 serial number from Renfield without delay, repeated if it gets lost, N20 own XML packets instead of dicttoxml (licence), N21 window no longer waits for flrig or rigctld, N22 searching for BoltStation in the background, no question at the start, N23 connecting to Renfield-plus through a VPN (TCP), N24 outages and corrections in multi-op (sending missed QSOs later, serial number without a server, changing a callsign), N25 importing ADIF without an error (26.12.26), N27 faster first start with a new log, N28 band in every QSO (26.12.31), N29 copy of the old settings, N30 a test of Not1MM itself (27.1.1) |
| `renfield/lock` | commit of Renfield; fetched from the fork pe5jw/renfield, with mbridak/renfield as fallback |
| `renfield/patches/` | R1 data folder, R2 PACC multipliers (same rules as N8; score points × mults), R3 ES Open, EU DX, Helvetia and Weekly RTTY load again, R4 ARRL Field Day: points × multiplier for transmit power, R5 PACC: VO/VY separate, only DXCC entities (same as N12) |
| `renfield/plus/` | renfield-plus: layer on top of Renfield (safe database, ACK only after saving, scoring according to the rules across all stations, contest monitor with log analysis, ADIF export, listening in on N1MM Logger+, tests with an upstream fingerprint); part of the build |
| `migrate_data.py` | at the first start, takes over the `data` folder from an old `not1mm`/`renfield` folder next to it (since 21 Dec 2026 the builds are called `not1mm-plus`/`renfield-plus`) |
| `*/launcher.py` | starting point for PyInstaller (Renfield: starts renfield-plus; also `--web`, `--monitor`, `--n1mm`, `--vpn`, `--demo` and `--origineel`) |
| `boltcluster/` | BoltCluster: own code (no upstream), build `.github/workflows/cluster.yml`, explanation [boltcluster/LEES-MIJ.en.md](boltcluster/LEES-MIJ.en.md) |
| `iconen/` | icons of Not1MM-plus, Renfield-plus, BoltCluster, BoltSimBridge, BoltTRXsim and BoltVoice, derived from the BoltStation lightning bolt; the SVG is the source, `node contest/iconen/maak.js` turns it into `.ico` and `.png` |
| `simulator/` | contest simulator: replays a contest with several stations and checks the scores of both apps against the rules; Actions → contestsimulator, explanation [simulator/README.en.md](simulator/README.en.md) |
| `suitetest/` | test of the whole suite: really starts all apps and replays a PACC multi-multi with six stations and changing operators; Actions → suitetest, explanation [suitetest/README.en.md](suitetest/README.en.md) |
| `boltvoice/` | BoltVoice: Chatterbox speech (English, your own voice) for the DVK of BoltStation and the letters of Not1MM. Own code, no PyInstaller (PyTorch is too large): `install.ps1 -Voice` puts a venv in `<Dir>\boltvoice`. Tests: `.github/workflows/boltvoice.yml`. Explanation [boltvoice/LEES-MIJ.en.md](boltvoice/LEES-MIJ.en.md) |
| `LICENSE`, `licenses/` | GPL-3.0 for this folder, and licence texts that are not in the Python packages themselves (see *Licences*) |
| `fetch.sh` | `bash contest/fetch.sh not1mm|renfield <folder> [--no-patches]`: fetch (from the fork) + patch |

After the Monday check, `.github/workflows/upstream-status.yml` puts a red notice with the status per upstream in
the issue with the label `upstream-check`. If everything fits, there is also a test version (`test-not1mm-<version>` or
`test-renfield-<version>`, pre-release) on the releases page. Try and merge that first, only then develop further.

Updating to a new upstream version is automatic for Not1MM, just as for the engine:
`.github/workflows/not1mm-update.yml` checks every Monday whether mbridak/not1mm has a newer tag.
If all patches fit, there is a branch `not1mm/<version>` with a pull request (report:
patches, changed files that we patch, new network code, dependencies) and the
contest build runs on it. If they do not fit, there is an issue with the report. Then sync the fork `pe5jw/not1mm`
on GitHub (*Sync fork*); until then the builds fetch the commit from upstream, with a warning.
By hand: Actions → not1mm-update → Run workflow (with a tag), or change the commit in `lock` and
run `fetch.sh`.

Renfield works the same way with `.github/workflows/renfield-update.yml` (Monday). Renfield has
no git tags: the check looks at the version in `pyproject.toml` on main of mbridak/renfield and only
proposes something if it is higher than in `renfield/lock` (branch `renfield/<version>`). Then sync the fork
`pe5jw/renfield`. By hand: Actions → renfield-update → Run workflow (with a commit or branch). If a patch no longer fits, make it again and replace the `.diff`.

For this BoltStation itself has engine patch 14 (CW text and stopping via TCI) and 15 (RTTY from the engine
with the `rtty_*` commands of deskHPSDR, and the CW extensions); TCI transmit audio was already in the engine.

## Licences

| Part | Licence |
|---|---|
| `not1mm/`, `renfield/`, `simulator/`, `suitetest/`, `migrate_data.py`, `fetch.sh` | GPL-3.0-or-later ([LICENSE](LICENSE)), because they change or use code of Not1MM and Renfield |
| Not1MM-plus as a built program | GPL-3.0-only, because of PyQt6 |
| `boltcluster/`, `boltvoice/` | MIT, own code (see [`../LICENSE`](../LICENSE)) |

For every program the build makes a `THIRD-PARTY-NOTICES.txt` with `scripts/ci/third-party.py`, and stops if the licence text of a
package is missing. In that case put the text in `licenses/`, with the name of the package. For Not1MM-plus and Renfield-plus
the build also makes a package with the full source code, which must be published with the release.

We keep two things out of the packages, and the build checks that: **dicttoxml** (GPL version 2, cannot be combined with
GPL version 3) in Not1MM-plus and Renfield-plus, and **readline** and **gdbm** (GPL) in BoltCluster, which is MIT. When a
new dependency is added, first check whether the licence fits.
