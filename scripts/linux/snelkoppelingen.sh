#!/usr/bin/env bash
# Snelkoppelingen voor BoltStation en de BoltContestSuite (Linux).
#
#   ./snelkoppelingen.sh [--dir MAP] [--geen-bureaublad] [--verwijder]
#
# Zoekt in de BoltStation-map (standaard: de map van dit script, anders ~/BoltStation of
# /opt/boltstation) naar BoltStation en de contest-programma's die je ernaast hebt uitgepakt:
#   <map>/start.sh                BoltStation
#   <map>/not1mm/not1mm           Not1MM
#   <map>/renfield/renfield       Renfield (terminalprogramma: start in een terminalvenster)
#   <map>/boltcluster/boltcluster BoltCluster
#   <map>/BoltSimBridge/BoltSimBridge en <map>/BoltTRXsim/BoltTRXsim (ook in een terminalvenster)
# (de contest-mappen mogen ook naast de BoltStation-map staan).
#
# Maakt een menu-item per gevonden programma plus BoltContest, BoltMMContest en BoltTest (meer
# programma's in één keer; wat al draait wordt niet nog eens gestart), en dezelfde snelkoppelingen op
# het bureaublad. Alles in je eigen profiel, geen sudo nodig. Opnieuw draaien mag altijd.
set -euo pipefail

DIR=""
DESKTOP_TOO=1
REMOVE=0
while [[ $# -gt 0 ]]; do
  case $1 in
    --dir) DIR="$2"; shift 2 ;;
    --geen-bureaublad|--no-desktop) DESKTOP_TOO=0; shift ;;
    --verwijder|--remove) REMOVE=1; shift ;;
    -h|--help) sed -n '2,17p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Onbekend argument: $1"; exit 1 ;;
  esac
done

APPS_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
ICON_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/icons"
BIN_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/boltstation"
DESKTOP_DIR="$(xdg-user-dir DESKTOP 2>/dev/null || true)"
[[ -n "$DESKTOP_DIR" && "$DESKTOP_DIR" != "$HOME" ]] || DESKTOP_DIR="$HOME/Desktop"
IDS=(boltstation boltcontest-start boltcontest-mm boltcontest-test boltcontest-not1mm boltcontest-renfield boltcontest-renfield-n1mm boltcontest-boltcluster boltcontest-boltsimbridge boltcontest-bolttrxsim)

if [[ $REMOVE -eq 1 ]]; then
  for id in "${IDS[@]}"; do rm -f "$APPS_DIR/$id.desktop" "$DESKTOP_DIR/$id.desktop"; done
  rm -f "$BIN_DIR/contest-start.sh" "$BIN_DIR"/{renfield,boltsimbridge,bolttrxsim}-terminal.sh
  rm -f "$ICON_DIR"/boltcontest-{not1mm.png,renfield.png,renfield.svg,boltcluster.png,boltsimbridge.png,bolttrxsim.png}
  command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database -q "$APPS_DIR" || true
  echo "Snelkoppelingen verwijderd."
  exit 0
fi

# ── BoltStation-map zoeken ────────────────────────────────────────────────
if [[ -z "$DIR" ]]; then
  here="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
  # uit het pakket van Not1MM-plus of Renfield-plus: de map erboven is de gezamenlijke map
  if [[ -f "$here/not1mm-plus" || -f "$here/renfield-plus" ]]; then
    here="$(dirname "$here")"
    [[ ! -x "$here/start.sh" && -x "$here/BoltStation/start.sh" ]] && here="$here/BoltStation"
  fi
  for d in "$here" "$HOME/BoltStation" "$HOME/boltstation" /opt/boltstation /opt/BoltStation; do
    if [[ -x "$d/start.sh" || -d "$d/not1mm" || -d "$d/not1mm-plus" || -d "$d/renfield" || -d "$d/renfield-plus" || -d "$d/boltcluster" || -d "$d/BoltSimBridge" || -d "$d/BoltTRXsim" ]]; then DIR="$d"; break; fi
  done
  [[ -n "$DIR" ]] || { echo "FOUT: geen BoltStation-map gevonden. Geef hem op met --dir MAP."; exit 1; }
fi
DIR="$(cd "$DIR" && pwd)"
PARENT="$(dirname "$DIR")"

# programma zoeken in <map>/<app>/<app> of <map>/../<app>/<app>;
# Not1MM en Renfield heten in de suite ook not1mm-plus / renfield-plus: beide namen accepteren.
find_app() {
  local app="$1" base d e
  for base in "$DIR" "$PARENT"; do
    for d in "$app-plus" "$app"; do
      for e in "$app-plus" "$app"; do
        [[ -x "$base/$d/$e" && -f "$base/$d/$e" ]] && { echo "$base/$d/$e"; return 0; }
      done
    done
  done
  return 1
}

BS=""; [[ -x "$DIR/start.sh" ]] && BS="$DIR/start.sh"
N1="$(find_app not1mm || true)"
RF="$(find_app renfield || true)"
BC="$(find_app boltcluster || true)"
SB="$(find_app BoltSimBridge || true)"
TS="$(find_app BoltTRXsim || true)"
[[ -n "$BS$N1$RF$BC$SB$TS" ]] || { echo "FOUT: geen BoltStation of contest-programma's gevonden in $DIR"; exit 1; }

echo "BoltStation-map: $DIR"
mkdir -p "$APPS_DIR" "$ICON_DIR" "$BIN_DIR"

# ── iconen ────────────────────────────────────────────────────────────────
ICON_BS="boltstation"
if [[ -f "$DIR/frontend/boltstation.png" ]]; then cp "$DIR/frontend/boltstation.png" "$ICON_DIR/boltstation.png"
elif [[ ! -f "$ICON_DIR/boltstation.png" ]]; then ICON_BS="radio"; fi
# app_icon <app> <programma> <terugval> <bestand>...: eerste gevonden bestand in de programmamap
app_icon() {
  local app="$1" dir f; dir="$(dirname "$2")"
  if [[ -n "$2" ]]; then
    for f in "${@:4}"; do
      [[ -f "$dir/$f" ]] || continue
      cp "$dir/$f" "$ICON_DIR/boltcontest-$app.${f##*.}"; echo "$ICON_DIR/boltcontest-$app.${f##*.}"; return
    done
  fi
  echo "$3"
}
# de laatste bestanden horen bij oudere pakketten, van voor de eigen iconen
ICON_N1="$(app_icon not1mm "$N1" audio-input-microphone not1mm-plus.png _internal/not1mm/data/k6gte.not1mm-128.png)"
ICON_RF="$(app_icon renfield "$RF" utilities-terminal renfield-plus.png renfield.svg)"
ICON_BC="$(app_icon boltcluster "$BC" network-wireless boltcluster.png)"
ICON_SB="$(app_icon boltsimbridge "$SB" network-wireless boltsimbridge.png)"
ICON_TS="$(app_icon bolttrxsim "$TS" network-wireless bolttrxsim.png)"

# ── hulpscripts ───────────────────────────────────────────────────────────
# Renfield, BoltSimBridge en BoltTRXsim draaien in een terminalvenster: Renfield is een terminalprogramma,
# de andere twee sluit je door het venster te sluiten. "Terminal=true" in een .desktop-bestand werkt niet
# op elke desktop, dus kiezen we zelf een terminal. Bij een fout blijft het venster open.
write_terminal() {   # write_terminal <bestand> <naam> <programma>
  cat > "$BIN_DIR/$1" <<EOF
#!/usr/bin/env bash
# $2 in een terminalvenster (gemaakt door snelkoppelingen.sh)
APP="$3"
if [[ "\${1:-}" == --binnen ]]; then
  shift; cd "\$(dirname "\$APP")"; "\$APP" "\$@"; code=\$?
  if [[ \$code -ne 0 ]]; then echo; echo "$2 stopte met code \$code."; read -rp "Enter om te sluiten " _; fi
  exit \$code
fi
self="\$(readlink -f "\$0")"
for t in x-terminal-emulator gnome-terminal konsole xfce4-terminal mate-terminal lxterminal qterminal kitty alacritty foot xterm; do
  command -v "\$t" >/dev/null 2>&1 || continue
  case \$t in
    gnome-terminal) exec gnome-terminal --title="$2" -- "\$self" --binnen "\$@" ;;
    xfce4-terminal) exec xfce4-terminal --title="$2" -x "\$self" --binnen "\$@" ;;
    kitty|foot)     exec "\$t" "\$self" --binnen "\$@" ;;
    *)              exec "\$t" -e "\$self" --binnen "\$@" ;;
  esac
done
notify-send "$2" "Geen terminalprogramma gevonden (bv. sudo apt install xterm)" 2>/dev/null || true
exit 1
EOF
  chmod +x "$BIN_DIR/$1"
}
[[ -n "$RF" ]] && write_terminal renfield-terminal.sh Renfield-plus "$RF"
[[ -n "$SB" ]] && write_terminal boltsimbridge-terminal.sh BoltSimBridge "$SB"
[[ -n "$TS" ]] && write_terminal bolttrxsim-terminal.sh BoltTRXsim "$TS"

# Meer programma's in één keer, telkens in de volgorde waarin ze elkaar nodig hebben:
#   BoltContest    BoltStation, BoltCluster, Not1MM-plus
#   BoltMMContest  eerst Renfield-plus (webscherm en monitor), dan BoltContest
#   BoltTest       eerst BoltTRXsim en BoltSimBridge, dan BoltMMContest
# Controle op de procesnaam (pgrep -x), niet op de opdrachtregel: pkill/pgrep -f raakt ook dit script.
PORT="$(grep -o '"port": *[0-9]*' "$DIR/config/engine.json" 2>/dev/null | grep -o '[0-9]*$' || true)"
cat > "$BIN_DIR/contest-start.sh" <<EOF
#!/usr/bin/env bash
# BoltContest, BoltMMContest (mm) en BoltTest (test) starten (gemaakt door snelkoppelingen.sh)
BS="$BS"; BC="$BC"; N1="$N1"; RF="$RF"; SB="$SB"; TS="$TS"; BIN="$BIN_DIR"
start_app() {   # start_app <procesnaam> <programma> <wat starten> [argumenten]
  [[ -n "\$2" && -x "\$2" ]] || return 1
  pgrep -x "\$1" >/dev/null && return 1
  (cd "\$(dirname "\$2")" && setsid "\${@:3}" >/dev/null 2>&1 < /dev/null &)
}
wacht() {   # max. 20 s tot de poort luistert, anders vinden de volgende programma's hem niet
  for _ in \$(seq 20); do
    (exec 3<>"/dev/tcp/127.0.0.1/\$1") 2>/dev/null && break
    sleep 1
  done
}
renfield() {   # Renfield draait pas als zijn webpagina open is; daarna pas is de monitor er
  start_app "\$(basename "\$RF")" "\$RF" "\$BIN/renfield-terminal.sh" --web 127.0.0.1 8000 --monitor 0.0.0.0 8100 || return 0
  wacht 8000
  setsid xdg-open http://127.0.0.1:8000/ >/dev/null 2>&1 &
  wacht 8100
  setsid xdg-open http://127.0.0.1:8100/ >/dev/null 2>&1 &
}
if [[ "\${1:-}" == test ]]; then
  start_app BoltTRXsim "\$TS" "\$BIN/bolttrxsim-terminal.sh" && wacht 4061
  start_app BoltSimBridge "\$SB" "\$BIN/boltsimbridge-terminal.sh" --start && wacht 4060
fi
[[ "\${1:-}" == test || "\${1:-}" == mm ]] && renfield
start_app BoltStation "\$BS" "\$BS" && wacht ${PORT:-4040}
start_app boltcluster "\$BC" "\$BC"
start_app "\$(basename "\$N1")" "\$N1" "\$N1"
exit 0
EOF
chmod +x "$BIN_DIR/contest-start.sh"

# ── .desktop-bestanden ────────────────────────────────────────────────────
made=()
write_desktop() {   # write_desktop <id> <naam> <omschrijving> <exec> <icoon> <werkmap> [argumenten]
  local id="$1" f="$APPS_DIR/$1.desktop"
  cat > "$f" <<EOF
[Desktop Entry]
Type=Application
Name=$2
Comment=$3
Exec="$4"${7:+ $7}
Path=$6
Icon=$5
Categories=HamRadio;Network;
Terminal=false
StartupNotify=true
EOF
  chmod +x "$f"
  made+=("$id")
  echo "   menu: $2"
}

[[ -n "$BS" ]] && write_desktop boltstation "BoltStation" "Hermes-Lite 2 bediening" "$BS" "$ICON_BS" "$DIR"
programs=0; for p in "$BS" "$BC" "$N1"; do [[ -n "$p" ]] && programs=$((programs + 1)); done
START="$BIN_DIR/contest-start.sh"
if [[ $programs -ge 2 ]]; then   # met één programma valt er niets samen te starten
  write_desktop boltcontest-start "BoltContest" "BoltStation, BoltCluster en Not1MM-plus in één keer" "$START" "$ICON_BS" "$DIR" contest
fi
if [[ -n "$RF" && $programs -ge 1 ]]; then
  write_desktop boltcontest-mm "BoltMMContest" "Multi-op: Renfield-plus (web en monitor), BoltStation, BoltCluster en Not1MM-plus" "$START" "$ICON_RF" "$DIR" mm
fi
if [[ -n "$SB$TS" && $programs -ge 1 ]]; then
  ICON_TEST="$ICON_TS"; [[ -n "$TS" ]] || ICON_TEST="$ICON_SB"
  write_desktop boltcontest-test "BoltTest" "Alle programma's in de juiste volgorde, met BoltTRXsim en BoltSimBridge" "$START" "$ICON_TEST" "$DIR" test
fi
[[ -n "$N1" ]] && write_desktop boltcontest-not1mm "Not1MM-plus" "Contestlogger (BoltStation-build)" "$N1" "$ICON_N1" "$(dirname "$N1")"
[[ -n "$RF" ]] && write_desktop boltcontest-renfield "Renfield-plus" "Multi-op logserver (Renfield met BoltStation-verbeteringen)" "$BIN_DIR/renfield-terminal.sh" "$ICON_RF" "$(dirname "$RF")"
[[ -n "$RF" ]] && write_desktop boltcontest-renfield-n1mm "Renfield-plus (N1MM)" "Contest-monitor voor een N1MM Logger+-netwerk" "$BIN_DIR/renfield-terminal.sh" "$ICON_RF" "$(dirname "$RF")" "--n1mm --monitor 0.0.0.0 8100"
[[ -n "$BC" ]] && write_desktop boltcontest-boltcluster "BoltCluster" "DX-spots naar BoltStation en Not1MM-plus" "$BC" "$ICON_BC" "$(dirname "$BC")"
[[ -n "$SB" ]] && write_desktop boltcontest-boltsimbridge "BoltSimBridge" "Een andere radio dan de HL2 in BoltStation, via Hamlib" "$BIN_DIR/boltsimbridge-terminal.sh" "$ICON_SB" "$(dirname "$SB")"
[[ -n "$TS" ]] && write_desktop boltcontest-bolttrxsim "BoltTRXsim" "Radiosimulator om BoltSimBridge te testen" "$BIN_DIR/bolttrxsim-terminal.sh" "$ICON_TS" "$(dirname "$TS")"

command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database -q "$APPS_DIR" || true

if [[ $DESKTOP_TOO -eq 1 ]]; then
  if mkdir -p "$DESKTOP_DIR" 2>/dev/null; then
    for id in "${made[@]}"; do
      [[ "$id" == boltcontest-renfield-n1mm ]] && continue   # alleen in het menu
      cp "$APPS_DIR/$id.desktop" "$DESKTOP_DIR/$id.desktop"
      chmod +x "$DESKTOP_DIR/$id.desktop"
      # GNOME/Nautilus en XFCE starten een bureaublad-snelkoppeling pas als hij "vertrouwd" is
      gio set "$DESKTOP_DIR/$id.desktop" metadata::trusted true 2>/dev/null || true
    done
    echo "   ook op het bureaublad: $DESKTOP_DIR"
  fi
fi

[[ -z "$N1" ]] && echo "   (Not1MM-plus niet gevonden: pak not1mm-plus-…-linux-x64.tar.gz uit in $DIR of ernaast)"
[[ -z "$RF" ]] && echo "   (Renfield-plus niet gevonden: pak renfield-plus-…-linux-x64.tar.gz uit in $DIR of ernaast)"
[[ -z "$BC" ]] && echo "   (BoltCluster niet gevonden: pak boltcluster-…-linux-x64.tar.gz uit in $DIR of ernaast)"
echo "Klaar. Verwijderen: $0 --verwijder"
