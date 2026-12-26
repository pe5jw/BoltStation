# Suitetest

**Nederlands** · [English](README.en.md) · [Deutsch](README.de.md)

Start alle apps van de BoltContestSuite echt, stelt ze in en speelt een PACC na als multi-multi:
zes werkplekken, één per band (160 t/m 10 m), met twaalf operators die elkaar aflossen en in CW en
SSB werken. De test drukt op dezelfde toetsen als een operator en vergelijkt daarna alles met wat
het had moeten zijn. Duurt een à twee minuten.

De [contestsimulator](../simulator/README.md) controleert de telling van alle contests zonder de
vensters. Deze test controleert of de apps samen werken.

## Wat er draait

| App | Hoe |
| --- | --- |
| Not1MM-plus, zes keer | het echte programma met een eigen datamap; vensters onzichtbaar, of zichtbaar met `--vensters` |
| Renfield-plus | het echte programma met de contest-monitor, zonder terminal |
| BoltCluster | het echte programma, met een nagebootst DX-cluster als bron |
| BoltStation-engine | met `--engine`: de echte engine, op de spraakmap van werkplek 1 |
| Radio | nagebootst per werkplek: zonder radio weigert de engine te zenden. `--engine` controleert dat de modes net zo gaan als bij de echte |

De test gebruikt eigen poorten, tijdelijke mappen en een andere multicastgroep (239.1.1.77) dan de
echte apps. Je echte log blijft dus onaangeroerd, ook als Not1MM of Renfield op je netwerk draait.

## Wat er gecontroleerd wordt

- **Starten:** stationsgegevens en PACC via de vensters van de eerste start, *Setup BoltStation
  (local)*, de koppeling met Renfield en BoltCluster, en een spot die overal aankomt.
- **Operatorwissel** (Ctrl+O en `OPON`): operator in Not1MM en in `data/dvk/operator.txt`, de juiste
  spraakmap, de melding bij een operator zonder opnames, en de engine die meewisselt.
- **Macro's:** elke toets in Run en S&P. In CW moet de tekst kloppen. In SSB is elk spraakbestand
  herkenbaar, dus de test hoort van wie de opname is. Een operator zonder (alle) eigen opnames moet
  de gezamenlijke krijgen.
- **VPN-stations:** de laatste twee werkplekken bellen met TCP in bij Renfield-plus, de andere gebruiken
  multicast. Alle controles gelden voor allebei.
- **QSO's:** wat er in Not1MM en in Renfield staat, met operator, band, mode en werkplek, en de
  Dupe-melding, ook als een andere werkplek het station al had. In de laatste dienst ruilen de
  werkplekken van 160 en 10 m daarvoor van band.
- **Volgnummers** (`--land DL` of een ander land): Renfield deelt ze uit over alle werkplekken. Wat er
  geseind of gesproken is moet in het log staan, en geen nummer mag twee keer voorkomen. Bij een
  deel van de QSO's drukt de operator F2 al in voor het nummer er is, of gaat de eerste aanvraag
  verloren. Het rapport noemt hoe lang het wachten op het nummer duurde.
- **Wat er mis kan gaan:** na de contest verandert een roepnaam in het log in die van een ander land. Daarna
  stopt Renfield, wordt er doorgelogd (met een zelf ingevuld volgnummer), en gaan twee van de drie Not1MM's dicht
  en weer open. Alles moet vanzelf en precies één keer in Renfield komen.
- **Score:** na elk QSO in Not1MM en na elke dienst in Renfield, tegen het reglement in
  `../simulator/rules/pacc.toml`. Ook de Cabrillo en de ADIF van
  Renfield, en de operator in de ADIF van Not1MM.

## Op GitHub

Actions, *suitetest*, *Run workflow*. Hij draait ook bij een pull request die de contest-apps
verandert. Het rapport staat in de samenvatting; logs en schermafdrukken zijn een download.

## Op je eigen computer

Python 3.12 of nieuwer en Git Bash (Windows) of een gewone terminal, vanuit de map van de repo:

```
bash contest/fetch.sh not1mm sim/not1mm
bash contest/fetch.sh renfield sim/renfield
python -m venv sim/venv && . sim/venv/bin/activate     # Windows: . sim/venv/Scripts/activate
pip install ./sim/not1mm ./sim/renfield ./contest/renfield/plus websockets
cd contest/suitetest
python -m suitetest                          # zes werkplekken, 288 QSO's
python -m suitetest --land DL                # een Duits station: geeft volgnummers, werkt PA
python -m suitetest --vensters               # meekijken
python -m suitetest --rapport uit            # bewaar rapport, logs en schermafdrukken
```

Meer opties: `--stations 2`, `--diensten 6`, `--qso 1000`, `--zaad 7` (ander log), `--engine <pad naar
StationEngine>`. De foutcode is 1 als er iets niet klopt.

## Grenzen

- Het zijn de programma's vanuit de broncode, niet de gebouwde `.exe`-bestanden.
- Er wordt niets echt uitgezonden en het geluid gaat niet door een geluidskaart.
- CW-macro's horen in Not1MM bij de contest, niet bij de operator. Na een wissel blijven ze gelijk.
