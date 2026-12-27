// LifeLog dashboard: logtime.js. "Log my time" page: walk through the time no calendar covers.
// Each file runs in its own scope; names other files use are put on window at the end.
//
// Decisions (Jing, 2026-12-28): check 07:00-24:00 of each day (cut off at now); covered = the six
// bucket calendars, Sleep and Commute, plus office time between arrive_work and leave_work pings;
// gaps under 40 minutes are ignored; longer gaps are split into pieces of about 1.5 hours;
// today by default, last 7 days on request. Each answer becomes an event on that bucket's
// calendar, created with the viewer's own Google Calendar connector when they tap the bucket.

const LL_LOG = { from_h: 7, min_gap_min: 40, piece_min: 90, days: 7 };
const LL_LOG_BUCKETS = ['Work', 'Learning', 'Fun', 'Social', 'Self care', 'Appointment'];

// Pure: covered intervals [startMs, endMs] + office pings -> pieces to ask about.
// days: list of 'yyyy-MM-dd' (Taipei). nowMs: the time now.
const llLogPieces = (covered, pings, days, nowMs) => {
  const H = 8 * 3600e3, M = 60e3;
  const at = (d, h) => Date.parse(d + 'T00:00:00Z') - H + h * 3600e3;
  const iv = covered.filter((c) => c && c[1] > c[0]).map((c) => [c[0], c[1]]);
  // office: arrive_work -> the next leave_work within 16 h; an open arrive today covers until now
  const ps = pings.slice().sort((a, b) => a.t - b.t);
  ps.forEach((p, i) => {
    if (p.k !== 'arrive_work') return;
    const leave = ps.slice(i + 1).find((q) => q.k === 'leave_work' || q.k === 'arrive_work');
    if (leave && leave.k === 'leave_work' && leave.t - p.t <= 16 * 3600e3) iv.push([p.t, leave.t]);
    else if (!leave && nowMs - p.t <= 16 * 3600e3) iv.push([p.t, nowMs]);
  });
  iv.sort((a, b) => a[0] - b[0]);
  const local = (t) => new Date(t + H).toISOString();
  const round5 = (t) => Math.round(t / (5 * M)) * 5 * M;
  const out = [];
  days.forEach((d) => {
    const w0 = at(d, LL_LOG.from_h), dayEnd = at(d, 24), w1 = Math.min(dayEnd, Math.floor(nowMs / M) * M);
    if (w1 <= w0) return;
    const gaps = []; let cur = w0;
    iv.forEach(([s, e]) => { if (e <= cur || s >= w1) return; if (s > cur) gaps.push([cur, Math.min(s, w1)]); cur = Math.max(cur, e); });
    if (cur < w1) gaps.push([cur, w1]);
    gaps.filter(([s, e]) => e - s >= LL_LOG.min_gap_min * M).forEach(([s, e]) => {
      const n = Math.max(1, Math.ceil((e - s) / (LL_LOG.piece_min * M)));
      const cuts = [s]; for (let i = 1; i < n; i += 1) cuts.push(round5(s + (e - s) * i / n)); cuts.push(e);
      const clock = (t) => (t === dayEnd ? '24:00' : local(t).slice(11, 16));
      const iso = (t) => local(t).slice(0, 16) + ':00';
      for (let i = 0; i < n; i += 1) {
        const a = cuts[i], b = cuts[i + 1];
        out.push({ piece_id: d + 'T' + clock(a), day: d, start: clock(a), end: clock(b), minutes: Math.round((b - a) / M),
          start_local: iso(a), end_local: iso(b), gap: clock(s) + '\u2013' + clock(e), part: n > 1 ? (i + 1) + ' of ' + n : '' });
      }
    });
  });
  return out;
};

const LL_LOG_INPUTS = (window.LL_CAL || []).concat(window.LL_CAL_OTHER || []).map((c) => c.id).concat(['time']);

dash.calc('log_pieces', {
  inputs: LL_LOG_INPUTS,
  title: 'Time to log',
  description: 'For today and the 6 days before it (Taipei), 07:00 to 24:00 and never past now: the stretches no event covers on the six bucket calendars, Sleep or Commute, and not between an arrive_work and leave_work ping. Stretches under 40 minutes are left out; longer ones are split into pieces of about an hour and a half, cut on 5-minute marks.',
  fn: (...lists) => {
    const time = lists.pop() || [];
    const covered = [];
    lists.forEach((rows) => (rows || []).forEach((r) => { if (!r.all_day && r.start_ts != null) covered.push([Number(r.start_ts), Number(r.end_ts)]); }));
    const key = (v) => String(v || '').toLowerCase().trim().replace(/[ -]+/g, '_');
    const pings = time.map((r) => ({ k: key(r.event), t: Number(r.ts) })).filter((p) => /^(arrive|leave)_work$/.test(p.k) && !isNaN(p.t));
    const now = Date.now(), H = 8 * 3600e3, today = new Date(now + H).toISOString().slice(0, 10);
    const days = []; for (let i = LL_LOG.days - 1; i >= 0; i -= 1) days.push(new Date(Date.parse(today + 'T00:00:00Z') - i * 864e5).toISOString().slice(0, 10));
    return llLogPieces(covered, pings, days, now);
  },
});

// What this visit has answered or skipped (kept only while the page is open).
const LL_LOG_STATE = { range: 'today', done: new Set(), skipped: new Set(), busy: false, msg: '', calIds: null };

const llLogCalendarId = async (mcp, bucket) => {
  if (!LL_LOG_STATE.calIds) {
    const res = await mcp.callTool('Google Calendar', 'list_calendars', {});
    const list = (res && res.payload && res.payload.calendars) || [];
    LL_LOG_STATE.calIds = new Map(list.map((c) => [String(c.summary || '').trim(), c.id]));
  }
  return LL_LOG_STATE.calIds.get(bucket) || null;
};

const llLogSave = async (piece, bucket, note) => {
  if (LL_LOG_STATE.busy) return;
  LL_LOG_STATE.busy = true; LL_LOG_STATE.msg = 'Adding ' + piece.start + '\u2013' + piece.end + ' to ' + bucket + '\u2026'; dash.draw('logPieces');
  try {
    const mcp = await claude.use('mcp');
    if (!mcp) throw new Error('Your Google Calendar can\u2019t be reached from this view.');
    const calendarId = await llLogCalendarId(mcp, bucket);
    if (!calendarId) throw new Error('No calendar named ' + bucket + ' was found.');
    const endLocal = piece.end === '24:00' ? new Date(Date.parse(piece.day + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10) + 'T00:00:00' : piece.end_local;
    await mcp.callTool('Google Calendar', 'create_event', {
      calendarId, summary: note || bucket, startTime: piece.start_local, endTime: endLocal, timeZone: 'Asia/Taipei',
      description: 'Logged from the LifeLog dashboard (Log my time).' + (note ? ' Note: ' + note : ''), useDefaultReminders: false,
    });
    LL_LOG_STATE.done.add(piece.piece_id);
    LL_LOG_STATE.msg = 'Added ' + piece.start + '\u2013' + piece.end + ' to ' + bucket + '.';
    const c = (window.LL_CAL || []).find((x) => x.bucket === bucket); if (c) dash.refresh(c.id);
  } catch (e) {
    LL_LOG_STATE.msg = 'Not saved: ' + ((e && e.message) || String(e));
  } finally {
    LL_LOG_STATE.busy = false; dash.draw('logPieces');
  }
};

dash.draw('logPieces', (el) => {
  const s = dash.data('log_pieces');
  el.replaceChildren();
  const p = (cls, text) => { const x = document.createElement('p'); if (cls) x.className = cls; x.textContent = text; el.appendChild(x); return x; };
  if (s.status === 'loading') { p('ll-empty', 'Reading your calendars\u2026'); return; }
  if (s.status !== 'ok') { p('ll-empty', s.status === 'error' ? 'Couldn\u2019t read your calendars.' : '\u2014'); return; }
  const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
  const all = (s.data || []).filter((r) => LL_LOG_STATE.range === 'week' || r.day === today);
  const left = all.filter((r) => !LL_LOG_STATE.done.has(r.piece_id) && !LL_LOG_STATE.skipped.has(r.piece_id));
  if (LL_LOG_STATE.msg) p('ll-log-msg', LL_LOG_STATE.msg);
  if (!left.length) { p('ll-log-done', all.length ? 'All done: every stretch in this range is logged or skipped.' : (LL_LOG_STATE.range === 'week' ? 'Nothing to log: your calendars cover the last 7 days.' : 'Nothing to log: your calendars cover today so far.')); return; }
  const r = left[0];
  const card = document.createElement('div'); card.className = 'll-log-card'; el.appendChild(card);
  const head = document.createElement('p'); head.className = 'll-log-when';
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(r.day + 'T00:00:00Z').getUTCDay()];
  head.appendChild(document.createTextNode(wd + ' ' + r.day.slice(5).replace('-', '/') + ' \u00b7 '));
  const t = document.createElement('b'); t.dataset.source = 'log_pieces'; t.dataset.field = 'start'; t.dataset.where = 'piece_id=' + encodeURIComponent(r.piece_id);
  t.textContent = r.start + '\u2013' + r.end; head.appendChild(t);
  head.appendChild(document.createTextNode(' (' + (r.minutes >= 60 ? Math.floor(r.minutes / 60) + ' h ' : '') + (r.minutes % 60 ? (r.minutes % 60) + ' min' : '').trim() + ')'));
  card.appendChild(head);
  const sub = document.createElement('p'); sub.className = 'll-sub';
  sub.textContent = r.part ? 'Part ' + r.part + ' of the free stretch ' + r.gap + '. What were you doing?' : 'Nothing on your calendars. What were you doing?';
  card.appendChild(sub);
  const note = document.createElement('input'); note.type = 'text'; note.className = 'll-log-note'; note.maxLength = 80; note.placeholder = 'Note (optional), e.g. gym, dinner with Mom';
  note.setAttribute('aria-label', 'Note for this stretch (optional)');
  card.appendChild(note);
  const row = document.createElement('div'); row.className = 'll-log-buckets'; card.appendChild(row);
  LL_LOG_BUCKETS.forEach((b) => {
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'll-btn ll-log-b'; btn.textContent = b; btn.disabled = LL_LOG_STATE.busy;
    btn.setAttribute('aria-label', 'Add ' + r.start + ' to ' + r.end + ' to your ' + b + ' calendar');
    btn.addEventListener('click', () => llLogSave(r, b, note.value.trim()));
    row.appendChild(btn);
  });
  const skip = document.createElement('button'); skip.type = 'button'; skip.className = 'll-btn ll-log-skip'; skip.textContent = 'Skip'; skip.disabled = LL_LOG_STATE.busy;
  skip.addEventListener('click', () => { LL_LOG_STATE.skipped.add(r.piece_id); LL_LOG_STATE.msg = ''; dash.draw('logPieces'); });
  row.appendChild(skip);
  if (left.length > 1) {
    p('ll-sub', 'Still to go after this one (' + (left.length - 1) + '):');
    const ul = document.createElement('ul'); ul.className = 'll-log-list';
    left.slice(1, 13).forEach((x) => { const li = document.createElement('li'); li.textContent = x.day.slice(5).replace('-', '/') + '  ' + x.start + '\u2013' + x.end; ul.appendChild(li); });
    if (left.length > 13) { const li = document.createElement('li'); li.textContent = '\u2026 and ' + (left.length - 13) + ' more'; ul.appendChild(li); }
    el.appendChild(ul);
  }
});

// Range switch: listeners only; it changes which pieces the drawing shows.
document.querySelectorAll('input[name="ll-log-range"]').forEach((inp) => inp.addEventListener('change', () => {
  if (!inp.checked) return;
  LL_LOG_STATE.range = inp.value === 'week' ? 'week' : 'today'; LL_LOG_STATE.msg = '';
  dash.draw('logPieces');
}));
document.querySelectorAll('#ll-log-reload').forEach((b) => b.addEventListener('click', () => {
  LL_LOG_INPUTS.forEach((id) => dash.refresh(id)); LL_LOG_STATE.msg = '';
}));

Object.assign(window, { llLogPieces, LL_LOG });
