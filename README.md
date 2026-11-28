# 🌲 British Virtual Gliding Club — Discord Bot

Check flights, daily checks, currency, log books, progress books, licences, tickets, moderation and server start-ups — in BVGC dark green.

**👉 Setting up: [SETUP.md](SETUP.md) · Free 24/7 with your PC off — no card: [FREE-HOSTING.md](FREE-HOSTING.md) · with a card: [HOSTING.md](HOSTING.md)**

## Commands
| Command | Who | What |
|---|---|---|
| `/help` | Everyone | What you can use |
| `/canfly [user]` | Everyone | 🟢 / 🟡 / 🔴 can this pilot fly solo? |
| `/logbook [student] [upload]` | Everyone gets their own · BI+ any + upload | The student's saved log book (Excel). Upload the edited file to save it |
| `/progressbook [student] [upload] [new]` | Everyone gets their own · BI+ any + upload | The student's saved progress book (Excel). Upload to save · `new` = new numbered book |
| `/checkflight` | Instructors | Posts the check flight panel (stays forever) |
| `/licence issue / revoke / view` | Instructors | SPL, TMG, IFP, BI, FI(S), FE(S), FI(C) |
| `/server startup` | Staff | Start-up post with banner, Join, 🙋 I'm flying, 🛑 Shut down |
| `/announce` · `/rules` | Staff | Announcement embed · rules embed (re-run to edit) |
| `/ticket panel / add / remove / close` | Anyone opens · Committee Member or CFI manage | Private ticket channels with transcripts |
| `/backup` | Manage Server | Zip of all data + records (also posted weekly to the settings channel) |
| `/guide setup` | Manage Server | 📘 pilot guide + 👨‍✈️ instructor guide channels with the PDFs |
| `/mod …` | Moderators | warn · warnings · clearwarnings · timeout · untimeout · kick · ban · unban · purge · slowmode · lock · unlock |

## Who's who
- **BI+** = BI, FI(S), FE(S), FI(C), CFI (or the instructor role in settings, or Manage Roles). Update records, use the check flight panel, issue licences.
- **Committee Member / CFI** manage tickets.
- Roles are **found by name**. Settings panel 3 shows ✅/❌ for each.

## Log books & progress books — get it, edit it, upload it
1. `/logbook student:@pilot` → the bot sends their saved Excel log book.
2. Edit it in Excel / Google Sheets / LibreOffice → save as **.xlsx**.
3. `/logbook student:@pilot upload:` + attach → saved. The student gets a DM.

Same for `/progressbook`. The bot reads the uploaded sheet back, so every download and upload shows progress bars, **solo ready**, and log book totals.
- **Every version is kept** in `records/` — nothing is ever lost.
- The bot refuses the wrong kind of file or an old book number.
- Students can download their own copies but can't upload.
- The progress book follows the **BGA SFCL SPL training card** (exercises 1–17): Briefed / Taught / Satisfactory, with BI(S) and FI(S) items marked.

## Check flights, daily checks & currency
Check flight panel: ✈️ Submit · 🔍 Review · ⚠️ Require · 📊 My Status · 📋 Pending · 🟢 Clear for Solo · 📅 Put on Checks · 🎓 Sign Off Checks.
- **Midnight (UK):** Cleared for Solo ends; pilots on daily checks get **Needs Check Flight**.
- **Automatic:** off checks → a check flight every 28 days · SPL → every year (both changeable).

## Documents (in `assets/`)
- **BVGC Instructor Guide** — how we train and keep records, plus a printable training card.
- **BVGC Training Manual** — a one-page briefing for every lesson, with diagrams.
- Both are posted by `/guide setup`.

## Files
| File | What |
|---|---|
| `index.js` | The bot |
| `syllabus.js` | The training card exercises |
| `excel.js` | Builds the Excel log book and progress book |
| `assets/` | Logos, banners, PDFs — swap an image for one with the same name to change it |
| `android-start.sh` | One-command install/update on an Android phone (Termux) — see FREE-HOSTING.md |
| `server-setup.sh` | One-command install/update on a Linux server — see HOSTING.md |
| `ecosystem.config.js` · `start-windows.bat` · `Dockerfile` | Other ways to keep it running |
