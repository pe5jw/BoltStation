"""Invulvensters: ADIF inlezen (toets i) en eigen locator en vermogen (toets s),
en de vraag voordat het log gewist wordt (toets R) of de volgnummers op nul gaan (toets Z)."""

from __future__ import annotations

from textual.app import ComposeResult
from textual.containers import Horizontal, Vertical
from textual.screen import ModalScreen
from textual.widgets import Button, Input, Label

from renfield_plus import own_station


class _Form(ModalScreen):
    """Een klein venster met velden; geeft de ingevulde tekst terug, of None bij Esc."""

    BINDINGS = [("escape", "cancel", "Annuleren")]
    DEFAULT_CSS = """
    _Form { align: center middle; }
    _Form > Vertical { width: 80; max-width: 95%; height: auto; border: solid green; padding: 1 2; background: $surface; }
    _Form Label { width: 100%; }
    _Form #fout { color: $error; }
    _Form Horizontal { height: auto; align-horizontal: right; }
    _Form Button { margin-left: 2; }
    """
    heading = ""
    explanation = ""
    button = "Opslaan"

    def fields(self) -> list[tuple[str, str, str]]:
        """``(id, opschrift, waarde)`` per veld."""
        raise NotImplementedError

    def problem(self, values: dict[str, str]) -> str:  # pylint: disable=unused-argument
        return ""

    def compose(self) -> ComposeResult:
        with Vertical():
            yield Label(f"[b]{self.heading}[/b]")
            yield Label(self.explanation)
            for name, label, value in self.fields():
                yield Label(label)
                yield Input(value=value, id=name)
            yield Label("", id="fout")
            with Horizontal():
                yield Button("Annuleren", id="cancel")
                yield Button(self.button, id="ok", variant="primary")

    def action_cancel(self) -> None:
        self.dismiss(None)

    def on_button_pressed(self, event: Button.Pressed) -> None:
        if event.button.id == "ok":
            self._finish()
        else:
            self.dismiss(None)

    def on_input_submitted(self, _event: Input.Submitted) -> None:
        self._finish()

    def _finish(self) -> None:
        values = {name: self.query_one(f"#{name}", Input).value.strip() for name, _, _ in self.fields()}
        problem = self.problem(values)
        if problem:
            self.query_one("#fout", Label).update(problem)
            return
        self.dismiss(values)


class ImportScreen(_Form):
    heading = "ADIF van N1MM inlezen"
    explanation = (
        "Maak in N1MM een ADIF-bestand van de contest (menu File, bij Export). Alleen QSO's die nog "
        "ontbreken worden toegevoegd. Plak het pad, of sleep het bestand naar dit venster."
    )
    button = "Inlezen"

    def __init__(self, suggestion: str = ""):
        super().__init__()
        self.suggestion = suggestion

    def fields(self):
        return [("pad", "Bestand (.adi)", self.suggestion)]

    def problem(self, values):
        return "" if values["pad"] else "Vul het pad van het bestand in."


class StationScreen(_Form):
    heading = "Eigen station"
    explanation = "Voor de kaart en de score als er geen Not1MM-plus meedoet. Een veld mag leeg blijven."

    def __init__(self, own: dict):
        super().__init__()
        self.own = own

    def fields(self):
        return [("grid", "Locator (bijvoorbeeld JO22NC)", self.own["grid"]),
                ("power", "Vermogen (HIGH, LOW of QRP)", self.own["power"])]

    def problem(self, values):
        values.update({name: value.upper() for name, value in values.items()})
        return own_station.valid(values["grid"], values["power"])


class WipeScreen(_Form):
    """Alleen een vraag, zonder velden. Annuleren is de eerste knop, dus Enter wist niets."""

    heading = "Het hele log wissen?"
    button = "Log wissen"

    def __init__(self, count: int):
        super().__init__()
        self.explanation = (
            f"Hiermee wis je {'1 QSO' if count == 1 else f'{count} QSO' + chr(39) + 's'} van alle contests en werkplekken, "
            "en de volgnummers. Dit kan niet ongedaan worden gemaakt. Heb je het log bewaard? Zo niet, kies "
            "Annuleren en druk eerst op c (Cabrillo) en a (ADIF)."
        )

    def fields(self):
        return []


class ZeroSerialScreen(_Form):
    """Alleen een vraag, zonder velden. Annuleren is de eerste knop, dus Enter wist niets."""

    heading = "Volgnummers op nul zetten?"
    button = "Op nul zetten"

    def __init__(self, last: int):
        super().__init__()
        self.explanation = (
            f"Het laatst uitgegeven volgnummer is {last}. Na op nul zetten begint Renfield-plus "
            "voor alle werkplekken weer bij 1. Doe dit alleen voor een nieuwe contest, anders worden nummers dubbel "
            "gegeven. De QSO's in het log blijven staan."
        )

    def fields(self):
        return []
