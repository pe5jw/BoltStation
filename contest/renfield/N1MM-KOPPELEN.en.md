# Connecting Renfield-plus to an N1MM Logger+ network

[Nederlands](https://github.com/pe5jw/BoltStation/blob/main/contest/renfield/N1MM-KOPPELEN.md) · **English** · [Deutsch](https://github.com/pe5jw/BoltStation/blob/main/contest/renfield/N1MM-KOPPELEN.de.md)

With this link Renfield-plus listens in on a multi-op network of N1MM Logger+. You need
one extra PC for it, or one of the N1MM PCs themselves. On that PC you get the contest monitor
(map, grayline, rates per station, operators, bands per hour), in real time and for the whole team.

N1MM sends every contact to Renfield-plus over UDP: new, changed and deleted. It also sends
the state of every radio: band, mode and operator. Renfield-plus only listens and sends nothing back,
so the N1MM network itself does not change. The log you submit still comes from N1MM.

The texts on the screen of Renfield-plus and the monitor are partly in Dutch; the important ones are quoted below.

## 1. Starting Renfield-plus

On the PC that runs the monitor, in the folder `C:\BoltStation\renfield-plus`:

```
renfield-plus.exe --n1mm --monitor 0.0.0.0 8100
```

Easier: the script `snelkoppelingen` (shortcuts) in that folder makes **Renfield-plus (N1MM)** in the Start menu, with
exactly these options.

- `--n1mm` listens on UDP port **12060**, on all network cards. You give a different port with
  `--n1mm 12070`.
- `--monitor 0.0.0.0 8100` makes the monitor available to the whole LAN at
  `http://<this-pc>:8100`. If you leave out `--monitor`, the monitor only starts on this PC
  (`http://127.0.0.1:8100`).
- The Renfield screen shows: *N1MM: luistert op UDP 0.0.0.0:12060 …* (listening on UDP).

**Windows Firewall.** The first time, Windows asks whether Renfield-plus may use the network. Choose
*Private networks* and *Allow access*. If you missed that question, run as administrator:

```
netsh advfirewall firewall add rule name="Renfield-plus N1MM" dir=in action=allow protocol=UDP localport=12060
netsh advfirewall firewall add rule name="Renfield-plus monitor" dir=in action=allow protocol=TCP localport=8100
```

**Finding the IP address.** Type `ipconfig` in a command prompt and note the *IPv4 address* of the
network card of the contest network, for example `192.168.1.50`. Preferably give this PC a fixed
IP address or a fixed DHCP reservation, so you do not have to change N1MM for every contest.

## 2. Setting up N1MM Logger+ (on every N1MM PC)

1. In the main window (Entry Window) open the **Config** menu and choose
   **Configure Ports, Mode Control, Winkey, etc…**
2. Go to the **Broadcast Data** tab.
3. Tick **Contacts** and enter the address of the Renfield PC next to it, with the port:
   `192.168.1.50:12060`
4. Tick **Radio**, with the same address `192.168.1.50:12060`. This is not required, but then
   the monitor sees an operator change (Ctrl+O / OPON) or a band change at once, and not only with the
   next QSO.
5. The other boxes (Score, Spots, Lookup etc.) are not needed.
6. Click **OK**.

Does N1MM already send data to another program, for example a scoreboard or a log bridge?
Then put the addresses in the same box, separated by a space:
`127.0.0.1:12060 192.168.1.50:12060`

If Renfield-plus runs on the same PC as N1MM, use `127.0.0.1:12060`. If another program is already
listening on port 12060 there, choose a different port for Renfield-plus. For example
`--n1mm 12070` in Renfield and `127.0.0.1:12070` in N1MM.

**Why on every PC?** Every N1MM PC sends the contacts that are logged on that PC. If you switch the
broadcast on at all PCs, you miss nothing, even if one PC fails. Every contact has a unique ID in
N1MM. If the same contact arrives from two PCs, Renfield-plus stores it
once.

## 3. Stations, operators and contest

- **Station.** The monitor uses the computer name (NetBIOS name) of the N1MM PC as the name of the
  station (operating position). Give your PCs recognisable names, such as `RUN`, `MULT` or `TENT`, and the monitor is
  easier to read.
- **Operator.** The operator comes from N1MM: change with **Ctrl+O** or type `OPON` in the call field. The
  monitor shows per station who is there and since when, and per operator the number of QSOs and the rate.
- **Contest.** Renfield-plus follows the contest that is open in N1MM. `CQWWCW` for example becomes
  `cq_ww_cw`, `CQWPXSSB` becomes `cq_wpx_ssb` and `ALLASIACW` becomes `aadx_cw`. The Renfield screen shows which contest
  is selected. If Renfield-plus does not know the N1MM name, it reports *geen Renfield-contest voor …* (no Renfield contest for …). Map,
  rates and operators then work, but the score does not. In that case give the contest yourself before you start:

  ```
  set RENFIELD_N1MM_CONTEST=cq_ww_cw
  renfield-plus.exe --n1mm --monitor 0.0.0.0 8100
  ```

## 4. Important to know

- **Start Renfield-plus before the contest.** N1MM sends a contact once, at the moment it is
  logged. QSOs from before the start of Renfield-plus do not arrive by themselves.
- **Missed QSOs?** Make an ADIF file of the contest in N1MM (menu **File**, under **Export**), put it on the Renfield PC and press
  `i` in Renfield-plus. Paste the path of the file and press Enter. Only the missing QSOs are added, so
  you can also do this during the contest, and more than once. If the file is in the `data` folder of Renfield-plus, the path is already filled in.
- **Locator and power.** N1MM does not send these. Press `s` once and enter them: then you are at the right place on the
  map, and the score is right in contests where power counts (such as Stew Perry).
- **Restart?** Renfield-plus continues with the contest that was running; map and score are back at once.
- **Same contest as last year?** The old QSOs then count too. Renfield-plus warns about that: save the
  old log (`c` and `a`) and empty the database with `R`.
- Renfield-plus takes over a changed contact (call corrected, band changed) and a deleted contact
  directly.
- Renfield-plus keeps everything in its own database (`data\server_database.db`). So the
  ADIF export (`a` key) also works on the QSOs from N1MM.

## 5. Testing without a contest

You can test the link without N1MM running. On any PC in the network, start:

```
renfield-plus.exe --n1mm-test 192.168.1.50
```

This imitates three N1MM PCs (RUN, MULT, TENT) in CQ WW CW. It includes operator changes, now and then
a corrected or deleted contact, radio information, and contacts that a second PC sends once
more. On the same PC as Renfield-plus it is simply `renfield-plus.exe --n1mm-test`.
You stop it with Ctrl+C.

The test QSOs disappear automatically: as soon as the real N1MM sends something, or when you restart Renfield-plus.

## Nothing coming in?

1. Do you see *N1MM: luistert op UDP …* in the Renfield screen? If not, it says why. Often
   another program is already using the port; it then says which port you can take.
2. Run `renfield-plus.exe --n1mm-test <ip>` from an N1MM PC. If something does arrive then, look
   again at the setting in N1MM (step 2). If nothing arrives, check the firewall
   on the Renfield PC and the IP address.
3. Check that the address in N1MM has a **colon** before the port (`192.168.1.50:12060`)
   and no space.
