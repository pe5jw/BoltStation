# Command-line options

[Nederlands](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/opties.md) · **English** · [Deutsch](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/opties.de.md)

All options you can pass at startup, per program and per script. The examples assume Windows; on Linux the programs have
the same names, without `.exe`. The latest version is on
[GitHub](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/opties.en.md).

## Installation scripts

### install.ps1 (Windows)

Without options, `.\scripts\install.ps1` installs or updates all programs, except BoltVoice if it is not there yet. With
one or more of these options the script handles only those programs:

<!-- opties: scripts/install.ps1 -->
| Option | What it does |
|---|---|
| `-BoltStation` | Engine and app |
| `-EngineOnly` | Only the engine |
| `-AppOnly` | Only the app; the engine must already be there |
| `-Not1MM` | Not1MM-plus |
| `-Renfield`, `-RenfieldOnly` | Renfield-plus, including a check of the Windows firewall (`-RenfieldOnly` is the old name) |
| `-BoltCluster` | BoltCluster |
| `-BoltSimBridge`, `-SimBridge` | BoltSimBridge |
| `-BoltTRXsim`, `-TRXsim` | BoltTRXsim |
| `-Voice`, `-BoltVoice` | BoltVoice (large: PyTorch and a model of about 3 GB) |
| `-ContestOnly` | Not1MM-plus, Renfield-plus and BoltCluster |
| `-NoContest` | Everything except those three |
| `-NoVoice` | Does not update an existing BoltVoice |
| `-Dir <folder>` | Installation folder, default `C:\BoltStation` |
| `-Port <port>` | Port of the engine, default 4040; only used at the first installation |
| `-ForceEngine` | Builds the engine even if nothing changed |
| `-ForceContest` | The same for all other programs |
| `-GeenBureaublad` | Shortcuts in the Start menu only |

```
.\scripts\install.ps1
.\scripts\install.ps1 -Renfield
.\scripts\install.ps1 -Not1MM -BoltCluster
```

Programs you do not choose stay as they are and may keep running. `-NoContest` cannot be combined with `-ContestOnly`,
`-Not1MM`, `-Renfield` or `-BoltCluster`, and `-AppOnly` not with `-EngineOnly` or `-ForceEngine`.

### install.sh (Linux)

Works the same way: without options, all programs. On Linux BoltVoice has its own script,
`contest/boltvoice/server/install-linux.sh [folder]` (default `~/boltvoice`).

<!-- opties: scripts/install.sh -->
| Option | What it does |
|---|---|
| `--boltstation` | Engine and app |
| `--engine-only` | Only the engine |
| `--app-only` | Only the app; the engine must already be there |
| `--not1mm` | Not1MM-plus |
| `--renfield` | Renfield-plus |
| `--boltcluster` | BoltCluster |
| `--boltsimbridge`, `--simbridge` | BoltSimBridge |
| `--bolttrxsim`, `--trxsim` | BoltTRXsim |
| `--contest-only` | Not1MM-plus, Renfield-plus and BoltCluster |
| `--no-contest` | Everything except those three |
| `--dir <folder>` | Installation folder, default `/opt/boltstation` |
| `--port <port>` | Port of the engine, default 4040; only used at the first installation |
| `--force-engine` | Builds the engine even if nothing changed |
| `--force-contest` | The same for all other programs |
| `--geen-bureaublad`, `--no-desktop` | Shortcuts in the menu only |
| `--help`, `-h` | Shows the options |

### Shortcuts

`snelkoppelingen.ps1` or `snelkoppelingen.cmd` (Windows):

<!-- opties: scripts/snelkoppelingen.ps1 -->
| Option | What it does |
|---|---|
| `-Dir <folder>` | Folder of BoltStation; without this option the script searches for it |
| `-GeenBureaublad` | In the Start menu only |
| `-Verwijder` | Removes the shortcuts |

`snelkoppelingen.sh` (Linux):

<!-- opties: scripts/linux/snelkoppelingen.sh -->
| Option | What it does |
|---|---|
| `--dir <folder>` | Folder of BoltStation; without this option the script searches for it |
| `--geen-bureaublad`, `--no-desktop` | In the menu only |
| `--verwijder`, `--remove` | Removes the shortcuts |
| `--help`, `-h` | Shows the explanation |

### Windows firewall

`firewall-suite.ps1` opens the firewall for all programs present on the PC:

<!-- opties: scripts/firewall-suite.ps1 -->
| Option | What it does |
|---|---|
| `-Dir <folder>` | Folder of BoltStation, default `C:\BoltStation` |
| `-Only <name>` | Only this program: `engine`, `boltstation`, `not1mm`, `renfield`, `boltcluster` or `boltvoice` |
| `-Status` | Only shows the state and changes nothing |
| `-Json` | Answers in JSON, for use by a program |

`firewall-renfield.ps1` or `firewall-renfield.cmd` does this for Renfield-plus only:

<!-- opties: scripts/firewall-renfield.ps1 -->
| Option | What it does |
|---|---|
| `-Exe <path>` | Path to `renfield-plus.exe`, default next to the script |
| `-Controle` | Only checks and changes nothing |
| `-Verwijder` | Removes the rule |

## BoltStation

`frontend\BoltStation.exe [option]`

<!-- opties: frontend/src-tauri/src/tray.rs -->
| Option | What it does |
|---|---|
| `--tray`, `--headless` | Starts hidden, with only the tray icon |

This also works through `start.cmd` from the release package and through `start.sh`. The `start.bat` made by
`install.ps1` does not pass options on; start `frontend\BoltStation.exe` itself in that case.

### StationEngine

BoltStation starts the engine and fills in these options itself. You only need them if you start `StationEngine.exe`
separately.

<!-- opties: engine -->
| Option | What it does |
|---|---|
| `--port <port>` | HTTP port, required |
| `--bind <loopback or lan>` | Only this PC (default) or the whole LAN |
| `--native-audio-output <true or false>` | Audio through the PC the engine runs on, default `false` |
| `--webroot <folder>` | Folder with the web interface |
| `--lan-https-port <port>` | HTTPS port for web access; also needs `--bind lan` and `--product-lan-https-port` |
| `--product-lan-https-port <port>` | Second port number the engine requires for web access |
| `--receive-only <true or false>` | Receive only, default `false` |
| `--supervise-pid <pid>` | Ties the engine to another process; only with `--receive-only true` |

## Not1MM-plus

`not1mm-plus.exe` has no options of its own; everything is in the settings. There are
[environment variables](#environment-variables), though.

## Renfield-plus

`renfield-plus.exe [options]`. Without options the normal terminal screen opens.

<!-- opties: contest/renfield/launcher.py -->
| Option | What it does |
|---|---|
| `--web [host] [port]` | The same screen as a web page, default `127.0.0.1 8000` |
| `--monitor [host] [port]` | Adds the contest monitor, default `127.0.0.1 8100` (also with the `m` key) |
| `--n1mm [host] [port]` | Listens in on an N1MM Logger+ network and adds the monitor, default `0.0.0.0 12060` |
| `--n1mm-test [host] [port]` | Sends simulated N1MM packets, by default to `127.0.0.1 12060` |
| `--vpn [port]` | Lets in Not1MM-plus stations through a VPN, default port 2239 (also with the `v` key) |
| `--interface <ip>` | Uses the network card with this IP address, for a PC with several networks |
| `--demo` | Replayed PACC with monitor, in its own data folder |
| `--origineel` | The original Renfield screen, without the plus functions, on the same data |

```
renfield-plus.exe --monitor 0.0.0.0 8100
renfield-plus.exe --web 0.0.0.0 8000 --monitor 0.0.0.0 8100
renfield-plus.exe --n1mm --monitor 0.0.0.0 8100
```

- With `0.0.0.0` a page can be reached from the whole LAN, with `127.0.0.1` only from the PC itself.
- With `--monitor`, `--n1mm` and `--n1mm-test` you may give just a port. With `--web` the host is needed too:
  `--web 127.0.0.1 9000`.
- `--web` and `--origineel` cannot be combined.
- There is no `--help`, and an unknown option is ignored without a message. So watch out for typing errors.

## BoltCluster

`boltcluster.exe [options]`

<!-- opties: contest/boltcluster/boltcluster/__main__.py -->
| Option | What it does |
|---|---|
| `--host <address>` | Address of the web page, default from the settings (`127.0.0.1`) |
| `--port <port>` | Port of the web page, default from the settings (8075) |
| `--no-browser` | Does not open the web page at startup |
| `--version` | Shows the version |
| `--help`, `-h` | Shows the options |

## BoltVoice

`boltvoice.bat [options]`

<!-- opties: contest/boltvoice/boltvoice/__main__.py -->
| Option | What it does |
|---|---|
| `--host <address>` | Address of the web page, default from the settings (`127.0.0.1`) |
| `--port <port>` | Port of the web page, default from the settings (8076) |
| `--lan` | Listens on the whole LAN; set a password first |
| `--set-password` | Sets the password (empty is off) and stops |
| `--load` | Loads Chatterbox right at startup |
| `--no-browser` | Does not open the web page at startup |
| `--version` | Shows the version |
| `--help`, `-h` | Shows the options |

`boltvoice.bat` has no text window. For `--set-password`, `--version` and `--help`, use this in the folder of BoltVoice:
`venv\Scripts\python.exe -m boltvoice --set-password`.

## BoltSimBridge

`BoltSimBridge.exe [options]`

<!-- opties: boltsimbridge/src/BoltSimBridge/Program.cs -->
| Option | What it does |
|---|---|
| `--port <port>` | Port of the web page, default 4060 |
| `--no-browser` | Does not open the web page at startup |
| `--start` | Starts the connection to the radio right away, with the saved settings |

## BoltTRXsim

`BoltTRXsim.exe [options]`

<!-- opties: boltsimbridge/src/BoltTRXsim/Program.cs -->
| Option | What it does |
|---|---|
| `--radio <ft897, ft950 or ic7300>` | The radio to simulate; otherwise the last one chosen |
| `--serial <port>` | CAT on a COM port as well, for example `COM5` |
| `--lan` | CAT, audio and RTL can also be reached from other PCs |
| `--port <port>` | Port of the web page, default 4061 |
| `--cat <port>` | Port for CAT, default 4711 |
| `--audio <port>` | Port for audio, default 4710 |
| `--rtl <port>` | Port of the simulated RTL-SDR, default 1234 |
| `--no-browser` | Does not open the web page at startup |

## Environment variables

Set these before starting, for example `set NOT1MM_HOME=D:\log`.

<!-- variabelen -->
| Variable | Program | What it does |
|---|---|---|
| `NOT1MM_HOME` | Not1MM-plus | Other data folder |
| `NOT1MM_TCI_VOICE=0` | Not1MM-plus | Turns off voice through TCI audio |
| `BOLTSTATION_HOME` | Not1MM-plus | Folder of BoltStation |
| `RENFIELD_HOME` | Renfield-plus | Other data folder |
| `RENFIELD_LOG_LEVEL` | Renfield-plus | `DEBUG`, `INFO` (default) or `WARNING` |
| `RENFIELD_N1MM_CONTEST` | Renfield-plus | Contest plug-in if the name from N1MM is not recognised |
| `RENFIELD_MONITOR_HOURS` | Renfield-plus | Length of the contest in hours, for the monitor |
| `BOLTCLUSTER_HOME` | BoltCluster, Not1MM-plus | Other data folder of BoltCluster |
| `BOLTVOICE_HOME` | BoltVoice | Other data folder |
| `BOLTSIMBRIDGE_DATA` | BoltSimBridge | Other data folder |
| `BOLTSIMBRIDGE_RTLTCP` | BoltSimBridge | Your own path to `rtl_tcp` |
| `BOLTCAT_RIGCTLD` | BoltSimBridge | Your own path to `rigctld` from Hamlib |
| `BOLTTRXSIM_DATA` | BoltTRXsim | Other data folder |
| `BOLTSTATION_DATA_DIR` | BoltStation, BoltVoice | Other data folder of BoltStation |
| `BOLTSTATION_CONFIG` | BoltStation | Other `engine.json` |
| `BOLTSTATION_ENGINE_URL` | BoltStation | Uses an engine that is already running somewhere |
| `BOLTSTATION_ENGINE_BIN` | BoltStation | Your own path to StationEngine |
| `BOLTSTATION_WEBROOT` | BoltStation | Other folder with the web interface |
| `BOLTSTATION_EGRESS_ALLOW` | BoltStation | Extra internet hosts the engine may reach |
| `BOLTSTATION_SPOT_MAX_AGE_MIN` | BoltStation | How long spots stay, in minutes (default 60) |
| `BOLTSTATION_CW_HOLD=0` | BoltStation | Does not hold the transmitter between CW messages |
| `BOLTSTATION_NO_DEPCHECK=1` | BoltStation (Linux) | Skips the library check in `start.sh` |

## Test programs

These belong to the source code and are not in the packages.

`python -m contestsim [contest ...]`, in `contest/simulator`:

<!-- opties: contest/simulator/contestsim/__main__.py -->
| Option | What it does |
|---|---|
| `--lijst` | Lists the contests that have rules |
| `--regels` | Shows the rules that apply |
| `--controleer-regels` | Checks whether the quoted rules are still on the website |
| `--kant <country>` | Country of your own entry, for example `PA` or `DL` |
| `--scenario <name>` | `gewoon`, `bijzonder` or `dubbel`; default all three |
| `--qso <number>` | Number of QSOs, default 400 |
| `--werkplekken <number>` | Number of stations, default 3 |
| `--zaad <number>` | Another number gives another log, default 1 |
| `--rapport <folder>` | Writes the report to this folder |
| `--taken <number>` | Number of processes at the same time |
| `--streng` | Returns error code 1 on a difference |
| `--help`, `-h` | Shows the options |

`python -m suitetest`, in `contest/suitetest`:

<!-- opties: contest/suitetest/suitetest/__main__.py -->
| Option | What it does |
|---|---|
| `--stations <1 to 6>` | Number of stations, default 6 |
| `--diensten <number>` | Operator changes per station, default 4 |
| `--qso <number>` | Number of QSOs, default 288 |
| `--zaad <number>` | Another number gives another log, default 1 |
| `--land <country>` | Country of your own station, default `PA` |
| `--vensters` | Shows the windows of Not1MM |
| `--engine <path>` | Tests this StationEngine as well |
| `--rapport <folder>` | Saves report, logs and screenshots |
| `--help`, `-h` | Shows the options |

`scripts\test\boltstation-test.ps1` (PowerShell 7):

<!-- opties: scripts/test/boltstation-test.ps1 -->
| Option | What it does |
|---|---|
| `-EnginePort <port>` | Port of the engine, default 4040 |
| `-CatPort <port>` | CAT port, default 19090 |
| `-TciPort <port>` | TCI port, default 40001 |
| `-WinkeyPort <port>` | Winkeyer port, default 4545 |
| `-WebPort <port>` | Port for web access, default 5809 |
| `-WebCode <code>` | Code for web access |
| `-Zend` | Really transmits: only on a dummy load or at low power |

`scripts\test\winkey-test.ps1`:

<!-- opties: scripts/test/winkey-test.ps1 -->
| Option | What it does |
|---|---|
| `-Port <port>` | Port of the Winkeyer, default 4545 |
| `-HostName <address>` | Address of BoltStation, default `127.0.0.1` |
