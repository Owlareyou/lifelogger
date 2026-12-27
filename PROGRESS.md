# Progress: LifeLog
Last updated: 2026-12-27
## Next up (top item = next session)
Phase one: time. Money phase after it (items 17-20).

Weekly time dashboard (six bucket calendars: Work, Learning, Fun, Social, Self care, Appointment)
4. Check the weekly page against a known week | files: none | done when: totals match that week's calendar

Evening gaps logger (calendar is the source of truth; ask only about uncovered evening time)
24. (steps written, see Blocked) "Log Evening" Shortcut, rebuilt: ask the web app for gaps; none -> notification "Evening's covered"; else for each gap choose a bucket (or Skip) and POST an evening_tag with that exact start/end | files: shortcuts/README.md | done when: a real gap tagged from the phone becomes a block on its bucket calendar
25. (steps written, see Blocked) Nightly automation at 23:30 runs Log Evening, plus a Home Screen button; run before 06:00 it checks the evening before | files: shortcuts/README.md | done when: the automation fires once and asks only about gaps
8. Phone test (now covered by 24-25)


Signals into the calendar (15-16 done)
15. Geofence pings into `signals` (steps written in shortcuts/README.md; the web app already accepts them once redeployed): the arrive/leave automations send source = geofence, type = arrive_home / leave_home / arrive_work / leave_work, start = the moment, end blank | files: shortcuts/README.md, apps-script/Code.gs | done when: a test ping lands in `signals` (Jing changes the automations on the phone)

Money phase (after phase one): monthly CTBC bank statement, automated
20. (code written and tested, see Blocked) Run it monthly by itself: an Apps Script timer saves each new statement PDF to a Drive folder synced to the Mac; a monthly LaunchAgent reads it, matches against e-invoices and posts the rows straight into `spend` through the web app (new `spend` log type, Jing redeploys) | files: money/ (Apps Script saver, Mac runner), apps-script/Code.gs | done when: the next statement lands in `spend` with no manual step
Notes: LINE Pay purchases show on the statement only as top-ups, so item detail still comes from the e-invoice (發票存摺) export. Statement contents, account numbers and amounts never go in this repo.
## Done
- 2026-12-28 Log my time wins over the phone Shortcut: calendar sync cuts an evening-tag block back wherever a Log my time event (description starts "Logged from the LifeLog dashboard") covers the same time, and drops it if under 5 minutes is left. `node calendar-sync/plan.test.js` passes (10 checks). Pushed to the calendar-sync project; takes effect on the next hourly run.
- 2026-12-28 Log my time page live (dashboard/logtime.js, "Log my time" button in the top bar and a tab under Time). `node dashboard/logtime.test.js` passes (40-minute rule, 1.5 h pieces, office pings, cut at now). Not yet tried in the real dashboard: the first tap may ask Jing to allow Google Calendar for the page.
- 2026-12-27 staleness check (Jing): new Sheet tab `heartbeat`, one row per job, written after each successful run by the calendar sync (directly) and the Garmin puller (web app log "heartbeat", version 5, same URL; a run with no new nights still reports). Dashboard banner (health.js) warns when the calendar sync is quiet over 3 h or the Garmin puller over 36 h (suggested limits; LL_JOBS in health.js). Both jobs reported on their first run. The calendar sync runs on Google's servers, not the Mac; only the Garmin puller and the statement job need the Mac awake (launchd runs a missed 09:20 job once the Mac wakes). Moving jobs to the cloud is for later (not started). `node dashboard/health.test.js` passes.
- 2026-12-27 Sleep page: calendar nights take score, deep, REM and true hours asleep from their Garmin row in `signals` (new source garmin_sleep), so the score and stage tiles count new nights too; `node dashboard/sleep.test.js` passes.
- 2026-12-27 dashboard (Jing): Sleep page reads every night from the Sleep calendar (new source sleep_cal, Dec 1 onward; calendar wins, the old Sheet sleep tab only fills older nights), so nights after Dec 18 now show; score and stages come only from older tab nights. Time page renamed "Raw pings" (Week is the real time record). Live dashboard and repo updated; `node dashboard/sleep.test.js` and `node dashboard/calendar.test.js` pass.
- 2026-12-27 item 16 done: commute blocks capped at 1 hour (Jing), the rest of a long trip stays an evening gap; checked on the Commute calendar (three long trips now one hour each, short ones unchanged); `node calendar-sync/plan.test.js`. Week page shows Sleep and Commute in their own table, apart from the six-bucket totals (Jing); live dashboard updated (sources cal_sleep, cal_commute, calendar.js, week.js, index.html); `node dashboard/calendar.test.js` passes.
- 2026-12-27 items 13-14: Garmin puller live. Daily LaunchAgent at 09:20 now checks the last 7 nights (was 3): the watch does not always sync to Garmin Connect before 09:20, and a re-sent night replaces its row, so the wider window only catches late syncs.
- 2026-12-27 item 16 (mostly): calendar sync live and hourly. Sleep and Commute blocks for 12-14 to 12-25 checked on the calendars: one block per night / trip, no duplicates, own events untouched. Sleep blocks were added by the hourly run after the Garmin send, so the timer works.
- 2026-12-27 item 23: web app log "gaps" live (version 4, same deployment and URL; calendar.readonly approved by Jing). Real calls for four past evenings matched the calendars checked by hand (short holes skipped, fully covered evening returned no gaps).
- 2026-12-27 item 22: gap finder `apps-script/Gaps.gs` (eveningGaps_, pure) + `node apps-script/gaps.test.js`, 9 checks pass (no events, full cover, overlaps, under 30 min, tag not on calendar yet, clipped to now, after-midnight catch-up, iOS time formats).
- Item 15: geofence pings live 2026-12-27. The shared Log Event Shortcut sends a second POST (log signals, start = its formatted date, type = Shortcut Input, source geofence); the test arrive_home ping landed in `signals`, and calendar-sync's `when_` parses its "yyyy/MM/dd, h:mm:ss AM" start correctly (12 AM -> 00). Commute blocks need the work automations to pass exactly leave_home / arrive_work / leave_work / arrive_home.
- Item 20: monthly statement run live 2026-12-26. All 11 statements sent: 513 rows added to `spend`, 355 matched to e-invoices (counted FALSE with match_id), the same as `match_spend.py`. Drive saver runs daily at about 7; LaunchAgent `com.lifelog.statements` daily at 09:40.
- 2026-12-26 item 21: OCR of names and memos (Tesseract 5.5.6, chi_tra, installed per Jing). Each 摘要 cell is cut from a 300 dpi render and read three ways; the read with the most Chinese characters wins. Checked by eye against the rendered pages: Nov and Dec banking memos all right (bills, purchases, stock buys -> investment, a 沖正 reversal -> refund, memo-less lines -> review); 488 of 488 card lines get a name, 354 of them later replaced by the matched e-invoice's name. Also fixed: money-in banking lines were read as money out (now compared within each statement)
- 2026-12-26 backfill: all 11 CTBC statements in Gmail (2023-11 to 2026-12; 10 older ones password-protected, opened with the Keychain password) read cleanly: 513 rows, ids unique. Matched against the `spend` tab (read only): 355 of 483 card purchases paired; Jul-Dec 2026 pair 74-86%; months before June 2026 have no e-invoices to pair with; 0 counted twice. Card columns are now compared as a share of line width, since page widths differ between statements (Aug 2026 had read as all refunds before)
- 2026-12-26 item 19: `money/match_spend.py` (Python, next to the reader). Real run, Dec statement against the `spend` tab (read only, nothing written): 88 of 102 card purchases paired with an e-invoice, all same day; 7 pairs checked by eye against the statement page (store names agree); 14 card purchases have no invoice and stay counted; 0 purchases counted twice; second run changes nothing
- 2026-12-26 item 18: `money/ctbc_statement.py` turns a statement into `spend` rows (Python, per Decisions, not Code.gs). The statement prints no totals, so "done when" became: every domestic card line equals its 消費地金額, the last banking balance equals the summary closing balance, every dated line is read, and page 2 and page 4 match the rendered pages (116 rows, 4 refunds, 2 foreign)
- 2026-12-26 item 17: latest CTBC e-statement found in Gmail (Dec 2026, period Nov 13 - Dec 12); the PDF is not encrypted and opens with no password
- 2026-12-26 item 1: Find the six bucket calendars (commit 4301254)
- 2026-12-26 item 2: Loader: calendar events -> hours per bucket per day (commit cd01686)
- 2026-12-26 item 9: Garmin login: garminconnect 0.3.23 on Python 3.12 (uv, `.venv`, `sleep/requirements.txt`)
- 2026-12-26 item 10: `sleep/garmin_pull.py` reads the Garmin email and password from Keychain (`garmin-connect`); signed in with no verification code; tokens kept in ~/.garminconnect
- 2026-12-26 item 11: nights -> `signals` rows (id garmin:sleep:<night>, start, end, type sleep, value = sleep score, stage hours in extra); conversion checked offline
- 2026-12-26 item 12: dry run is the default; real dry run returned the recorded nights of the last 8 days (3 of 8; the rest are empty at Garmin too)
- 2026-12-26 item 6: Logger: "Log Evening" Shortcut steps written in shortcuts/README.md (block menu, bucket list, POST to `signals`)
- 2026-12-26 item 7: `signals` log type in apps-script/Code.gs, upserted by id; checked against a fake Sheet (add, replace, skip, bad token, time log unchanged). Live once Jing redeploys.
- 2026-12-26 item 5: Decide where taps land (Shortcut -> web app -> `signals`, see Decisions)
- 2026-12-26 item 3: Weekly page: hours per bucket, this week vs last (commit: see `git log --grep "item 3:"`). Live dashboard updated: Week tab under Time, six calendar sources, params cal_from/cal_to.
- 2026-12-26 setup: cloned Owlareyou/lifelogger at f66a5a9; added CLAUDE.md and PROGRESS.md (not committed yet)
## Decisions
- 2026-12-28 (Jing, call): the Log my time button takes precedence over the phone Shortcut logging; where both cover the same time, the button's answer wins.
- 2026-12-28 (Jing): second way to log, a "Log my time" page on the dashboard. Checks 07:00-24:00 (cut at now); covered = six bucket calendars + Sleep + Commute + office time between arrive_work and leave_work pings; gaps under 40 min ignored; longer gaps split into pieces of about 1.5 h; today by default, last 7 days on a switch; each answer = an event on that bucket calendar (note as title), created with the viewer's Google Calendar connector on tap.
- 2026-12-27 (Jing): a commute block is at most 1 hour; the rest becomes an evening gap. Sleep and Commute show on the Week page, kept separate from the six buckets.
- 2026-12-27 (Jing): the calendar is the source of truth for evenings; the phone asks only about gaps. Covered = the six bucket calendars + Commute (not Sleep, family or main calendar). Ask once per uncovered stretch of 30 min or more and log exactly that span. Ask nightly at 23:30 plus a Home Screen button (before 06:00 = the evening before). The gap check runs in the web app, not in Shortcuts. This replaces the fixed 18-20/20-22/22-24 menu.
- 2026-12-26 (Jing, settled up front): evening logger is an iPhone Shortcut "Log Evening" with blocks 18-20, 20-22, 22-24 and the six bucket calendars; taps go to the `signals` tab (type evening_tag), then become calendar blocks.
- 2026-12-26 (Jing): Python 3.12 via uv for the LifeLog folder only, plus the garminconnect library. Jing is at the Mac for the first Garmin run (Keychain prompt, Garmin verification code).
- 2026-12-26 (Jing): Jing redeploys the web app after `Code.gs` changes and edits the geofence automations on the phone when those items come up.
- 2026-12-26 (Jing): new "Sleep" and "Commute" calendars get the blocks; the signals-to-calendar converter is a standalone Apps Script on a timer.
- 2026-12-26 (Jing): the CTBC statement is read with Python on the Mac.
- 2026-12-26 (Jing): push to GitHub at the end of each phase, after Jing has looked.
- 2026-12-26: Raw signals stay in the existing LifeLog Google Sheet (the one the Shortcuts already write to), not a new one. The repo names it; its id stays out.
- 2026-12-26: Garmin sleep and the geofence commute pings share one `signals` tab: start, end, source, type. Sleep is a span; a ping is one moment, so its end is blank.
- 2026-12-26: Raw rows in the Sheet are turned into Google Calendar blocks (e.g. commute 17:00-18:00), so the calendar is the one place the dashboard reads time from.
- 2026-12-26: Week page compares whole weeks, Monday to Sunday, so this week includes events still ahead (the calendar is the plan). It sits as a Week tab in the Time section of the live dashboard.
- 2026-12-26: The repo's dashboard copy keeps example money figures; the live dashboard has the real ones. Edit each in place, never copy one over the other.
- 2026-12-26: Calendar hours: timed events only (all-day add 0 h), cancelled left out, split at Taipei midnight, overlaps within one bucket counted once, an hour on two bucket calendars counts in both. Checked against the raw events for Dec 15, 20, 23, 24, 25 (22 totals match).
- 2026-12-26: Bucket calendars, found via the Google Calendar connector (all Asia/Taipei): Work, Learning, Fun, Social, Self care, Appointment. Their calendar IDs are personal and stay out of this repo; the dashboard looks them up by name at run time, or uses a placeholder like the Sheet ID does. Not buckets: Holidays in Taiwan, the family calendar, the primary calendar.
- 2026-12-26: Phase one is time (weekly dashboard, evening logger, Garmin puller, in that order); money after.
- 2026-12-26: Use the long-builds method: one PROGRESS.md item per session, commit per item, no pushing without asking.
- 2026-12-26: CTBC e-statement mail: sender ebill@estats.ctbcbank.com, subject "中國信託銀行電子對帳單 <ROC yyymm>" (e.g. 11512), one PDF attachment CTBC_Bank_Estatement_<yyymm>.pdf, arrives around the 17th-18th. The mail body still mentions the default password; the PDF itself has none.
- 2026-12-26: The statement is read with `pdftotext` (poppler, already on the Mac) from Python, standard library otherwise.
- 2026-12-26 (Jing): install Tesseract with Traditional Chinese (`brew install tesseract tesseract-lang`) to read transfer memos and merchant names.
- 2026-12-26 (Jing): monthly run is option (a): an Apps Script saves each new statement PDF to a Drive folder that syncs to the Mac; a monthly job on the Mac reads it and sends the rows to the Sheet.
- 2026-12-26 (Jing): bank rows go straight into the `spend` tab, no review tab.
- 2026-12-26 (Jing): older statements are password-protected; Jing stored the password in the Mac Keychain (service `ctbc-statement`, account `statement`). The reader fetches it at run time and never prints, logs or stores it. Backfill all older statements with the same matching.
- 2026-12-26: Banking memo rules (keyword, in ctbc_statement.classify_memo): stock / 交割 / fund -> investment, not counted; 沖正 money in -> refund, counted; 薪 money in -> income; ATM / top-up -> transfer; any other memo on money out -> purchase, counted (these are things paid by transfer: bills, vet, food); no memo -> review. Jing can adjust.
## Gotchas
- The CTBC statement draws all Chinese with bitmap fonts: the text layer has dates, amounts, country codes and Latin names only. Card merchant names and banking memos need OCR or e-invoice matching.
- The statement has two transaction sections: Visa debit card purchases (交易日, 入帳日, 摘要, 支出, 存入 = refund, 消費地, 消費地金額) and online/mobile banking transfers (支出, 存入, balance, memo). It prints no card total and no full account ledger, and this month shows no salary or ATM lines; the banking balance is the balance at that moment, with card spending in between, so balances don't chain.
- Many online transfers are really purchases or bills (the memo says so), and one was a stock buy; they stay `review` until the memo is readable.
- The first scheduled Garmin run may show a Keychain "allow" prompt again (launchd is a new caller); choose Always Allow.
- Garmin has no sleep record for many nights (3 of the last 8); the puller skips those, it never fills them in.
- The live dashboard only checks its own drawing while it is open in a browser, so a change can't be fully checked until Jing opens it.
- The Work calendar only holds overtime (加班), not regular office hours; those come from arrive_work/leave_work in the `time` tab. Calendar Work hours alone will look low.
- Two calendar names end in a space ("Self care ", "Appointment "). Match names trimmed.
- Some balance movements aren't printed on the statement (Aug 2026: the closing balance isn't explained by the listed lines), so the closing-balance comparison only warns.
- OCR misreads some characters in shop names (a wrong or extra character, a stray symbol); unmatched card lines keep the OCR name, matched ones get the e-invoice's name.
- A standalone script that calls Google REST APIs with UrlFetch (Drive, Gmail) fails with "API has not been used in project … or it is disabled" until the matching advanced service is listed in appsscript.json (`dependencies.enabledAdvancedServices`), which switches the API on in the hidden default Cloud project.
- `SpreadsheetApp.openById` needs the full `spreadsheets` scope even for reading; `spreadsheets.readonly` is refused.
- New consent screens tick nothing by default: setup functions start with `ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL)` and Jing ticks Select all.

## Blocked
- Log Evening Shortcut (2026-12-28, left open by Jing): the first real tag arrived as one signals row whose start and end both held the gap label (times only, no date), so calendar sync made no event. Likely cause: the Shortcut's start and end fields hold the label instead of the gap's `start` / `end` values (GapStart / GapEnd). Fix later on the phone.
- Log my time: Jing tries one piece on the dashboard and checks the event lands on the chosen bucket calendar.
- Items 24-25 (2026-12-27): Shortcut steps written in shortcuts/README.md ("Log Evening (asks only about calendar gaps)"). Left: Jing builds the Shortcut and the 23:30 automation on the iPhone, then tags one real gap; check it becomes a block on its bucket calendar.
- Item 20 (monthly run): DONE 2026-12-26, see Done. Left: Jing installs Google Drive for desktop so new statements reach the Mac (until then the daily job logs "No synced folder" and sends nothing).
- Item 16 (calendar blocks), 2026-12-26: project "LifeLog calendar sync" created and pushed (same clasp layout); Jing runs `setupAll` once instead of setting SHEET_ID by hand. Earlier note: converter written and tested (calendar-sync/). Needs Jing to turn on the Apps Script API (https://script.google.com/home/usersettings); then `clasp create` + `clasp push` from calendar-sync/, Jing sets SHEET_ID and runs setup() once (creates the Sleep and Commute calendars). After that: add the Sleep and Commute calendars to the Week page.
- Item 13 (send sleep rows): DONE 2026-12-27. Sent 30 nights: 16 added to `signals`. Daily LaunchAgent `com.lifelog.garmin-pull` installed (09:20, item 14). Latest Garmin night on record was 12-24.
- Item 8 (phone test), 2026-12-26: code pushed with clasp and redeployed in place (the URL is unchanged; the old code is version 2). Left: Jing builds the Log Evening Shortcut and sends one tag from the phone.
- Item 4: totals already match the raw calendar events (Dec 14-27), but the live Week tab hasn't been drawn yet: the dashboard only checks itself while it is open. Needs Jing to open LifeLog > Time > Week once.
