# 🌲 Setting up the BVGC bot

About 15 minutes the first time.

## 1. Create the bot on Discord
1. Go to https://discord.com/developers/applications → **New Application** → call it **BVGC**.
2. **Bot** tab → **Reset Token** → copy the token. *Keep it secret — anyone with it controls your bot.*
3. Same tab → turn on **Server Members Intent** → Save.
4. **OAuth2 → URL Generator** → tick **bot** and **applications.commands** → under permissions tick **Administrator**.
5. Open the link at the bottom and add the bot to your server.
6. **Server Settings → Roles** → drag the bot's role **near the top** — above every role it gives out (licences, Daily Checks, Cleared for Solo, Needs Check Flight…) and above anyone it should moderate.

## 2. Put the bot on a computer
1. Install **Node.js 20 or newer** from https://nodejs.org (the LTS version).
2. Unzip the bot into a folder.
3. Rename `.env.example` to `.env`, open it and paste your token after `TOKEN=`.
4. In that folder run `npm install`, then `npm start`.
5. You should see `✈️ BVGC Bot#1234 is online`. The bot sets its profile picture and makes a private **#checkflight-settings** channel.

## 3. Set it up in Discord (once)
| Step | Where | What |
|---|---|---|
| 1 | **#checkflight-settings** | Panel 1: role given after a check flight, the time, the Needs Check Flight role, the log channel |
| 2 | **#checkflight-settings** | Panel 2: Daily Checks role, Cleared for Solo role, SPL role, check intervals |
| 3 | **#checkflight-settings** | Panel 3: check the licence roles, Committee Member and CFI all show ✅, and pick a mod log channel |
| 4 | any channel | `/checkflight` — posts the check flight panel |
| 5 | your rules channel | `/rules` |
| 6 | your support channel | `/ticket panel` |
| 7 | the category you want them in | `/guide setup` — creates the pilot and instructor guide channels with the PDFs |

Type `/help` any time to see what you can use.

## 4. Keep it running 24/7 — with your PC off
**👉 No card: follow [FREE-HOSTING.md](FREE-HOSTING.md)** — an old Android phone, or a free bot host.
**With a card: [HOSTING.md](HOSTING.md)** — a free Google Cloud server.

Running it on your own computer instead? It only works while that computer is on:
- **Windows:** double-click `start-windows.bat`.
- **Mac / Linux / Raspberry Pi:** `bash server-setup.sh` (or `pm2 start ecosystem.config.js`).

## 5. Your data — please back it up
| What | Where |
|---|---|
| Everything (settings, check flights, licences, tickets…) | `data.json` |
| Every version of every log book and progress book | `records/` |
| Daily automatic copies of data.json (last 30 days) | `backups/` |

The bot also **posts a backup zip to #checkflight-settings every week**, and `/backup` gives you one any time. Download one now and then. To move the bot, upload that zip with `server-setup.sh` and it restores everything.

Set `DATA_DIR=/some/folder` in `.env` if you want the data kept somewhere other than the bot's folder.

## 6. Updating the bot
1. Stop it (`pm2 stop bvgc-bot`, or close the window).
2. Replace the files with the new version — **keep `.env`, `data.json`, `records/` and `backups/`**.
3. `npm install`, then start it again.

## Troubleshooting
| Problem | Fix |
|---|---|
| Commands don't show up | Restart Discord (Ctrl+R). Check the bot was invited with **applications.commands**. |
| "Missing Permissions" / can't give a role | Drag the bot's role higher than that role in Server Settings → Roles. |
| Licence or Committee/CFI role shows ❌ | Check the role's name, then press 🔄 in settings panel 3. |
| Bot goes offline at night | The computer is sleeping. Turn off sleep, or use a cloud server. |
| "Used disallowed intents" on start | Turn on **Server Members Intent** (step 1.3). |
