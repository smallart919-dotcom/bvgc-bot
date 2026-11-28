# ☁️ Run the BVGC bot free, 24/7 — with your PC off

The bot runs on a small free server at **Google Cloud**. Your PC isn't needed at all once it's set up.
Takes about **20 minutes**, once.

> **You'll need:** a Google account and a **payment card**. Google uses the card to check you're a real person.
> The server we make is in Google's **Free Tier**, so it costs **£0** as long as you follow the steps below exactly.

---

## 0. Before you start (only if the bot is already running on your PC)
1. In Discord run **`/backup`** and download the zip file(s). This is all your data.
2. **Stop the bot on your PC.** Two copies running with the same token will fight each other.

## 1. Make a Google Cloud account
1. Go to **https://cloud.google.com/free** → **Get started for free**.
2. Sign in, accept the terms, and add your card.
3. **Yes, it makes you start a "Free Trial" — that's normal.** It's the only way to sign up, and the free server works during it. You won't be charged during the trial.
4. **Recommended:** straight away go to **Billing** → **Upgrade** / **Activate full account**. The server stays free (Free Tier), and you don't have to remember the 90-day deadline in step 4.

*Stuck going round in circles on the trial page? It's usually the card check — try another card, another browser, or turn off your ad blocker.*

## 2. Create the free server
1. Open the **Console** → menu ☰ → **Compute Engine → VM instances**. Click **Enable** if it asks (takes a minute).
2. Click **Create instance** and set **exactly** this — these are what keep it free:

| Setting | Choose |
|---|---|
| Name | `bvgc-bot` |
| Region | **us-central1 (Iowa)**, **us-west1 (Oregon)** or **us-east1 (South Carolina)** — only these are free |
| Machine type | Series **E2** → **e2-micro** |
| Boot disk → Change | Operating system **Debian** (latest) · Boot disk type **Standard persistent disk** · Size **30 GB** |
| Firewall | Leave everything **unticked** — the bot doesn't need any open ports |

3. Click **Create**.
   *The page shows a monthly price estimate. Ignore it — the Free Tier discount is taken off your bill automatically.*

## 3. Put the bot on it
1. In the VM list, click **SSH** next to `bvgc-bot`. A black terminal window opens in your browser.
2. In that window click **Upload file** (at the top) and upload:
   - `roblox-bot.zip`
   - `server-setup.sh`
   - your `bvgc-backup-….zip` file(s) from step 0, if you have them
3. Type this and press Enter:
   ```
   bash server-setup.sh
   ```
4. When it asks, paste your **bot token** and press Enter.
5. Wait for **✅ Done!** (about 3–5 minutes).

**That's it. You can close everything and turn your PC off.** The bot runs 24/7 and restarts by itself if anything goes wrong or the server reboots.

## 4. ⚠️ Keep it free — do these two things
1. **Before your 90-day free trial ends** (skip this if you already did it in step 1), go to **Billing** and click **Upgrade** (or **Activate full account**).
   If you don't, Google **stops and then deletes** the server when the trial ends. Upgrading doesn't cost anything — the Free Tier keeps it at £0.
2. **Set a budget alert** so you'd know straight away if anything ever cost money:
   **Billing → Budgets & alerts → Create budget** → amount **£1** → alerts at 50% and 100%.

Don't create a second server, add GPUs, or change the disk type — those aren't free.

---

## Everyday use
Open the server with the **SSH** button, then:

| To… | Type |
|---|---|
| See what the bot is doing | `pm2 logs bvgc-bot` (Ctrl+C to stop watching) |
| Restart it | `pm2 restart bvgc-bot` |
| Check it's running | `pm2 status` |

### Updating the bot
1. SSH in → **Upload file** → the new `roblox-bot.zip`.
2. Type `bash server-setup.sh`. Your token and all your data are kept.

### Backups
- The bot posts a **backup zip to your #checkflight-settings channel every week**. Download one now and then.
- `/backup` gives you one any time.
- To move to another server: upload the backup zip with `server-setup.sh` and it restores everything automatically.

---

## Other free options
| Option | Good | Watch out for |
|---|---|---|
| **Oracle Cloud** Always Free | Bigger free server | Oracle can reclaim "idle" free servers, and a Discord bot uses very little CPU, so it may get shut down. Needs a card. `server-setup.sh` works there too (choose Ubuntu). |
| **Free Discord bot hosts** | No card needed | Check the files survive restarts (or you lose records), and whether you must renew it every few days. Use `/backup` often. |
| **Raspberry Pi at home** | Yours, no account needed | Costs money once, and needs to stay on and online. `server-setup.sh` works on Raspberry Pi OS. |
