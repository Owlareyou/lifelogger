# Configuration (never committed)

| Setting | Where it lives |
|---|---|
| `LOG_TOKEN` | Apps Script > Project Settings > Script Properties, and inside each Shortcut |
| Web app URL (`.../exec`) | inside each Shortcut |
| Sheet | the intake script is bound to it, so no ID is needed in its code |
| `SHEET_ID` (money script) | Script Properties of the standalone money project |
| `LOOKBACK_DAYS` (money script, optional) | Script Properties; set by the script after its first run |
| Dashboard data sources | in the private dashboard; `dashboard/datasets.example.json` shows the shape with `YOUR_SHEET_ID` |

Placeholders used in these docs:

- `<WEB_APP_URL>`: `https://script.google.com/macros/s/<DEPLOYMENT_ID>/exec`
- `<LOG_TOKEN>`: a long random string
- `<YOUR_SHEET_ID>` / `YOUR_SHEET_ID`: the id in the LifeLog Sheet's URL

To rotate the token: change `LOG_TOKEN` in Script Properties and in every
Shortcut. If the URL leaks, rotating the token is enough; the script only
appends rows and has no `doGet`.

`.gitignore` blocks common local secret files (`.env`, `config.local.*`,
`.clasp.json`) in case the project is later edited locally.
