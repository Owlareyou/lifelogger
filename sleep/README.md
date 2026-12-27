# Sleep (Garmin via Apple Health)

Sleep is logged through the same Apps Script web app as time and app entries
(`apps-script/Code.gs`, log `sleep`). This folder holds the history converter
and the plan for a work vs sleep baseline.

## Path
Garmin watch -> Garmin Connect app -> Apple Health (sleep with stages,
Connect iOS 4.71+) -> **Log Sleep** Shortcut (daily automation) -> Apps Script
web app -> Sheet tabs `sleep_samples` (raw, deduplicated) and `sleep` (one row
per night, upserted).

History: Garmin account data export -> `garmin_export_to_rows.py` -> rows for
the `sleep` tab (source `garmin_export`, includes Garmin's sleep score when
the export has it). Apple Health doesn't carry the sleep score, so daily rows
have stages but no score.

```
python3 -I garmin_export_to_rows.py <export.zip or folder> [out.csv]
```
The output is personal data. It goes into the Sheet, never into this repo
(`*.csv` is ignored).

## `sleep` tab
`night` (Taipei date you woke up) | bedtime | wake_time | asleep_h | in_bed_h |
deep_h | light_h | rem_h | awake_h | score | source | updated_at

## Log Sleep Shortcut (iPhone)
1. **Find Health Samples**: type Sleep Analysis, start date in the last 3
   days, sorted oldest first, no limit.
2. **Repeat with Each**: Text = `Start Date|End Date|Value|Source` (dates as
   ISO 8601 with time). Add to variable `lines`.
3. **Combine Text** `lines` with new lines.
4. **Get Contents of URL**: `<WEB_APP_URL>`, POST, JSON body:
   `token` = `<LOG_TOKEN>`, `log` = `sleep`, `samples` = the combined text,
   `source` = `shortcut`.
5. Automation: Time of Day, daily, Run Immediately. Sending 3 days each time
   means a missed run is filled by the next one, and repeats never double.
   Health may refuse reads while the phone is locked; if rows stop arriving,
   trigger it from an app you open daily instead.

## Updating the deployed script
Replace the code with `apps-script/Code.gs`, then Deploy > Manage
deployments > edit > Version: New version. Same URL, so existing Shortcuts
keep working. `testSleep` writes a test night dated 2026-01-02; delete it
after.

## Dashboard plan: work vs sleep
- Join each workday's hours (arrive_work to leave_work) to the sleep that
  starts that evening.
- Tiles: average sleep over the last 7 nights, average bedtime, sleep after
  long days vs other weekdays.
- Chart: paired bars per day (work hours, that night's sleep), 14 or 28 days.
- Weekly table: work hours, average sleep, average bedtime, short nights.
- Baseline: everything before 2027-01-01, with a workweeks-only version since
  holidays skew it.

## Daily puller (`garmin_pull.py`)
Pulls recent nights straight from Garmin Connect and sends them to the `signals`
tab (one row per night, id `garmin:sleep:<night>`, so re-runs replace).

```
uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python -r sleep/requirements.txt
.venv/bin/python sleep/garmin_pull.py --days 3          # dry run, sends nothing
.venv/bin/python sleep/garmin_pull.py --days 7 --send   # send to the web app (the daily job uses 7, so late watch syncs are still caught)
```
The Garmin email and password, the web app URL and LOG_TOKEN come from the
macOS Keychain (see the script's header). Nothing secret is in this repo.
