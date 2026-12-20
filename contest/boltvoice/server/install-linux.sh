#!/usr/bin/env bash
# BoltVoice op een Linux-server of -pc thuis (LAN).
#
#   bash contest/boltvoice/server/install-linux.sh [map]     (standaard ~/boltvoice)
#
# Maakt <map>/venv met PyTorch (CUDA als nvidia-smi er is, anders de processor-versie),
# Chatterbox en BoltVoice, en een systemd-gebruikersdienst. Daarna:
#   <map>/venv/bin/python -m boltvoice --set-password
#   systemctl --user enable --now boltvoice
# en in de browser: http://<server>:8076/
set -euo pipefail
src="$(cd "$(dirname "$0")/.." && pwd)"
dir="${1:-$HOME/boltvoice}"
py=""
for v in 3.11 3.12 3.10; do command -v "python$v" >/dev/null && { py="python$v"; break; }; done
[ -n "$py" ] || { echo "Python 3.10, 3.11 of 3.12 nodig (bv. apt install python3.11-venv)"; exit 1; }
mkdir -p "$dir"
[ -x "$dir/venv/bin/python" ] || "$py" -m venv "$dir/venv"
pip=("$dir/venv/bin/python" -m pip install -q --disable-pip-version-check)
"${pip[@]}" --upgrade pip
gpu_ok() {  # PyTorch 2.6: compute 5.0+ en 4 GB of meer
  command -v nvidia-smi >/dev/null || return 1
  nvidia-smi --query-gpu=compute_cap,memory.total --format=csv,noheader,nounits 2>/dev/null | head -1 |
    awk -F', *' '{ exit !($1 >= 5.0 && $2 >= 3500) }'
}
if gpu_ok; then
  echo "NVIDIA-kaart gevonden: PyTorch met CUDA"
  "${pip[@]}" torch==2.6.0 torchaudio==2.6.0
else
  echo "geen NVIDIA-kaart: PyTorch voor de processor (werkt, maar traag)"
  "${pip[@]}" torch==2.6.0 torchaudio==2.6.0 --index-url https://download.pytorch.org/whl/cpu
fi
echo "Chatterbox installeren (dit duurt even)"
"${pip[@]}" -r "$src/requirements.txt"
"${pip[@]}" --no-deps --force-reinstall "$src"
cp "$src/LEES-MIJ.md" "$dir/"

unit="$HOME/.config/systemd/user/boltvoice.service"
mkdir -p "$(dirname "$unit")"
cat > "$unit" <<UNIT
[Unit]
Description=BoltVoice (Chatterbox-spraak voor BoltStation)
After=network-online.target

[Service]
WorkingDirectory=$dir
Environment=BOLTVOICE_APP=$dir
ExecStart=$dir/venv/bin/python -m boltvoice --lan --no-browser --load
Restart=on-failure

[Install]
WantedBy=default.target
UNIT
systemctl --user daemon-reload 2>/dev/null || true
cat <<MSG

Klaar: $dir
1. Wachtwoord zetten:   $dir/venv/bin/python -m boltvoice --set-password
2. Starten:             systemctl --user enable --now boltvoice
   (blijft draaien zonder ingelogd te zijn: sudo loginctl enable-linger $USER)
3. Browser:             http://$(hostname -I 2>/dev/null | awk '{print $1}'):8076/
MSG
