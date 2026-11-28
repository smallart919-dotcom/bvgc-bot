# 🆓 Run the BVGC bot free, 24/7 — no card needed

Pick **one**:

| Option | Cost | Card? | The catch | Best if… |
|---|---|---|---|---|
| **A. Old Android phone** | Free forever | No | The phone stays plugged in at home on Wi-Fi | You have a spare Android phone |
| **B. bot-hosting.net** | Free | No | Press **Renew** every **4 days** (the bot reminds you) | You don't have a spare phone |
| **C. Kerit Cloud** | Free | No | Press **Renew** every **week** (the bot reminds you) | B doesn't work for you |
| Google Cloud ([HOSTING.md](HOSTING.md)) | Free | **Yes** | Needs a card to sign up | You can use a card |

**Before you move the bot anywhere:** run `/backup` in Discord and download the zip, then **stop the bot on your PC**. Two copies running with the same token will fight each other.

---

## A. 📱 An old Android phone (recommended — nothing to renew, ever)
Any Android phone from the last few years works. The bot needs about 150 MB of memory.

1. On the phone, install **Termux** and **Termux:Boot** (get them from **F-Droid** — the version Termux recommends).
2. Copy these into the phone's **Downloads** folder:
   - `roblox-bot.zip`
   - `android-start.sh`
   - your `bvgc-backup-….zip`, if you have one
3. Open **Termux** and type:
   ```
   termux-setup-storage
   ```
   Tap **Allow**.
4. Then type:
   ```
   bash ~/storage/downloads/android-start.sh
   ```
   Paste your bot token when it asks. Wait for **✅**.
5. Open the **Termux:Boot** app once, so the bot starts by itself if the phone restarts.
6. Phone **Settings → Apps → Termux → Battery → Unrestricted** (or "Don't optimise"), so Android doesn't put it to sleep.
7. Leave the phone **plugged in** and on **Wi-Fi**. Don't swipe Termux closed.

**Done — turn your PC off.** To see what it's doing: open Termux and type `tail -f ~/bvgc-bot.log`.
To update: put the new `roblox-bot.zip` in Downloads and run step 4 again.

---

## B. 🌐 bot-hosting.net (free, no card)
They give you 256 MB of memory, which is enough for this bot. *The site's buttons may be named a little differently from below.*

1. Go to **https://bot-hosting.net** and sign up / log in.
2. Create a **free** server / deployment and choose **Node.js** — the newest version offered (it must be **18 or newer**).
3. Upload **`roblox-bot.zip`** (use "upload archive", or the file manager: Upload, then Unarchive). The files must end up in the **main folder**, not inside a sub-folder.
4. Add your settings. Either use **Variables** (mark `TOKEN` as secret), or create a file called **`.env`** in the file manager:
   ```
   TOKEN=your-bot-token
   RENEW_EVERY_DAYS=4
   RENEW_URL=https://bot-hosting.net/panel
   ```
5. Set the start file to **`index.js`**, then press **Start**. The console should say **`✈️ … is online`**.
6. Restoring your data: upload your `bvgc-backup-….zip` into the main folder too, and unarchive it there. Do this **before** step 5.

**Every 4 days:** the bot posts **⏰ Renew the bot's hosting** in `#checkflight-settings`. Open the panel, press **Renew**, then press **✅ I've renewed it**.

---

## C. ☁️ Kerit Cloud (free, no card)
The same steps as **B**, at **https://kerit.cloud**. In your `.env`, put `RENEW_EVERY_DAYS=7` and `RENEW_URL=` the address of your Kerit panel.

---

## Keeping your records safe on a free host
- The bot posts a **backup zip to `#checkflight-settings` every week**. Download one now and then.
- Run **`/backup`** before any big change, or before moving the bot.
- Free hosts have little disk space, so the bot keeps the **last 10 versions** of each log book and progress book. Set `KEEP_VERSIONS=` in `.env` to change that.

## If the bot goes offline
| Check | Fix |
|---|---|
| Free host: did the renewal lapse? | Renew in the panel, then press Start |
| Phone: battery saver or Termux closed? | Set Termux battery to **Unrestricted**, open Termux, run step 4 again |
| Console says "Used disallowed intents" | Turn on **Server Members Intent** in the Discord Developer Portal |
| Console says out of memory | Restart it. If it keeps happening, the phone option has more memory |
