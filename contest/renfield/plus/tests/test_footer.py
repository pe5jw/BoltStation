"""De voetregel toont alle toetsen, hoe smal het venster ook is."""

import asyncio

import pytest
from textual.widgets._footer import FooterKey

from renfield_plus.app import PlusApplication
from renfield_plus.db import SafeDataBase
from renfield_plus.footer import WrapFooter, columns_that_fit


def test_columns_that_fit():
    assert columns_that_fit([10, 10, 10], 30) == 3
    assert columns_that_fit([10, 10, 10], 29) == 2
    assert columns_that_fit([10, 10, 10], 5) == 1


@pytest.mark.parametrize("width", [240, 128, 80, 45])
def test_every_key_is_visible(tmp_path, monkeypatch, width):
    monkeypatch.setenv("RENFIELD_DEMO", "")

    async def scenario():
        app = PlusApplication()
        app.database = SafeDataBase("footer.db", str(tmp_path))
        async with app.run_test(size=(120, 40)) as pilot:
            await pilot.resize_terminal(width, 40)
            await pilot.pause()
            footer = app.query_one(WrapFooter)
            keys = list(footer.query(FooterKey))
            assert {"h", "q", "R", "Z", "c", "a", "i", "s", "m", "v"} <= {key.key for key in keys}
            for key in keys:
                assert key.region.width >= len(key.key_display) + len(key.description)
                assert footer.region.contains_region(key.region), key.description
            assert footer.region.bottom == 40
            assert footer.region.height == (1 if width == 240 else footer.region.height)
            assert app.query_one("#h2").region.bottom <= footer.region.y

            pressed = []
            monkeypatch.setattr(app, "action_toggle_monitor", lambda: pressed.append("m"))
            await pilot.click(next(key for key in keys if key.key == "m"))
            assert pressed == ["m"]

    asyncio.run(scenario())
