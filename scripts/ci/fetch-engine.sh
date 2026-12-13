#!/usr/bin/env bash
# Engine-broncode ophalen op de commit uit engine.lock en de BoltStation-patches toepassen.
#   scripts/ci/fetch-engine.sh <doelmap> [--no-patches]
#   BOLTSTATION_ROOT=<map> …   engine.lock en patches uit die map
# Bron: de fork pe5jw/station-engine. Staat de commit daar (nog) niet in, bv. omdat de
# fork nog niet is gesynchroniseerd, dan van upstream (Zeus-SDR) met een waarschuwing.
set -euo pipefail
DEST="${1:?doelmap}"
PATCH=1; [[ "${2:-}" == "--no-patches" ]] && PATCH=0
# BOLTSTATION_ROOT: lees engine.lock en engine-patches/ uit een andere checkout (bv. een oude release)
ROOT="${BOLTSTATION_ROOT:-$(cd "$(dirname "$0")/../.." && pwd)}"
ROOT="$(cd "$ROOT" && pwd)"
REF="$(awk '{print $1; exit}' "$ROOT/engine.lock")"
FORK="https://github.com/pe5jw/station-engine"
UPSTREAM="https://github.com/Zeus-SDR/station-engine"

git clone -q "$FORK" "$DEST"
if ! git -C "$DEST" cat-file -e "$REF^{commit}" 2>/dev/null; then
  echo "::warning::Engine-commit $REF staat niet in de fork (pe5jw/station-engine). Sync de fork op GitHub; nu van upstream opgehaald."
  git -C "$DEST" fetch -q "$UPSTREAM" "+refs/tags/*:refs/tags/*" "+refs/heads/*:refs/remotes/upstream/*"
fi
git -C "$DEST" checkout -q "$REF"
echo "engine: $(git -C "$DEST" log -1 --format='%h %s')"
if [[ $PATCH == 1 ]]; then
  for p in "$ROOT"/engine-patches/[0-9][0-9]-*.diff; do
    echo "patch $(basename "$p")"
    git -C "$DEST" apply "$p"
  done
fi
