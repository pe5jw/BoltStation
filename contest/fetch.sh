#!/usr/bin/env bash
# Bron ophalen op de commit uit <app>/lock en de patches uit <app>/patches toepassen.
#   bash contest/fetch.sh not1mm|renfield <doelmap> [--no-patches]
# Bron: de fork pe5jw/<app> (not1mm, renfield). Staat de commit daar (nog) niet in,
# bv. omdat de fork nog niet is gesynchroniseerd, dan van upstream (mbridak) met een waarschuwing.
set -euo pipefail
app="$1"; dest="$2"
PATCH=1; [[ "${3:-}" == "--no-patches" ]] && PATCH=0
here="$(cd "$(dirname "$0")" && pwd)"
commit=$(awk '{print $1; exit}' "$here/$app/lock")
UPSTREAM="https://github.com/mbridak/$app.git"
case "$app" in
  not1mm)   FORK="https://github.com/pe5jw/not1mm.git" ;;
  renfield) FORK="https://github.com/pe5jw/renfield.git" ;;
  *)      FORK="" ;;
esac
rm -rf "$dest"
git init -q "$dest"
if [[ -n "$FORK" ]] && git -C "$dest" fetch -q --depth 1 "$FORK" "$commit" 2>/dev/null; then
  echo "bron: fork $FORK"
else
  [[ -n "$FORK" ]] && echo "::warning::Commit $commit staat niet in de fork ($FORK). Sync de fork op GitHub; nu van upstream opgehaald."
  git -C "$dest" fetch -q --depth 1 "$UPSTREAM" "$commit"
  echo "bron: upstream $UPSTREAM"
fi
git -C "$dest" checkout -q FETCH_HEAD
echo "$app: $(git -C "$dest" log -1 --format='%h %s')"
if [[ $PATCH == 1 ]]; then
  # op nummer (N1, N2, …, N10), niet alfabetisch
  for p in $(ls "$here/$app/patches/"*.diff | sort -V); do
    echo "patch: $(basename "$p")"
    git -C "$dest" apply --whitespace=nowarn "$p"
  done
fi
