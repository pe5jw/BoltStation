#!/usr/bin/env bash
# Rapport (Markdown) over een nieuwe upstream-engine t.o.v. de huidige.
#   scripts/ci/engine-report.sh <engine-repo-met-beide-commits> <oud> <nieuw> [label-nieuw]
# Schrijft het rapport naar stdout; exitcode 0 = alle patches passen, 1 = niet alle.
set -uo pipefail
REPO="$1"; OLD="$2"; NEW="$3"; LABEL="${4:-$NEW}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
g() { git -C "$REPO" "$@"; }

oldv=$(g log -1 --format='%s' "$OLD" | grep -o 'v[0-9][0-9.]*' | head -1)
newv=$(g log -1 --format='%s' "$NEW" | grep -o 'v[0-9][0-9.]*' | head -1)
echo "## Engine-update: ${oldv:-$OLD} → ${newv:-$LABEL}"
echo
echo "Upstream \`Zeus-SDR/station-engine\`: \`$(g rev-parse --short "$OLD")\` → \`$(g rev-parse --short "$NEW")\` ($(g log -1 --format='%ad' --date=short "$NEW"))."
echo
echo "**Omvang:** $(g diff --shortstat "$OLD" "$NEW" | sed 's/^ //')."
echo
echo "<details><summary>Gewijzigde mappen</summary>"
echo
echo '```'
g diff --dirstat=files,2 "$OLD" "$NEW"
echo '```'
echo "</details>"
echo

# ── wat en waarom: de maker levert één commit per versie, de uitleg staat in de documentatie ──
echo "### Wat er veranderd is en waarom (uit de documentatie van de maker)"
echo
why=$(g diff -U0 "$OLD" "$NEW" -- '*.md' | awk '/^\+\+\+ b\//{print "# " substr($0,7); next} /^\+/{print substr($0,2)}')
if [[ -n "$why" ]]; then echo '```text'; echo "${why:0:8000}" | sed 's/```//g'; echo '```'; else echo "Geen uitleg gevonden; zie de lijst met gewijzigde bestanden."; fi
echo
echo "<details><summary>Gewijzigde bestanden buiten native/</summary>"
echo
echo '```'
g diff --stat=120 "$OLD" "$NEW" -- ':!native' | head -80
echo '```'
echo "</details>"
echo

# ── patches ──────────────────────────────────────────────────────────────
echo "### Patches"
echo
tmp=$(mktemp -d)
g worktree add -q --detach "$tmp/wt" "$NEW"
allok=0
echo "| Patch | Resultaat |"
echo "|---|---|"
for p in "$ROOT"/engine-patches/[0-9][0-9]-*.diff; do
  n=$(basename "$p")
  if git -C "$tmp/wt" apply --check "$p" 2>"$tmp/err"; then
    git -C "$tmp/wt" apply "$p"
    echo "| \`$n\` | ✅ past |"
  else
    allok=1
    files=$(grep -o "patch failed: [^:]*" "$tmp/err" | sed 's/patch failed: //' | sort -u | tr '\n' ' ')
    echo "| \`$n\` | ❌ past niet: ${files:-$(head -1 "$tmp/err")} |"
  fi
done
g worktree remove --force "$tmp/wt" >/dev/null 2>&1
echo

# bestanden die wij patchen én die upstream veranderd zijn
ours=$(grep -h '^+++ b/' "$ROOT"/engine-patches/*.diff | sed 's|^+++ b/||' | sort -u)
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

# ── API ──────────────────────────────────────────────────────────────────
routes() { g grep -h -o -E 'Map(Get|Post|Put|Delete|Patch)\(\s*\$?"[^"]+"' "$1" -- '*.cs' 2>/dev/null | sed -E 's/Map([A-Za-z]+)\(\s*\$?"/\1 /; s/"$//' | sort -u; }
routes "$OLD" > "$tmp/r_old"; routes "$NEW" > "$tmp/r_new"
added=$(comm -13 "$tmp/r_old" "$tmp/r_new"); removed=$(comm -23 "$tmp/r_old" "$tmp/r_new")
echo "### API-endpoints"
echo
if [[ -z "$added$removed" ]]; then echo "Geen veranderingen."; else
  [[ -n "$added" ]] && { echo "**Nieuw:**"; echo; echo "$added" | sed 's/^/- `/; s/$/`/'; echo; }
  [[ -n "$removed" ]] && { echo "**Verdwenen (controleer of BoltStation ze gebruikt!):**"; echo; echo "$removed" | sed 's/^/- `/; s/$/`/'; echo; }
fi
echo
echo "Gewijzigde contracten (\`Zeus.Contracts\`): $(g diff --shortstat "$OLD" "$NEW" -- Zeus.Contracts | sed 's/^ //' || true)"
echo

# ── netwerk en pakketten ─────────────────────────────────────────────────
echo "### Nieuwe netwerkcode (controleren op internetverkeer)"
echo
net=$(g diff -U0 "$OLD" "$NEW" -- '*.cs' | awk '/^\+\+\+ b\//{f=substr($0,7)} /^\+[^+]/{print f": "substr($0,2)}' \
      | grep -E 'HttpClient|new Socket|TcpClient|UdpClient|ClientWebSocket|Dns\.|https?://|wss?://' | sed -E 's/^([^:]+): +/\1: /' | head -40)
if [[ -n "$net" ]]; then echo '```'; echo "$net"; echo '```'; echo; echo "De egress-test (strace) controleert of de engine echt geen verbindingen naar buiten maakt."; else echo "Geen."; fi
echo
echo "### NuGet-pakketten"
echo
pk=$(g diff -U0 "$OLD" "$NEW" -- '*.csproj' 'Directory.*' | grep -E '^[+-].*PackageReference' || true)
if [[ -n "$pk" ]]; then echo '```diff'; echo "$pk"; echo '```'; else echo "Geen veranderingen."; fi
echo
rm -rf "$tmp"
exit $allok
