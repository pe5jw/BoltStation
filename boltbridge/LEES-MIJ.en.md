# BoltBridge: other radios in BoltStation

[Nederlands](https://github.com/pe5jw/BoltStation/blob/main/boltbridge/LEES-MIJ.md) · **English** · [Deutsch](https://github.com/pe5jw/BoltStation/blob/main/boltbridge/LEES-MIJ.de.md)

BoltBridge is a separate program that presents itself as a Hermes-Lite 2 but controls an ordinary transceiver: CAT and PTT
go through [Hamlib](https://hamlib.github.io/) and audio through the sound card. BoltStation and other SDR programs for the
Hermes-Lite 2 (openHPSDR protocol 1) therefore see a radio they already know.

**First version.** Tested with BoltStation v0.4.4 and Quisk 4.2, using the Hamlib test radio and a virtual sound card. Not
yet tested with a real radio. Start transmitting into a dummy load at low power.

## What you need

- A radio known to Hamlib, with a CAT connection (USB, serial or network).
- Audio to and from the radio: its built-in USB sound card, or an interface such as a SignaLink.
- Linux: `sudo apt install libhamlib-utils`. The Windows package already contains Hamlib.

## Setup

The screen is in Dutch only; the Dutch button names are given below.

1. Start `BoltBridge`. The page http://127.0.0.1:4060 opens in the browser.
2. Under **Radio (Hamlib)** choose your model and port. Baud rate 0 is the Hamlib default; it must match the radio's menu.
   If the radio refuses PTT over CAT, choose RTS or DTR.
3. Under **Audio** choose the radio's input (**Ingang**) and output (**Uitgang**). Do not choose your normal speaker.
4. Click **Opslaan** (save), then **Start**.
5. BoltStation: enter `127.0.0.1` at **HL2 IP address** and connect. If you restart BoltBridge, connect again.
6. Set the level: **Ontvangst, piek** (receive peak) around -20 dB and never near 0 dB.

## Transmitting

Transmitting is off until you tick **Zenden toestaan** (allow transmit). Set the transmit level so that the radio's ALC barely
moves, and switch off the radio's compressor if you use the one in BoltStation. If no audio leaves the radio, use its data mode
(**Datamode gebruiken**) or select USB as modulation source in the radio's menu.

BoltBridge switches the transmitter off when the SDR program stops or disappears, and after the **Maximale zendtijd** (maximum
transmit time). Also set the radio's own time-out timer (TOT): if the PC itself hangs, BoltBridge cannot switch anything off.

## With BoltStation

Mode and frequency go to the radio, and turning the radio's knob moves the BoltStation VFO. Split and CTUN work too.

## With other SDR programs

Choose a Hermes-Lite 2 at address `127.0.0.1` in that program. The HPSDR link does not carry the mode: set USB or LSB on the
radio yourself, matching the program. The radio's knob is not reported back. The radio follows the VFO, even when that is not
in the centre of the spectrum. If you work split within the visible spectrum, untick **Ander SDR-programma: radio volgt de VFO**
and let the program tune in the centre.

One program can be connected at a time. Only Quisk has been tested; in Quisk, **IP change** (`rx_udp_ip`) must be empty.

## Limits

- You only see what the radio delivers as audio, about 3 kHz wide. A wide spectrum needs reception at the intermediate
  frequency, for example with an RTL-SDR; that is not included yet.
- The radio's filter and AGC come before BoltStation. Set a wide filter and switch off the radio's NR for the best NR in BoltStation.
- Transmitting works in SSB and in digital modes over SSB. Not in CW, AM or FM.
- Receiving only works with the radio in USB, LSB, CW or a data mode of those; AM and FM stay silent.
- PureSignal and power and SWR readings through the HL2 do not work.
- What CAT can do differs per radio.
- **Ook programma's op andere computers toelaten** (allow other computers) gives everyone on your network access to your
  transmitter, because HPSDR has no password.

## Technical

.NET 10. Settings: `data/config.json` next to the program, or in the folder from `BOLTBRIDGE_DATA`.
Options: `--port 4060`, `--no-browser`, `--start`. BoltBridge uses UDP port 1024 and starts its own `rigctld` on port 4632.

    cd boltbridge
    dotnet test tests/BoltBridge.Tests
    dotnet publish src/BoltBridge -c Release -r win-x64 --self-contained -o uit

`src/BoltCat.Core` comes from [BoltCatControl](https://github.com/pe5jw/BoltCatControl). Licence: MIT; third-party components are listed in
[NOTICE.md](https://github.com/pe5jw/BoltStation/blob/main/NOTICE.md).
