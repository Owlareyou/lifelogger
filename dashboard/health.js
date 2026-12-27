// LifeLog dashboard: health.js. A warning banner when a background job has gone quiet.
// Each file runs in its own scope; names other files use are put on window at the end.
// Reads the Sheet's heartbeat tab: one row per job (job | last_ok | detail | updated_at), written
// by the hourly calendar sync (Apps Script) and by the daily Garmin puller on the Mac (via the
// web app's "heartbeat" log) after each successful run.

// How long each job may stay quiet before the banner warns (suggested limits, change freely).
const LL_JOBS = [
  { job: 'calendar_sync', name: 'Calendar sync', limit_h: 3, note: 'it runs hourly on Google\u2019s servers, so blocks on your Sleep, Commute and bucket calendars may be out of date' },
  { job: 'garmin_pull', name: 'Garmin puller', limit_h: 36, note: 'it runs daily at 09:20 on the Mac, so the Mac may have been asleep or off; new nights wait until it runs' },
];

dash.loader('heartbeat', { description: 'Turns the heartbeat tab into one row per job: when it last ran successfully (last_ok, with its time zone) and what it reported.', fn: ({ answer }) => {
  if (answer && answer.error) throw new Error(answer.error.message || String(answer.error));
  const a = (answer && answer.values) ? answer : ((answer && answer.content) || {});
  const values = Array.isArray(a.values) ? a.values : [];
  const header = (values[0] || []).map((h) => String(h).trim());
  const get = (r, k) => { const i = header.indexOf(k); return i < 0 || r[i] == null ? '' : String(r[i]).trim(); };
  const rows = values.slice(1).map((r) => ({ job: get(r, 'job'), last_ok: get(r, 'last_ok'), detail: get(r, 'detail') })).filter((r) => r.job);
  return { columns: ['job', 'last_ok', 'detail'], rows };
} });

dash.calc('job_health', {
  inputs: ['heartbeat'],
  title: 'Background jobs',
  description: 'For the calendar sync and the Garmin puller: when each last ran successfully (Taipei time), hours since then as of when the page loaded, its limit (3 hours for the hourly sync, 36 hours for the daily puller), and whether it is past it. A job with no record counts as past its limit.',
  fn: (heartbeat) => {
    const now = Date.now(), H = 8 * 3600e3;
    const by = new Map((heartbeat || []).map((r) => [r.job, r]));
    return LL_JOBS.map((j) => {
      const r = by.get(j.job), t = r ? Date.parse(r.last_ok) : NaN;
      const has = !isNaN(t), hours = has ? Math.max(0, Math.round((now - t) / 36e5 * 10) / 10) : null;
      const local = has ? new Date(t + H).toISOString() : '';
      return { job: j.job, name: j.name, limit_h: j.limit_h, last_ok: has ? local.slice(5, 10).replace('-', '/') + ' ' + local.slice(11, 16) : 'never', hours_since: hours, stale: !has || hours > j.limit_h, detail: r ? r.detail : '' };
    });
  },
});

dash.draw('staleBanner', (el) => {
  const s = dash.data('job_health');
  el.replaceChildren();
  if (s.status !== 'ok') return; // no banner while loading or when the tab can't be read
  const notes = new Map(LL_JOBS.map((j) => [j.job, j.note]));
  (s.data || []).filter((r) => r.stale).forEach((r) => {
    const p = document.createElement('p');
    const b = document.createElement('b'); b.textContent = r.name; p.appendChild(b);
    if (r.hours_since == null) {
      p.appendChild(document.createTextNode(' has no record of a successful run yet; ' + notes.get(r.job) + '.'));
    } else {
      p.appendChild(document.createTextNode(' last ran '));
      const h = document.createElement('span'); h.dataset.source = 'job_health'; h.dataset.field = 'hours_since'; h.dataset.where = 'job=' + r.job;
      h.textContent = String(r.hours_since); p.appendChild(h);
      p.appendChild(document.createTextNode(' hours ago (' + r.last_ok + ', limit ' + r.limit_h + ' h); ' + notes.get(r.job) + '.'));
    }
    el.appendChild(p);
  });
});

Object.assign(window, { LL_JOBS });
