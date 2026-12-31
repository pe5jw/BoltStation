#!/usr/bin/env bash
# BoltStation — installatie op Linux x64
#
#   bash scripts/install.sh                alle programma's
#   bash scripts/install.sh --renfield     alleen Renfield-plus; meer opties samen mag ook: --renfield --not1mm
#
# Kiezen wat je installeert of bijwerkt (zonder een van deze opties: alles):
#   --boltstation     engine en app              --engine-only / --app-only: alleen dat deel ervan
#   --not1mm          Not1MM-plus                <map>/not1mm-plus
#   --renfield        Renfield-plus              <map>/renfield-plus
#   --boltcluster     BoltCluster                <map>/boltcluster
#   --boltsimbridge   BoltSimBridge              <map>/BoltSimBridge
#   --bolttrxsim      BoltTRXsim                 <map>/BoltTRXsim
#   --contest-only    Not1MM-plus, Renfield-plus en BoltCluster
#   --no-contest      alles behalve die drie
# BoltVoice heeft op Linux een eigen script: contest/boltvoice/server/install-linux.sh
#
# Verder: --dir /opt/boltstation, --port 4040, --geen-bureaublad (snelkoppelingen alleen in het menu),
#   --force-engine en --force-contest (ook bouwen als er niets veranderd is; --force-contest geldt voor alles behalve de engine).
#
# Alleen wat veranderd is wordt opnieuw gebouwd, behalve de BoltStation-app zelf. De data-map van elk programma blijft staan.
# Programma's die je niet installeert, blijven zoals ze zijn en mogen blijven draaien.
#
# Nodig: git en de .NET 10 SDK (engine, BoltSimBridge, BoltTRXsim), Node 20+ en Rust (BoltStation-app),
# Python 3.11+ met venv (Not1MM-plus, Renfield-plus, BoltCluster).
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
INSTALL_DIR="/opt/boltstation"
PORT=4040
ENGINE_ONLY=0
APP_ONLY=0
FORCE_ENGINE=0
FORCE_CONTEST=0
NO_CONTEST=0
DESKTOP_ARG=""
DO=()
ENGINE_REPO="https://github.com/pe5jw/station-engine"
ENGINE_UPSTREAM="https://github.com/Zeus-SDR/station-engine"
ENGINE_REF="$(awk '{print $1; exit}' "$REPO_DIR/engine.lock")"

while [[ $# -gt 0 ]]; do
  case $1 in
    --dir) INSTALL_DIR="$2"; shift 2 ;;
    --port) PORT="$2"; shift 2 ;;
    --boltstation) DO+=(BoltStation); shift ;;
    --engine-only) ENGINE_ONLY=1; DO+=(BoltStation); shift ;;
    --app-only) APP_ONLY=1; DO+=(BoltStation); shift ;;
    --not1mm) DO+=(not1mm-plus); shift ;;
    --renfield) DO+=(renfield-plus); shift ;;
    --boltcluster) DO+=(boltcluster); shift ;;
    --boltsimbridge|--simbridge) DO+=(BoltSimBridge); shift ;;
    --bolttrxsim|--trxsim) DO+=(BoltTRXsim); shift ;;
    --contest-only) DO+=(not1mm-plus renfield-plus boltcluster); shift ;;
    --no-contest) NO_CONTEST=1; shift ;;
    --force-contest) FORCE_CONTEST=1; shift ;;
    --geen-bureaublad|--no-desktop) DESKTOP_ARG="--geen-bureaublad"; shift ;;
    -h|--help) sed -n '4,25p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    --force-engine) FORCE_ENGINE=1; shift ;;
    *) echo "Onbekend argument: $1"; exit 1 ;;
  esac
done

[[ "$(uname -m)" == "x86_64" ]] || { echo "FOUT: alleen Linux x64 wordt ondersteund."; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || { echo "FOUT: '$1' niet gevonden. $2"; exit 1; }; }
[[ $APP_ONLY -eq 1 && ( $ENGINE_ONLY -eq 1 || $FORCE_ENGINE -eq 1 ) ]] && { echo "FOUT: --app-only gaat niet samen met --engine-only/--force-engine."; exit 1; }

wants() { local a; for a in "${DO[@]}"; do [[ "$a" == "$1" ]] && return 0; done; return 1; }
if [[ $NO_CONTEST -eq 1 ]] && [[ ${#DO[@]} -gt 0 ]] && { wants not1mm-plus || wants renfield-plus || wants boltcluster; }; then
  echo "FOUT: --no-contest gaat niet samen met --contest-only, --not1mm, --renfield of --boltcluster."; exit 1
fi
if [[ ${#DO[@]} -eq 0 ]]; then
  DO=(BoltStation)
  [[ $NO_CONTEST -eq 1 ]] || DO+=(not1mm-plus renfield-plus boltcluster)
  DO+=(BoltSimBridge BoltTRXsim)
fi

PUBLISH="$INSTALL_DIR/engine/publish"
STAMP_FILE="$PUBLISH/.boltstation-build"
# Vingerafdruk van alles waar de engine-build van afhangt.
STAMP="$(cd "$REPO_DIR" && sha256sum engine.lock engine-patches/[0-9][0-9]-*.diff | sha256sum | cut -d' ' -f1)"
if ! wants BoltStation; then
  BUILD_ENGINE=0
elif [[ $APP_ONLY -eq 1 ]]; then
  [[ -x "$PUBLISH/StationEngine" ]] || { echo "FOUT: geen engine in $PUBLISH; draai eerst zonder --app-only."; exit 1; }
  BUILD_ENGINE=0
elif [[ $ENGINE_ONLY -eq 1 || $FORCE_ENGINE -eq 1 ]]; then
  BUILD_ENGINE=1
elif [[ -x "$PUBLISH/StationEngine" && -f "$STAMP_FILE" && "$(cat "$STAMP_FILE")" == "$STAMP" ]]; then
  BUILD_ENGINE=0
else
  BUILD_ENGINE=1
fi

echo "=== BoltStation installatie ==="
echo "map: $INSTALL_DIR   poort: $PORT   engine: $ENGINE_REF"
echo "programma's: ${DO[*]}"

if [[ ! -w "$(dirname "$INSTALL_DIR")" ]]; then
  sudo mkdir -p "$INSTALL_DIR" && sudo chown "$USER" "$INSTALL_DIR"
fi
mkdir -p "$INSTALL_DIR"
SKIPPED=()

if wants BoltStation; then
mkdir -p "$INSTALL_DIR"/{engine,frontend,config}

# Draaiende BoltStation/engine uit deze installatie eerst stoppen.
pkill -f "^$INSTALL_DIR/(frontend/BoltStation|engine/publish/StationEngine)" 2>/dev/null && sleep 1 || true

if [[ $BUILD_ENGINE -eq 0 ]]; then
  echo; echo "── 1-3/5 engine overgeslagen ($([[ $APP_ONLY -eq 1 ]] && echo --app-only || echo 'engine.lock en patches ongewijzigd'))"
else
need git "Installeer git."
need dotnet "Installeer de .NET 10 SDK: https://learn.microsoft.com/dotnet/core/install/linux"
[[ "$(dotnet --version | cut -d. -f1)" -ge 10 ]] || { echo "FOUT: .NET 10 SDK nodig (gevonden $(dotnet --version))."; exit 1; }

# ── 1. engine-broncode ────────────────────────────────────────────────────
echo; echo "── 1/5 engine-broncode ophalen"
SRC="$INSTALL_DIR/engine-src"
if [[ -d "$SRC/.git" ]]; then
  git -C "$SRC" fetch -q origin
else
  git -c core.autocrlf=false clone -q "$ENGINE_REPO" "$SRC"
fi
# Staat de commit nog niet in de fork (die is dan nog niet gesynchroniseerd), dan van upstream.
if ! git -C "$SRC" cat-file -e "$ENGINE_REF^{commit}" 2>/dev/null; then
  echo "   engine: commit niet in de fork, van upstream (Zeus-SDR)"
  git -C "$SRC" fetch -q "$ENGINE_UPSTREAM" "+refs/tags/*:refs/tags/*" "+refs/heads/*:refs/remotes/upstream/*"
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
echo "$STAMP" > "$STAMP_FILE"
fi

# ── 4. BoltStation-app bouwen ─────────────────────────────────────────────
if [[ $ENGINE_ONLY -eq 0 ]]; then
  echo "── 4/5 BoltStation bouwen"
  need npm "Installeer Node.js 20 of nieuwer."
  need cargo "Installeer Rust: https://rustup.rs"
  if ! pkg-config --exists webkit2gtk-4.1 alsa 2>/dev/null; then
    echo "FOUT: webkit2gtk-4.1 of alsa (libasound2-dev) ontbreekt. Debian/Ubuntu:"
    echo "  sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev libasound2-dev libayatana-appindicator3-dev build-essential pkg-config"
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

cp "$REPO_DIR/frontend/src-tauri/icons/128x128.png" "$INSTALL_DIR/frontend/boltstation.png"
fi  # einde BoltStation

# ── gedeeld ───────────────────────────────────────────────────────────────
BUILD="$INSTALL_DIR/build/contest"
CONTEST="$REPO_DIR/contest"

# Vingerafdruk van bestanden en mappen in de repo (zonder caches en build-mappen)
src_stamp() {
  (cd "$REPO_DIR" && find "$@" \( -name __pycache__ -o -name .pytest_cache -o -name bin -o -name obj -o -name build -o -name dist -o -name '*.egg-info' \) -prune \
    -o -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum | cut -d' ' -f1)
}
up_to_date() {   # up_to_date <app> <stamp>
  local f="$INSTALL_DIR/$1/.boltstation-build"
  [[ $FORCE_CONTEST -eq 0 && -x "$INSTALL_DIR/$1/$1" && -f "$f" && "$(cat "$f")" == "$2" ]]
}
# Uitvoer uit $BUILD/dist naar <map>/<app>, de data-map laten staan
deploy() {   # deploy <app> <stamp>
  local target="$INSTALL_DIR/$1"
  # ook wat het programma zelf gestart heeft (rtl_tcp bij BoltSimBridge)
  if pkill -f "^$target/" 2>/dev/null; then echo "   $1 draaide nog; gestopt"; sleep 1; fi
  mkdir -p "$target"
  find "$target" -mindepth 1 -maxdepth 1 ! -name data -exec rm -rf {} +
  cp -a "$BUILD/dist/$1/." "$target/"
  echo "$2" > "$target/.boltstation-build"
  echo "   $1 -> $target/$1"
}

# ── BoltContestSuite ──────────────────────────────────────────────────────
CONTEST_APPS=()
for a in not1mm-plus renfield-plus boltcluster; do if wants "$a"; then CONTEST_APPS+=("$a"); fi; done
if [[ ${#CONTEST_APPS[@]} -gt 0 ]]; then
  echo "── BoltContestSuite (${CONTEST_APPS[*]})"
  PY=""
  for v in python3.13 python3.12 python3.11 python3; do
    if command -v "$v" >/dev/null 2>&1 && "$v" -c 'import sys, ensurepip, venv; sys.exit(sys.version_info < (3, 11))' 2>/dev/null; then PY="$v"; break; fi
  done
  if [[ -z "$PY" ]]; then
    echo "   Python 3.11+ met venv niet gevonden: ${CONTEST_APPS[*]} overgeslagen (Debian/Ubuntu: sudo apt install python3-venv)"
    SKIPPED+=("${CONTEST_APPS[@]}")
  else
    need git "Installeer git."
    need objdump "Installeer binutils."
    mkdir -p "$BUILD"
    VPY="$BUILD/venv/bin/python"
    VENV_READY=0
    ensure_venv() {
      [[ $VENV_READY -eq 1 ]] && return 0
      [[ -x "$VPY" ]] || "$PY" -m venv "$BUILD/venv"
      "$VPY" -m pip install -q --disable-pip-version-check --upgrade pip pyinstaller
      VENV_READY=1
    }
    for app in "${CONTEST_APPS[@]}"; do
      up="${app%-plus}"
      srcs=("contest/$up" "contest/iconen/$app.png")
      [[ $app == boltcluster ]] || srcs+=(contest/migrate_data.py contest/fetch.sh)
      stamp="$(src_stamp "${srcs[@]}")"
      if up_to_date "$app" "$stamp"; then echo "   $app: ongewijzigd, overgeslagen"; continue; fi
      echo "   $app bouwen"
      ensure_venv
      out="$BUILD/dist/$app"
      rm -rf "$BUILD/work" "$out"
      pyi=("$VPY" -m PyInstaller --noconfirm --clean --log-level WARN --name "$app" --distpath "$BUILD/dist" --workpath "$BUILD/work" --specpath "$BUILD/work")
      if [[ "$app" == boltcluster ]]; then
        "$VPY" -m pip install -q websockets certifi
        # vanuit de BoltCluster-map: --collect-data zoekt het pakket via de huidige map
        (cd "$CONTEST/boltcluster" && "${pyi[@]}" --paths . --collect-submodules boltcluster --collect-data boltcluster \
          --collect-all websockets --collect-data certifi --exclude-module readline --exclude-module _gdbm launcher.py)
        cp "$CONTEST/boltcluster/LEES-MIJ.md" "$REPO_DIR/LICENSE" "$out/"
        for t in en de; do cp "$CONTEST/boltcluster/LEES-MIJ.$t.md" "$out/README.$t.md"; done
      else
        src="$BUILD/src-$up"
        bash "$CONTEST/fetch.sh" "$up" "$src" | sed 's/^/   /'
        if [[ "$up" == not1mm ]]; then
          "$VPY" -m pip install -q "$src"
          "${pyi[@]}" --windowed --paths "$CONTEST" --add-data "$CONTEST/iconen/not1mm-plus.ico:." \
            --collect-submodules not1mm --collect-data not1mm --add-data "$src/not1mm/plugins:not1mm/plugins" \
            --collect-all notctyparser --collect-all sounddevice --collect-all soundfile --collect-all adif_io \
            --exclude-module dicttoxml "$CONTEST/not1mm/launcher.py"
          n="$(find "$out/_internal/not1mm/plugins" -name '*.py' 2>/dev/null | wc -l)"
          [[ "$n" -ge 50 ]] || { echo "FOUT: Not1MM-build mist de contest-plugins ($n gevonden)"; exit 1; }
        else
          "$VPY" -m pip install -q -c "$CONTEST/renfield/constraints.txt" "$src" textual-serve
          "$VPY" -m pip install -q --no-deps "$CONTEST/renfield/plus"
          "${pyi[@]}" --paths "$CONTEST" --collect-submodules renfield --collect-data renfield \
            --collect-submodules renfield_plus --collect-data renfield_plus \
            --collect-all textual --collect-all textual_serve --collect-all rich --exclude-module dicttoxml "$CONTEST/renfield/launcher.py"
          [[ -f "$out/_internal/renfield_plus/monitor/static/index.html" ]] || { echo "FOUT: Renfield-plus-build mist de contest-monitor"; exit 1; }
          cp "$CONTEST"/renfield/N1MM-KOPPELEN*.md "$out/"
        fi
        cp "$src/LICENSE" "$out/LICENSE-$up.txt"
        cp "$CONTEST/$up"/patches/*.diff "$CONTEST/LEES-MIJ.md" "$out/"
        for t in en de; do cp "$CONTEST/LEES-MIJ.$t.md" "$out/README.$t.md"; done
        cp "$REPO_DIR/docs/handleiding/contest.md" "$out/HANDLEIDING.md"
        cp "$REPO_DIR/docs/handleiding/contest.en.md" "$out/MANUAL.en.md"
        cp "$REPO_DIR/docs/handleiding/contest.de.md" "$out/HANDBUCH.de.md"
      fi
      cp "$CONTEST/iconen/$app.png" "$out/"
      deploy "$app" "$stamp"
    done
  fi
fi

# ── BoltSimBridge en BoltTRXsim ───────────────────────────────────────────
SIM="$REPO_DIR/boltsimbridge"
for app in BoltSimBridge BoltTRXsim; do
  wants "$app" || continue
  echo "── $app"
  stamp="$(src_stamp boltsimbridge contest/iconen)"
  if up_to_date "$app" "$stamp"; then echo "   $app: ongewijzigd, overgeslagen"; continue; fi
  if ! command -v dotnet >/dev/null 2>&1 || [[ "$(dotnet --version | cut -d. -f1)" -lt 10 ]]; then
    echo "   .NET 10 SDK niet gevonden: $app overgeslagen (https://learn.microsoft.com/dotnet/core/install/linux)"
    SKIPPED+=("$app"); continue
  fi
  echo "   $app bouwen"
  out="$BUILD/dist/$app"; rm -rf "$out"; mkdir -p "$out"
  dotnet publish "$SIM/src/$app" -c Release -r linux-x64 --self-contained -o "$out" --nologo -v q
  if [[ "$app" == BoltSimBridge ]]; then
    # rtl_tcp (alleen voor ontvangst met een RTL-SDR) uit de broncode; zonder gcc of libusb werkt de rest gewoon
    if command -v gcc >/dev/null 2>&1 && pkg-config --exists libusb-1.0 2>/dev/null; then
      rm -rf "$BUILD/rtl-sdr"
      bash "$SIM/scripts/rtl-sdr.sh" "$BUILD/rtl-sdr/rtl-sdr" linux
      cp -r "$BUILD/rtl-sdr/rtl-sdr" "$out/"
    else
      echo "   zonder rtl_tcp voor de RTL-SDR. Wil je die: sudo apt install gcc pkg-config libusb-1.0-0-dev, dan opnieuw met --boltsimbridge --force-contest"
    fi
    command -v rigctld >/dev/null 2>&1 || echo "   let op: BoltSimBridge heeft Hamlib nodig: sudo apt install libhamlib-utils"
    cp "$SIM"/LEES-MIJ*.md "$CONTEST/iconen/boltsimbridge.png" "$out/"
  else
    cp "$SIM"/BoltTRXsim*.md "$CONTEST/iconen/bolttrxsim.png" "$out/"
  fi
  cp "$SIM/THIRD-PARTY-NOTICES.txt" "$REPO_DIR/LICENSE" "$out/"
  deploy "$app" "$stamp"
done

# ── snelkoppelingen: menu en bureaublad ───────────────────────────────────
install -m 755 "$REPO_DIR/scripts/linux/snelkoppelingen.sh" "$INSTALL_DIR/snelkoppelingen.sh"
if [[ $ENGINE_ONLY -eq 0 ]]; then
  echo "── snelkoppelingen"
  # shellcheck disable=SC2086
  "$INSTALL_DIR/snelkoppelingen.sh" --dir "$INSTALL_DIR" $DESKTOP_ARG || echo "   snelkoppelingen niet gemaakt"
fi

echo
echo "Klaar.$(if wants BoltStation; then echo " Starten: $INSTALL_DIR/start.sh of via het menu."; fi)"
[[ ${#SKIPPED[@]} -eq 0 ]] || { echo "Niet geïnstalleerd (zie de meldingen hierboven): ${SKIPPED[*]}"; exit 1; }
