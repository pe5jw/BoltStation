# Testscripts voor BoltStation

**Nederlands** · [English](LEES-MIJ.en.md) · [Deutsch](LEES-MIJ.de.md)

Alles praat alleen met `127.0.0.1` (deze pc); er gaat niets naar internet.

| Script | Wat het test | Zendt? |
|---|---|---|
| `boltstation-test.ps1` | Zelftest van alles: engine/API, afstemmen, CAT (TS-2000) en de CAT-macro's, TCI, Winkeyer, webtoegang (certificaat, toegangscode), spraakgeheugens. Uitslag per test OK / FOUT / overgeslagen, plus een logbestand. | alleen met `-Zend` |
| `tci-cw-test.html` | CW via TCI stap voor stap (laatste letter, terug naar RX, snelheid). Openen in Chrome of Edge. | ja |
| `winkey-test.ps1` | Winkeyer-emulatie: versie, seinen, snelheid, afbreken. | ja |

## Starten

```
pwsh -ExecutionPolicy Bypass -File boltstation-test.ps1
pwsh -ExecutionPolicy Bypass -File boltstation-test.ps1 -Zend          # met zendtests, op een dummyload
pwsh -ExecutionPolicy Bypass -File boltstation-test.ps1 -WebCode geheim -CatPort 19090
```

Andere poorten: `-EnginePort 4040 -CatPort 19090 -TciPort 40001 -WinkeyPort 4545 -WebPort 5809`.
Onderdelen die uit staan (CAT, TCI, Winkeyer, webtoegang) worden overgeslagen, niet als fout geteld.
De frequentie, mode en het filter worden na de test teruggezet.

Melding "is not digitally signed"? Gebruik `-ExecutionPolicy Bypass` zoals hierboven, of eerst `Unblock-File .\boltstation-test.ps1`.
