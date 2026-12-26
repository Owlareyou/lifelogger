# Dashboard

The LifeLog dashboard is a private claude.ai dashboard page that reads the
LifeLog Google Sheet live through the Google Sheets connector. This folder is
its source, kept here so the code is versioned and reviewable. It isn't a
standalone web page: it runs inside the claude.ai dashboard runtime, which
provides `dash.loader`, `dash.calc`, `dash.draw`, `dash.data`, `dash.colors`
and d3.

## Files
- `index.html`: the page markup and the list of files it loads, in order.
- `styles.css`: the page's styles.
- `core.js`: helpers every page uses (time-frame window, drawing helpers,
  spending buckets, bar charts, tap-to-select).
- `time.js`, `apps.js`, `spending.js`, `ideal.js`, `subs.js`, `sleep.js`:
  one file per page, each with its own loaders, calculations and charts.
  `sleep.js` also draws the sleep card on the Time page.
- `calendar.js`: the six bucket calendars (Work, Learning, Fun, Social, Self care,
  Appointment): one loader per calendar and `cal_by_day`, hours per bucket per
  Taipei day for last week and this week. `node dashboard/calendar.test.js` checks it.
- `week.js`: the Week page (Time section): hours per bucket calendar this week
  against last week, from `cal_by_day`.
- `nav.js`: the top bar: time-frame slider, Section dropdown and tabs, and
  the refresh button.

Each file runs in its own scope, so a name that another file needs is put on
`window` at the end of the file that defines it.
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

The page opens on a Section dropdown: Time (Time, Apps), Sleep, and Money
(Spending, Ideal, Subscriptions). A time-frame slider at the top (7 days to
all) drives the charts.

**Sleep**
- Nights from the Garmin export (one row per night in the `sleep` tab), on their
  own page. Missed nights show as gaps; likely watch errors are left out.

**Money**
- Spending: latest week against a 12-week normal by bucket, monthly buckets,
  time of day, weekday vs weekend, by calendar block, food by meal, a rolling
  7-day chart, and latest receipts. Tap a bar for details.
- Ideal: a monthly plan (example figures in `LL_IDEAL`) and receipts against
  it by week and month.
- Subscriptions: repeating charges read from a private attached file.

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
