#!/usr/bin/env bash
# Not1MM ophalen op de commit uit not1mm.lock en de BoltStation-patches toepassen.
set -euo pipefail
dest="${1:-not1mm-src}"
commit=$(awk '{print $1; exit}' not1mm.lock)
rm -rf "$dest"
git init -q "$dest"
git -C "$dest" remote add origin https://github.com/pe5jw/not1mm.git
git -C "$dest" fetch -q --depth 1 origin "$commit" 2>/dev/null \
  || { git -C "$dest" remote set-url origin https://github.com/mbridak/not1mm.git; git -C "$dest" fetch -q --depth 1 origin "$commit"; }
git -C "$dest" checkout -q FETCH_HEAD
for p in not1mm-patches/N*.diff; do
  echo "patch: $p"
  git -C "$dest" apply --whitespace=nowarn "$PWD/$p"
done
