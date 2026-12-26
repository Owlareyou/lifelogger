# Calendar sync

`Code.gs` is a standalone Apps Script project ("LifeLog calendar sync") that turns
the LifeLog Sheet's `signals` (and the older arrive/leave entries in `time`) into
Google Calendar blocks: Sleep, Commute, and evening tags on their bucket calendar.
It runs every hour by itself. It only changes events it made (event tag
`lifelog_id`) in the last 14 days; your own events are never touched.

## Set up (once)
1. Turn on the Apps Script API for your account: https://script.google.com/home/usersettings
2. From this folder: `clasp create --type standalone --title "LifeLog calendar sync" --rootDir .`
   then `clasp push`. (`.clasp.json` holds the project id and stays out of git.)
3. In the project: Project Settings > Script Properties: `SHEET_ID` = the id in
   the LifeLog Sheet's URL.
4. Run `setup()` once and approve the prompt. It creates the Sleep and Commute
   calendars, installs the hourly timer and runs a first sync.
