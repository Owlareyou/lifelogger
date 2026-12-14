# Status

## Dec 13, 2026
- **Working:** Log Event and Log App Shortcuts write to `timelog.csv` /
  `applog.csv` in iCloud. Home/office geofence automations run. Garmin sleep
  syncs to Apple Health.
- **Problem:** the CSVs live in iCloud, which is awkward to read from a cloud
  session or a script.
- **Fix in progress:** Google Sheet **LifeLog** (tabs `time`, `app`) and the
  Apps Script web app in `apps-script/` are set up and deployed. Next: add the
  POST step to each Shortcut and test from the phone.
- **Data-collection week** until about Dec 18, then review the CSVs.
- **Money:** design only (see README). Not built.

## Next
1. Add the "Get Contents of URL" step to Log Event, then Log App and the
   automations (`shortcuts/README.md`).
2. Phone test: one entry, check the `time` tab.
3. Dec 18: review a week of data.
4. Money tab: e-invoice + statement import.
5. Weekly view (time buckets, spend by category) before Dec 31.
