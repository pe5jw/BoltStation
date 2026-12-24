#!/usr/bin/env bash
# BoltStation starten (Linux-pakket). BoltStation start de engine zelf (en stopt hem bij afsluiten).
#
# Eerst wordt gecontroleerd of de bibliotheken die de app nodig heeft er zijn. Ontbreekt er
# iets en is er apt (Debian, Ubuntu, Raspberry Pi OS, Mint), dan worden de pakketten
# geïnstalleerd (vraagt om je wachtwoord via sudo, of pkexec als er geen terminal is).
# Overslaan: BOLTSTATION_NO_DEPCHECK=1 ./start.sh
cd "$(dirname "$(readlink -f "$0")")"

# Audio: de engine heeft miniaudio ingebouwd (geen PortAudio nodig); die gebruikt PulseAudio/
# PipeWire (libpulse0) of anders ALSA (libasound2). Tray-icoon: libayatana-appindicator3-1.
# bibliotheek  |  pakketnamen (eerste die apt kent wordt gebruikt)  |  verplicht?
DEPS=(
  "libwebkit2gtk-4.1.so.0|libwebkit2gtk-4.1-0|ja"
  "libgtk-3.so.0|libgtk-3-0t64 libgtk-3-0|ja"
  "libasound.so.2|libasound2t64 libasound2|ja"
  "libayatana-appindicator3.so.1|libayatana-appindicator3-1|nee"
  "libpulse.so.0|libpulse0|nee"
)

have_lib() {
  local lib="$1"
  if command -v ldconfig >/dev/null 2>&1 || [ -x /sbin/ldconfig ]; then
    { ldconfig -p 2>/dev/null || /sbin/ldconfig -p 2>/dev/null; } | grep -q "[[:space:]]$lib " && return 0
  fi
  # terugval: de gebruikelijke mappen doorzoeken
  for d in /usr/lib/x86_64-linux-gnu /usr/lib/aarch64-linux-gnu /usr/lib64 /usr/lib /lib/x86_64-linux-gnu; do
    [ -e "$d/$lib" ] && return 0
  done
  return 1
}

pick_pkg() {
  local p
  for p in $1; do
    if apt-cache show "$p" >/dev/null 2>&1; then echo "$p"; return 0; fi
  done
  echo "${1%% *}"
}

depcheck() {
  [ "${BOLTSTATION_NO_DEPCHECK:-0}" = 1 ] && return 0
  local missing=() names=() required_missing=0 entry lib pkgs req
  for entry in "${DEPS[@]}"; do
    IFS='|' read -r lib pkgs req <<<"$entry"
    have_lib "$lib" && continue
    names+=("$lib")
    missing+=("$pkgs|$req")
    [ "$req" = ja ] && required_missing=1
  done
  [ ${#missing[@]} -eq 0 ] && return 0

  echo "BoltStation: ontbrekende bibliotheken: ${names[*]}"
  if ! command -v apt-get >/dev/null 2>&1; then
    echo "Geen apt gevonden. Installeer met je pakketbeheerder: WebKitGTK 4.1, GTK 3, ALSA en (voor het tray-icoon) libayatana-appindicator3."
    [ $required_missing = 1 ] && exit 1
    return 0
  fi
  local install=() m
  for m in "${missing[@]}"; do install+=("$(pick_pkg "${m%%|*}")"); done
  echo "Installeren: ${install[*]}"
  local cmd=(apt-get install -y "${install[@]}")
  if [ "$(id -u)" = 0 ]; then
    "${cmd[@]}"
  elif [ -t 0 ] && command -v sudo >/dev/null 2>&1; then
    sudo "${cmd[@]}"
  elif command -v pkexec >/dev/null 2>&1; then
    pkexec "${cmd[@]}"
  else
    echo "Kan niet installeren zonder terminal. Draai: sudo apt-get install ${install[*]}"
    false
  fi
  local rc=$?
  if [ $rc -ne 0 ]; then
    echo "Installeren mislukt (code $rc). Handmatig: sudo apt-get update && sudo apt-get install ${install[*]}"
    [ $required_missing = 1 ] && exit 1
  fi
}

depcheck
exec frontend/BoltStation "$@"
