// LifeLog dashboard: calendar.js. Bucket calendars: one Google Calendar per time bucket, read live.
// Each file runs in its own scope; names other files use are put on window at the end.
//
// Data sources (kept in the private dashboard, never in this repo): one per bucket calendar,
// ids cal_work, cal_learning, cal_fun, cal_social, cal_self_care, cal_appointment, each a
// Google Calendar list_events call with startTime "{{cal_from}}" and endTime "{{cal_to}}".
// See datasets.example.json for the shape with placeholder calendar ids.
// Sleep and Commute (cal_sleep, cal_commute: blocks made by calendar-sync) are read the same
// way and kept apart from the six buckets (Jing, 2026-12-27): cal_other_by_day, never cal_by_day.

const LL_CAL = [
  { id: 'cal_work', bucket: 'Work' },
  { id: 'cal_learning', bucket: 'Learning' },
  { id: 'cal_fun', bucket: 'Fun' },
  { id: 'cal_social', bucket: 'Social' },
  { id: 'cal_self_care', bucket: 'Self care' },
  { id: 'cal_appointment', bucket: 'Appointment' },
];
const LL_CAL_OTHER = [
  { id: 'cal_sleep', bucket: 'Sleep' },
  { id: 'cal_commute', bucket: 'Commute' },
];

// The window the calendar queries read: Monday 8 weeks back (for the This week page's usual and
// trend lines) to Monday of next week, Taipei days. The Week page still uses only the last 14 days.
const llCalWindow = (now) => {
  const H = 8 * 3600e3, t = now + H;
  const dow = (new Date(t).getUTCDay() + 6) % 7; // 0 = Monday
  const monday = new Date(t - dow * 864e5).toISOString().slice(0, 10);
  const shift = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  return { this_monday: monday, from: shift(monday, -56), to: shift(monday, 7) };
};
(() => {
  const w = llCalWindow(Date.now());
  const want = { cal_from: w.from + 'T00:00:00', cal_to: w.to + 'T00:00:00' };
  let have = {};
  try { have = (dash.params && dash.params()) || {}; } catch (e) { have = {}; }
  if (have.cal_from !== want.cal_from || have.cal_to !== want.cal_to) dash.setParams(want);
})();

// One loader for every bucket calendar: events become one row per Taipei day an event covers.
const llCalLoader = async ({ answer, call, args }) => {
  if (answer && answer.error) throw new Error(answer.error.message || String(answer.error));
  if (!answer || !Array.isArray(answer.events)) throw new Error('The calendar answer had no events list.');
  const H = 8 * 3600e3; // Taipei is UTC+8, no daylight saving
  let events = answer.events.slice(), page = answer, pages = 1, truncated = false;
  while (page && page.nextPageToken) {
    if (pages >= 10) { truncated = true; break; }
    page = await call('list_events', Object.assign({}, args, { pageToken: page.nextPageToken }));
    if (page && page.error) throw new Error(page.error.message || String(page.error));
    events = events.concat((page && page.events) || []);
    pages += 1;
  }
  const bucket = String(answer.summary || '').trim(); // some calendar names end in a space
  const day = (t) => new Date(t + H).toISOString().slice(0, 10);
  const clock = (t) => new Date(t + H).toISOString().slice(11, 16);
  const rows = [];
  for (const e of events) {
    if (!e || e.status === 'cancelled' || !e.start || !e.end) continue;
    if (!e.start.dateTime) { // all-day: no hours, kept so the page can say it was there
      rows.push({ bucket, day: e.start.date || '', start: '', end: '', hours: 0, start_ts: null, end_ts: null, all_day: true, event_id: e.id || '' });
      continue;
    }
    let s = Date.parse(e.start.dateTime);
    const end = Date.parse(e.end.dateTime);
    if (isNaN(s) || isNaN(end) || !(end > s)) continue;
    while (s < end) { // split at Taipei midnight
      const d = day(s), midnight = Date.parse(d + 'T00:00:00Z') - H + 864e5, cut = Math.min(end, midnight);
      rows.push({ bucket, day: d, start: clock(s), end: cut === midnight ? '24:00' : clock(cut), hours: Math.round((cut - s) / 36e3) / 100, start_ts: s, end_ts: cut, all_day: false, event_id: e.id || '' });
      s = cut;
    }
  }
  rows.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : (a.start_ts || 0) - (b.start_ts || 0)));
  return { columns: ['bucket', 'day', 'start', 'end', 'hours', 'all_day', 'start_ts', 'end_ts', 'event_id'], rows, truncated };
};
LL_CAL.concat(LL_CAL_OTHER).forEach((c) => dash.loader(c.id, {
  description: 'Turns the ' + c.bucket + ' calendar\u2019s events into rows: one row per Taipei day an event covers (an event past midnight is split there), with its start, end and hours. Cancelled events are left out; all-day events are kept with 0 hours.',
  fn: llCalLoader,
}));

// Hours per calendar per Taipei day, Monday of last week to Sunday of this week.
// Overlapping events on one calendar count once; an hour on two calendars counts on both.
const llByDay = (lists, names) => {
  const H = 8 * 3600e3, t = Date.now() + H;
  const dow = (new Date(t).getUTCDay() + 6) % 7;
  const shift = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const monday = new Date(t - dow * 864e5).toISOString().slice(0, 10), from = shift(monday, -7);
  const days = []; for (let i = 0; i < 14; i += 1) days.push(shift(from, i));
  const out = [];
  days.forEach((d) => lists.forEach((rows, i) => {
    const iv = (rows || []).filter((r) => r.day === d && !r.all_day && r.start_ts != null).map((r) => [Number(r.start_ts), Number(r.end_ts)]).sort((a, b) => a[0] - b[0]);
    let ms = 0, cs = null, ce = null;
    iv.forEach(([s, e]) => { if (cs == null || s > ce) { if (cs != null) ms += ce - cs; cs = s; ce = e; } else if (e > ce) ce = e; });
    if (cs != null) ms += ce - cs;
    out.push({ day: d, week: d < monday ? 'last' : 'this', bucket: names[i], hours: Math.round(ms / 36e3) / 100, events: iv.length });
  }));
  return out;
};

dash.calc('cal_by_day', {
  inputs: LL_CAL.map((c) => c.id),
  title: 'Calendar hours per bucket per day',
  description: 'For each Taipei day from Monday of last week to Sunday of this week and each bucket calendar: hours of timed events, overlaps within the bucket counted once. All-day events add no hours.',
  fn: (...lists) => llByDay(lists, LL_CAL.map((c) => c.bucket)),
});

dash.calc('cal_other_by_day', {
  inputs: LL_CAL_OTHER.map((c) => c.id),
  title: 'Sleep and commute hours per day',
  description: 'For each Taipei day from Monday of last week to Sunday of this week: hours on the Sleep and Commute calendars (blocks made by LifeLog calendar sync from Garmin and arrive/leave pings). Kept apart from the six buckets. A night past midnight is split there.',
  fn: (...lists) => llByDay(lists, LL_CAL_OTHER.map((c) => c.bucket)),
});

Object.assign(window, { LL_CAL, LL_CAL_OTHER, llCalWindow });
