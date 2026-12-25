"""Verzamelt de uitkomsten en schrijft het rapport."""

from __future__ import annotations

import threading
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path

SHOWN = 8  # voorbeelden per soort fout


@dataclass
class Check:
    """Eén soort controle, vaak herhaald (bv. bij elke operatorwissel)."""

    name: str
    good: int = 0
    wrong: list[str] = field(default_factory=list)


class Checks:
    """Alle controles, per onderdeel. Te gebruiken vanuit meer threads."""

    def __init__(self):
        self.groups: dict[str, dict[str, Check]] = {}
        self.notes: list[str] = []
        self.facts: list[tuple[str, str]] = []
        self._lock = threading.Lock()

    def add(self, group: str, name: str, good: bool, problem: str = "") -> bool:
        with self._lock:
            check = self.groups.setdefault(group, {}).setdefault(name, Check(name))
            if good:
                check.good += 1
            else:
                check.wrong.append(problem or "klopt niet")
        return bool(good)

    def same(self, group: str, name: str, found, expected, where: str = "") -> bool:
        text = f"{where}: " if where else ""
        return self.add(group, name, found == expected, f"{text}{found!r}, moet zijn {expected!r}")

    def note(self, text: str) -> None:
        if text not in self.notes:
            self.notes.append(text)

    def fact(self, name: str, value) -> None:
        self.facts.append((name, str(value)))

    @property
    def wrong(self) -> int:
        return sum(len(c.wrong) for group in self.groups.values() for c in group.values())

    @property
    def total(self) -> int:
        return self.wrong + sum(c.good for group in self.groups.values() for c in group.values())

    def markdown(self) -> str:
        verdict = "alles goed" if not self.wrong else f"{self.wrong} van {self.total} fout"
        lines = [f"# Contestsuite-test PACC: {verdict}", ""]
        lines += [f"- {name}: {value}" for name, value in self.facts]
        for group, checks in self.groups.items():
            lines += ["", f"## {group}", "", "| Controle | Goed | Fout |", "| --- | ---: | ---: |"]
            lines += [f"| {c.name} | {c.good} | {len(c.wrong)} |" for c in checks.values()]
            for check in checks.values():
                if not check.wrong:
                    continue
                lines += ["", f"**{check.name}**", ""]
                shown = Counter(check.wrong).most_common(SHOWN)
                lines += [f"- {text}" + (f" ({n} keer)" if n > 1 else "") for text, n in shown]
                if len(set(check.wrong)) > SHOWN:
                    lines.append(f"- en nog {len(set(check.wrong)) - SHOWN} andere")
        if self.notes:
            lines += ["", "## Opgemerkt", "", *[f"- {note}" for note in self.notes]]
        return "\n".join(lines) + "\n"

    def write(self, folder: Path) -> Path:
        path = folder / "rapport.md"
        path.write_text(self.markdown(), encoding="utf-8")
        return path
