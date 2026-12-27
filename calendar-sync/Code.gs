/**
 * LifeLog calendar sync: turns raw time signals into Google Calendar blocks, so the
 * calendar stays the one place the dashboard reads time from.
 * A standalone Apps Script project (not the Shortcut web app, which anyone with its
 * URL can reach), run by a timer.
 *
 * Reads, from the LifeLog Sheet (Script Property SHEET_ID):
 *   signals   sleep spans (Garmin), geofence pings, evening tags
 *   time      the older arrive/leave entries, so commutes before the geofence
 *             automations moved to `signals` still count
 * Writes blocks to:
 *   Sleep      one block per night slept
 *   Commute    leave_home -> arrive_work (within 4 h), leave_work -> arrive_home (within 6 h),
 *              drawn for at most COMMUTE_MAX_MIN: a stop on the way leaves the rest
 *              uncovered, so the Log Evening Shortcut asks what it was (Jing, 2026-12-27)
 *   <bucket>   an evening tag goes on that bucket's calendar (Work, Learning, ...)
 *
 * Every block it makes carries the event tag `lifelog_id`. It only ever changes or
 * deletes events with that tag, inside the last DAYS_BACK days: your own events are
 * never touched. Re-running changes nothing unless a signal changed.
 *
 * Setup (once): Project Settings > Script Properties: SHEET_ID = the id in the
 * LifeLog Sheet's URL. Then run setup() and approve the prompt.
 */

const TZ = 'Asia/Taipei';
const DAYS_BACK = 14;
const TAG = 'lifelog_id';
const SLEEP_CAL = 'Sleep';
const COMMUTE_CAL = 'Commute';
const BUCKETS = ['Work', 'Learning', 'Fun', 'Social', 'Self care', 'Appointment'];
const COMMUTE_MAX_MIN = 60;

function setup() {
  if (!PropertiesService.getScriptProperties().getProperty('SHEET_ID')) {
    throw new Error('Set the Script Property SHEET_ID first (Project Settings > Script Properties).');
  }
  calendar_(SLEEP_CAL, true);
  calendar_(COMMUTE_CAL, true);
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'syncSignals').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('syncSignals').timeBased().everyHours(1).create();
  Logger.log(JSON.stringify(syncSignals()));
}

function syncSignals() {
  const ss = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SHEET_ID'));
  const now = Date.now();
  const since = now - DAYS_BACK * 864e5;
  const signals = rows_(ss.getSheetByName('signals'));
  const time = rows_(ss.getSheetByName('time'));
  const blocks = planBlocks_(signals, time, since, now);
  const out = applyBlocks_(blocks, since, now);
  beat_(ss, 'calendar_sync', 'created ' + out.created + ', kept ' + out.kept + ', removed ' + out.removed);
  return out;
}

// Records a successful run in the `heartbeat` tab (one row per job), so the dashboard
// can warn when the hourly sync stops. Only reached when the sync itself didn't throw.
function beat_(ss, job, detail) {
  const cols = ['job', 'last_ok', 'detail', 'updated_at'];
  let sh = ss.getSheetByName('heartbeat');
  if (!sh) { sh = ss.insertSheet('heartbeat'); sh.appendRow(cols); sh.setFrozenRows(1); }
  const at = Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd'T'HH:mm:ssXXX");
  const row = [job, at, detail, at];
  const last = sh.getLastRow();
  const jobs = last > 1 ? sh.getRange(2, 1, last - 1, 1).getValues().map(v => String(v[0])) : [];
  const i = jobs.indexOf(job);
  if (i >= 0) sh.getRange(i + 2, 1, 1, row.length).setValues([row]); else sh.appendRow(row);
}

// ---------- what the calendar should hold (pure: no Calendar calls) ----------

function planBlocks_(signals, time, since, now) {
  const blocks = [];
  const inWindow = (d) => d && d.getTime() >= since && d.getTime() <= now + 864e5;

  signals.filter(r => r.type === 'sleep').forEach(r => {
    const s = when_(r.start), e = when_(r.end);
    if (inWindow(s) && e && e > s) blocks.push({ id: 'sleep:' + r.id, cal: SLEEP_CAL, title: 'Sleep', start: s, end: e });
  });

  signals.filter(r => r.type === 'evening_tag').forEach(r => {
    const s = when_(r.start), e = when_(r.end), bucket = String(r.value || '').trim();
    if (inWindow(s) && e && e > s && BUCKETS.indexOf(bucket) >= 0) {
      blocks.push({ id: 'evening:' + r.id, cal: bucket, title: 'Evening (tagged)', start: s, end: e });
    }
  });

  const key = (v) => String(v || '').toLowerCase().trim().replace(/[ -]+/g, '_');
  const pings = [];
  signals.forEach(r => { const k = key(r.type), t = when_(r.start); if (/^(arrive|leave)_(home|work)$/.test(k) && t) pings.push({ k: k, t: t }); });
  time.forEach(r => { const k = key(stripDate_(r.event)), t = when_(r.logged_at) || when_(r.received_at); if (/^(arrive|leave)_(home|work)$/.test(k) && t) pings.push({ k: k, t: t }); });
  pings.sort((a, b) => a.t - b.t);
  const seen = new Set();
  const pair = (from, to, hours, title) => pings.forEach((p, i) => {
    if (p.k !== from || !inWindow(p.t)) return;
    const next = pings.slice(i + 1).find(q => q.k === to);
    if (!next || next.t - p.t > hours * 3600e3) return;
    const later = pings.slice(i + 1).find(q => q.k === from && q.t < next.t); // a later leave before the arrive wins
    if (later) return;
    const id = 'commute:' + from + ':' + Math.round(p.t.getTime() / 60000);
    if (seen.has(id)) return; seen.add(id);
    const end = new Date(Math.min(next.t.getTime(), p.t.getTime() + COMMUTE_MAX_MIN * 60000));
    blocks.push({ id: id, cal: COMMUTE_CAL, title: title, start: p.t, end: end });
  });
  pair('leave_home', 'arrive_work', 4, 'Commute to work');
  pair('leave_work', 'arrive_home', 6, 'Commute home');
  return blocks;
}

// Log my time (the dashboard button) wins over the phone Shortcut: an evening-tag block
// is cut back wherever a button event already covers the time, and dropped if nothing
// of 5 minutes or more is left. Pure: button = [{start, end}] (Dates).
const BUTTON_MARK = 'Logged from the LifeLog dashboard';
function yieldToButton_(blocks, button) {
  const out = [];
  blocks.forEach(b => {
    if (b.id.indexOf('evening:') !== 0) { out.push(b); return; }
    let parts = [[b.start.getTime(), b.end.getTime()]];
    button.forEach(x => {
      const xs = x.start.getTime(), xe = x.end.getTime();
      parts = parts.flatMap(([s, e]) => (xe <= s || xs >= e) ? [[s, e]] : [[s, Math.min(e, xs)], [Math.max(s, xe), e]].filter(([a, z]) => z - a >= 5 * 60000));
    });
    if (parts.length === 1 && parts[0][0] === b.start.getTime() && parts[0][1] === b.end.getTime()) { out.push(b); return; }
    parts.forEach(([s, e], i) => out.push(Object.assign({}, b, { id: b.id + ':' + i, start: new Date(s), end: new Date(e) })));
  });
  return out;
}

// ---------- making the calendar match ----------

function applyBlocks_(blocks, since, now) {
  const button = [];
  BUCKETS.forEach(n => {
    const cal = calendar_(n, false);
    if (!cal) return;
    cal.getEvents(new Date(since - 864e5), new Date(now + 2 * 864e5)).forEach(ev => {
      if (!ev.getTag(TAG) && String(ev.getDescription() || '').indexOf(BUTTON_MARK) === 0) button.push({ start: ev.getStartTime(), end: ev.getEndTime() });
    });
  });
  blocks = yieldToButton_(blocks, button);
  const want = new Map(blocks.map(b => [b.id, b]));
  const names = [SLEEP_CAL, COMMUTE_CAL].concat(BUCKETS);
  const out = { created: 0, kept: 0, removed: 0, missing_calendar: [] };
  const have = new Map();
  names.forEach(n => {
    const cal = calendar_(n, n === SLEEP_CAL || n === COMMUTE_CAL);
    if (!cal) { out.missing_calendar.push(n); return; }
    cal.getEvents(new Date(since - 864e5), new Date(now + 2 * 864e5)).forEach(ev => {
      const id = ev.getTag(TAG);
      if (id) have.set(id, { ev: ev, cal: n });
    });
  });
  have.forEach((h, id) => {
    const b = want.get(id);
    const same = b && b.cal === h.cal && b.title === h.ev.getTitle() &&
      b.start.getTime() === h.ev.getStartTime().getTime() && b.end.getTime() === h.ev.getEndTime().getTime();
    if (same) { out.kept += 1; want.delete(id); return; }
    if (h.ev.getStartTime().getTime() >= since) { h.ev.deleteEvent(); out.removed += 1; } // only inside the window
  });
  want.forEach(b => {
    const cal = calendar_(b.cal, false);
    if (!cal) return;
    const ev = cal.createEvent(b.title, b.start, b.end, { description: 'Made by LifeLog calendar sync from the signals tab.' });
    ev.setTag(TAG, b.id);
    out.created += 1;
  });
  return out;
}

function calendar_(name, create) {
  const found = CalendarApp.getAllOwnedCalendars().filter(c => c.getName().trim() === name)[0];
  if (found || !create) return found || null;
  return CalendarApp.createCalendar(name, { timeZone: TZ });
}

// ---------- reading the Sheet ----------

function rows_(sh) {
  if (!sh || sh.getLastRow() < 2) return [];
  const values = sh.getDataRange().getValues();
  const head = values[0].map(h => String(h).trim());
  return values.slice(1).map(r => { const o = {}; head.forEach((h, i) => { o[h] = r[i]; }); return o; });
}

// A Date, an ISO time, or the iOS "2026/12/14, 12:23:27 PM" form (Taipei time).
function when_(v) {
  if (v instanceof Date) return isNaN(v) ? null : v;
  const s = String(v == null ? '' : v).replace(/[\u00a0\u2009\u202f]/g, ' ').trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    const d = new Date(/(Z|[+-]\d{2}:?\d{2})$/.test(s) ? s : s + '+08:00');
    return isNaN(d) ? null : d;
  }
  const m = s.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2}),? +(\d{1,2}):(\d{2})(?::(\d{2}))? *(AM|PM)?/i);
  if (!m) return null;
  let h = +m[4];
  if (m[7]) { const pm = /pm/i.test(m[7]); if (h === 12) h = pm ? 12 : 0; else if (pm) h += 12; }
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], h, +m[5], +(m[6] || 0)) - 8 * 3600e3);
}

// The live Shortcuts put the date in front of the event name; take it off.
function stripDate_(v) {
  const s = String(v == null ? '' : v).replace(/[\u00a0\u2009\u202f]/g, ' ');
  const m = s.match(/^\d{4}[/-]\d{1,2}[/-]\d{1,2}(,? +|T)\d{1,2}:\d{2}(:\d{2}(\.\d+)?)? *(AM|PM|Z|[+-]\d{2}:?\d{2})? */i);
  return (m ? s.slice(m[0].length) : s).trim();
}
