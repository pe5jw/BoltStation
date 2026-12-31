# BoltTRXsim: simulating radios for testing

[Nederlands](https://github.com/pe5jw/BoltStation/blob/main/boltsimbridge/BoltTRXsim.md) · **English** · [Deutsch](https://github.com/pe5jw/BoltStation/blob/main/boltsimbridge/BoltTRXsim.de.md)

BoltTRXsim pretends to be a Yaesu FT-897, a Yaesu FT-950 or an Icom IC-7300. This lets you test
[BoltSimBridge](https://github.com/pe5jw/BoltStation/blob/main/boltsimbridge/LEES-MIJ.en.md) and BoltStation without a real radio or audio cables.
It does not transmit anything. The screens are in Dutch only.

## Getting started

1. Start `BoltTRXsim`. The page http://127.0.0.1:4061 opens in the browser. Pick the radio.
2. Start BoltSimBridge and fill in:
   - **Model:** the same radio (FT-897 is 1023, FT-950 is 1028, IC-7300 is 3073).
   - **Poort** (port): `127.0.0.1:4711`.
   - **Ingang** and **Uitgang** (input and output): **BoltTRXsim (netwerk)**.
   - **Zenden toestaan** (allow transmitting): on.
3. To test the RTL-SDR, set **Ontvangst van** to **RTL-SDR op de middenfrequentie** and pick the same radio under **Voorinstelling**.
4. Click **Opslaan** (save) and **Start**, and connect BoltStation to `127.0.0.1`.

## What you hear and see

The signals repeat every 100 kHz on every band, also outside the amateur bands:

| Last digits | Signal |
|---|---|
| x00 kHz | carrier |
| x25 kHz | CW, 20 words per minute |
| x50 kHz | speech-like SSB (LSB below 10 MHz, USB above) |
| x75 kHz | RTTY, 170 Hz |

**Zender** (transmitter) shows the level and the strongest tone of what you transmit, and lets you play back the last transmission.
**Storingen** (faults) makes CAT go silent, refuses PTT or shifts the IF.

## The RTL-SDR

The simulated RTL-SDR works as `rtl_tcp` on port 1234, so other programs that support `rtl_tcp` can connect too. It sits on the first
IF: 68.33 MHz for the FT-897 and 69.45 MHz for the FT-950, with a mirrored spectrum. The mirroring is an assumption.
The IC-7300 has no analogue IF; there the RTL-SDR is connected to the antenna.

## Limits

- Only the CAT commands Hamlib uses for frequency, mode, VFO, split and PTT. The S-meter is fixed.
- FM gives noise only. Filter width, AGC and power are not simulated.
- A test with BoltTRXsim does not replace a test with the real radio: cables, RF pickup and timing are not covered.

## Options

`--radio ft897|ft950|ic7300`, `--port 4061`, `--cat 4711`, `--audio 4710`, `--rtl 1234`, `--no-browser`, `--lan` (reachable from
other computers) and `--serial COM5` (CAT on a COM port as well, for example from com0com, for programs that cannot use a network
address; not tested). Use `--radio` to pick the right radio at once, because the baud rate follows the radio at start.
