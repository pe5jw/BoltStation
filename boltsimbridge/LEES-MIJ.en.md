# BoltSimBridge: other radios in BoltStation

[Nederlands](https://github.com/pe5jw/BoltStation/blob/main/boltsimbridge/LEES-MIJ.md) · **English** · [Deutsch](https://github.com/pe5jw/BoltStation/blob/main/boltsimbridge/LEES-MIJ.de.md)

BoltSimBridge is a separate program that presents itself as a Hermes-Lite 2 but controls an ordinary transceiver: CAT and PTT
go through [Hamlib](https://hamlib.github.io/) and audio through the sound card. BoltStation and other SDR programs for the
Hermes-Lite 2 (openHPSDR protocol 1) therefore see a radio they already know.

**First version.** Tested with BoltStation v0.4.4 and Quisk 4.2, using the Hamlib test radio and a virtual sound card, also
with BoltStation and the radio on two (simulated) computers. Not yet tested with a real radio. Start transmitting into a dummy load at low power.

## What you need

- A radio known to Hamlib, with a CAT connection (USB, serial or network).
- Audio to and from the radio: its built-in USB sound card, or an interface such as a SignaLink.
- Linux: `sudo apt install libhamlib-utils`. The Windows package already contains Hamlib.

## Setup

The screen is in Dutch only; the Dutch button names are given below.

1. Start `BoltSimBridge`. The page http://127.0.0.1:4060 opens in the browser.
2. Under **Radio (Hamlib)** choose your model and port. Baud rate 0 is the Hamlib default; it must match the radio's menu.
   If the radio refuses PTT over CAT, choose RTS or DTR.
3. Under **Audio** choose the radio's input (**Ingang**) and output (**Uitgang**). Do not choose your normal speaker.
4. Click **Opslaan** (save), then **Start**.
5. BoltStation: enter `127.0.0.1` at **HL2 IP address** and connect. If you restart BoltSimBridge, connect again.
6. Set the level: **Ontvangst, piek** (receive peak) around -20 dB and never near 0 dB.

## Transmitting

Transmitting is off until you tick **Zenden toestaan** (allow transmit). Set the transmit level so that the radio's ALC barely
moves, and switch off the radio's compressor if you use the one in BoltStation. If no audio leaves the radio, use its data mode
(**Datamode gebruiken**) or select USB as modulation source in the radio's menu.

BoltSimBridge switches the transmitter off when the SDR program stops or disappears, and after the **Maximale zendtijd** (maximum
transmit time). Also set the radio's own time-out timer (TOT): if the PC itself hangs, BoltSimBridge cannot switch anything off.

## Mode and VFO

BoltSimBridge exchanges mode and VFO in both directions, so you can tune or change sideband in the program and on the radio
itself. Split and CTUN work too. **Mode en VFO** on the page shows whether the link is up.

- **BoltStation on the same PC:** works by itself.
- **BoltStation on another PC, or another program:** through TCI, see below.
- **SparkSDR, or another program with a CAT port (rigctl):** switch on CAT in the receiver settings of SparkSDR. SparkSDR then shows the port
  number; enter it at **CAT-poort van het SDR-programma** (CAT port of the SDR program). Not yet tested with SparkSDR itself.
- **Program without TCI or a CAT port:** the frequency goes from the program to the radio, but you set USB or LSB on the radio yourself and
  the radio's knob is not reported back. The radio follows the VFO, even when that is not in the centre of the spectrum. If you
  work split within the visible spectrum, untick **Zonder koppeling: radio volgt de VFO** (without link: radio follows the VFO).

## On the network, like an HL2

The PC with the radio and BoltSimBridge can be a different one from the PC with BoltStation:

1. In BoltSimBridge, tick **Ook programma's op andere computers toelaten** (allow other computers) and press **Start**. The
   address is shown under Meldingen (messages).
2. Allow BoltSimBridge in that PC's firewall (UDP port 1024), for your private network only.
3. In BoltStation, under **Settings → Links**, switch on TCI with **also reachable from the LAN** and click **restart engine**. The firewall there must
   also let the port (TCP 40001) through. Enter a different port at **TCI-poort van het SDR-programma**.
4. Search for the radio in BoltStation, or enter the address at **HL2 IP address**. It appears as a Hermes-Lite 2.

Receive audio, transmit audio and PTT use the HL2 connection. If the network fails while transmitting, the transmitter switches
off after about one second. Preferably use a network cable; Wi-Fi can stutter. HPSDR and TCI have no password: everyone on your
network has access. Never open these ports to the internet.

## Other SDR programs

Choose a Hermes-Lite 2 at address `127.0.0.1`, or at the address of the PC with the radio. One program can be connected at a
time. Only Quisk has been tested, without TCI; in Quisk, **IP change** (`rx_udp_ip`) must be empty.

## S-meter and signal strength

The S-meter and the spectrum in BoltStation show the strength the radio itself reports. Choose how under **Signaalsterkte** (signal strength):

- **S-meter van de radio volgen** (follow the radio's S-meter, default): BoltSimBridge reads the S-meter through CAT and adjusts the level by itself.
  This is the best choice when receiving through audio, because the radio's AGC makes everything equally loud.
- **Vaste ijking** (fixed calibration): tune to a steady signal and click **Gelijkzetten met de radio** (match the radio). This is steadier when
  receiving on the IF, and needed if the radio has no S-meter through CAT (then enter the calibration yourself). Do not leave the RTL-SDR gain on automatic in that case.

The slider **Inkomende signalen versterken of verzwakken** (amplify or attenuate incoming signals) changes the level while listening, from -40 to +40 dB.
The S-meter and spectrum in BoltStation move along. The attenuator in BoltStation itself leaves the S-meter unchanged, as with a real HL2. The accuracy depends
on the radio's S-meter, which is often a few dB off.

## Receiving on the intermediate frequency (IF)

If you receive the intermediate frequency instead of audio, filter, AGC and NR come from BoltStation. Transmitting still uses
audio. Tested only with BoltTRXsim. You only see the part the radio lets through, so around the VFO, even in a wider spectrum.

**IC-7300, through the USB cable**

1. Set **ACC/USB Output Select** in the radio menu to **IF**. The USB sound card then delivers a 12 kHz IF.
2. In BoltSimBridge set **Ontvangst van** (receive from) to **IF via USB-geluidskaart (IC-7300)**, and **Ingang** (input) to the sound card of the radio.

The Icom manual does not say how wide this IF is or whether the radio filter applies; it has not been measured yet.
Adjust **Breedte van de IF** (width of the IF) yourself if needed.

**FT-897, FT-950 and other radios, with an RTL-SDR**

1. Connect the RTL-SDR to the first IF of the radio (through a buffer or a small capacitor).
2. Set **Ontvangst van** to **IF via RTL-SDR** and pick your radio under **Voorinstelling** (preset): 68.33 MHz for the FT-897,
   69.45 MHz for the FT-950. For another radio enter the first IF yourself.

The width depends on the tap point: before the roofing filter you see a wide range, after it about as much as the filter passes.

**Driver for the RTL-SDR.** The program `rtl_tcp` is in the package and BoltSimBridge starts it by itself. Needed once:

- **Windows:** get [Zadig](https://zadig.akeo.ie/), plug in the stick and turn on **Options > List All Devices** in Zadig. Choose
  **Bulk-In, Interface (Interface 0)** (sometimes **RTL2838UHIDIR**), choose **WinUSB** on the right and click **Replace Driver**. Take care not to pick another device.
- **Linux:** in the BoltSimBridge folder, copy the permissions and plug the stick in again:
  `sudo cp rtl-sdr/rtl-sdr.rules /etc/udev/rules.d/ && sudo udevadm control --reload`. The Linux TV driver moves aside by itself.
  If you get a message about libusb: `sudo apt install libusb-1.0-0`.

Then click **Sticks zoeken** (find sticks). With more than one stick, pick one. **Afwijking van de stick (ppm)** (stick deviation) removes the crystal error: at
69 MHz, 1 ppm is 69 Hz. Close other SDR programs that use the stick. If the stick is in another PC, start `rtl_tcp -a 0.0.0.0` there and
choose **BoltTRXsim, of rtl_tcp in het netwerk** (BoltTRXsim, or rtl_tcp on the network).

**Is the noise high on the screen in BoltStation?** The IF is narrow and the spectrum outside it is empty. **Auto** and **follow** in BoltStation's
spectrum menu then put the floor at that empty part, and the IF rises as a high block. Switch **follow** off and set **floor** yourself, to about -120 dB.
The S-meter is right without this change too.

**Do you see a cut-off or strange spectrum?** Then the radio probably delivers audio while BoltSimBridge expects IF, or the other way round. These belong together:

| Radio (USB output) | BoltSimBridge, Ontvangst van (receive from) |
|---|---|
| audio (**AF**) | **Geluidskaart** (sound card) |
| IF (in BoltTRXsim: **USB geeft IF in plaats van audio** on) | **IF via USB-geluidskaart (IC-7300)** |

**Spectrum not right?** If USB appears where LSB should be, toggle **Spectrum staat gespiegeld** (spectrum is mirrored); this has not been
measured on a real radio yet. If signals are off frequency, fill in the **Correctie** (correction). It can differ per sideband.

An RTL-SDR directly on an antenna is possible too (**Geen IF: RTL-SDR aan een antenne**), but that is not what this is meant for. Never put it
in the transmitter's antenna line without protection: it will be destroyed.

## Testing without a radio: BoltTRXsim

BoltTRXsim simulates an FT-897, FT-950 and IC-7300, with CAT, audio and IF. See
[BoltTRXsim](https://github.com/pe5jw/BoltStation/blob/main/boltsimbridge/BoltTRXsim.en.md).

## Limits

- You only see what the radio delivers as audio, about 3 kHz wide, unless you receive
  on the intermediate frequency.
- The radio's filter and AGC come before BoltStation. Set a wide filter and switch off the radio's NR for the best NR in BoltStation.
- Transmitting works in SSB and in digital modes over SSB. Not in CW, AM or FM.
- Receiving only works with the radio in USB, LSB, CW or a data mode of those; AM and FM stay silent.
- PureSignal and power and SWR readings through the HL2 do not work.
- What CAT can do differs per radio.

## Technical

.NET 10. Settings: `data/config.json` next to the program, or in the folder from `BOLTSIMBRIDGE_DATA`.
Options: `--port 4060`, `--no-browser`, `--start`. BoltSimBridge uses UDP port 1024 and starts its own `rigctld` on port 4632.

    cd boltsimbridge
    dotnet test tests/BoltSimBridge.Tests
    dotnet publish src/BoltSimBridge -c Release -r win-x64 --self-contained -o uit

`src/BoltCat.Core` comes from [BoltCatControl](https://github.com/pe5jw/BoltCatControl). Licence: MIT; third-party components are listed in
[NOTICE.md](https://github.com/pe5jw/BoltStation/blob/main/NOTICE.md).
