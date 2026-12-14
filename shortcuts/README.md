# iPhone Shortcuts

| Shortcut / automation | `log` | Fields sent |
|---|---|---|
| Log Event | `time` | `logged_at`, `event`, `note`, `source: manual` |
| Home / office arrive & leave | `time` | `logged_at`, `event`, `source: automation` |
| Log App | `app` | `logged_at`, `app`, `action`, `source` |

Garmin sleep comes in through Apple Health, not a Shortcut.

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

## Don't
- Share these Shortcuts as iCloud links: the token is inside them.
- Paste the URL or token into this repo or an issue.

## Candidate: Apple Calendar as "planned"
A daily Shortcut could read the day's calendar events (**Find Calendar
Events**) and post them with `log: "plan"`, to compare planned against
logged time. Not built yet.
