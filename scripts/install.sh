#!/usr/bin/env bash
# BoltStation install script — Linux x64
# Gebruik: bash install.sh [--port 4040] [--dir /opt/boltstation]
set -e

INSTALL_DIR="/opt/boltstation"
ENGINE_PORT=4040
ENGINE_REPO="https://github.com/pe5jw/station-engine"
ENGINE_REF="$(cut -d" " -f1 "$(dirname "$0")/../engine.lock")"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Argumenten
while [[ $# -gt 0 ]]; do
  case $1 in
    --port) ENGINE_PORT="$2"; shift 2 ;;
    --dir)  INSTALL_DIR="$2"; shift 2 ;;
    *) echo "Onbekend argument: $1"; exit 1 ;;
  esac
done

echo "=== BoltStation installatie ==="
echo "Installatiemap: $INSTALL_DIR"
echo "Engine poort:   $ENGINE_PORT"

# Vereisten controleren
command -v dotnet >/dev/null 2>&1 || { echo "FOUT: .NET SDK niet gevonden. Installeer .NET 10 SDK."; exit 1; }
command -v git    >/dev/null 2>&1 || { echo "FOUT: git niet gevonden."; exit 1; }

DOTNET_VER=$(dotnet --version | cut -d. -f1)
if [ "$DOTNET_VER" -lt 10 ]; then
  echo "FOUT: .NET 10 of hoger vereist (gevonden: $(dotnet --version))"; exit 1
fi

# Installatiemap aanmaken
sudo mkdir -p "$INSTALL_DIR"/{engine,frontend,config}
sudo chown -R "$USER" "$INSTALL_DIR"

# ── Stap 1: Station Engine klonen (schone upstream fork) ───────────────────
echo ""
echo "── Stap 1/4: Station Engine klonen..."
ENGINE_SRC="$INSTALL_DIR/engine-src"
if [ -d "$ENGINE_SRC/.git" ]; then
  echo "   Bestaande kloon gevonden, updaten..."
  git -C "$ENGINE_SRC" fetch origin
else
  git clone "$ENGINE_REPO" "$ENGINE_SRC"
fi
git -C "$ENGINE_SRC" checkout -q --force "$ENGINE_REF"
git -C "$ENGINE_SRC" clean -fdq

# ── Stap 2: PE5JW-patches toepassen ───────────────────────────────────────
echo ""
echo "── Stap 2/4: PE5JW-patches toepassen..."
PATCH_DIR="$SCRIPT_DIR/../engine-patches"

cd "$ENGINE_SRC"
for patch in "$PATCH_DIR"/0[1-9]-*.diff; do
  [ -f "$patch" ] || continue
  echo "   Patch: $(basename $patch)"
  git apply "$patch" || { echo "FOUT: patch past niet op $ENGINE_REF: $patch"; exit 1; }
done

# ── Stap 3: Engine bouwen ──────────────────────────────────────────────────
echo ""
echo "── Stap 3/4: Station Engine bouwen (self-contained)..."
dotnet publish StationEngine/StationEngine.csproj \
  -c Release \
  -r linux-x64 \
  --self-contained \
  -o "$INSTALL_DIR/engine/publish" \
  -p:PublishSingleFile=true \
  --nologo -v q

# Native libs kopiëren als ze aanwezig zijn
for lib in libwdsp.so libzeus_rade.so libzeus_rade_c.so; do
  found=$(find "$ENGINE_SRC" -name "$lib" 2>/dev/null | head -1)
  if [ -n "$found" ]; then
    cp "$found" "$INSTALL_DIR/engine/publish/"
    echo "   Gekopieerd: $lib"
  fi
done

# ── Stap 4: Config wegschrijven ────────────────────────────────────────────
echo ""
echo "── Stap 4/4: Configuratie aanmaken..."
CONFIG="$INSTALL_DIR/config/engine.json"
if [ ! -f "$CONFIG" ]; then
  cat > "$CONFIG" << JSONEOF
{
  "port": $ENGINE_PORT,
  "bind": "loopback",
  "webroot": "$INSTALL_DIR/frontend/dist",
  "optional": {
    "dxCluster":  { "enabled": false, "host": "", "port": 7300 },
    "qrz":        { "enabled": false },
    "aprsIs":     { "enabled": false },
    "ntpCheck":   { "enabled": false }
  }
}
JSONEOF
  echo "   Aangemaakt: $CONFIG"
else
  echo "   Bestaande config behouden: $CONFIG"
fi

# Start-script aanmaken
cat > "$INSTALL_DIR/start.sh" << STARTEOF
#!/usr/bin/env bash
CONFIG="\$HOME/.config/boltstation/engine.json"
[ -f "$INSTALL_DIR/config/engine.json" ] && CONFIG="$INSTALL_DIR/config/engine.json"
PORT=\$(python3 -c "import json,sys; print(json.load(open('\$CONFIG'))['port'])" 2>/dev/null || echo $ENGINE_PORT)
BIND=\$(python3 -c "import json,sys; print(json.load(open('\$CONFIG'))['bind'])" 2>/dev/null || echo "loopback")
WEBROOT=\$(python3 -c "import json,sys; print(json.load(open('\$CONFIG'))['webroot'])" 2>/dev/null || echo "")

echo "Station Engine starten op poort \$PORT (bind=\$BIND)..."
"$INSTALL_DIR/engine/publish/StationEngine" \\
  --port "\$PORT" \\
  --bind "\$BIND" \\
  \${WEBROOT:+--webroot "\$WEBROOT"} &
ENGINE_PID=\$!

sleep 1

if [ -f "$INSTALL_DIR/frontend/BoltStation" ]; then
  echo "BoltStation frontend starten..."
  BOLTSTATION_ENGINE_URL="http://127.0.0.1:\$PORT" "$INSTALL_DIR/frontend/BoltStation" &
  FRONTEND_PID=\$!
fi

trap "kill \$ENGINE_PID \${FRONTEND_PID:-} 2>/dev/null" EXIT INT TERM
wait \$ENGINE_PID
STARTEOF
chmod +x "$INSTALL_DIR/start.sh"

echo ""
echo "╔══════════════════════════════════════════╗"
echo "║  BoltStation installatie voltooid!       ║"
echo "╚══════════════════════════════════════════╝"
echo ""
echo "Starten:   $INSTALL_DIR/start.sh"
echo "Config:    $INSTALL_DIR/config/engine.json"
echo "Engine:    $INSTALL_DIR/engine/publish/StationEngine"
echo ""
echo "Frontend binary nog installeren:"
echo "  Kopieer BoltStation binary naar $INSTALL_DIR/frontend/"
