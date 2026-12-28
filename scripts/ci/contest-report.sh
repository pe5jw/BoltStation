#!/usr/bin/env bash
# Rapport (Markdown) over een nieuwe upstream-versie van een contest-app t.o.v. contest/<app>/lock.
#   scripts/ci/contest-report.sh <app> <repo-met-beide-commits> <oud> <nieuw> [label-nieuw]
# Schrijft het rapport naar stdout; exitcode 0 = alle patches passen, 1 = niet alle.
set -uo pipefail
APP="$1"; REPO="$2"; OLD="$3"; NEW="$4"; LABEL="${5:-$NEW}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PATCHES="$ROOT/contest/$APP/patches"
g() { git -C "$REPO" "$@"; }
oldl=$(sed -n 's/.*# *//p' "$ROOT/contest/$APP/lock" | head -1)

echo "## $APP-update: ${oldl:-$OLD} → $LABEL"
echo
echo "Upstream \`mbridak/$APP\`: \`$(g rev-parse --short "$OLD")\` → \`$(g rev-parse --short "$NEW")\` ($(g log -1 --format='%ad' --date=short "$NEW")), $(g rev-list --count "$OLD..$NEW") commits."
echo
echo "**Omvang:** $(g diff --shortstat "$OLD" "$NEW" | sed 's/^ //')."
echo
echo "<details><summary>Commits</summary>"
echo
echo '```'
g log --no-merges --format='%h %ad %s' --date=short "$OLD..$NEW" | head -80
echo '```'
echo "</details>"
echo

echo "### Wat er veranderd is en waarom (uitleg van de makers)"
echo
why=$(g log --no-merges --reverse --format='**%s** (%an, %ad)%n%n%b%n' --date=short "$OLD..$NEW" \
      | grep -vE '^(Co-Authored-By|Signed-off-by|Claude-Session):' | sed -E 's/^\*\*@mbridak (ignore: )?/**/; s/@([A-Za-z0-9-]+)/\1/g; s/(^|[ (])#([0-9]+)/\1nr. \2/g' | cat -s)
if [[ -n "$why" ]]; then echo "${why:0:12000}"; else echo "Geen uitleg."; fi
echo

echo "### Patches"
echo
tmp=$(mktemp -d)
g worktree add -q --detach "$tmp/wt" "$NEW"
allok=0
echo "| Patch | Resultaat |"
echo "|---|---|"
for p in $(ls "$PATCHES"/*.diff | sort -V); do
  n=$(basename "$p")
  if git -C "$tmp/wt" apply --check --whitespace=nowarn "$p" 2>"$tmp/err"; then
    git -C "$tmp/wt" apply --whitespace=nowarn "$p"
    echo "| \`$n\` | ✅ past |"
  else
    allok=1
    files=$(grep -o "patch failed: [^:]*" "$tmp/err" | sed 's/patch failed: //' | sort -u | tr '\n' ' ')
    echo "| \`$n\` | ❌ past niet: ${files:-$(head -1 "$tmp/err")} |"
  fi
done
if [[ $allok == 0 ]]; then
  bad=$(cd "$tmp/wt" && python3 -m compileall -q . >/dev/null 2>"$tmp/cerr" && echo || head -5 "$tmp/cerr")
  echo
  [[ -z "$bad" ]] && echo "Gepatchte bron compileert (\`compileall\`)." || { echo "❌ Gepatchte bron compileert niet:"; echo '```'; echo "$bad"; echo '```'; allok=1; }
fi
g worktree remove --force "$tmp/wt" >/dev/null 2>&1
echo

ours=$(grep -h '^+++ b/' "$PATCHES"/*.diff | sed 's|^+++ b/||' | sort -u)
changed=$(g diff --name-only "$OLD" "$NEW" | sort -u)
both=$(comm -12 <(echo "$ours") <(echo "$changed"))
echo "### Upstream veranderd in bestanden die wij patchen"
echo
if [[ -n "$both" ]]; then
  echo "Patch past, maar controleer of de bedoeling nog klopt:"
  echo
  for f in $both; do echo "- \`$f\` ($(g diff --shortstat "$OLD" "$NEW" -- "$f" | sed 's/^ //'))"; done
else
  echo "Geen."
fi
echo

echo "### Nieuwe netwerkcode (geen automatisch internet)"
echo
net=$(g diff -U0 "$OLD" "$NEW" -- '*.py' | awk '/^\+\+\+ b\//{f=substr($0,7)} /^\+[^+]/{print f": "substr($0,2)}' \
      | grep -E 'requests\.|urllib|urlopen|http\.client|socket\.|websocket|QNetwork|https?://' | sed -E 's/^([^:]+): +/\1: /' | head -40)
if [[ -n "$net" ]]; then echo '```'; echo "$net"; echo '```'; else echo "Geen."; fi
echo
echo "### Afhankelijkheden (pyproject.toml)"
echo
dep=$(g diff -U0 "$OLD" "$NEW" -- pyproject.toml 'requirements*.txt' | grep -E '^[+-][^+-]' || true)
if [[ -n "$dep" ]]; then echo '```diff'; echo "$dep"; echo '```'; else echo "Geen veranderingen."; fi
echo
rm -rf "$tmp"
exit $allok
