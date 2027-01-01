"""Helpscherm: elke toets staat erin, en lezen kan geen kwaad."""

import asyncio

import pytest
from textual.binding import Binding
from textual.widgets import Static, TabbedContent

from renfield_plus.app import PlusApplication
from renfield_plus.db import SafeDataBase
from renfield_plus.help import KEYS, HelpScreen


def test_every_key_is_explained():
    keys = {list(Binding.make_bindings([binding]))[0].key for binding in PlusApplication.BINDINGS}
    assert keys == {key for key, _ in KEYS}


@pytest.mark.parametrize("opener", ["h", "question_mark", "f1"])
def test_help_opens_reads_and_closes(tmp_path, opener):
    async def scenario():
        app = PlusApplication()
        app.database = SafeDataBase("help.db", str(tmp_path))
        wiped = []
        app.action_reset_db = lambda: wiped.append(1)
        async with app.run_test(size=(80, 24)) as pilot:
            await pilot.press(opener)
            await pilot.pause()
            screen = app.screen
            assert isinstance(screen, HelpScreen)
            tabs = list(screen.query("Tab"))
            assert len(tabs) == 4 and len({tab.region.y for tab in tabs}) == 1 and tabs[-1].region.right <= 80
            for key, name in (("2", "nieuw"), ("3", "insturen"), ("4", "problemen"), ("1", "toetsen")):
                await pilot.press(key)
                await pilot.pause()
                assert screen.query_one(TabbedContent).active == name
                text = screen.query_one(f"#{name} Static", Static)
                assert text.region.width <= 80
                assert "[/" not in str(text.render()) and "{" not in str(text.render())
                await pilot.press("end")
                await pilot.pause()
            await pilot.press("R")  # op het hoofdscherm wist dit het log
            assert not wiped
            await pilot.press("escape")
            await pilot.pause()
            assert not isinstance(app.screen, HelpScreen)
            await pilot.press("R")
            assert wiped

    asyncio.run(scenario())


def test_path_with_brackets_is_shown_as_is(tmp_path):
    async def scenario():
        app = PlusApplication()
        app.database = SafeDataBase("help.db", str(tmp_path))
        async with app.run_test(size=(100, 40)) as pilot:
            app.push_screen(HelpScreen("C:\\[b]radio\\data", "x.log"))
            await pilot.pause()
            assert "C:\\[b]radio\\data" in str(app.screen.query_one("#nieuw Static", Static).render())

    asyncio.run(scenario())


def test_cabrillo_without_contest_does_not_crash(tmp_path):
    async def scenario():
        app = PlusApplication()
        app.database = SafeDataBase("help.db", str(tmp_path))
        app.contest = None
        lines = []
        app.log_info = lines.append
        async with app.run_test(size=(100, 40)) as pilot:
            await pilot.press("c")
            await pilot.pause()
            assert "Nog geen contest" in lines[-1]

    asyncio.run(scenario())
