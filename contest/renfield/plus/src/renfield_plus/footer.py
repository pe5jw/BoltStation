"""Voetregel die alle toetsen laat zien, ook in een smal venster of in de browser (``--web``).

De voetregel van Textual is één regel hoog: wat er niet op past, valt er rechts af. In een browservenster
van 1280 pixels waren dat al de toetsen s, m en v. Deze zet de toetsen dan in kolommen onder elkaar.
"""

from __future__ import annotations

from textual.app import ComposeResult
from textual.widgets import Footer


def columns_that_fit(widths: list[int], available: int) -> int:
    """Het grootste aantal kolommen waarbij de rijen (elke kolom zo breed als zijn breedste toets) passen."""
    for count in range(len(widths), 1, -1):
        if sum(max(widths[column::count]) for column in range(count)) <= available:
            return count
    return 1


class WrapFooter(Footer):
    DEFAULT_CSS = """
    WrapFooter {
        layout: grid;
        grid-columns: auto;
        grid-rows: 1;
        height: auto;
        FooterKey.-command-palette { dock: none; border-left: none; padding-right: 0; }
    }
    """

    def __init__(self) -> None:
        super().__init__()
        self._widths: list[int] = []

    def compose(self) -> ComposeResult:
        keys = list(super().compose())
        # rond de toets en achter de omschrijving staat steeds een spatie
        self._widths = [len(key.key_display) + len(key.description) + 3 for key in keys]
        self._fit()
        yield from keys

    def on_resize(self) -> None:
        self._fit()

    def _fit(self) -> None:
        if self._widths:
            self.styles.grid_size_columns = columns_that_fit(self._widths, self.app.size.width)
