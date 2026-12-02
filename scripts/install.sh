#!/usr/bin/env bash
# BoltStation — installatie op Linux x64
#
#   bash scripts/install.sh [--dir /opt/boltstation] [--port 4040] [--engine-only]
#
# 1. haalt station-engine op (vaste versie uit engine.lock)
# 2. past engine-patches/ toe
# 3. bouwt de engine (self-contained, .NET 10 SDK nodig)
# 4. bouwt de BoltStation-app (Node 20+ en Rust nodig; overslaan met --engine-only)
# 5. schrijft config/engine.json en start.sh
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
INSTALL_DIR="/opt/boltstation"
PORT=4040
ENGINE_ONLY=0
ENGINE_REPO="https://github.com/pe5jw/station-engine"
ENGINE_REF="$(awk '{print $1; exit}' "$REPO_DIR/engine.lock")"

while [[ $# -gt 0 ]]; do
  case $1 in
    --dir) INSTALL_DIR="$2"; shift 2 ;;
    --port) PORT="$2"; shift 2 ;;
    --engine-only) ENGINE_ONLY=1; shift ;;
    *) echo "Onbekend argument: $1"; exit 1 ;;
  esac
done

[[ "$(uname -m)" == "x86_64" ]] || { echo "FOUT: alleen Linux x64 wordt ondersteund."; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || { echo "FOUT: '$1' niet gevonden. $2"; exit 1; }; }
need git "Installeer git."
need dotnet "Installeer de .NET 10 SDK: https://learn.microsoft.com/dotnet/core/install/linux"
[[ "$(dotnet --version | cut -d. -f1)" -ge 10 ]] || { echo "FOUT: .NET 10 SDK nodig (gevonden $(dotnet --version))."; exit 1; }

echo "=== BoltStation installatie ==="
echo "map: $INSTALL_DIR   poort: $PORT   engine: $ENGINE_REF"

if [[ ! -w "$(dirname "$INSTALL_DIR")" ]]; then
  sudo mkdir -p "$INSTALL_DIR" && sudo chown "$USER" "$INSTALL_DIR"
fi
mkdir -p "$INSTALL_DIR"/{engine,frontend,config}

# ── 1. engine-broncode ────────────────────────────────────────────────────
echo; echo "── 1/5 engine-broncode ophalen"
SRC="$INSTALL_DIR/engine-src"
if [[ -d "$SRC/.git" ]]; then
  git -C "$SRC" fetch -q origin
else
  git -c core.autocrlf=false clone -q "$ENGINE_REPO" "$SRC"
fi
git -C "$SRC" config core.autocrlf false
git -C "$SRC" checkout -q --force "$ENGINE_REF"
git -C "$SRC" clean -fdq

# ── 2. patches ────────────────────────────────────────────────────────────
echo "── 2/5 patches toepassen"
shopt -s nullglob
PATCHES=("$REPO_DIR"/engine-patches/[0-9][0-9]-*.diff)
[[ ${#PATCHES[@]} -gt 0 ]] || { echo "FOUT: geen patches gevonden in engine-patches/"; exit 1; }
for p in "${PATCHES[@]}"; do
  echo "   $(basename "$p")"
  git -C "$SRC" apply "$p" || { echo "FOUT: $(basename "$p") past niet op $ENGINE_REF"; exit 1; }
done

# ── 3. engine bouwen ──────────────────────────────────────────────────────
echo "── 3/5 engine bouwen (kan enkele minuten duren)"
rm -rf "$INSTALL_DIR/engine/publish"
dotnet publish "$SRC/StationEngine/StationEngine.csproj" \
  -c Release -r linux-x64 --self-contained true \
  -o "$INSTALL_DIR/engine/publish" --nologo -v q

# Controle: zit de webroot-patch echt in de gebouwde engine? (UTF-16 string in de dll)
if ! LC_ALL=C grep -qaP '\-\x00\-\x00w\x00e\x00b\x00r\x00o\x00o\x00t\x00' "$INSTALL_DIR/engine/publish/StationEngine.dll"; then
  echo "FOUT: de gebouwde engine bevat de BoltStation-patches niet."; exit 1
fi
echo "   patches zitten in de engine"

# ── 4. BoltStation-app bouwen ─────────────────────────────────────────────
if [[ $ENGINE_ONLY -eq 0 ]]; then
  echo "── 4/5 BoltStation bouwen"
  need npm "Installeer Node.js 20 of nieuwer."
  need cargo "Installeer Rust: https://rustup.rs"
  if ! pkg-config --exists webkit2gtk-4.1 2>/dev/null; then
    echo "FOUT: webkit2gtk-4.1 ontbreekt. Debian/Ubuntu:"
    echo "  sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev build-essential pkg-config"
    exit 1
  fi
  (cd "$REPO_DIR/frontend" && npm ci --no-audit --no-fund && npx tauri build --no-bundle)
  install -m 755 "$REPO_DIR/frontend/src-tauri/target/release/boltstation" "$INSTALL_DIR/frontend/BoltStation"
  # De engine serveert deze bestanden zelf (--webroot): zelfde origin als de API.
  rm -rf "$INSTALL_DIR/frontend/dist" && cp -r "$REPO_DIR/frontend/dist" "$INSTALL_DIR/frontend/dist"
else
  echo "── 4/5 BoltStation overgeslagen (--engine-only)"
fi

# ── 5. config + start ─────────────────────────────────────────────────────
echo "── 5/5 configuratie"
CFG="$INSTALL_DIR/config/engine.json"
if [[ ! -f "$CFG" ]]; then
  cat > "$CFG" <<EOF
{
  "port": $PORT,
  "bind": "loopback",
  "nativeAudioOutput": true,
  "optional": {
    "dxCluster": { "enabled": false, "host": "", "port": 7300 },
    "qrz":       { "enabled": false },
    "aprsIs":    { "enabled": false },
    "ntpCheck":  { "enabled": false }
  }
}
EOF
  echo "   $CFG aangemaakt"
else
  echo "   bestaande $CFG behouden"
fi

cat > "$INSTALL_DIR/start.sh" <<EOF
#!/usr/bin/env bash
# BoltStation start de engine zelf (en stopt hem bij afsluiten).
cd "$INSTALL_DIR"
if [[ -x frontend/BoltStation ]]; then
  exec frontend/BoltStation "\$@"
fi
PORT=\$(grep -o '"port": *[0-9]*' config/engine.json | grep -o '[0-9]*$')
exec engine/publish/StationEngine --port "\${PORT:-$PORT}" --bind loopback --native-audio-output true
EOF
chmod +x "$INSTALL_DIR/start.sh"

if [[ -x "$INSTALL_DIR/frontend/BoltStation" ]]; then
  mkdir -p "$HOME/.local/share/applications" "$HOME/.local/share/icons"
  cp "$REPO_DIR/frontend/src-tauri/icons/128x128.png" "$HOME/.local/share/icons/boltstation.png"
  cat > "$HOME/.local/share/applications/boltstation.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=BoltStation
Comment=Hermes-Lite 2 bediening
Exec=$INSTALL_DIR/start.sh
Icon=boltstation
Categories=HamRadio;Utility;
Terminal=false
EOF
fi

echo
echo "Klaar. Starten: $INSTALL_DIR/start.sh"
