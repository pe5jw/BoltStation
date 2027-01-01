# BoltStation manual

[Nederlands](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/boltstation.md) · **English** · [Deutsch](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/boltstation.de.md)

BoltStation controls a Hermes-Lite 2 (HL2). This manual follows the order in which you get to know the
program. Everything runs on your own PC; whatever uses the internet is off until you switch it on yourself.
The latest version is on [GitHub](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/boltstation.en.md).

## 1. First start

1. Unpack the download, for example in `C:\BoltStation` or `/opt/boltstation`, and start `start.cmd`
   (Windows) or `./start.sh` (Linux). If Windows warns about an unknown publisher, choose
   *More info → Run anyway*.
2. The program starts in Dutch. For English, open **Instellingen → Weergave** and choose *English* as the
   language (*taal*). This manual uses the English names. You choose the colour theme on the same page.
3. The first time, the engine prepares the DSP (FFTW). That happens once after a new installation or
   update; you see the progress on the screen.
4. Click **Find HL2** and then **Connect**. If the radio is in another subnet, for example behind a
   VPN, enter the IP address and click **Probe**.
5. Enter your callsign, locator, name and town at **Settings → Station**. Macros, the log and
   WSPR use them.
6. Choose your loudspeaker and microphone at **Settings → Audio**.

**Updating:** unpack the new version over the old one. The `data` folder stays. A copy of `data` is
a full backup.

## 2. The TRX screen

| What | How |
|---|---|
| Tune | Mouse wheel on a digit of the VFO, or click and use the wheel in the spectrum |
| Larger step | Shift + mouse wheel in the spectrum |
| Type a frequency | Double-click the VFO: `7.074` is MHz, `7074` is kHz |
| Wider or narrower filter | Drag the filter edge in the spectrum |
| Set or remove a notch | Right-click in the spectrum; Alt + mouse wheel on it changes the width |
| Split | **SPLIT** button, or Shift + click your transmit frequency in the spectrum. You can drag the red line |
| Reset a slider | Double-click the slider |
| Resize a window | Drag; the contents scale along. Ctrl + mouse wheel zooms, Ctrl 0 resets |

**Compact or full.** At *Appearance → Main screen* you choose whether band, mode, filter, AGC and step are one
line that you fold open, or are always visible. After *step* you find **NR** (with ANF) and **NB** (with SNB):
click them for the same options as at *Settings → DSP*. The button is yellow when something is on.

**Spectrum menu.** Under the gear icon (compact) or next to the spectrum (full) you find zoom, notch, spots and:

- **floor** and **top**: bottom and top of the spectrum and waterfall in dB. **Auto** puts the floor just below
  the noise, **follow** keeps it there.
- **waterfall**: speed, from 10 to 300%.

The colours of the waterfall and spectrum line are at *Appearance*. On a slow computer the **Saving** setting
there helps: fewer frames per second and less computing.

**Transmitting.** MOX and TUNE are on the TRX screen. The upper limit of the drive and the tune power are at
*Settings → Hardware*. At *Band plan (transmit check)* on the same page you choose how strictly the engine
checks where you may transmit.

**MON** lets you hear your own transmit audio while transmitting, as it goes on the air. Next to it you see how many
milliseconds of delay there are between your voice and the transmitter.

**PureSignal** makes your transmit signal cleaner: BoltStation measures it and pre-distorts it, so there is less
splatter beside your signal. Switch it on with **PS** next to MON (only while not transmitting). The button turns green
once there is a correction. The first time:

1. Connect a dummy load or choose a clear frequency, and set the drive as you normally transmit.
2. Open *Settings → PureSignal*, switch PureSignal on and start the **two-tone test**. It transmits for at most 20 seconds.
3. Wait until it says *correcting* and the *feedback* bar is inside the outlined box. Then transmit as usual.

An external amplifier is not part of the measurement, unless you feed a strongly attenuated sample of it back to the receiver.

## 3. Audio and noise

- **Settings → Audio:** devices, equaliser for receive and transmit, CFC (compressor) and Leveler.
- **Delay** (on the same page) shows per step where the time goes. The button **transmit: low
  delay** sets the transmit filter and the CFC to fast values. Explanation (in Dutch):
  [vertraging.md](https://github.com/pe5jw/BoltStation/blob/main/docs/vertraging.md).
- **Settings → DSP:** noise reduction. NR1 is light, NR2 is the usual choice for SSB, NR3 and NR4
  work differently on the same noise, and **NNR** uses a neural network for speech or CW. *Premium* sounds
  a little cleaner than *Standard* and takes about twice the computing power. Also NB and SNB against
  impulse noise and ANF against whistles.
- **Extra audio in/out** (Audio) sends sound to another program through a virtual cable.

## 4. Decoders

The **Decoder** window has a tab per mode:

| Tab | Good to know |
|---|---|
| CW | *Classic* is immediate; *DeepCW* is better with weak signals and runs about 2 seconds behind |
| RTTY | *Classic*, *smart* or *deep* (DeepRTTY, only 45.45 Bd with 170 Hz shift). When transmitting, the engine generates the RTTY itself |
| PSK | PSK31, 63, 125 and QPSK31. Click a signal to select it |
| Hell | Feld Hell, Slow Hell, x5, x9, FSK Hell and Hell 80 |
| SSTV | Starts automatically on the VIS header. Images are saved in `data/sstv`; drag a picture into it to transmit |
| WSPR | Receive and transmit, fully local. The PC clock must be right to within a second |
| FT8/FT4 | Starts a WSJT-X that you installed yourself and configures it. QSOs go into the log automatically |
| Analysis | Record, play back and **Identify signal** for unknown signals |

Double-click a call in the received text to put it in the log. Esc stops transmitting.

**Checking the clock:** *Settings → Links → Time (NTP)*. This is off, because it connects to
a time server. The address of your own router works too, if it provides the time.

## 5. Macros and voice memories

- **Settings → Macros:** texts for CW, RTTY, PSK, Hell and the log. `{MYCALL}`, `{CALL}`, `{RST}` and
  the like are filled in. You can export and import them per mode.
- **Settings → DVK:** voice memories F1 to F8. Click **● record**, load a WAV or MP3, or
  have the text spoken with **text…** (Piper; download once, offline after that).
- **Operator** (on the DVK page): with several operators everyone has their own recordings. What someone does not
  have comes from the shared recordings. Not1MM-plus changes along on Ctrl+O or `OPON`.
- **Make letters and digits** gives Not1MM-plus the separate letters to speak callsigns and numbers.

With Piper, note the licence shown with every voice: voices with *CC BY-NC* are for
non-commercial use only.

## 6. Memories

*Settings → Memory* stores frequency, mode and filter. Filter the list by group, band and mode and
click a column header to sort. With the checkboxes you move, export or delete several at once. When loading you can
**add** or **replace per band and mode**, also from a Zeus or CHIRP CSV.

## 7. Log

The **Log** window keeps a normal logbook, or a contest for one operator. Make one with
**new log / contest**. In a contest **Enter** does the next step (in Run: CQ, exchange, log and
TU). **Ctrl+Enter** logs without sending, **space** goes to the next field, **Alt+W** clears and **Esc**
stops. **ADIF** and **Cabrillo** files are saved in `data\log\export`.

For a larger contest or a team there is [Not1MM-plus with Renfield-plus](https://github.com/pe5jw/BoltStation/blob/main/docs/handleiding/contest.en.md).

## 8. DX spots

Spots come from BoltCluster or a logger, via TCI. The **spots** button switches them on or off in the spectrum;
a click tunes and chooses the mode. If you want to keep the spectrum quiet, open the
**Band map** at *Appearance*: it shows the spots of one band as a list.
[BoltCluster](https://github.com/pe5jw/BoltStation/blob/main/contest/boltcluster/LEES-MIJ.en.md) is a separate program.

## 9. Connecting other programs

Everything is at **Settings → Links** and is off by default.

| Link | For |
|---|---|
| CAT (Kenwood TS-2000 over TCP) | N1MM+, Log4OM, WSJT-X and most loggers |
| TCI | Not1MM-plus, BoltCluster, WSJT-X: control, CW, RTTY, audio and spots over one connection |
| Winkeyer (TCP) | Loggers that send CW through a K1EL Winkeyer |
| N1MM messages (UDP) | Scoreboards and switches that read N1MM packets |
| WSJT-X | QSOs from WSJT-X in the log |

After a change BoltStation sometimes asks you to restart the engine. At the bottom of the same page are the
CAT commands with which other software starts macros, such as `PB1;` for voice memory 1.

**CW key:** a straight key, bug or external keyer goes into the KEY connector of the HL2. A paddle
directly on the HL2 does not work, because the standard firmware has no keyer. It does work via MIDI
(*Settings → CW*).

**MIDI:** *Settings → MIDI*. Click **Learn** at an action and turn or press the control.

## 10. Operating in the browser

Switch on web access at **Settings → Web** and choose an access code. Without a code everyone on your
network can operate the radio and transmit. The same page shows the address, a QR code and the steps to
trust the certificate on Windows, Android, iPhone and Linux.

**Windows Firewall.** On the same page **open all ports** sets up the firewall for all programs of the suite on this PC:
BoltStation, Not1MM-plus, Renfield-plus, BoltCluster and BoltVoice. Windows asks for permission once. If you install
another program later, click it again. Your router does not change.

Listening, transmitting, MIDI and voice memories also work in the browser. Only in the program itself: the
logbook, WSJT-X, MIDI on the PC and the CW key.

When you close the TRX window, BoltStation can keep running in the system tray, so web access stays available.

## 11. Problems

| What you see | Try |
|---|---|
| Web access or another station cannot get in (Windows) | *Settings → Web → open all ports* |
| PureSignal stays at *measuring…* | More drive, or *Advanced → HW peak* slightly above the measured peak |
| No radio found | Enter the IP address and **Probe**. If it says *IN USE*, another program is using the radio; **Take over** stops that |
| ADC overload | Lower *Hardware → LNA*, or switch *auto* on |
| Sound distorts at high volume | Volume below +30 dB and the **Leveler** on |
| CW decoder or RTTY shows nothing | Is the radio in the right mode? The decoder offers a button to set it correctly |
| A link says *port in use* | Another program uses that port: choose a different one |
| Slow computer, stuttering display | *Appearance → Saving*, NNR on *Standard* |
| The engine suddenly stops | BoltStation restarts it by itself and reconnects the radio (at most three times in ten minutes). Nothing is ever transmitted again. The log from before the failure is in `data/logs/engine-gestopt-….log` |

The engine's log file is `data/logs/engine-console.log`. Report a problem with that file on
[GitHub](https://github.com/pe5jw/BoltStation/issues); check first that it contains nothing you do not want to share.
