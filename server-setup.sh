#!/usr/bin/env bash
# 🌲 BVGC bot — one-command setup for a Linux server (Google Cloud e2-micro, Oracle Cloud, Raspberry Pi…)
#
#   1. Upload roblox-bot.zip and this file to your home folder on the server
#      (optional: also a bvgc-backup-….zip from /backup to bring your existing data across)
#   2. Run:   bash server-setup.sh
#
# Run it again any time to update the bot: upload the new roblox-bot.zip first. Your token and data are kept.
set -euo pipefail

APP="$HOME/bvgc-bot"
DATA="$HOME/bvgc-data"
ZIP="${1:-$HOME/roblox-bot.zip}"
say() { printf '\n\033[1;32m▶ %s\033[0m\n' "$1"; }

[ -f "$ZIP" ] || { echo "❌ Can't find $ZIP — upload roblox-bot.zip to your home folder first."; exit 1; }

# 1. Small servers (1 GB RAM) need swap space so npm install doesn't run out of memory
if [ ! -f /swapfile ] && [ "$(free -m | awk '/Mem:/ {print $2}')" -lt 2000 ]; then
  say "Adding 1 GB of swap space"
  sudo fallocate -l 1G /swapfile || sudo dd if=/dev/zero of=/swapfile bs=1M count=1024
  sudo chmod 600 /swapfile && sudo mkswap /swapfile >/dev/null && sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

# 2. Node.js 20 + unzip
if ! command -v node >/dev/null || [ "$(node -v | cut -d. -f1 | tr -d v)" -lt 18 ]; then
  say "Installing Node.js 20"
  sudo apt-get update -y
  sudo apt-get install -y ca-certificates curl gnupg unzip
  curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
command -v unzip >/dev/null || sudo apt-get install -y unzip

# 3. pm2 keeps the bot running and starts it when the server reboots
command -v pm2 >/dev/null || { say "Installing pm2"; sudo npm install -g pm2; }

# 4. Unpack the bot (your .env is kept)
say "Unpacking the bot"
mkdir -p "$APP" "$DATA"
[ -f "$APP/.env" ] && cp "$APP/.env" /tmp/bvgc.env
unzip -oq "$ZIP" -d "$APP"
[ -f /tmp/bvgc.env ] && mv /tmp/bvgc.env "$APP/.env"

# 5. Bring existing data across from a /backup zip (only if this server has no data yet)
BACKUP="$(ls -t "$HOME"/bvgc-backup-*.zip 2>/dev/null | head -1 || true)"
if [ -n "$BACKUP" ] && [ ! -f "$DATA/data.json" ]; then
  say "Restoring your data from $(basename "$BACKUP")"
  for part in $(ls "$HOME"/bvgc-backup-*.zip); do unzip -oq "$part" -d "$DATA"; done
fi

# 6. Bot token
if ! grep -q '^TOKEN=.\+' "$APP/.env" 2>/dev/null; then
  say "Your bot token"
  echo "Discord Developer Portal → your app → Bot → Reset Token → copy it."
  read -rsp "Paste it here (it won't show) and press Enter: " TOKEN; echo
  printf 'TOKEN=%s\nDATA_DIR=%s\n' "$TOKEN" "$DATA" > "$APP/.env"
fi
grep -q '^DATA_DIR=' "$APP/.env" || echo "DATA_DIR=$DATA" >> "$APP/.env"
chmod 600 "$APP/.env"

# 7. Install and start
say "Installing the bot"
cd "$APP"
npm install --omit=dev --no-audit --no-fund
say "Starting the bot"
pm2 startOrReload ecosystem.config.js --update-env
pm2 save
sudo env PATH="$PATH" "$(command -v pm2)" startup systemd -u "${USER:-$(whoami)}" --hp "$HOME" >/dev/null

sleep 5
pm2 status bvgc-bot
echo
echo "✅ Done! The bot runs 24/7 and starts by itself if the server reboots. You can close this window and turn your PC off."
echo "   Logs:     pm2 logs bvgc-bot        (Ctrl+C to leave)"
echo "   Restart:  pm2 restart bvgc-bot"
echo "   Data:     $DATA"
