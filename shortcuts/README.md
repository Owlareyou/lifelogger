# iPhone Shortcuts

| Shortcut / automation | `log` | Fields sent |
|---|---|---|
| Log Event | `time` | `logged_at`, `event`, `note`, `source: manual` |
| Home / office arrive & leave | `time` | `logged_at`, `event`, `source: automation` |
| Log App | `app` | `logged_at`, `app`, `action`, `source` |
| Log Sleep | `sleep` | `samples` (Apple Health sleep lines), `source: shortcut` |
| Log Evening | `signals` | `start`, `end`, `type: evening_tag`, `value` (bucket), `source: shortcut` |

Garmin sleep reaches Apple Health through Garmin Connect; **Log Sleep** sends
the last 3 days of Health sleep samples once a day (see
[`../sleep/README.md`](../sleep/README.md)).

The live Shortcuts still send `logged_at` as `2026/12/14, 12:23:27 PM` and
put the date in front of the event or app name. The dashboard loader handles
both, so this is a later cleanup, not a blocker.

## Adding the Sheet step (keep the CSV as backup)
1. Leave the existing **Append to Text File** (CSV in iCloud) where it is.
2. Before it, add **Format Date** (Current Date, ISO 8601, include time) and
   use that one variable in both the CSV line and the POST, so both carry the
   same time.
3. At the end, add **Get Contents of URL**:
   - URL: `<WEB_APP_URL>`
   - Method: POST
   - Request Body: JSON, Text fields: `token` = `<LOG_TOKEN>`, `log`,
     `logged_at`, and the fields in the table above.
4. Optional: **Get Dictionary Value** `ok` > **If** not true > **Show
   Notification** "Sheet didn't save, CSV has it".
5. Run once and check the tab.

The CSV step comes first so that if the network call fails, the entry is
already saved.

## Log Evening (asks only about calendar gaps)
The calendar is the source of truth. The Shortcut asks the web app which evening
stretches (18:00-24:00, 30 min or more) no bucket or Commute event covers yet, then
asks one bucket per gap. Each answer lands as one `evening_tag` row in `signals`,
with the gap's exact start and end; calendar sync draws it within the hour.
Run after midnight (before 06:00), it checks the evening before.

1. **Text**: `Work`, `Learning`, `Fun`, `Social`, `Self care`, `Appointment`, `Skip`,
   one per line. **Split Text** by New Lines. Set variable `Buckets`.
2. **Get Contents of URL**: URL `<WEB_APP_URL>`, Method POST, Request Body JSON:
   `token` = `<LOG_TOKEN>`, `log` = `gaps`.
3. **Get Dictionary Value** `gaps` from Contents of URL. Set variable `Gaps`.
4. **Count** Items in `Gaps`. **If** Count is `0`: **Show Notification**
   "Evening's covered", then **Stop This Shortcut**. **End If**.
5. **Repeat with Each** item in `Gaps`:
   - **Get Dictionary Value** `label` from Repeat Item (e.g. `8:00 PM → 9:30 PM, before Dinner`,
     or `10:30 PM → 12:00 AM, until midnight`). It's for reading only; the tag uses `start` and `end`.
   - **Choose from List** `Buckets`, prompt = that `label`.
   - **If** Chosen Item is not `Skip`:
     **Get Contents of URL**: URL `<WEB_APP_URL>`, Method POST, Request Body JSON:
     `token` = `<LOG_TOKEN>`, `log` = `signals`, `type` = `evening_tag`,
     `start` = Repeat Item's `start`, `end` = Repeat Item's `end` (pick them with
     **Get Dictionary Value**), `value` = Chosen Item, `source` = `shortcut`.
   - **End If**. **End Repeat**.
6. **Show Notification** "Evening logged".
7. Add it to the Home Screen (the button).

Nightly: **Automation** tab > **+** > **Time of Day** 23:30, Daily, **Run
Immediately**, action **Run Shortcut** > Log Evening. iOS shows a notification; tap
it to answer. Missed it? Tap the Home Screen button before 06:00 and it asks
about the evening that just ended.

Request and reply: `{token, log: "gaps", day?: "yyyy-MM-dd"}` returns
`{ok, day, gaps: [{start, end, label, minutes, next}]}`; `label` is 12-hour and names the
event right after the gap (`next`, blank when the gap runs until now or midnight); midnight is written
`<day>T24:00:00+08:00`. Logic and tests: `apps-script/Gaps.gs`,
`node apps-script/gaps.test.js`.

## Geofence automations into `signals`
Each arrive/leave automation (home and office) gets a second **Get Contents of
URL** after the one it has, so the ping also lands in `signals` while the `time`
tab keeps working:
- URL `<WEB_APP_URL>`, Method POST, Request Body JSON: `token` = `<LOG_TOKEN>`,
  `log` = `signals`, `start` = the same ISO time the automation already formats,
  `type` = `arrive_home`, `leave_home`, `arrive_work` or `leave_work`,
  `source` = `geofence`. No `end`: a ping is one moment.
- Re-sending the same ping replaces its row (id `geofence:<type>:<start>`).

## Don't
- Share these Shortcuts as iCloud links: the token is inside them.
- Paste the URL or token into this repo or an issue.

## Candidate: Apple Calendar as "planned"
A daily Shortcut could read the day's calendar events (**Find Calendar
Events**) and post them with `log: "plan"`, to compare planned against
logged time. Not built yet.
