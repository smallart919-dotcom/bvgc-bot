#!/data/data/com.termux/files/usr/bin/bash
# 🌲 BVGC bot on an old Android phone (Termux) — free forever, no account, nothing to renew.
#
#   1. Put roblox-bot.zip and this file in the phone's Downloads folder
#      (optional: also a bvgc-backup-….zip from /backup to bring your data across)
#   2. In Termux run:   termux-setup-storage        (tap Allow)
#   3. Then run:        bash ~/storage/downloads/android-start.sh
#
# Run it again to update the bot (put the new roblox-bot.zip in Downloads first). Your token and data are kept.
set -eu

DL="$HOME/storage/downloads"
APP="$HOME/bvgc-bot"
DATA="$HOME/bvgc-data"
ZIP="${1:-$DL/roblox-bot.zip}"
say() { printf '\n\033[1;32m▶ %s\033[0m\n' "$1"; }

[ -d "$DL" ] || { echo "❌ Run  termux-setup-storage  first and tap Allow."; exit 1; }
[ -f "$ZIP" ] || { echo "❌ Can't find roblox-bot.zip in Downloads."; exit 1; }

say "Installing Node.js (first time takes a few minutes)"
pkg update -y >/dev/null 2>&1 || true
command -v node >/dev/null || pkg install -y nodejs-lts || pkg install -y nodejs
command -v unzip >/dev/null || pkg install -y unzip
command -v termux-wake-lock >/dev/null || pkg install -y termux-api >/dev/null 2>&1 || true

say "Unpacking the bot"
mkdir -p "$APP" "$DATA"
[ -f "$APP/.env" ] && cp "$APP/.env" "$PREFIX/tmp/bvgc.env"
unzip -oq "$ZIP" -d "$APP"
[ -f "$PREFIX/tmp/bvgc.env" ] && mv "$PREFIX/tmp/bvgc.env" "$APP/.env"

if [ ! -f "$DATA/data.json" ] && ls "$DL"/bvgc-backup-*.zip >/dev/null 2>&1; then
  say "Restoring your data from the backup"
  for part in "$DL"/bvgc-backup-*.zip; do unzip -oq "$part" -d "$DATA"; done
fi

if ! grep -q '^TOKEN=.\+' "$APP/.env" 2>/dev/null; then
  say "Your bot token"
  read -rsp "Paste it here (it won't show) and press Enter: " TOKEN; echo
  printf 'TOKEN=%s\nDATA_DIR=%s\n' "$TOKEN" "$DATA" > "$APP/.env"
fi
grep -q '^DATA_DIR=' "$APP/.env" || echo "DATA_DIR=$DATA" >> "$APP/.env"
chmod 600 "$APP/.env"

say "Installing the bot"
cd "$APP" && npm install --omit=dev --no-audit --no-fund

# a tiny runner that restarts the bot if it ever stops, and keeps the phone awake
cat > "$APP/run.sh" <<'EOF'
#!/data/data/com.termux/files/usr/bin/bash
termux-wake-lock 2>/dev/null || true
cd "$HOME/bvgc-bot"
while true; do
  node index.js
  echo "Bot stopped — restarting in 5 seconds…"
  sleep 5
done
EOF
chmod +x "$APP/run.sh"

# start automatically when the phone turns on (needs the Termux:Boot app, opened once)
mkdir -p "$HOME/.termux/boot"
cat > "$HOME/.termux/boot/bvgc-bot" <<'EOF'
#!/data/data/com.termux/files/usr/bin/bash
nohup "$HOME/bvgc-bot/run.sh" > "$HOME/bvgc-bot.log" 2>&1 &
EOF
chmod +x "$HOME/.termux/boot/bvgc-bot"

say "Starting the bot"
pkill -f "bvgc-bot/run.sh" 2>/dev/null || true
pkill -f "node index.js" 2>/dev/null || true
nohup "$APP/run.sh" > "$HOME/bvgc-bot.log" 2>&1 &
sleep 8
tail -n 5 "$HOME/bvgc-bot.log" || true
echo
echo "✅ The bot is running on this phone. Keep it plugged in and on Wi-Fi."
echo "   See what it's doing:  tail -f ~/bvgc-bot.log      (Ctrl+C to stop watching)"
echo "   You can leave Termux in the background — just don't swipe it closed."
