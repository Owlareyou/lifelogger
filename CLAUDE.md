# Project: LifeLog
## What this is
A personal data project for one user (the repo owner): log how time, app use, sleep and money are spent with as little manual input as possible, keep the data clean and ready for analysis, and show it on a private dashboard. Also a data-engineering portfolio piece. Goal: running on real data before Dec 31, 2026.
## Stack
- iPhone Shortcuts POST JSON to a Google Apps Script web app (`apps-script/Code.gs`, bound to the LifeLog Google Sheet), which appends rows to Sheet tabs `time`, `app`, `sleep`, `sleep_samples`.
- A separate standalone Apps Script project for money (`money/Code.gs`, Gmail read-only) writes the `spend` tab.
- Python 3 scripts run locally (standard library; the Garmin puller also uses garminconnect in `.venv`) to clean exports (e-invoice, Garmin) and build `spend` rows.
- Dashboard: HTML/CSS + vanilla JS files that run inside the claude.ai dashboard runtime (provides `dash.*` and d3) and read the Sheet through the Google Sheets connector. Not a standalone web page.
- No package manager, no build step. Small Node checks: `node dashboard/calendar.test.js`, `node dashboard/sleep.test.js`, `node dashboard/health.test.js`, `node dashboard/logtime.test.js`, `node dashboard/glance.test.js`, `node apps-script/gaps.test.js`, `node calendar-sync/plan.test.js`.
## How to run and test
- Run (static pages): `python3 -m http.server 8000`, then open `localhost:8000` (`index.html`, GitHub Pages placeholder) and `localhost:8000/flow/` (data-flow map / roadmap).
- Run (scripts): `python3 -I money/clean_einvoice.py <inbox_dir> <out_dir> [extra_rules.csv]`; `python3 -I sleep/garmin_export_to_rows.py <export.zip or folder> [out.csv]`; `python3 -I money/build/build_spend.py`. Inputs and outputs are personal data: keep them outside the repo.
- Apps Script: clasp working folders live outside the repo in `~/Library/Application Support/LifeLog/clasp/<project>/` (apps-script = the Sheet-bound web app, money, calendar-sync); copy `Code.gs` + `appsscript.json` there and `clasp push --force`. Redeploy the web app in place so the URL stays the same: `clasp deploy -i <the existing versioned deployment id> -d "<note>"` (find it with `clasp list-deployments`); roll back by deploying the previous version to the same id. Test functions: `testPost` / `testSleep` (intake), `previewCtbcTopups` (money, writes nothing).
- Check: `python3 -m py_compile` on changed `.py` files; `node --check` on changed dashboard `.js` files; static pages load with no console errors. Dashboard changes can only be fully checked in the claude.ai dashboard, so say so instead of claiming it works.
## Layout
- `index.html`: GitHub Pages placeholder.
- `apps-script/`: intake web app (`Code.gs`, `appsscript.json`) that receives Shortcut entries; README has the request format and deploy steps.
- `shortcuts/`: how the iPhone Shortcuts are wired (docs only).
- `sleep/`: Garmin export converter (`garmin_export_to_rows.py`), daily Garmin puller (`garmin_pull.py`, Python 3.12 in `.venv`, secrets from Keychain), and the sleep plan.
- `money/`: money Apps Script importer (`Code.gs`), `clean_einvoice.py`, `ctbc_statement.py` (bank e-statement PDF -> `spend` rows, needs `pdftotext` and `tesseract`; statement password from Keychain `ctbc-statement`), `match_spend.py` (bank vs e-invoice matching, test: `python3 -I money/match_spend.py --test`), `run_monthly.py` + `install_monthly.sh` (synced statement folder -> web app, daily LaunchAgent), `category_rules.csv` (seed rules), `build/build_spend.py`; README has the `spend` tab schema and double-count rules.
- `dashboard/`: dashboard source: `index.html`, `styles.css`, `core.js` (shared helpers), one file per page (`time.js`, `apps.js`, `spending.js`, `ideal.js`, `subs.js`, `sleep.js`), `calendar.js` (bucket calendars, test: `node dashboard/calendar.test.js`), `week.js` (Week page), `logtime.js` (Log my time page), `glance.js` (This week page: targets, weekday pattern, trends), `health.js` (job staleness banner), `nav.js`, `loader.js`, `datasets.example.json` (placeholder data sources).
- `calendar-sync/`: standalone Apps Script (hourly) that turns `signals` and arrive/leave entries into Sleep, Commute and evening-tag calendar blocks; only touches events tagged `lifelog_id`.
- `flow/index.html`: one-page data-flow map, doubles as the roadmap.
- `docs/`: `status.md` (where things stand), `config.md` (where secrets live), `plan-2026-07.md` (original plan).
## Rules
- Work from PROGRESS.md. Keep going through the items in order without asking: installs, new dependencies, deleting files, creating Apps Script projects, clasp push, redeploying the web app in place, and git push are all pre-approved by Jing (2026-12-27). Stop only for what physically needs Jing (a Google sign-in or Allow screen, the iPhone, a password or code) or a real design decision; list those up front, then keep going with everything else.
- Check each item against its "done when" yourself, against the source data (e.g. computed hours vs the raw calendar events), instead of asking Jing for numbers.
- Commit after each item: "item <n>: <title>".
- Don't touch: secrets and data. This repo is public. Never write the Apps Script web app URL (`https://script.google.com/macros/s/.../exec`), the deployment ID, `LOG_TOKEN`, the Sheet ID, or any logged data (time, app, sleep, money amounts, statements, CSV exports, `money/build/calendar_blocks.json`) into it; use the placeholders in `docs/config.md` (`<WEB_APP_URL>`, `<LOG_TOKEN>`, `YOUR_SHEET_ID`). Don't commit `.env*`, `config.local.*`, `.clasp*.json`, `*.csv` (except `money/category_rules.csv`) or `data/`. Don't change `.gitignore` rules that block these. Before every git push, scan the commits being pushed for these values (Sheet ID, account digits, amounts, memos, shop names, tokens, statement data).
- The live dashboard is a private claude.ai Data artifact ("LifeLog"); its files and data sources live in its store, not here. It holds the real calendar ids and money figures; this repo's copy uses placeholders and example figures. Change both, each in place.
# Compact instructions
Keep the current item, files changed and test results.
