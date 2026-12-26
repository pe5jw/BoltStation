# Contestsimulator

**Nederlands** · [English](README.en.md) · [Deutsch](README.de.md)

Speelt een contest met meerdere werkplekken na en controleert of Not1MM-plus en Renfield-plus de
score uitrekenen die het contestreglement voorschrijft.

1. Een reglement staat in `rules/<contest>.toml`: bron, leesdatum, punten, multipliers, dupes en
   score, met waar mogelijk een letterlijk citaat.
2. De simulator verzint een log: stations uit de hele wereld, drie werkplekken, dubbele QSO's en
   multipliers die op meer werkplekken langskomen.
3. Het log gaat door de echte code van Not1MM (`MainWindow.save_contact`, één database per
   werkplek). In multi gaan de pakketten die Not1MM zelf maakt naar de pakketverwerking van
   Renfield-plus. Alleen de vensters en het netwerk zijn vervangen.
4. Een aparte berekening (`contestsim/rules.py`) kent alleen het reglement en een eigen
   stationstabel, en gebruikt niets van de apps. Punten, multipliers en score moeten gelijk zijn.

## Op GitHub

Actions, *contestsimulator*, *Run workflow*: kies een contest of `alles`. De uitkomst staat in de
samenvatting van de run; het volledige rapport (HTML) is een download.

## Op je eigen computer

Python 3.12 of nieuwer en Git Bash (Windows) of een gewone terminal, vanuit de map van de repo:

```
bash contest/fetch.sh not1mm sim/not1mm
bash contest/fetch.sh renfield sim/renfield
python -m venv sim/venv && . sim/venv/bin/activate     # Windows: . sim/venv/Scripts/activate
pip install ./sim/not1mm ./sim/renfield ./contest/renfield/plus pypdf
cd contest/simulator
python -m contestsim --lijst                 # welke contests
python -m contestsim pacc                    # één contest, met uitleg per afwijking
python -m contestsim pacc --regels           # welke regels gelden er
python -m contestsim alles --rapport uit     # alles, rapport in de map uit
python -m contestsim --controleer-regels     # staan de citaten nog op de regelpagina's
```

Meer opties: `--kant DL`, `--scenario gewoon|bijzonder|dubbel`, `--werkplekken 5`, `--qso 1000`,
`--zaad 7` (ander log), `--streng` (foutcode bij een afwijking).

## Een contest toevoegen

Maak `rules/<naam>.toml` naar voorbeeld van `rules/pacc.toml`. `contests.id` is de naam van de
plug-in in Not1MM. Lees het reglement zelf; neem niets over uit de plug-in, want dan controleert
de simulator de fout met de fout. Stationskenmerken (`he.prov`, `he.dok`, ...) staan in
`contestsim/world.py`.

De telling in multi staat in `contest/renfield/plus/src/renfield_plus/scoring.py`. Zonder regel daar
telt de plug-in van het originele Renfield, en die telt vaak per werkplek.

Voor bijzondere tellingen zijn er velden in `contestsim/rules.py`: `period` (tijdvakken), `interval`
(opnieuw werken na zoveel minuten), `mode_groups` (FM als SSB), `best` (alleen de beste mode telt),
`bonus` (extra punten voor de eerste QSO's) en `split` (delen van het log apart tellen).

## Grenzen

- Een afwijking is zo goed als het reglement in `rules/`. Onduidelijke punten staan onder `notes`
  en zitten niet in de test.
- Voor dxpedition en randomgram bestaat geen reglement met een score, en van vhf_tour is er geen
  gevonden. De regels van vhf_tour zijn afgeleid van FD-SRR; dat staat in het bestand.
- Contests zonder regelbestand worden alleen op de koppeling tussen de twee apps bekeken.
- De factor voor het vermogen van het tegenstation (Stew Perry) en controle van ontvangen
  gegevens doet de organisatie; dat rekent de simulator niet na.
