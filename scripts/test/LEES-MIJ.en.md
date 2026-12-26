# Test scripts for BoltStation

[Nederlands](LEES-MIJ.md) · **English** · [Deutsch](LEES-MIJ.de.md)

Everything only talks to `127.0.0.1` (this PC); nothing goes to the internet. The scripts print their messages in Dutch.

| Script | What it tests | Transmits? |
|---|---|---|
| `boltstation-test.ps1` | Self-test of everything: engine/API, tuning, CAT (TS-2000) and the CAT macros, TCI, Winkeyer, web access (certificate, access code), voice memories. Result per test OK / FOUT (error) / skipped, plus a log file. | only with `-Zend` |
| `tci-cw-test.html` | CW via TCI step by step (last letter, back to RX, speed). Open in Chrome or Edge. | yes |
| `winkey-test.ps1` | Winkeyer emulation: version, sending, speed, aborting. | yes |

## Starting

```
pwsh -ExecutionPolicy Bypass -File boltstation-test.ps1
pwsh -ExecutionPolicy Bypass -File boltstation-test.ps1 -Zend          # with transmit tests, on a dummy load
pwsh -ExecutionPolicy Bypass -File boltstation-test.ps1 -WebCode secret -CatPort 19090
```

Other ports: `-EnginePort 4040 -CatPort 19090 -TciPort 40001 -WinkeyPort 4545 -WebPort 5809`.
Parts that are off (CAT, TCI, Winkeyer, web access) are skipped, not counted as an error.
Frequency, mode and filter are restored after the test.

Message "is not digitally signed"? Use `-ExecutionPolicy Bypass` as above, or first `Unblock-File .\boltstation-test.ps1`.
