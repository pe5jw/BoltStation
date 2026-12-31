#!/usr/bin/env bash
# Bouwt rtl_tcp (osmocom rtl-sdr) voor het pakket van BoltSimBridge: een map met het programma en de licenties, en
# daarnaast rtl_tcp-<versie>-source.tar.gz met de broncode en dit script, voor bij de release.
# Gebruik: scripts/rtl-sdr.sh <doelmap> [windows|linux]. De broncode is ongewijzigd; bij een nieuwe versie hoort een nieuwe sha256.
set -euo pipefail
hier=$(cd "$(dirname "$0")/.." && pwd)
doel=$1; soort=${2:-linux}
RTL=2.0.2 USB=1.0.27
mkdir -p "$doel/licenses"; doel=$(cd "$doel" && pwd)
haal() { curl -sSfL --retry 3 -o "$bronnen/$1" "$2"; echo "$3  $bronnen/$1" | sha256sum -c - >/dev/null; }
werk=$(mktemp -d); trap 'rm -rf "$werk"' EXIT
bronnen=$werk/rtl_tcp-$RTL-source; mkdir -p "$bronnen/scripts"

haal "rtl-sdr-$RTL.tar.gz" "https://codeload.github.com/osmocom/rtl-sdr/tar.gz/refs/tags/v$RTL" d69943eb32df742bc38a00ce6615e41250fd57851174e5ff916ec31e9e9e68e9
tar -xzf "$bronnen/rtl-sdr-$RTL.tar.gz" -C "$werk"
r=$werk/rtl-sdr-$RTL
cp "$r/COPYING" "$doel/licenses/rtl-sdr.txt"
cp "$0" "$bronnen/scripts/"; cp -r "$hier/licenses" "$bronnen/"
bron=("$r"/src/{rtl_tcp,librtlsdr,tuner_e4k,tuner_fc0012,tuner_fc0013,tuner_fc2580,tuner_r82xx,convenience/convenience}.c)

if [ "$soort" = windows ]; then
  # Alles in één exe, met libusb (LGPL) uit de officiële broncode
  CC=${CC:-gcc}
  haal "libusb-$USB.tar.bz2" "https://github.com/libusb/libusb/releases/download/v$USB/libusb-$USB.tar.bz2" ffaa41d741a8a3bee244ac8e54a72ea05bf2879663c098c82fc5757853441575
  tar -xjf "$bronnen/libusb-$USB.tar.bz2" -C "$werk"
  u=$werk/libusb-$USB
  cp "$u/COPYING" "$doel/licenses/libusb.txt"
  cp "$hier/licenses/winpthreads.txt" "$doel/licenses/"
  cat > "$u/libusb/config.h" <<'H'
#define DEFAULT_VISIBILITY
#define ENABLE_LOGGING 1
#define PLATFORM_WINDOWS 1
#define PRINTF_FORMAT(a, b) __attribute__ ((format (gnu_printf, a, b)))
#define _WIN32_WINNT 0x0601
H
  mkdir "$werk/o"
  (cd "$werk/o" && "$CC" -c -O2 -std=gnu11 -I"$u/libusb" "$u"/libusb/{core,descriptor,hotplug,io,strerror,sync}.c \
    "$u"/libusb/os/{events_windows,threads_windows,windows_common,windows_usbdk,windows_winusb}.c)
  "$CC" -O2 -std=gnu11 -w -static -Drtlsdr_STATIC -I"$r/include" -I"$r/src" -I"$u/libusb" -o "$doel/rtl_tcp.exe" \
    "${bron[@]}" "$r/src/getopt/getopt.c" "$werk"/o/*.o -lws2_32 -lole32 -lsetupapi -ladvapi32 -lpthread -s
else
  # libusb komt van het systeem. DETACH_KERNEL_DRIVER: de tv-driver van de kernel gaat vanzelf opzij
  # shellcheck disable=SC2046
  "${CC:-gcc}" -O2 -std=gnu11 -w -DDETACH_KERNEL_DRIVER=1 -I"$r/include" -I"$r/src" -o "$doel/rtl_tcp" \
    "${bron[@]}" $(pkg-config --cflags --libs libusb-1.0) -lpthread -s
  cp "$r/rtl-sdr.rules" "$doel/"
fi
tar -C "$werk" -czf "$doel/../rtl_tcp-$RTL-source.tar.gz" "$(basename "$bronnen")"
echo "rtl-sdr $RTL" > "$doel/VERSIE.txt"
[ "$soort" != windows ] || echo "libusb $USB" >> "$doel/VERSIE.txt"
