# BoltCluster

[Nederlands](https://github.com/pe5jw/BoltStation/blob/main/contest/boltcluster/LEES-MIJ.md) · **English** · [Deutsch](https://github.com/pe5jw/BoltStation/blob/main/contest/boltcluster/LEES-MIJ.de.md)

BoltCluster is a separate program. It gets DX spots, filters them and puts them in the BoltStation spectrum via TCI. A click on a spot in BoltStation tunes the radio and sets the right mode.

```
DX cluster / RBN / skimmer on your LAN  →  BoltCluster (filters)  →  TCI  →  station-engine  →  BoltStation spectrum
```

## Starting

Unpack the file and start `boltcluster` (Windows: `boltcluster.exe`). The browser then opens http://127.0.0.1:8075, where you set everything up. Choose the language (Dutch, English or German) there too.

You fold the panels on the left (Filters, Station and radio, Telnet cluster and Sources) in and out with a click on the title. By default only Filters is open; without a callsign also Station and radio. BoltCluster remembers your choice in the browser. A folded panel shows its state in brief, for example how many sources are connected.

The lists "On the radio" and "Received" have a fixed height and fixed columns, so the screen does not jump when a new spot arrives. Hold the mouse over text that is cut off to read all of it. If you scroll down, you stay on the same line.

All settings and the log file go into the `data` folder next to the program.

Options:

| option | meaning |
|---|---|
| `--port 8075` | port of the web screen |
| `--host 127.0.0.1` | address of the web screen (default: only this PC) |
| `--no-browser` | do not open a browser at the start |

## Internet

All sources are **off** by default. BoltCluster only connects to the servers that you enter and switch on yourself, and to dxcluster.info and nearby clusters when you click **Update list**:

- **DX cluster:** telnet to a cluster of your choice (DXSpider, AR-Cluster, CC-Cluster).
- **RBN CW/RTTY** (`telnet.reversebeacon.net:7000`) and **RBN FT8/FT4** (port 7001): the Reverse Beacon Network skimmers. You log in with your callsign.
- **Skimmer (LAN):** a CW Skimmer Server, your own cluster or another source on your own network. That needs no internet.
- **Central BoltCluster:** the BoltCluster on another PC, see [Several stations](#several-stations-central-and-local).

For every source you choose a cluster from the **cluster list**. **Click Update list the first time**: the list is not part of the program, only the RBN is already in it. First enter your callsign and locator and click Save. The list is sorted by distance from your locator (Station and radio). Without a locator BoltCluster measures from the centre of the country of your callsign, and without a callsign it sorts by continent. At the top, under **★ recommended**, are the nearest nodes that answer now and answered at least 80% of their last checks (12 at most). Within 150 km the most stable one goes first.

For every node you see the town, distance, stability (the percentage of checks from your PC that it answered), software and whether it has a skimmer. The signs mean:

- ✓ = answered at the last check;
- ✗ = did not answer;
- · = not checked yet.

With "working only" you hide the clusters that did not answer. **Test now** checks host and port from your own connection: BoltCluster connects, waits for the first text (usually the login prompt) and sends nothing itself. If the cluster is in the list, the result counts towards its stability.

**Update list** fetches the active nodes directly from the DX Cluster Node Directory of AD1C (dxcluster.info). BoltCluster then tests the RBN and the 40 nearest nodes from your connection; that takes a minute or two at most. Without a callsign and locator it only tests the RBN. This only happens when you press the button, and your callsign is not sent. The list and the results go into `data/clusters.json`; BoltCluster does not store names and e-mail addresses. The more often you update the list, the more the stability figure tells you.

The web screen, TCI and the telnet cluster stay on this PC (the telnet cluster is only on the LAN if you switch that on yourself). There is no login, no account and no telemetry.

## Filters

- **Band and mode:** for example only 20 and 40 m, or only CW. With "only the radio's band" you only see spots on the band BoltStation is on. That only works with a radio on TCI; otherwise the box is grey and you choose the bands yourself.
- **DX:** continent, DXCC entity (allow or block) and CQ zone.
- **Spotter nearby:** spotter continent, same country, same CQ zone, or within a distance in km from your own locator. The location of the spotter comes from the locator in the spot line if there is one, otherwise from the centre of their country. That way you see what can be heard near you.
- **Calls and words:** allow or block calls (with `*` as a wildcard), block spotters, words required or forbidden in the comment (for example `POTA`, `IOTA`, `QRT`).
- **Skimmer:** minimum SNR.
- **Age:** how long a spot stays (default 15 minutes).
- **Own call:** always let spots of your own callsign through, in a separate colour.

In the "Received" list you see for every spot why it was or was not let through.

## TCI

By default BoltCluster connects to `ws://127.0.0.1:40001`, the TCI port of the engine. It sends:

- `spot:CALL,mode,frequency,colour,comment;` for a new spot;
- `spot_delete:CALL;` when a spot is too old or no longer passes the filter.

So other TCI programs get the spots too. A click on a spot in BoltStation sends `clicked_on_spot:CALL,FREQ;` to all TCI programs. A logger can then fill in that call straight away.

## Telnet cluster for loggers

BoltCluster is itself a simple DX cluster too. Loggers such as **Not1MM**, N1MM or other programs connect to it as to any other telnet cluster and get **the same filtered spots** as the BoltStation spectrum.

- By default it is **on**, on port **7373**, only for this PC (`127.0.0.1`).
- With "also for other PCs on the LAN" it listens on all network cards, so a logger on another PC in the house can connect too. There is no password, so only switch this on in your own network.
- You log in as with any cluster: at `login:` you give your callsign. You then first get the spots that are on the radio now, and after that every new spot that passes the filter.
- A spot made in the logger (`dx CALL frequency`, **Ctrl+S** in Not1MM) goes to all connected loggers and stations, not to the DX cluster on the internet.
- BoltCluster ignores other commands from the logger (filters, `set/dx`, `sh/wwv`): you do the filtering in the web screen. `sh/dx` gives the spots that are on the radio now, `bye` disconnects.
- In the web screen, under "Telnet cluster for loggers", you see which loggers are connected.

**Not1MM:** in the settings, on the **Cluster** tab, set the server to `127.0.0.1` and the port to `7373` (also the default port of Not1MM), and the mode to OPEN. Login may stay empty, Not1MM then uses the operator. Then open the cluster window and click Connect. The band map of Not1MM fills up with the same spots.

## Several stations: central and local

With several stations, for example in a team contest, only one BoltCluster needs to go on the internet. The others get their spots there.

```
DX cluster / RBN  →  central BoltCluster  →  port 7373 on the LAN  →  BoltCluster per station  →  own radio and logger
```

**On the central PC** (this may also be one of the stations):

1. At **Sources**, switch on the DX cluster and the RBN.
2. At **Telnet cluster for loggers**, tick **also for other PCs on the LAN**.
3. Keep the filters wide and leave *only the radio's band* off. A spot that is stopped here does not reach any station.
4. If there is no radio on this PC, switch off the box behind *Radio TCI* at **Station and radio**.
5. Click **Save**. Allow BoltCluster through the firewall on TCP port 7373; on Windows that question usually comes by itself, or use *Settings → Web → open all ports* in BoltStation.

**On every station:**

1. At **Sources**, enter the IP address of the central PC under **Centrale BoltCluster** (central BoltCluster); the source then switches on by itself. If that source is not there (after an update), click **+ central BoltCluster**. The other sources stay off.
2. Enter your callsign at **Station and radio**. Set the filters the way this operator wants them and click **Save**.
3. BoltStation and Not1MM on this PC stay as they are: they use their own BoltCluster (`127.0.0.1`).

In the web screen of the central PC you see which stations are connected.

Good to know:

- **If a station keeps being spotted,** the central one passes that on every minute. The spot then also stays on the stations.
- **If the central one was gone for a while,** a station tries again every 5 seconds.
- **Your own spots** (Ctrl+S in Not1MM) go to all stations through the central one, even if your own filter stops them. The filters of the central one and of every other station do apply. They never go to the internet.
- **If a call is on two bands,** the radio shows the spot on the band it is on. TCI has only one spot per call.
- Use the same version of BoltCluster on all PCs (0.5.0 or newer).
- There is no password: only use this in your own network or through a VPN.

## Country list

`cty.json` is the country list of the AD1C Country Files (Jim Reisert, https://www.country-files.com), in the form Not1MM includes. If you want a newer list, put `cty.dat` from country-files.com in the `data` folder. It is then used instead.

## Cluster list

The nodes come from the DX Cluster Node Directory of Jim Reisert AD1C (https://dxcluster.info/telnet/), plus the RBN. BoltCluster does not include that list: your PC fetches it there itself.

## Licence

MIT, like BoltStation (see `LICENSE`). The country list is © Jim Reisert AD1C, also under the MIT licence. The third-party
components in the built program, with their licences, are in `THIRD-PARTY-NOTICES.txt`.
