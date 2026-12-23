#!/usr/bin/env python3
"""Status van de wekelijkse upstream-controle, als rode melding in een GitHub-issue.

  python3 scripts/ci/upstream-status.py            # issue bijwerken (en één keer per week melden)
  python3 scripts/ci/upstream-status.py --dry-run  # alleen tonen

Leest de ingebouwde versies uit de lock-bestanden, de nieuwste versies bij de makers en de
laatste run van engine-update, not1mm-update en renfield-update. Merget en bouwt niets.
Nodig: git, gh (met GH_TOKEN) en GITHUB_REPOSITORY.
"""

import datetime
import json
import os
import pathlib
import re
import subprocess
import sys
from zoneinfo import ZoneInfo

ROOT = pathlib.Path(__file__).resolve().parents[2]
REPO = os.environ.get("GITHUB_REPOSITORY", "pe5jw/BoltStation")
OWNER = REPO.split("/")[0]
LABEL = "upstream-check"
TITLE = "🔴 Upstream-check: status van de maandagcontrole"
AMS = ZoneInfo("Europe/Amsterdam")

# naam, lock, repo van de maker, tag-patroon (None = versie uit pyproject.toml), workflow,
# branch-voorvoegsel, titel van het issue als patches niet passen, tag van de testrelease
UPSTREAMS = [
    ("station-engine", "engine.lock", "Zeus-SDR/station-engine", r"v[0-9][0-9.]*",
     "engine-update.yml", "engine/", "Engine {}: patches passen niet", "test-engine-{}"),
    ("Not1MM", "contest/not1mm/lock", "mbridak/not1mm", r"[0-9][0-9.]*",
     "not1mm-update.yml", "not1mm/", "Not1MM {}: patches passen niet", "test-not1mm-{}"),
    ("Renfield", "contest/renfield/lock", "mbridak/renfield", None,
     "renfield-update.yml", "renfield/", "Renfield {}: patches passen niet", "test-renfield-{}"),
]


def run(*cmd, stdin=None):
    return subprocess.run(cmd, input=stdin, capture_output=True, text=True, check=True).stdout


def api(path, method="GET", **fields):
    if method == "GET":
        return json.loads(run("gh", "api", path))
    return json.loads(run("gh", "api", "-X", method, path, "--input", "-", stdin=json.dumps(fields)))


def key(version):
    return [int(n) for n in re.findall(r"\d+", version)]


def built_in(lock):
    line = (ROOT / lock).read_text(encoding="utf-8").splitlines()[0]
    return re.search(r"#\s*\S+\s+(v?\d[\w.]*)", line).group(1)


def newest(repo, pattern):
    url = f"https://github.com/{repo}"
    if pattern:
        refs = run("git", "ls-remote", "--tags", url)
        return max(re.findall(rf"refs/tags/({pattern})$", refs, re.M), key=key)
    text = run("curl", "-fsSL", "--retry", "3", f"https://raw.githubusercontent.com/{repo}/main/pyproject.toml")
    return re.search(r'^version\s*=\s*"([^"]+)"', text, re.M).group(1)


def last_run(workflow):
    runs = api(f"repos/{REPO}/actions/workflows/{workflow}/runs?branch=main&status=completed&per_page=1")
    return (runs["workflow_runs"] or [None])[0]


def when(run_):
    return datetime.datetime.fromisoformat(run_["updated_at"].replace("Z", "+00:00")).astimezone(AMS)


def what_now(version, prefix, issue_title, tag, issues, pulls, releases):
    """Wat er klaarstaat voor een nieuwe versie."""
    parts = []
    tag = tag.format(version)
    release = next((r for r in releases if r["tag_name"] == tag), None)
    if release:
        parts.append(f"[testrelease]({release['html_url']}) staat klaar om uit te proberen")
    branch = prefix + version
    pull = next((p for p in pulls if p["head"]["ref"] == branch), None)
    pull = pull or next((i for i in issues if f"(branch {branch})" in i["title"]), None)
    if pull:
        parts.append(f"voorstel [#{pull['number']}]({pull['html_url']})")
    issue = next((i for i in issues if i["title"] == issue_title.format(version)), None)
    if issue and not pull:
        parts.append(f"onze patches passen niet, zie [#{issue['number']}]({issue['html_url']})")
    return "; ".join(parts) or "nog geen voorstel gemaakt"


def main():
    dry = "--dry-run" in sys.argv
    today = datetime.datetime.now(AMS)
    monday = (today - datetime.timedelta(days=today.weekday())).date()
    everything = api(f"repos/{REPO}/issues?state=open&per_page=100")
    issues = [i for i in everything if "pull_request" not in i]
    pulls = api(f"repos/{REPO}/pulls?state=open&per_page=100")
    releases = api(f"repos/{REPO}/releases?per_page=50")

    rows, new, failed, waiting = [], [], [], []
    for name, lock, repo, pattern, workflow, prefix, issue_title, tag in UPSTREAMS:
        have = built_in(lock)
        try:
            latest = newest(repo, pattern)
        except (subprocess.CalledProcessError, AttributeError, ValueError):
            latest = None
        last = last_run(workflow)
        if last is None or when(last).date() < monday:
            check = "⏳ deze week nog niet"
            waiting.append(name)
        elif last["conclusion"] != "success":
            check = f"🔴 [mislukt]({last['html_url']})"
            failed.append(name)
        else:
            check = f"[{when(last):%d-%m %H:%M}]({last['html_url']})"
        if latest is None:
            status = "🔴 versie bij de maker niet op te halen"
            if name not in failed:
                failed.append(name)
        elif key(latest) > key(have):
            status = f"🔴 **nieuw: {latest}**, " + what_now(
                latest, prefix, issue_title, tag, issues, pulls, releases)
            new.append(f"{name} {latest}")
        else:
            status = "✅ bij"
        rows.append(f"| {name} | {have} | {latest or '?'} | {status} | {check} |")

    if waiting:
        head = "CONTROLE NOG NIET KLAAR: " + ", ".join(waiting)
    else:
        head = "CONTROLE GEDAAN"
    if failed:
        head += " · MISLUKT: " + ", ".join(failed)
    head += " · NIEUW: " + ", ".join(new) if new else " · geen nieuwe versies"
    table = "\n".join([
        "> [!CAUTION]", f"> # 🔴 {head}", f"> Week van {monday:%d-%m-%Y}", "",
        "| Upstream | Ingebouwd | Nieuwste | Status | Laatste controle |",
        "|---|---|---|---|---|", *rows])
    week = f"<!-- upstream-check {monday} -->"
    body = (f"{table}\n\nBijgewerkt {today:%d-%m-%Y %H:%M} (Nederlandse tijd). BoltCluster is eigen code en heeft geen "
            "upstream.\n\nVolgorde bij een nieuwe versie: testrelease proberen, samenvoegen, release maken, en pas daarna "
            "verder ontwikkelen. Er wordt niets automatisch samengevoegd. Laat dit issue open.\n")
    print(body)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as f:
            f.write(body)
    if dry:
        return

    # label aanmaken als het er nog niet is (rood)
    if not any(l["name"] == LABEL for l in api(f"repos/{REPO}/labels?per_page=100")):
        api(f"repos/{REPO}/labels", "POST", name=LABEL, color="d73a49",
            description="Wekelijkse controle op nieuwe versies van de makers")
    found = next((i for i in issues if any(l["name"] == LABEL for l in i["labels"])), None)
    if found is None:
        found = api(f"repos/{REPO}/issues", "POST", title=TITLE, body=body, labels=[LABEL], assignees=[OWNER])
    else:
        api(f"repos/{REPO}/issues/{found['number']}", "PATCH", title=TITLE, body=body)
    # één reactie per week: die geeft de melding (bijwerken van een issue doet dat niet)
    if waiting:
        return
    number = found["number"]
    since = f"{monday - datetime.timedelta(days=1)}T00:00:00Z"
    comments = api(f"repos/{REPO}/issues/{number}/comments?per_page=100&since={since}")
    if not any(week in c["body"] for c in comments):
        api(f"repos/{REPO}/issues/{number}/comments", "POST", body=f"{week}\n@{OWNER}\n\n{table}\n")


if __name__ == "__main__":
    main()
