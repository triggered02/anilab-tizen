#!/usr/bin/env bash
# Run on a 64-bit Raspberry Pi OS (Lite is fine). Installs the Neko relay as a service.
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
if [ "$(uname -m)" != "aarch64" ]; then
  echo "This installer expects 64-bit Raspberry Pi OS (aarch64)."
  echo "Use a Pi 4/5 or install the 64-bit OS on a Pi Zero 2 W."
  exit 1
fi
sudo apt-get update
sudo apt-get install -y python3 python3-venv python3-pip curl
python3 -m venv "$DIR/venv"
"$DIR/venv/bin/pip" install --upgrade pip
"$DIR/venv/bin/pip" install -r "$DIR/requirements.txt"
sudo cp "$DIR/neko-proxy.service" /etc/systemd/system/neko-proxy.service
sudo sed -i "s|__DIR__|$DIR|g; s|__USER__|$USER|g" /etc/systemd/system/neko-proxy.service
sudo systemctl daemon-reload
sudo systemctl enable --now neko-proxy
sleep 2
curl -fsS http://127.0.0.1:8790/health && echo
echo "Neko relay installed. Set the TV proxy to http://$(hostname -I | awk '{print $1}'):8790"
