# Progress: LifeLog
Last updated: 2026-12-26
## Next up (top item = next session)
Phase one: time. Money comes after phase one.

Weekly time dashboard (six bucket calendars: Work, Learning, Fun, Social, Self care, Appointment)
4. Check the weekly page against a known week | files: none | done when: totals match that week's calendar

Two-tap evening logger (tag untracked evening time)
5. Decide where taps land (likely the existing web app and the `time` tab) | files: none (record in Decisions) | done when: decision written in Decisions
6. Logger page: tap the evening block, then tap a bucket | files: new logger page | done when: page works in a phone-size browser, no console errors
7. Send taps to the web app (URL stays out of the repo) | files: logger page, apps-script/Code.gs if needed | done when: a test tap appears as one row in the Sheet
8. Phone test | files: none | done when: a real evening tagged from the phone shows in the Sheet

Garmin sleep puller (Python)
9. Choose how to log in to Garmin (a new library asks Jing first) | files: none (record in Decisions) | done when: approach and any dependency approved
10. Read the password from macOS Keychain (service `garmin-connect`) | files: sleep/ (new puller script) | done when: script signs in without the password in code or files
11. Fetch recent nights and map them to `sleep` tab rows | files: sleep/ puller script | done when: rows match the `sleep` tab columns
12. Dry-run mode: show rows, send nothing | files: sleep/ puller script | done when: dry run prints the last few nights
13. Send rows to the Sheet | files: sleep/ puller script | done when: rows land in `sleep`, re-running doesn't double them
14. Run it daily | files: sleep/ puller script and a schedule | done when: a new night appears without a manual run
## Done
- 2026-12-26 item 1: Find the six bucket calendars (commit 4301254)
- 2026-12-26 item 2: Loader: calendar events -> hours per bucket per day (commit cd01686)
- 2026-12-26 item 3: Weekly page: hours per bucket, this week vs last (commit: see `git log --grep "item 3:"`). Live dashboard updated: Week tab under Time, six calendar sources, params cal_from/cal_to.
- 2026-12-26 setup: cloned Owlareyou/lifelogger at f66a5a9; added CLAUDE.md and PROGRESS.md (not committed yet)
## Decisions
- 2026-12-26: Week page compares whole weeks, Monday to Sunday, so this week includes events still ahead (the calendar is the plan). It sits as a Week tab in the Time section of the live dashboard.
- 2026-12-26: The repo's dashboard copy keeps example money figures; the live dashboard has the real ones. Edit each in place, never copy one over the other.
- 2026-12-26: Calendar hours: timed events only (all-day add 0 h), cancelled left out, split at Taipei midnight, overlaps within one bucket counted once, an hour on two bucket calendars counts in both. Checked against the raw events for Dec 15, 20, 23, 24, 25 (22 totals match).
- 2026-12-26: Bucket calendars, found via the Google Calendar connector (all Asia/Taipei): Work, Learning, Fun, Social, Self care, Appointment. Their calendar IDs are personal and stay out of this repo; the dashboard looks them up by name at run time, or uses a placeholder like the Sheet ID does. Not buckets: Holidays in Taiwan, the family calendar, the primary calendar.
- 2026-12-26: Phase one is time (weekly dashboard, evening logger, Garmin puller, in that order); money after.
- 2026-12-26: Use the long-builds method: one PROGRESS.md item per session, commit per item, no pushing without asking.
## Gotchas
- The Work calendar only holds overtime (加班), not regular office hours; those come from arrive_work/leave_work in the `time` tab. Calendar Work hours alone will look low.
- Two calendar names end in a space ("Self care ", "Appointment "). Match names trimmed.
## Blocked
- Item 4: totals already match the raw calendar events (Dec 14-27), but the live Week tab hasn't been drawn yet: the dashboard only checks itself while it is open. Needs Jing to open LifeLog > Time > Week once.
- Item 5: where evening taps land, and where the logger lives, is Jing's call (see options in the session report).
