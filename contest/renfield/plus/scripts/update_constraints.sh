#!/usr/bin/env bash
# Maak contest/renfield/constraints.txt opnieuw: de versies waarmee Renfield-plus gebouwd
# en getest wordt. Draai na een Renfield-update (nieuwe afhankelijkheden) en commit het verschil.
set -euo pipefail
root="$(cd "$(dirname "$0")/../../../.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
bash "$root/contest/fetch.sh" renfield "$tmp/src" >/dev/null
python3 -m venv "$tmp/venv"
"$tmp/venv/bin/pip" install -q "$tmp/src" textual-serve pyinstaller pytest pytest-cov ruff
{
  echo "# Vaste versies voor de Renfield-plus-build en -tests (pip install -c). Opnieuw maken:"
  echo "#   bash contest/renfield/plus/scripts/update_constraints.sh"
  "$tmp/venv/bin/pip" freeze | grep -iv '^renfield\|^setuptools'
} > "$root/contest/renfield/constraints.txt"
echo "contest/renfield/constraints.txt bijgewerkt"
