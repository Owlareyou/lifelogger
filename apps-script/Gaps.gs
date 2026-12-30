/**
 * Evening gaps: the calendar is the source of truth, so the phone only asks about
 * evening time nothing covers yet.
 *
 * POST {token, log: "gaps", day?: "yyyy-MM-dd"} returns
 *   {ok, day, gaps: [{start, end, label, minutes, next}]}
 * - label is for reading only, in 12-hour times, naming what comes right after the gap:
 *   "6:28 PM → 7:30 PM, before AI meetup"; at the end of the window "…, until now" or
 *   "…, until midnight". next is that event's title ('' when nothing follows).
 *   start and end stay ISO times: they are what the Shortcut saves in the evening_tag.
 * - day defaults to now minus 6 h in Taipei, so a run before 06:00 checks the evening before.
 * - Window 18:00-24:00 of that day, cut off at now (never asks about the future).
 * - Covered = timed events on the six bucket calendars and Commute, plus evening_tag
 *   rows already in `signals` (the hourly calendar sync may not have drawn them yet).
 * - Only stretches of GAP_MIN_MINUTES or more are returned.
 * Calendars are read only (scope calendar.readonly).
 */

const GAP_CALENDARS = ['Work', 'Learning', 'Fun', 'Social', 'Self care', 'Appointment', 'Commute'];
const GAP_MIN_MINUTES = 30;
const EVENING_FROM_H = 18;
const TZ_OFFSET_MS = 8 * 3600e3; // Asia/Taipei, no daylight saving

function logGaps_(body) {
  const now = Date.now();
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(body.day || '')) ? body.day : eveningDay_(now);
  const win = eveningWindow_(day);
  const covered = [];
  const names = new Set(GAP_CALENDARS);
  CalendarApp.getAllCalendars()
    .filter(c => names.has(c.getName().trim()))
    .forEach(c => c.getEvents(new Date(win.start), new Date(win.end)).forEach(ev => {
      if (!ev.isAllDayEvent()) covered.push({ start: ev.getStartTime().getTime(), end: ev.getEndTime().getTime(), title: String(ev.getTitle() || '').trim() || c.getName().trim() });
    }));
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('signals');
  if (sh && sh.getLastRow() > 1) {
    const values = sh.getDataRange().getValues();
    const head = values[0].map(h => String(h).trim());
    const iS = head.indexOf('start'), iE = head.indexOf('end'), iT = head.indexOf('type'), iV = head.indexOf('value');
    values.slice(1).forEach(r => {
      if (String(r[iT]).trim() !== 'evening_tag') return;
      const s = signalTime_(r[iS]), e = signalTime_(r[iE]);
      if (s !== null && e !== null && e > s) covered.push({ start: s, end: e, title: (iV >= 0 ? String(r[iV]).trim() + ' ' : '') + '(tagged)' });
    });
  }
  return { ok: true, log: 'gaps', day: day, gaps: eveningGaps_(day, covered, now, GAP_MIN_MINUTES) };
}

/** yyyy-MM-dd of the evening a run at nowMs belongs to (Taipei, minus 6 h). */
function eveningDay_(nowMs) {
  return new Date(nowMs + TZ_OFFSET_MS - 6 * 3600e3).toISOString().slice(0, 10);
}

/** 18:00 to 24:00 Taipei on day, in epoch ms. */
function eveningWindow_(day) {
  const [y, m, d] = day.split('-').map(Number);
  const midnight = Date.UTC(y, m - 1, d) - TZ_OFFSET_MS;
  return { start: midnight + EVENING_FROM_H * 3600e3, end: midnight + 24 * 3600e3 };
}

/** Pure: uncovered stretches of at least minMinutes in day's evening, up to nowMs. */
function eveningGaps_(day, covered, nowMs, minMinutes) {
  const win = eveningWindow_(day);
  const end = Math.min(win.end, Math.floor(nowMs / 60000) * 60000);
  if (end <= win.start) return [];
  const spans = covered
    .map(c => ({ start: Math.max(c.start, win.start), end: Math.min(c.end, end), title: c.title || '' }))
    .filter(c => c.end > c.start)
    .sort((a, b) => a.start - b.start || (a.title < b.title ? -1 : 1));
  const gaps = [];
  let at = win.start;
  spans.forEach(c => {
    if (c.start > at) gaps.push({ start: at, end: c.start, next: c.title || 'the next event' });
    at = Math.max(at, c.end);
  });
  if (end > at) gaps.push({ start: at, end: end, next: '', until: end === win.end ? 'midnight' : 'now' });
  return gaps
    .filter(g => g.end - g.start >= minMinutes * 60000)
    .map(g => ({
      start: taipeiIso_(g.start, day), end: taipeiIso_(g.end, day),
      label: clock12_(g.start) + ' \u2192 ' + clock12_(g.end) + (g.next ? ', before ' + g.next : ', until ' + g.until),
      minutes: Math.round((g.end - g.start) / 60000),
      next: g.next,
    }));
}

/** ISO time in Taipei; midnight after the evening is written day + T24:00:00 so it keeps the evening's date. */
function taipeiIso_(ms, day) {
  if (ms === eveningWindow_(day).end) return day + 'T24:00:00+08:00';
  return new Date(ms + TZ_OFFSET_MS).toISOString().slice(0, 19) + '+08:00';
}

/** 12-hour Taipei clock: "6:28 PM", midnight "12:00 AM". */
function clock12_(ms) {
  const d = new Date(ms + TZ_OFFSET_MS), h = d.getUTCHours(), m = String(d.getUTCMinutes()).padStart(2, '0');
  return ((h + 11) % 12 + 1) + ':' + m + ' ' + (h < 12 ? 'AM' : 'PM');
}

function hhmm_(ms, day) {
  if (ms === eveningWindow_(day).end) return '24:00';
  return new Date(ms + TZ_OFFSET_MS).toISOString().slice(11, 16);
}

/** A Date, an ISO time, or the iOS "2026/12/14, 12:23:27 PM" form (Taipei) -> epoch ms or null. */
function signalTime_(v) {
  if (v instanceof Date) return isNaN(v) ? null : v.getTime();
  const s = String(v == null ? '' : v).replace(/[\u00a0\u2009\u202f]/g, ' ').trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    const t = Date.parse(/(Z|[+-]\d{2}:?\d{2})$/.test(s) ? s : s + '+08:00');
    return isNaN(t) ? null : t;
  }
  const m = s.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2}),? +(\d{1,2}):(\d{2})(?::(\d{2}))? *(AM|PM)?/i);
  if (!m) return null;
  let h = +m[4];
  if (m[7]) { const pm = /pm/i.test(m[7]); if (h === 12) h = pm ? 12 : 0; else if (pm) h += 12; }
  return Date.UTC(+m[1], +m[2] - 1, +m[3], h, +m[5], +(m[6] || 0)) - TZ_OFFSET_MS;
}

/** Run in the editor once to approve calendar access and see tonight's gaps in the log. */
function testGaps() {
  Logger.log(JSON.stringify(logGaps_({})));
}
