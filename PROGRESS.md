# Progress: LifeLog
Last updated: 2026-12-26
## Settle before the next run (ask Jing in one batch)
- Item 5: evening logger = an iPhone Shortcut "Log Evening"?
- Items 6-7: which evening blocks to offer (e.g. 18-20, 20-22, 22-24) and which buckets (the six calendars?). Do taps go to `signals` (type evening_tag) and on to calendar blocks, in line with "the calendar is the one place"?
- Item 9: add Python 3.12 (via uv, LifeLog folder only) and the garminconnect library?
- Item 10: the first Keychain read shows a macOS "allow access" prompt, and Garmin may ask for a verification code: Jing at the Mac for that one run.
- Items 13, 15: Jing redeploys the web app after `Code.gs` changes and edits the geofence automations on the phone.
- Item 16: which calendar gets sleep blocks and commute blocks (an existing one or new "Sleep"/"Commute" calendars), and where the converter runs (standalone Apps Script on a timer, or Python on the Mac).
- Items 17-18: the CTBC statement is likely a PDF; read it in Apps Script (Drive conversion) or in Python on the Mac?
- When to push finished work to GitHub.
## Next up (top item = next session)
Phase one: time. Money phase after it (items 17-20).

Weekly time dashboard (six bucket calendars: Work, Learning, Fun, Social, Self care, Appointment)
4. Check the weekly page against a known week | files: none | done when: totals match that week's calendar

Two-tap evening logger (tag untracked evening time)
5. Decide where taps land (likely the existing web app and the `time` tab) | files: none (record in Decisions) | done when: decision written in Decisions
6. Logger page: tap the evening block, then tap a bucket | files: new logger page | done when: page works in a phone-size browser, no console errors
7. Send taps to the web app (URL stays out of the repo) | files: logger page, apps-script/Code.gs if needed | done when: a test tap appears as one row in the Sheet
8. Phone test | files: none | done when: a real evening tagged from the phone shows in the Sheet

Garmin sleep puller (Python), into the shared `signals` tab
9. Choose how to log in to Garmin (a new library asks Jing first) | files: none (record in Decisions) | done when: approach and any dependency approved
10. Read the password from macOS Keychain (service `garmin-connect`) | files: sleep/ (new puller script) | done when: script signs in without the password in code or files
11. Fetch recent nights and map each to one `signals` row: start = fell asleep, end = woke up, source = garmin, type = sleep | files: sleep/ puller script | done when: rows match the `signals` columns
12. Dry-run mode: show rows, send nothing | files: sleep/ puller script | done when: dry run prints the last few nights
13. Add the `signals` tab to the existing LifeLog Sheet (one new log type in `apps-script/Code.gs` TABS) and send the rows there | files: sleep/ puller script, apps-script/Code.gs | done when: rows land in `signals`, re-running doesn't double them (Jing redeploys the web app)
14. Run it daily | files: sleep/ puller script and a schedule | done when: a new night appears without a manual run

Signals into the calendar
15. Geofence pings into `signals`: the arrive/leave automations send source = geofence, type = arrive_home / leave_home / arrive_work / leave_work, start = the moment, end blank | files: shortcuts/README.md, apps-script/Code.gs | done when: a test ping lands in `signals` (Jing changes the automations on the phone)
16. Turn `signals` rows into Google Calendar blocks (sleep spans; commute from leave_home to arrive_work and leave_work to arrive_home), without making duplicates on re-runs | files: new script (location decided with the item) | done when: last week's sleep and commutes show as calendar blocks and the Week page counts them (Jing picks which calendar each block goes on)

Money phase (after phase one): monthly CTBC bank statement, automated
17. Find the monthly CTBC e-statement mail in Gmail and confirm it opens with no password (Jing turned the password off) | files: none (record the mail's sender, subject and attachment type in Decisions, never its contents) | done when: the latest statement is found and readable
18. Statement reader: turn one statement into `spend` rows (salary in, ATM cash out, transfers, card and debit purchases), ids `ctbc_stmt:<line hash>` | files: money/ (extend `Code.gs`, next to the CTBC top-up importer) | done when: one month's rows add up to the statement's own totals
19. Matching pass: bank rows against e-invoices (same day +-1, same amount) and wallet top-ups as transfers, per `money/README.md` | files: money/Code.gs | done when: a month has no purchase counted twice
20. Run it monthly by itself when the statement mail arrives | files: money/Code.gs (trigger) | done when: the next statement lands in `spend` with no manual step
Notes: LINE Pay purchases show on the statement only as top-ups, so item detail still comes from the e-invoice (發票存摺) export. Statement contents, account numbers and amounts never go in this repo.
## Done
- 2026-12-26 item 1: Find the six bucket calendars (commit 4301254)
- 2026-12-26 item 2: Loader: calendar events -> hours per bucket per day (commit cd01686)
- 2026-12-26 item 3: Weekly page: hours per bucket, this week vs last (commit: see `git log --grep "item 3:"`). Live dashboard updated: Week tab under Time, six calendar sources, params cal_from/cal_to.
- 2026-12-26 setup: cloned Owlareyou/lifelogger at f66a5a9; added CLAUDE.md and PROGRESS.md (not committed yet)
## Decisions
- 2026-12-26: Raw signals stay in the existing LifeLog Google Sheet (the one the Shortcuts already write to), not a new one. The repo names it; its id stays out.
- 2026-12-26: Garmin sleep and the geofence commute pings share one `signals` tab: start, end, source, type. Sleep is a span; a ping is one moment, so its end is blank.
- 2026-12-26: Raw rows in the Sheet are turned into Google Calendar blocks (e.g. commute 17:00-18:00), so the calendar is the one place the dashboard reads time from.
- 2026-12-26: Week page compares whole weeks, Monday to Sunday, so this week includes events still ahead (the calendar is the plan). It sits as a Week tab in the Time section of the live dashboard.
- 2026-12-26: The repo's dashboard copy keeps example money figures; the live dashboard has the real ones. Edit each in place, never copy one over the other.
- 2026-12-26: Calendar hours: timed events only (all-day add 0 h), cancelled left out, split at Taipei midnight, overlaps within one bucket counted once, an hour on two bucket calendars counts in both. Checked against the raw events for Dec 15, 20, 23, 24, 25 (22 totals match).
- 2026-12-26: Bucket calendars, found via the Google Calendar connector (all Asia/Taipei): Work, Learning, Fun, Social, Self care, Appointment. Their calendar IDs are personal and stay out of this repo; the dashboard looks them up by name at run time, or uses a placeholder like the Sheet ID does. Not buckets: Holidays in Taiwan, the family calendar, the primary calendar.
- 2026-12-26: Phase one is time (weekly dashboard, evening logger, Garmin puller, in that order); money after.
- 2026-12-26: Use the long-builds method: one PROGRESS.md item per session, commit per item, no pushing without asking.
## Gotchas
- The live dashboard only checks its own drawing while it is open in a browser, so a change can't be fully checked until Jing opens it.
- The Work calendar only holds overtime (加班), not regular office hours; those come from arrive_work/leave_work in the `time` tab. Calendar Work hours alone will look low.
- Two calendar names end in a space ("Self care ", "Appointment "). Match names trimmed.
## Blocked
- Item 9: Garmin login needs Jing's pick. The usual library (garminconnect) needs Python 3.12+ (this Mac has 3.10, uv can add 3.12 for this folder only) and reports say Garmin changed its sign-in in 2026, so it may need a fork. The other path is the Log Sleep Shortcut already written (Apple Health, no password, no sleep score).
- Item 4: totals already match the raw calendar events (Dec 14-27), but the live Week tab hasn't been drawn yet: the dashboard only checks itself while it is open. Needs Jing to open LifeLog > Time > Week once.
- Item 5: where evening taps land, and where the logger lives, is Jing's call (see options in the session report).
