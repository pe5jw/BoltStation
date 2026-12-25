"""Het rapport: tekst voor het scherm, Markdown en HTML."""

from __future__ import annotations

import html
from itertools import groupby
from pathlib import Path

from .compare import FAILED, GOOD, Report, Result
from .generate import SCENARIOS
from .links import Link
from .rules import Rules

STATUS_NOTE = {
    "official": "",
    "secondary": " (geen officiële bron van dit jaar)",
    "afgeleid": " (geen reglement gevonden; afgeleid)",
}
INTRO = (
    "Elk log is verzonnen maar realistisch. Het gaat door de echte code van Not1MM-plus "
    "(één werkplek) en, verdeeld over de werkplekken, naar Renfield-plus als server. De score "
    "wordt vergeleken met een aparte berekening die alleen het reglement kent."
)
LEGEND = (
    "'goed' betekent: punten, multipliers en score precies gelijk. Een percentage is de "
    "afwijking van de score; +10% betekent dat de app te veel claimt."
)


def verdict(result: Result, expected: int) -> str:
    """Korte uitkomst voor in een tabel."""
    if result.status == GOOD:
        return "goed"
    if result.status == FAILED:
        return "ontbreekt" if "No plugin found" in result.message else "loopt vast"
    if not expected:
        return "fout"
    share = 100 * (result.score - expected) / expected
    if not share:
        return "telling fout"
    return f"{share:+.0f}%" if abs(share) >= 1 else f"{share:+.1f}%"


def rows(reports: list[Report]) -> list[list[str]]:
    """Eén rij per contest en kant."""
    result = []
    for (contest, side), group in groupby(reports, key=lambda r: (r.contest, r.side)):
        by_scenario = {r.scenario: r for r in group}
        row = [contest, side]
        for pick, scenario in (
            ("single", "gewoon"), ("single", "bijzonder"),
            ("multi", "gewoon"), ("multi", "bijzonder"), ("multi", "dubbel"),
        ):
            item = by_scenario.get(scenario)
            row.append(verdict(getattr(item, pick), item.expected.score) if item else "-")
        result.append(row)
    return result


HEAD = [
    "Contest", "Kant", "Not1MM gewoon", "Not1MM bijzonder",
    "Multi gewoon", "Multi bijzonder", "Multi met dubbele QSO's",
]


def as_text(reports: list[Report], detail: bool = True) -> str:
    """Voor het scherm."""
    table = [HEAD, *rows(reports)]
    widths = [max(len(row[i]) for row in table) for i in range(len(HEAD))]
    lines = ["  ".join(cell.ljust(w) for cell, w in zip(row, widths, strict=True)) for row in table]
    if detail:
        for item in reports:
            lines += ["", *_detail_lines(item)]
    return "\n".join(line.rstrip() for line in lines)


def _detail_lines(item: Report) -> list[str]:
    expected = item.expected
    mults = ", ".join(f"{name} {count}" for name, count in expected.mult_names.items())
    lines = [
        f"{item.contest}, kant {item.side}, scenario {item.scenario}: {item.qsos} QSO's "
        f"({item.dupes} dubbel) op {item.stations} werkplekken",
        f"  Reglement: {expected.points} punten, {expected.mults} multipliers"
        f"{f' ({mults})' if mults else ''}, score {expected.score}",
    ]
    for result in item.results:
        if result.status == FAILED:
            lines.append(f"  {result.app}: werkt niet. {result.message}")
            continue
        lines.append(
            f"  {result.app}: {result.points} punten, {result.mults} multipliers, "
            f"score {result.score}: {result.status}"
        )
        if result.status != GOOD:
            if result.message:
                lines.append(f"    {result.message}")
                continue
            causes = ", ".join(f"{count}x {kind}" for kind, count in result.causes.items())
            if causes:
                lines.append(f"    Per QSO: {causes}")
            lines += [f"    {example}" for example in result.examples]
    return lines


def rules_text(rules: Rules) -> str:
    """Het reglement zoals de simulator het toepast."""
    lines = [
        f"{rules.name}",
        f"  Bron: {rules.source} (gelezen {rules.read}){STATUS_NOTE[rules.status]}",
        f"  Banden: {', '.join(f'{b:g}' for b in rules.bands)} MHz; "
        f"zelfde station telt één keer per {_per(rules.dupe)}",
    ]
    for row in rules.points:
        lines.append(f"  Punten: {row['points']}" + (f"  als {row['if']}" if "if" in row else ""))
    for row in rules.mults:
        lines.append(
            f"  Multiplier {row['name']}: {row['key']}, per {_per(row.get('per', ''))}"
            + (f"  als {row['if']}" if "if" in row else "")
        )
    for row in rules.bonus:
        lines.append(
            f"  Bonus: {row['points']} punten voor de eerste {row.get('first', 1)} "
            f"per {row['key']}, "
            f"per {_per(row.get('per', ''))}" + (f"  als {row['if']}" if "if" in row else "")
        )
    if rules.period:
        lines.append(f"  Tijdvak: {rules.period} minuten, vanaf {rules.period_start} UTC")
    if rules.interval:
        lines.append(f"  Hetzelfde station telt opnieuw na {rules.interval} minuten")
    if rules.best:
        lines.append("  Van QSO's met hetzelfde station telt het beste")
    if rules.split:
        lines.append(f"  Apart geteld per: {rules.split}")
    lines.append(f"  Score: {rules.score}")
    lines += [f'  Citaat: "{quote}"' for quote in rules.quotes]
    if rules.notes:
        lines.append(f"  Let op: {rules.notes}")
    return "\n".join(lines)


def _per(text: str) -> str:
    names = {"contest": "contest", "band": "band", "mode": "mode", "period": "tijdvak"}
    parts = [names[part] for part in text.split("+") if part] or ["contest"]
    return " en ".join([", ".join(parts[:-1]), parts[-1]] if parts[1:] else parts)


def as_markdown(reports: list[Report], links: list[Link]) -> str:
    """Voor de samenvatting op GitHub."""
    lines = ["# Contestsimulator", "", INTRO, "", LEGEND, ""]
    lines += [f"- **{name}**: {text}" for name, text in SCENARIOS.items()]
    lines += ["", "| " + " | ".join(HEAD) + " |", "|" + "---|" * len(HEAD)]
    lines += ["| " + " | ".join(row) + " |" for row in rows(reports)]
    if links:
        lines += ["", "## Koppeling Not1MM en Renfield, alle contests", ""]
        lines += [f"- `{link.contest}`: {link.problem}" for link in links if link.problem]
        good = [link.contest for link in links if not link.problem]
        lines += ["", f"Koppeling klopt: {', '.join(good)}."]
    lines += ["", "## Per contest", ""]
    for item in reports:
        if any(result.status != GOOD for result in item.results):
            lines += ["```", *_detail_lines(item), "```", ""]
    return "\n".join(lines) + "\n"


STYLE = """
:root{color-scheme:light dark;--bg:#fff;--fg:#1c2430;--mut:#5b6675;--line:#d9dee5;
--ok:#1a7f43;--bad:#b3261e;--head:#f3f5f8}
@media(prefers-color-scheme:dark){:root{--bg:#14181f;--fg:#e6eaf0;--mut:#9aa6b5;
--line:#2d3541;--ok:#5fd08a;--bad:#ff8a80;--head:#1c222c}}
body{background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,sans-serif;
max-width:1100px;margin:0 auto;padding:24px 16px}
.wide{overflow-x:auto}table{border-collapse:collapse;width:100%}
th,td{padding:6px 10px;border-bottom:1px solid var(--line);text-align:left;white-space:nowrap}
th{background:var(--head)}.ok{color:var(--ok)}.bad{color:var(--bad);font-weight:600}
pre{white-space:pre-wrap;overflow-wrap:anywhere;background:var(--head);padding:12px;
border-radius:6px;font-size:13px}
summary{cursor:pointer;padding:6px 0}.mut{color:var(--mut)}
"""


def as_html(reports: list[Report], links: list[Link]) -> str:
    """Eén los HTML-bestand."""
    esc = html.escape
    out = [
        '<!DOCTYPE html><html lang="nl"><head><meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width,initial-scale=1">',
        f"<title>Contestsimulator</title><style>{STYLE}</style></head><body>",
        f"<h1>Contestsimulator</h1><p>{esc(INTRO)}</p><p>{esc(LEGEND)}</p><ul>",
    ]
    out += [f"<li><b>{esc(n)}</b>: {esc(t)}</li>" for n, t in SCENARIOS.items()]
    out.append('</ul><div class="wide"><table><tr>')
    out += [f"<th>{esc(cell)}</th>" for cell in HEAD]
    out.append("</tr>")
    for row in rows(reports):
        cells = [f"<td>{esc(cell)}</td>" for cell in row[:2]]
        cells += [
            f'<td class="{"ok" if c == "goed" else "mut" if c == "-" else "bad"}">{esc(c)}</td>'
            for c in row[2:]
        ]
        out.append(f"<tr>{''.join(cells)}</tr>")
    out.append("</table></div>")
    if links:
        out.append("<h2>Koppeling Not1MM en Renfield, alle contests</h2><ul>")
        out += [
            f"<li><b>{esc(link.contest)}</b>: {esc(link.problem)}</li>"
            for link in links if link.problem
        ]
        good = ", ".join(link.contest for link in links if not link.problem)
        out.append(f'</ul><p class="mut">Koppeling klopt: {esc(good)}.</p>')
    out.append("<h2>Per contest</h2>")
    for contest, group in groupby(reports, key=lambda r: r.contest):
        items = list(group)
        wrong = any(r.status != GOOD for item in items for r in item.results)
        mark = '<span class="bad">afwijking</span>' if wrong else '<span class="ok">goed</span>'
        out.append(f"<details><summary><b>{esc(contest)}</b> {mark}</summary>")
        out.append(f"<h4>Reglement</h4><pre>{esc(rules_text(items[0].rules))}</pre>")
        for item in items:
            out.append(f"<pre>{esc(chr(10).join(_detail_lines(item)))}</pre>")
        out.append("</details>")
    out.append("</body></html>")
    return "\n".join(out)


def write(reports: list[Report], folder: Path, links: list[Link]) -> list[Path]:
    """Schrijf ``contestsimulator.md`` en ``.html``."""
    folder.mkdir(parents=True, exist_ok=True)
    result = []
    for suffix, text in (
        ("md", as_markdown(reports, links)), ("html", as_html(reports, links))
    ):
        path = folder / f"contestsimulator.{suffix}"
        path.write_text(text, encoding="utf-8")
        result.append(path)
    return result
