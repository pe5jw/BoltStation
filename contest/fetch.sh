#!/usr/bin/env bash
# Bron ophalen op de commit uit <app>/lock en de patches uit <app>/patches toepassen.
#   bash contest/fetch.sh not1mm|renfield <doelmap>
set -euo pipefail
app="$1"; dest="$2"
here="$(cd "$(dirname "$0")" && pwd)"
commit=$(awk '{print $1; exit}' "$here/$app/lock")
rm -rf "$dest"
git init -q "$dest"
git -C "$dest" remote add origin "https://github.com/mbridak/$app.git"
git -C "$dest" fetch -q --depth 1 origin "$commit"
git -C "$dest" checkout -q FETCH_HEAD
for p in "$here/$app/patches/"*.diff; do
  echo "patch: $(basename "$p")"
  git -C "$dest" apply --whitespace=nowarn "$p"
done
