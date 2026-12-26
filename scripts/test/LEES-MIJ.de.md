# Testskripte für BoltStation

[Nederlands](LEES-MIJ.md) · [English](LEES-MIJ.en.md) · **Deutsch**

Alles spricht nur mit `127.0.0.1` (diesem PC); nichts geht ins Internet. Die Skripte geben ihre Meldungen auf Niederländisch aus.

| Skript | Was es testet | Sendet? |
|---|---|---|
| `boltstation-test.ps1` | Selbsttest von allem: Engine/API, Abstimmen, CAT (TS-2000) und die CAT-Makros, TCI, Winkeyer, Webzugang (Zertifikat, Zugangscode), Sprachspeicher. Ergebnis je Test OK / FOUT (Fehler) / übersprungen, plus eine Logdatei. | nur mit `-Zend` |
| `tci-cw-test.html` | CW über TCI Schritt für Schritt (letzter Buchstabe, zurück auf RX, Tempo). In Chrome oder Edge öffnen. | ja |
| `winkey-test.ps1` | Winkeyer-Nachbildung: Version, Geben, Tempo, Abbrechen. | ja |

## Starten

```
pwsh -ExecutionPolicy Bypass -File boltstation-test.ps1
pwsh -ExecutionPolicy Bypass -File boltstation-test.ps1 -Zend          # mit Sendetests, an einer Dummy-Load
pwsh -ExecutionPolicy Bypass -File boltstation-test.ps1 -WebCode geheim -CatPort 19090
```

Andere Ports: `-EnginePort 4040 -CatPort 19090 -TciPort 40001 -WinkeyPort 4545 -WebPort 5809`.
Teile, die aus sind (CAT, TCI, Winkeyer, Webzugang), werden übersprungen, nicht als Fehler gezählt.
Frequenz, Betriebsart und Filter werden nach dem Test zurückgesetzt.

Meldung „is not digitally signed“? Benutze `-ExecutionPolicy Bypass` wie oben, oder zuerst `Unblock-File .\boltstation-test.ps1`.
