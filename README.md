# LifeLog

A personal data project: log how I spend my time and money, with as little
manual input as possible, and keep the data clean and ready for analysis.
It is also a data-engineering portfolio piece.

## Goal

Running on real data before **Dec 31, 2026**.

## Scope (v1: time + money)

### Time
| Source | How it's captured | Lands in |
|---|---|---|
| Manual events | iPhone Shortcut **Log Event** | `timelog.csv` (iCloud) + Sheet tab `time` |
| App use | iPhone Shortcut **Log App** | `applog.csv` (iCloud) + Sheet tab `app` |
| Home / office | Shortcuts arrive/leave automations (geofence) | Sheet tab `time` |
| Sleep | Garmin, synced to Apple Health | read from Health |
| Planned schedule | Apple Calendar events (candidate) | `plan` tab, planned vs actual |

Each Shortcut writes its CSV line to iCloud first (backup), then POSTs the same
entry as JSON to a Google Apps Script web app, which appends one row to the
**LifeLog** Google Sheet. See [`apps-script/`](apps-script/) and
[`shortcuts/`](shortcuts/).

### Money (planned)
Automated, minimal manual input:
- e-invoice carrier (載具) exports
- bank and card statements
- matched by date and amount to avoid double counting; wallet top-ups are
  treated as transfers, not spending
- its own tab, imported in batches rather than posted live

### Later
- Hobby tracking
- Gym and food (parked: hard to automate)
- An AWS pipeline and a dashboard, once it runs on real data

## Repo layout

```
index.html        GitHub Pages placeholder
apps-script/      Apps Script web app that receives Shortcut entries
shortcuts/        How the iPhone Shortcuts are wired
docs/plan-2026-07.md   the original July plan
docs/status.md         where things stand
```

## Secrets and personal data

This repo is public. It never holds the web app URL, the `LOG_TOKEN`, the
Sheet ID, or any logged data. Those live in Apps Script Script Properties and
inside the Shortcuts. See [`docs/config.md`](docs/config.md).
