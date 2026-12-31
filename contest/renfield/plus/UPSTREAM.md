# Mee blijven met het originele renfield

Gebaseerd op renfield **26.10.4** (vastgelegd in `tests/upstream_fingerprint.json`).

## Wat we overschrijven

| Onderdeel | Hoe | Waarom |
| --- | --- | --- |
| `DataBase` | `SafeDataBase` erft ervan en overschrijft alle methoden met SQL en invoer | Injectie, ACK-na-succes, upsert |
| `Application.server_message` | `PlusApplication` vervangt de methode | Alle pakketverwerking staat hierin |
| `Application.database` | Na `super().__init__()` vervangen door `SafeDataBase` | Zodat alles (ook plug-ins) de veilige versie gebruikt |
| De multicast-socket in `Application.__init__` | Via `network.tolerant_socket` een eigen socketklasse | Starten zonder netwerk, en een netwerkkaart kiezen |
| `Application.send_pulse`, `send_contest_request` | Origineel, en daarna ook naar de TCP-stations | Stations via een VPN |
| `Application.compose` | Origineel, met `WrapFooter` (`footer.py`) in plaats van `Footer` | Alle toetsen zichtbaar, ook in een smal venster en met `--web` |
| `Application.log_info` | Regels bufferen, één keer per tik tekenen, max. 300 | CPU bij drukte |
| `Application.update_contacts_window`, `update_scoring_window` | Rekenen in een achtergrond-thread met een eigen lezer (`SafeDataBase.reader()`), daarna `ContactsInfo.on_update` en `ScoringInfo.on_update` van upstream met de uitkomst | Bij 50.000 QSO's kostte dat 170 ms per verversing in de interface |
| Plug-ins: `cabrillo_name`, `dupe_type`, `show_mults`, `calc_score` | `scoring.load_contest` zet eigen regels in een kopie van de plug-in; Cabrillo blijft van upstream | Tellen over alle werkplekken; namen gelijk aan Not1MM |
| `DataBase.fetch_points`, `get_statistics` | Dupes tussen werkplekken tellen één keer (`dupe_type`) | Anders telt elk dubbel QSO mee |
| `DataBase.exec_sql`, `exec_sql_mult` | Zelfde gedrag, via de vaste verbinding; `exec_sql` gecachet tot de volgende write | Score-queries van plug-ins |

Alles anders (widgets, plug-ins, Cabrillo, ADIF, pulse) blijft het origineel. Dat zijn ongeveer 20.000 regels die we niet hoeven bij te houden.

Bewust geërfd: `seed_sn`, `wipe_sn_table` en `create_sn_table`. `exec_sql` en `exec_sql_mult` voeren de SQL van plug-ins uit (gebouwd met interne waarden, niet met invoer uit het netwerk).

De vingerafdruk dekt ook `Application.__init__` en `on_mount` (socket en timer van 0,2 s) en de widgets `ContactsInfo.on_update` en `ScoringInfo.on_update`, die wij met vooraf berekende cijfers voeden.

## Hoe je gewaarschuwd wordt

`tests/test_upstream_drift.py` slaat van elke upstream-functie waarop we steunen een vingerafdruk op. De test faalt als:

1. een functie die we overschrijven of gebruiken in upstream veranderd is;
2. upstream een nieuwe `DataBase`-methode krijgt die wij niet overschrijven (die zou ongemerkt de onveilige variant gebruiken).

In BoltStation draait `.github/workflows/renfield-update.yml` die test elke maandag tegen de nieuwste versie op main van mbridak/renfield (met onze patches), en de contest-build draait hem bij elke build. Een rode test betekent "kijk wat er veranderd is", niet "renfield-plus is stuk".

## Een update van upstream verwerken

1. Haal de nieuwe versie op met de patches en installeer: `bash contest/fetch.sh renfield src && pip install ./src` (eerst `contest/renfield/lock` bijwerken; de update-check doet dat op een branch `renfield/<versie>`).
2. Draai `pytest`. Zie je een drift-fout, kijk dan wat er in die functie veranderd is (het rapport in de PR van de update-check, of kijk op GitHub).
3. Neem betekenisvolle upstream-wijzigingen over in `db.py` of `dispatch.py`. Nieuwe `DataBase`-methoden schrijf je veilig na in `db.py`.
4. Draai `python scripts/update_fingerprint.py` en commit de nieuwe vingerafdruk samen met de aanpassing.
5. Verhoog de ondergrens van `renfield` in `pyproject.toml`.

De test `test_reads_match_original_renfield` vergelijkt alle leesqueries met het origineel op dezelfde data, dus een vergeten aanpassing valt daar op.

## Wanneer overstappen op een volledige fork

Blijf bij deze laag zolang upstream-wijzigingen in de functies hierboven klein zijn. Stap over op een volledige fork als:

- upstream `__main__.py` zo omgooit dat `server_message` of de widgets niet meer te overschrijven zijn;
- we in fase 2 en 4 zoveel in `Application` moeten veranderen dat een subklasse meer werk is dan een eigen kopie;
- upstream de database-API grondig wijzigt (bijvoorbeeld een ORM).

De overstap gaat zo: de broncode van de laatste werkende upstream-versie in `vendor/renfield/` zetten, `renfield_plus` daarop laten wijzen in plaats van op de PyPI-dependency, en voortaan upstream-wijzigingen per major-release handmatig inlezen met de vingerafdruk-test als leidraad. De rest van renfield-plus (tests, monitoring) verandert daarbij niet.
