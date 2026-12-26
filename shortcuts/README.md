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

## Log Evening (two taps: block, then bucket)
Tags an evening block with one of the six bucket calendars. Each tap lands as one
row in the `signals` tab; tagging the same block again replaces the bucket.

1. **Choose from Menu**, prompt "Which block?", items `18-20`, `20-22`, `22-24`.
   In each branch add **Text** with the start and end hours: `18:00:00` / `20:00:00`,
   `20:00:00` / `22:00:00`, `22:00:00` / `24` (the last is handled in step 4).
   Set variables `StartTime` and `EndTime`.
2. **Choose from List** with the list `Work`, `Learning`, `Fun`, `Social`,
   `Self care`, `Appointment`, prompt "Bucket?". Set variable `Bucket`.
3. **Date**: Current Date. **If** the hour (Format Date, custom `H`) is less than 6,
   **Adjust Date** subtract 1 day, so tagging last night after midnight still lands
   on the right evening. **Format Date** custom `yyyy-MM-dd`, variable `Day`.
4. Start text: `Day`T`StartTime`+08:00. End text: `Day`T`EndTime`+08:00, except
   for `22-24`: Adjust `Day` add 1 day, format `yyyy-MM-dd`, then `<that>T00:00:00+08:00`.
5. **Get Contents of URL**: URL `<WEB_APP_URL>`, Method POST, Request Body JSON:
   `token` = `<LOG_TOKEN>`, `log` = `signals`, `start`, `end`, `type` = `evening_tag`,
   `value` = `Bucket`, `source` = `shortcut`.
6. **Get Dictionary Value** `ok`. **If** true, **Show Notification** "Saved:
   [block] [Bucket]", otherwise "Didn't save".
7. Add it to the Home Screen. The two taps are the menu and the list.

Needs the web app redeployed with the `signals` log first (apps-script/README.md).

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
