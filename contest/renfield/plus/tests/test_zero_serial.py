"""Toets Z: volgnummers op nul, alleen na een bevestiging."""

import asyncio

from textual.widgets import Label

from renfield_plus.app import PlusApplication
from renfield_plus.db import SafeDataBase
from renfield_plus.screens import ZeroSerialScreen


def test_zero_serial_asks_first(tmp_path):
    async def scenario():
        app = PlusApplication()
        db = app.database = SafeDataBase("sn.db", str(tmp_path))
        lines = []
        app.log_info = lines.append
        async with app.run_test(size=(100, 40)) as pilot:
            await pilot.press("Z")
            assert not isinstance(app.screen, ZeroSerialScreen)
            assert "al op nul" in lines[-1]

            assert [db.get_next_sn("PE5JW", f"a{n}") for n in range(3)] == [1, 2, 3]
            await pilot.press("Z")
            assert isinstance(app.screen, ZeroSerialScreen)
            assert any("is 3." in str(label.render()) for label in app.screen.query(Label))
            for key in ("escape", "enter"):  # Enter staat op Annuleren
                await pilot.press(key)
                await pilot.pause()
                assert not isinstance(app.screen, ZeroSerialScreen)
                assert db.last_serial() == 3
                await pilot.press("Z")

            await pilot.click("#ok")
            await pilot.pause()
            assert "volgende nummer is 1" in lines[-1]
            assert db.get_next_sn("PE5JW", "b") == 1

            # mislukt het wissen, dan staat dat er ook
            db.wipe_sn_table = lambda: None
            await pilot.press("Z")
            await pilot.click("#ok")
            await pilot.pause()
            assert "niet op nul" in lines[-1]

    asyncio.run(scenario())
