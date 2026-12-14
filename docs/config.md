# Configuration (never committed)

| Setting | Where it lives |
|---|---|
| `LOG_TOKEN` | Apps Script > Project Settings > Script Properties, and inside each Shortcut |
| Web app URL (`.../exec`) | inside each Shortcut |
| Sheet | the Apps Script project is bound to it, so no ID is needed in code |

Placeholders used in these docs:

- `<WEB_APP_URL>`: `https://script.google.com/macros/s/<DEPLOYMENT_ID>/exec`
- `<LOG_TOKEN>`: a long random string

To rotate the token: change `LOG_TOKEN` in Script Properties and in every
Shortcut. If the URL leaks, rotating the token is enough; the script only
appends rows and has no `doGet`.

`.gitignore` blocks common local secret files (`.env`, `config.local.*`,
`.clasp.json`) in case the project is later edited locally.
