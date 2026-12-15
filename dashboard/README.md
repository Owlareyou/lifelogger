# Dashboard

The LifeLog dashboard is a private claude.ai dashboard page that reads the
LifeLog Google Sheet live through the Google Sheets connector. This folder is
its source, kept here so the code is versioned and reviewable. It isn't a
standalone web page: it runs inside the claude.ai dashboard runtime, which
provides `dash.loader`, `dash.calc`, `dash.draw`, `dash.data`, `dash.colors`
and d3.

## Files
- `index.html`: the whole page: styles, markup, the two loaders, the
  calculations and the charts.
- `loader.js`: the Sheet-to-rows loader on its own (the same function the
  page registers for `time` and `app`), for reading or testing.
- `datasets.example.json`: the two data sources with `YOUR_SHEET_ID` as a
  placeholder. The real Sheet id stays out of this repo.

## Views
**Time**
- Last log, logs today, last 7 days, days with any log.
- Work time: today, this week, average work day, and learning hours (weekend
  office time counts as learning).
- Work and commute, last 14 days: one stacked bar per office day built from
  `leave_home`, `arrive_work`, `leave_work`, `arrive_home`.
- Latest day hour by hour, logs per day, hours by event, recent entries.

**Apps**
- App opens today, apps opened today, most opened over 7 days.
- Opens per app and opens per day.

All times are Taipei (UTC+8, no daylight saving).

## How the loader reads the Sheet
- First row is the header.
- The time comes from `logged_at`, or `received_at` when `logged_at` can't be
  read. It accepts ISO 8601 and the iOS `2026/12/14, 12:23:27 PM` format
  (including the no-break spaces iOS puts before AM/PM).
- A date glued to the front of the event or app name is stripped.
