# Apps Script intake endpoint

`Code.gs` is a Google Apps Script web app bound to the **LifeLog** Sheet.
iPhone Shortcuts POST one JSON entry; it checks a token and appends one row.

## Sheet layout (tabs are created on first entry)
- `time`: received_at | logged_at | event | note | source | extra
- `app`:  received_at | logged_at | app | action | source | extra
- `sleep_samples`: start | end | stage | raw_value | source | received_at
  (raw Apple Health samples, deduplicated)
- `sleep`: night | bedtime | wake_time | asleep_h | in_bed_h | deep_h |
  light_h | rem_h | awake_h | score | source | updated_at (one row per night,
  upserted, so re-sending the same days never doubles)

- `signals`: id | start | end | type | value | source | received_at | extra
  (raw time signals: Garmin sleep, geofence pings, evening tags; one row per id,
  so re-sending replaces. A ping has no end. `testSignals` in the editor shows
  a post; a batch sends `"rows": [...]`.)

`logged_at` is the phone's time (ISO 8601, +08:00). `received_at` is when the
Sheet got it. Unknown fields go into `extra` as JSON, so a Shortcut change
never breaks the script. A new log type (`meal`, `plan`) is one new line in
`TABS`.

## Request
```json
POST <WEB_APP_URL>
{ "token": "<LOG_TOKEN>", "log": "time",
  "logged_at": "2026-12-14T08:30:00+08:00",
  "event": "Arrive office", "source": "automation" }
```
Sleep posts send `"log": "sleep"` and `"samples"`: one line per Health
sample, `start|end|stage|source`, ISO 8601 times. `testSleep` in the editor
shows the format.

Reply: `{"ok": true, "log": "time"}` or `{"ok": false, "error": "..."}`.
Apps Script can't set HTTP error codes, so failures still return 200; check
`ok`.

Evening gaps (`Gaps.gs`, reads calendars, writes nothing): `{"token": "<LOG_TOKEN>",
"log": "gaps", "day": "2026-12-26"}` (day optional: now minus 6 h, Taipei) replies
`{"ok": true, "day": ..., "gaps": [{"start", "end", "label", "minutes", "next"}]}`, the
18:00-24:00 stretches of 30 min or more that no event on Work, Learning, Fun,
Social, Self care, Appointment or Commute and no `evening_tag` covers. `label` reads
like `8:00 PM → 9:30 PM, before Dinner` (12-hour, the event right after the gap, or
`until now` / `until midnight`); `start` and `end` (ISO) are what the Shortcut saves. Needs the
`calendar.readonly` scope in `appsscript.json`; `testGaps` in the editor runs it.
Test: `node apps-script/gaps.test.js`.

Heartbeat: `{"token": "<LOG_TOKEN>", "log": "heartbeat", "job": "garmin_pull", "detail": "..."}`
replaces that job's row in the `heartbeat` tab (job | last_ok | detail | updated_at). The
hourly calendar sync writes its own `calendar_sync` row directly. The dashboard warns when a
job goes quiet (see `dashboard/health.js`).

## Deploy (one time, on a computer)
1. Open the LifeLog Sheet > Extensions > Apps Script.
2. Paste `Code.gs`. Copy `appsscript.json` too (Project Settings > show the
   manifest file).
3. Project Settings: time zone Asia/Taipei. Script Properties: add
   `LOG_TOKEN` = a long random string.
4. Run `testPost` once and approve the prompt. A test row appears in `time`;
   delete it.
5. Deploy > New deployment > Web app. Execute as **Me**, access **Anyone**.
   Copy the `/exec` URL into the Shortcuts, never into this repo.
6. Code changes later: Deploy > Manage deployments > edit > Version: New
   version. That keeps the same URL.

## Security
- "Anyone" access lets a Shortcut call it without a Google sign-in; the token
  is what stops junk rows.
- Append only, no `doGet`: the URL can't read data.
- `@OnlyCurrentDoc` limits the script to this one Sheet.
- `LockService` keeps simultaneous posts from colliding.
