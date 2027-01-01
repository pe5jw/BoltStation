"""Helpscherm (toets h, ? of F1): toetsen, nieuwe contest, log insturen en problemen oplossen.

Een modaal scherm: zolang het open is doen de toetsen van het hoofdscherm niets, dus wie hier
``R`` leest en intikt begint niet per ongeluk met wissen. Het verkeer van de stations loopt gewoon door.
Nieuwe toets in ``PlusApplication.BINDINGS``? Zet hem ook in ``KEYS`` (een test let daarop).
"""

from __future__ import annotations

from textual.app import ComposeResult
from textual.containers import VerticalScroll
from textual.screen import ModalScreen
from textual.widgets import Footer, Static, TabbedContent, TabPane

KEYS = (
    ("h", "Deze hulp. Ook met ? of F1."),
    ("c", "Cabrillo opslaan: het bestand dat je instuurt."),
    ("a", "ADIF opslaan: voor je logboek en voor analyse."),
    ("i", "ADIF van N1MM inlezen: vult alleen QSO's aan die nog ontbreken."),
    ("s", "Eigen station: locator en vermogen, als er geen Not1MM-plus meedoet."),
    ("m", "Contest-monitor aan of uit: score, kaart en analyse in de browser, op poort 8100."),
    ("v", "Stations via een VPN toelaten of niet, op TCP-poort 2239. Blijft zo na een herstart."),
    ("Z", "Volgnummers op nul, na een vraag. De QSO's blijven staan."),
    ("R", "[b $error]Wist het hele log[/], na een vraag. Alle contests en de volgnummers zijn dan weg."),
    ("q", "Renfield-plus stoppen. Het log blijft bewaard."),
)

KEYS_INTRO = """\
[b]Z[/] en [b]R[/] zijn hoofdletters: druk ze niet tijdens de contest. Je kunt ook op de toetsen in de onderste \
regel klikken.
"""

NEW_CONTEST = """\
[b]1. Bewaar het vorige log[/]
Druk op [b]c[/] en [b]a[/]. De bestanden komen in:
{folder}

[b]2. Maak het log leeg[/]
Druk op [b]R[/] en kies Log wissen. Dat wist alles, dus doe eerst stap 1. Sla je dit over, dan tellen QSO's van een vorige keer \
dezelfde contest mee in de score.

[b]3. Open de contest op de master-pc[/]
Zet in Not1MM-plus eerst bij File → Configuration Settings → Group [b]Connect to server[/] en [b]Be the master[/] \
aan. De master vertelt Renfield-plus welke contest het is, dus er mag er maar één zijn.
Kies daarna File → New Contest. Vul de categorie en de uitwisseling in. Werk je met meer pc's, kies dan als \
operator MULTI-OP en een zendercategorie die niet ONE is. Alleen dan deelt Renfield-plus volgnummers uit en \
controleert het dubbele stations over alle pc's.

[b]4. Open dezelfde contest op de andere pc's[/]
Met dezelfde categorie, en bij Group alleen [b]Connect to server[/] aan.

[b]5. Controleer[/]
Linksboven in Renfield-plus staan nu je roepnaam en de nieuwe contest. Log op elke pc een proef-QSO en kijk of het \
hier verschijnt.

[b]6. Wis de proef-QSO's[/]
Wis ze in Not1MM-plus op elke pc en druk hier nog één keer op [b]R[/]. De volgnummers beginnen dan weer bij 1.
"""

SUBMIT = """\
[b]1. Wacht tot alles binnen is[/]
Laat Not1MM-plus op elke pc nog even openstaan. QSO's die tijdens een storing zijn gelogd, komen dan alsnog binnen. \
Vergelijk het aantal QSO's hier met dat op de pc's.

[b]2. Sla het log op[/]
[b]c[/] maakt de Cabrillo, om in te sturen. [b]a[/] maakt de ADIF, voor je eigen logboek.
De bestanden komen in:
{folder}
De naam begint met je roepnaam. Het venster UDP Traffic meldt het hele pad.

[b]3. Kijk de Cabrillo na[/]
Open het .log-bestand met Kladblok en controleer bovenaan roepnaam, categorie, vermogen, club, operators en adres. \
Klopt er iets niet, pas het dan aan in Not1MM-plus op de master-pc en druk hier opnieuw op [b]c[/]. De \
categorie staat bij File → Edit Current Contest. Wijzig je de stationsgegevens, open daarna de contest opnieuw met \
File → Open Contest; anders kent Renfield-plus ze nog niet.
Bij multi-one krijgt de pc met de meeste Run-QSO's zendernummer 0. Klopt dat niet, wijzig het dan in het bestand.

[b]4. Stuur het in[/]
Renfield-plus verstuurt zelf niets. Upload of mail het .log-bestand volgens het reglement van de contest. Daar staan \
ook het adres en de uiterste datum. Bewaar de bevestiging die je terugkrijgt.

[b]5. Bewaar een kopie[/]
Kopieer de hele map hierboven voordat je aan een volgende contest begint.

CLAIMED-SCORE in het bestand is je eigen telling. Bonuspunten die je op een formulier invult, zoals bij ARRL Field \
Day, zitten er niet in. De uitslag van de organisatie telt.
"""

PROBLEMS = """\
[b]Er komt geen enkel QSO binnen[/]
Staat in Not1MM-plus Connect to server aan? Dan wordt het servericoon groen, en blauw op de master. Zitten alle pc's \
in hetzelfde netwerk, en niet op een gastnetwerk? Blijft het stil, zet dan de firewall goed: in BoltStation met \
Instellingen → Web → alle poorten openzetten, of met firewall-renfield.cmd in de map van Renfield-plus.

[b]De score blijft 0[/]
Er is geen master, of daar staat een andere contest open. Zet op precies één pc Be the master aan en open \
daar de contest opnieuw met File → Open Contest.

[b]Er komt geen volgnummer[/]
De categorie moet MULTI-OP zijn, met een zendercategorie die niet ONE is.

[b]Een station via een VPN verbindt niet[/]
Druk op [b]v[/] tot er staat dat VPN-stations kunnen verbinden. Vul op het station bij Multicast Group het IP-adres \
van deze pc in, met poort 2239. Bij Bolttunnel is dat 127.0.0.1.

[b]Poort 2239 is gereserveerd (WinError 10013)[/]
Windows heeft de poort zelf gepakt, vaak voor Hyper-V, WSL of Docker. Open PowerShell als administrator en voer uit:
  net stop winnat
  netsh int ipv4 add excludedportrange protocol=tcp startport=2239 numberofports=1
  net start winnat
Druk daarna opnieuw op [b]v[/]. Eén keer is genoeg.

[b]Er tellen QSO's van een vorige keer mee[/]
Bewaar het log met [b]c[/] en [b]a[/] en wis het dan met [b]R[/].

[b]De monitor opent niet[/]
Druk op [b]m[/] en open op deze pc http://localhost:8100. Gebruik op een andere pc het IP-adres van deze pc in plaats \
van localhost.

[b]Renfield-plus viel uit tijdens de contest[/]
Log gewoon door en start het opnieuw. Not1MM-plus bewaart alles en stuurt na wat ontbreekt.

[b]Het lijkt aan Renfield-plus zelf te liggen[/]
Start renfield-plus --origineel: dat is het ongewijzigde Renfield op hetzelfde log. Meld het probleem op \
github.com/pe5jw/BoltStation/issues en stuur dit bestand mee:
{logfile}
"""


def keys_text() -> str:
    return KEYS_INTRO + "\n" + "\n\n".join(f"[b $accent]{key}[/]  {text}" for key, text in KEYS)


class HelpScreen(ModalScreen):
    """Vier tabbladen; Esc of h sluit."""

    BINDINGS = [
        ("escape,h,question_mark,f1", "close", "Sluiten"),
        ("1", "tab('toetsen')", "Toetsen"),
        ("2", "tab('nieuw')", "Nieuwe contest"),
        ("3", "tab('insturen')", "Opslaan en insturen"),
        ("4", "tab('problemen')", "Problemen"),
    ]
    DEFAULT_CSS = """
    HelpScreen { background: $surface; }
    HelpScreen TabbedContent { height: 1fr; }
    HelpScreen TabPane { padding: 0; }
    HelpScreen VerticalScroll { padding: 1 2; }
    HelpScreen TabPane Static { width: 100%; max-width: 100; height: auto; }
    """

    def __init__(self, folder: str, logfile: str):
        super().__init__()
        # Een pad kan blokhaken bevatten; die zijn hier geen opmaak.
        self._paths = {"folder": folder.replace("[", "\\["), "logfile": logfile.replace("[", "\\[")}

    def compose(self) -> ComposeResult:
        with TabbedContent(initial="toetsen"):
            for name, title, text in (
                ("toetsen", "1 Toetsen", keys_text()),
                ("nieuw", "2 Nieuwe contest", NEW_CONTEST.format(**self._paths)),
                ("insturen", "3 Opslaan en insturen", SUBMIT.format(**self._paths)),
                ("problemen", "4 Problemen oplossen", PROBLEMS.format(**self._paths)),
            ):
                with TabPane(title, id=name), VerticalScroll():
                    yield Static(text)
        yield Footer(show_command_palette=False)

    def on_mount(self) -> None:
        self._focus_text()

    def _focus_text(self) -> None:
        """Zodat de pijltjes en PgUp/PgDn meteen door de tekst lopen."""
        active = self.query_one(TabbedContent).active
        self.query_one(f"#{active} VerticalScroll").focus()

    def action_tab(self, name: str) -> None:
        self.query_one(TabbedContent).active = name
        self.call_after_refresh(self._focus_text)

    def action_close(self) -> None:
        self.dismiss(None)
