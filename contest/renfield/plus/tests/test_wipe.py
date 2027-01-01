"""Toets R: het log wissen, alleen na een bevestiging."""

import asyncio

from conftest import make_qso
from textual.widgets import Label

from renfield_plus.app import PlusApplication
from renfield_plus.db import SafeDataBase
from renfield_plus.screens import WipeScreen


def test_wipe_asks_first(tmp_path):
    async def scenario():
        app = PlusApplication()
        db = app.database = SafeDataBase("wipe.db", str(tmp_path))
        lines = []
        app.log_info = lines.append
        async with app.run_test(size=(80, 24)) as pilot:
            await pilot.press("R")
            assert not isinstance(app.screen, WipeScreen)
            assert "al leeg" in lines[-1]

            # ook QSO's van een andere contest dan de lopende tellen mee in de vraag
            assert db.log_contact(make_qso("DL1ABC", ContestName="PACC"))
            assert db.log_contact(make_qso("G3XYZ", ContestName="CQ-WW-CW"))
            db.get_next_sn("PE5JW", "a")
            await pilot.press("R")
            await pilot.pause()
            assert isinstance(app.screen, WipeScreen)
            assert any("2 QSO's" in str(label.render()) for label in app.screen.query(Label))
            for key in ("escape", "enter"):  # Enter staat op Annuleren
                await pilot.press(key)
                await pilot.pause()
                assert not isinstance(app.screen, WipeScreen)
                assert db.count_all() == 2 and db.last_serial() == 1
                await pilot.press("R")
                await pilot.pause()

            await pilot.click("#ok")
            await pilot.pause()
            assert db.count_all() == 0 and db.last_serial() == 0

    asyncio.run(scenario())
