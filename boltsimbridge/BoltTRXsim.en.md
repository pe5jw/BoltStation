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
3. To test the intermediate frequency (IF):
   - FT-897 and FT-950: set **Ontvangst van** to **IF via RTL-SDR** and pick the same radio under **Voorinstelling**.
     Set **Waar zit de RTL-SDR?** (where is the RTL-SDR?) to **BoltTRXsim, of rtl_tcp in het netwerk**.
   - IC-7300: switch on **USB geeft IF in plaats van audio** (USB delivers IF instead of audio) in BoltTRXsim, and set **Ontvangst van** to **IF via USB-geluidskaart (IC-7300)**.
4. Click **Opslaan** (save) and **Start**, and connect BoltStation to `127.0.0.1`.

## What you hear and see

The signals repeat every 100 kHz on every band, also outside the amateur bands:

| Last digits | Signal |
|---|---|
| x00 kHz | carrier |
| x25 kHz | CW, 20 words per minute |
| x50 kHz | speech-like SSB (LSB below 10 MHz, USB above) |
| x75 kHz | RTTY, 170 Hz |

The signals have five strengths, from S5 to S9+10, with band noise at S5. Under **Niveaus** (levels) you see the S-meter and set:

- **Uitgangsniveau** (output level): how strong audio and IF go to BoltSimBridge. The S-meter does not change, so this tests the calibration.
- **Sterkte van de signalen uit de ether** (strength of the signals on the air): all stations stronger or weaker. The S-meter follows.

**Zender** (transmitter) shows the level and the strongest tone of what you transmit, and lets you play back the last transmission.
**Storingen** (faults) makes CAT go silent, refuses PTT or shifts the IF.

## The intermediate frequency (IF)

- **FT-897 (68.33 MHz) and FT-950 (69.45 MHz):** through a simulated RTL-SDR that works as `rtl_tcp` on port 1234. It passes 15 kHz around the
  VFO, as after a roofing filter, with a mirrored spectrum.
- **IC-7300:** a 12 kHz IF through the USB audio, 10 kHz wide. An RTL-SDR has no IF to connect to here; it
  receives the antenna instead.

Width and mirroring are assumptions. Under **Middenfrequentie (IF)** you set the frequency, width (**Breedte**) and mirroring (**Spectrum gespiegeld**)
per radio; width 0 is unlimited, as when tapping before the roofing filter. The settings are kept in `data/if.json`. Enter the same frequency and
mirroring in BoltSimBridge.

## Limits

- Only the CAT commands Hamlib uses for frequency, mode, VFO, split, PTT and S-meter.
- FM gives noise only. Filter width and transmit power are not simulated.
- A test with BoltTRXsim does not replace a test with the real radio: cables, RF pickup and timing are not covered.

## Options

`--radio ft897|ft950|ic7300`, `--port 4061`, `--cat 4711`, `--audio 4710`, `--rtl 1234`, `--no-browser`, `--lan` (reachable from
other computers) and `--serial COM5` (CAT on a COM port as well, for example from com0com, for programs that cannot use a network
address; not tested). Use `--radio` to pick the right radio at once, because the baud rate follows the radio at start.
