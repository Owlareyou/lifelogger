// LifeLog dashboard: glance.js. "This week" page: one look in bed, on the phone.
// Each file runs in its own scope; names other files use are put on window at the end.
//
// Decisions (Jing, 2026-12-28/29):
// - Top: actual against target. Learning 7.5 h a week; sleep 7 h a night to start, 8 h after
//   5 nights in a row at 7 h or more, back to 7 h after 2 nights in a row under 8 h.
// - "This week" = Monday to now, with a pace mark for where the target says you'd be by now.
// - Work and commute: no target; each weekday's usual (the 8 weeks before) as a faint bar with
//   this week's day on top. A finished day is "way off" when its total is more than 1 hour from usual.
// - Social and Self care get a small line each; Fun and Appointment go into one total.
// - Trend: a small line per target over the last 8 weeks.
// - Just show it: neutral, no alarm colours. Missing data is a blank marked "no data", never zero.
// Learning = the Learning calendar plus office time on Saturday and Sunday (earlier rule).
// Work and commute = office time (arrive_work to leave_work pings) with the Work and Commute
// calendars, overlaps counted once, Monday to Friday.

const LL_TARGETS = { learning_h: 7.5, sleep_low: 7, sleep_high: 8, up_after: 5, down_after: 2, sleep_from: '2026-12-29', way_off_h: 1, weeks: 8 };

// ---------- pure model (tested by node dashboard/glance.test.js) ----------
const llGlance = (inp, nowMs) => {
  const H = 8 * 3600e3, DAY = 864e5;
  const dayOf = (t) => new Date(t + H).toISOString().slice(0, 10);
  const startOf = (d) => Date.parse(d + 'T00:00:00Z') - H;
  const shift = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
  const r1 = (v) => (v == null ? null : Math.round(v * 10) / 10);
  const today = dayOf(nowMs);
  const dow = (new Date(Date.parse(today + 'T00:00:00Z')).getUTCDay() + 6) % 7; // 0 = Monday
  const monday = shift(today, -dow);
  const weekend = (d) => [0, 6].includes(new Date(d + 'T00:00:00Z').getUTCDay());

  const timed = (rows) => (rows || []).filter((r) => !r.all_day && r.start_ts != null).map((r) => [Number(r.start_ts), Number(r.end_ts)]);
  const union = (iv) => {
    const s = iv.filter((x) => x[1] > x[0]).sort((a, b) => a[0] - b[0]), out = [];
    s.forEach(([a, b]) => { const l = out[out.length - 1]; if (l && a <= l[1]) l[1] = Math.max(l[1], b); else out.push([a, b]); });
    return out;
  };
  const hoursIn = (iv, a, b) => union(iv).reduce((t, [s, e]) => t + Math.max(0, Math.min(e, b) - Math.max(s, a)), 0) / 36e5;
  const touches = (iv, a, b) => iv.some(([s, e]) => e > a && s < b);

  // office time from pings: arrive_work -> the next leave_work within 16 h; an open arrive covers until now
  const key = (v) => String(v || '').toLowerCase().trim().replace(/[ -]+/g, '_');
  const pings = (inp.time || []).map((r) => ({ k: key(r.event), t: Number(r.ts) })).filter((p) => /^(arrive|leave)_work$/.test(p.k) && !isNaN(p.t)).sort((a, b) => a.t - b.t);
  const office = [];
  pings.forEach((p, i) => {
    if (p.k !== 'arrive_work') return;
    const nx = pings.slice(i + 1).find((q) => q.k === 'leave_work' || q.k === 'arrive_work');
    if (nx && nx.k === 'leave_work' && nx.t - p.t <= 16 * 3600e3) office.push([p.t, nx.t]);
    else if (!nx && nowMs - p.t <= 16 * 3600e3) office.push([p.t, nowMs]);
  });
  // split office time into weekday work and weekend learning, cut at Taipei midnight
  const officeWork = [], officeLearn = [];
  office.forEach(([s, e]) => { let a = s; while (a < e) { const d = dayOf(a), cut = Math.min(e, startOf(d) + DAY); (weekend(d) ? officeLearn : officeWork).push([a, cut]); a = cut; } });

  const cal = inp.cal || {}, other = inp.other || {};
  const learnIv = timed(cal.Learning).concat(officeLearn);
  // each calendar counts from its own first event (they were started at different times): weeks
  // before it are "no data"; after it an empty week is 0. The Work calendar isn't used here.
  const first = (iv) => (iv.length ? Math.min(...iv.map((x) => x[0])) : null);
  const workIv = officeWork.concat(timed(cal.Work), timed(other.Commute));

  // sleep: the target night by night
  const nights = (inp.nights || []).filter((n) => n && n.night && !n.off && n.asleep_h > 0).slice().sort((a, b) => (a.night < b.night ? -1 : 1));
  const byNight = new Map(nights.map((n) => [n.night, n]));
  const T = LL_TARGETS;
  const changes = [{ from: T.sleep_from, target: T.sleep_low }];
  let target = T.sleep_low, streak = 0;
  nights.filter((n) => n.night >= T.sleep_from).forEach((n) => {
    if (target === T.sleep_low) { streak = n.asleep_h >= T.sleep_low ? streak + 1 : 0; if (streak >= T.up_after) { target = T.sleep_high; streak = 0; changes.push({ from: shift(n.night, 1), target }); } }
    else { streak = n.asleep_h < T.sleep_high ? streak + 1 : 0; if (streak >= T.down_after) { target = T.sleep_low; streak = 0; changes.push({ from: shift(n.night, 1), target }); } }
  });
  const targetOn = (d) => changes.filter((c) => c.from <= d).reduce((t, c) => c.target, T.sleep_low);

  // weeks: 0 = this week (Monday to now), 1..8 = the weeks before
  const weeks = [];
  for (let w = 0; w <= T.weeks; w += 1) {
    const from = shift(monday, -7 * w), a = startOf(from), end = a + 7 * DAY, b = Math.min(end, nowMs);
    const hrsOf = (iv) => { const f = first(iv); return f != null && end > f ? r1(hoursIn(iv, a, b)) : null; };
    const hrs = (bucket) => hrsOf(timed(cal[bucket]));
    const wn = []; for (let i = 0; i < 7; i += 1) { const n = byNight.get(shift(from, i)); if (n && shift(from, i) <= today) wn.push(n); }
    weeks.push({
      week: from, label: llShortDay(from), this_week: w === 0,
      learning: hrsOf(learnIv),
      sleep_avg: wn.length ? r1(wn.reduce((t, n) => t + n.asleep_h, 0) / wn.length) : null, sleep_n: wn.length,
      sleep_target: targetOn(w === 0 ? today : shift(from, 6)),
      social: hrs('Social'), self_care: hrs('Self care'), fun: hrs('Fun'), appointment: hrs('Appointment'),
    });
  }
  weeks.forEach((x) => { x.other = x.fun == null && x.appointment == null ? null : r1((x.fun || 0) + (x.appointment || 0)); });

  // this week's targets
  const wk0 = weeks[0], a0 = startOf(monday);
  const frac = Math.min(1, Math.max(0, (nowMs - a0) / (7 * DAY)));
  const planned = r1(hoursIn(learnIv, nowMs, a0 + 7 * DAY));
  const learnDone = wk0.learning == null ? 0 : wk0.learning;
  const learning = { done: wk0.learning, target: T.learning_h, pace: r1(T.learning_h * frac), planned, ahead: r1(learnDone - T.learning_h * frac) };
  const sleepNights = [];
  for (let i = 0; i < 7; i += 1) {
    const d = shift(monday, i), n = byNight.get(d), tg = targetOn(d);
    sleepNights.push({ day: d, wd: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][i], hours: n ? r1(n.asleep_h) : null, target: tg,
      state: d > today ? 'ahead' : n ? (n.asleep_h >= tg ? 'met' : 'under') : 'none' });
  }
  const rec = sleepNights.filter((n) => n.hours != null);
  const sleep = { avg: wk0.sleep_avg, nights: rec.length, met: rec.filter((n) => n.state === 'met').length, target: targetOn(today), next_target: target };

  // work and commute, Monday to Friday
  const dayHours = (d) => { const a = startOf(d), b = Math.min(a + DAY, nowMs); return touches(workIv, a, a + DAY) ? r1(hoursIn(workIv, a, b)) : null; };
  const workdays = [];
  for (let i = 0; i < 5; i += 1) {
    const d = shift(monday, i);
    const past = []; for (let w = 1; w <= T.weeks; w += 1) { const h = dayHours(shift(d, -7 * w)); if (h != null) past.push(h); }
    const usual = past.length ? r1(past.reduce((t, h) => t + h, 0) / past.length) : null;
    const state = d > today ? 'ahead' : d === today ? 'today' : 'done';
    const h = state === 'ahead' ? null : dayHours(d);
    const diff = h != null && usual != null ? r1(h - usual) : null;
    workdays.push({ day: d, wd: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'][i], hours: h, usual, usual_n: past.length, diff, state,
      way_off: state === 'done' && diff != null && Math.abs(diff) > T.way_off_h });
  }
  return { today, monday, learning, sleep, sleepNights, workdays, weeks };
};
const llShortDay = (d) => ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+d.slice(5, 7) - 1] + ' ' + (+d.slice(8, 10));

// ---------- calcs ----------
const LL_GL_CAL = (window.LL_CAL || []), LL_GL_OTHER = (window.LL_CAL_OTHER || []);
const LL_GL_INPUTS = LL_GL_CAL.map((c) => c.id).concat(LL_GL_OTHER.map((c) => c.id), ['time', 'sleep_all']);
const llGlanceFrom = (lists) => {
  const cal = {}, other = {};
  LL_GL_CAL.forEach((c, i) => { cal[c.bucket] = lists[i] || []; });
  LL_GL_OTHER.forEach((c, i) => { other[c.bucket] = lists[LL_GL_CAL.length + i] || []; });
  const n = LL_GL_CAL.length + LL_GL_OTHER.length;
  return llGlance({ cal, other, time: lists[n] || [], nights: lists[n + 1] || [] }, Date.now());
};
const LL_GL_NOTE = 'Weeks run Monday to Sunday, Taipei time; this week counts up to now.';
dash.calc('glance_targets', {
  inputs: LL_GL_INPUTS,
  title: 'This week against your targets',
  description: 'Learning: hours on the Learning calendar plus Saturday and Sunday office time, Monday to now, against 7.5 h a week; pace is 7.5 h times the share of the week gone by. Sleep: average hours asleep over recorded nights this week (nights marked as watch errors left out), and how many met that night\u2019s target (7 h to start; 8 h after 5 nights in a row at 7 h or more; back to 7 h after 2 nights in a row under 8 h). ' + LL_GL_NOTE,
  fn: (...lists) => {
    const g = llGlanceFrom(lists);
    return [
      { kind: 'learning', actual: g.learning.done, target: g.learning.target, pace: g.learning.pace, ahead: g.learning.ahead, planned: g.learning.planned, nights: null, met: null, next_target: null },
      { kind: 'sleep', actual: g.sleep.avg, target: g.sleep.target, pace: null, ahead: null, planned: null, nights: g.sleep.nights, met: g.sleep.met, next_target: g.sleep.next_target },
    ];
  },
});
dash.calc('glance_nights', {
  inputs: LL_GL_INPUTS,
  title: 'Sleep this week, night by night',
  description: 'Monday to Sunday this week: hours asleep each night (the night is the date you woke up), that night\u2019s target, and whether it met it. A night with no usable record is "no data"; nights still ahead are blank.',
  fn: (...lists) => llGlanceFrom(lists).sleepNights,
});
dash.calc('glance_workdays', {
  inputs: LL_GL_INPUTS,
  title: 'Work and commute, this week against your usual',
  description: 'Monday to Friday: hours of office time (arrive_work to leave_work pings) together with the Work and Commute calendars, overlaps counted once, and the usual for that weekday (average of the 8 weeks before, days with data only). A finished day more than 1 hour from its usual is marked. Days with no ping or block are "no data".',
  fn: (...lists) => llGlanceFrom(lists).workdays,
});
dash.calc('glance_weeks', {
  inputs: LL_GL_INPUTS,
  title: 'Week by week',
  description: 'This week and the 8 before it: learning hours, average sleep over recorded nights and the sleep target in force, and hours on the Social, Self care, Fun and Appointment calendars. Each calendar counts from its own first event: weeks before it are "no data", not zero; after it an empty week is 0. ' + LL_GL_NOTE,
  fn: (...lists) => llGlanceFrom(lists).weeks.slice().reverse(),
});

// ---------- drawing ----------
const LL_GL = { olive: '#5B6A1F', ochre: '#CC9435', rust: '#A8462A', faint: '#E8DFCF', track: '#EFE8DA', ink: '#3B342B', muted: '#7A6F60' };
const llH = (v) => (v == null ? 'no data' : (Math.round(v * 10) / 10) + ' h');
const llGlState = (el, id) => {
  const s = dash.data(id);
  if (s.status === 'loading') return null;
  el.classList.remove('dash-skeleton');
  if (s.status !== 'ok') { el.replaceChildren(); const p = document.createElement('p'); p.className = 'll-empty'; p.textContent = s.status === 'error' ? 'Couldn\u2019t load this. Press Load new entries to try again.' : '\u2014'; el.appendChild(p); return null; }
  return s.data || [];
};
const llEl = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text != null) x.textContent = text; return x; };
const llTipAt = (el, tip, ev, text) => { tip.hidden = false; tip.textContent = text; const r = el.getBoundingClientRect(); tip.style.left = Math.max(0, Math.min(ev.clientX - r.left - 60, el.clientWidth - 180)) + 'px'; tip.style.top = Math.max(0, ev.clientY - r.top - 36) + 'px'; };

// Learning: big number, a bar against the target and a rust pace mark
dash.draw('glLearning', (el) => {
  const rows = llGlState(el, 'glance_targets'); if (!rows) return;
  const r = rows.find((x) => x.kind === 'learning'); el.replaceChildren();
  const big = llEl('p', 'gl-big'); const v = llEl('span', null, llH(r.actual)); v.dataset.source = 'glance_targets'; v.dataset.field = 'actual'; v.dataset.where = 'kind=learning';
  big.appendChild(v); big.appendChild(llEl('span', 'gl-of', ' of ' + r.target + ' h')); el.appendChild(big);
  const w = Math.max(260, LL.width(el)), h = 34, x = d3.scaleLinear().domain([0, Math.max(r.target, r.actual || 0)]).range([0, w]);
  const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${w} ${h}`).attr('height', h).attr('role', 'img')
    .attr('aria-label', `Learning ${llH(r.actual)} of ${r.target} h this week; pace for now ${r.pace} h`);
  svg.append('rect').attr('x', 0).attr('y', 8).attr('width', x(r.target)).attr('height', 14).attr('rx', 4).style('fill', LL_GL.track);
  if (r.actual) svg.append('rect').attr('x', 0).attr('y', 8).attr('width', Math.max(4, x(r.actual))).attr('height', 14).attr('rx', 4).style('fill', LL_GL.olive);
  svg.append('line').attr('x1', x(r.pace)).attr('x2', x(r.pace)).attr('y1', 2).attr('y2', 28).style('stroke', LL_GL.rust).style('stroke-width', 2.5);
  const line = r.actual == null ? 'Nothing on your calendars this week yet.' : Math.abs(r.ahead) < 0.25 ? 'On pace for now (' + r.pace + ' h).' : llH(Math.abs(r.ahead)) + (r.ahead > 0 ? ' ahead of' : ' behind') + ' the pace for now (' + r.pace + ' h).';
  el.appendChild(llEl('p', 'gl-line', line + (r.planned ? ' ' + llH(r.planned) + ' more is on the calendar later this week.' : '')));
});

// Sleep: big number and one column per night, with a dashed rust line at that night's target
dash.draw('glSleep', (el) => {
  const rows = llGlState(el, 'glance_targets'); if (!rows) return;
  const nights = (dash.data('glance_nights').data || []);
  const r = rows.find((x) => x.kind === 'sleep'); el.replaceChildren();
  const big = llEl('p', 'gl-big'); const v = llEl('span', null, r.actual == null ? 'no data' : r.actual + ' h'); v.dataset.source = 'glance_targets'; v.dataset.field = 'actual'; v.dataset.where = 'kind=sleep';
  big.appendChild(v); big.appendChild(llEl('span', 'gl-of', ' a night, target ' + r.target + ' h')); el.appendChild(big);
  const w = Math.max(260, LL.width(el)), h = 120, m = { t: 16, b: 20 }, max = 10;
  const x = d3.scaleBand().domain(nights.map((n) => n.day)).range([0, w]).padding(0.28);
  const y = d3.scaleLinear().domain([0, max]).range([h - m.b, m.t]);
  const tip = LL.tip(el);
  const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${w} ${h}`).attr('height', h).attr('role', 'img').attr('aria-label', 'Hours asleep each night this week against the target');
  nights.forEach((n) => {
    const cx = x(n.day) + x.bandwidth() / 2, g = svg.append('g');
    if (n.hours != null) g.append('rect').attr('x', x(n.day)).attr('width', x.bandwidth()).attr('y', y(Math.min(max, n.hours))).attr('height', y(0) - y(Math.min(max, n.hours))).attr('rx', 4).style('fill', LL_GL.olive).style('opacity', n.state === 'met' ? 1 : 0.55);
    g.append('line').attr('x1', x(n.day) - 3).attr('x2', x(n.day) + x.bandwidth() + 3).attr('y1', y(n.target)).attr('y2', y(n.target)).style('stroke', LL_GL.rust).style('stroke-width', 2).style('stroke-dasharray', '4 3');
    g.append('text').attr('class', 'll-val').attr('x', cx).attr('y', n.hours != null ? y(Math.min(max, n.hours)) - 4 : y(0) - 4).attr('text-anchor', 'middle').text(n.hours != null ? n.hours : n.state === 'none' ? 'no data' : '');
    g.append('text').attr('class', 'll-label').attr('x', cx).attr('y', h - 4).attr('text-anchor', 'middle').text(n.wd);
    g.append('rect').attr('x', x(n.day) - x.step() * 0.14).attr('width', x.step()).attr('y', 0).attr('height', h).style('fill', 'transparent')
      .on('pointerenter pointermove', (ev) => llTipAt(el, tip, ev, n.wd + ' ' + llShortDay(n.day) + ': ' + (n.hours != null ? n.hours + ' h, target ' + n.target + ' h' : n.state === 'none' ? 'no data' : 'still ahead')))
      .on('pointerleave', () => { tip.hidden = true; });
  });
  const line = r.nights ? r.met + ' of ' + r.nights + ' recorded night' + (r.nights === 1 ? '' : 's') + ' at target.' : 'No recorded nights this week yet.';
  el.appendChild(llEl('p', 'gl-line', line + (r.next_target !== r.target ? ' From tonight the target is ' + r.next_target + ' h.' : '')));
});

// Work and commute: usual as a faint bar, this week's day on top
dash.draw('glWork', (el) => {
  const rows = llGlState(el, 'glance_workdays'); if (!rows) return;
  el.replaceChildren();
  const tip = LL.tip(el);
  const w = Math.max(260, LL.width(el)), row = 34, lw = 46, rw = 118, h = rows.length * row;
  const max = Math.max(1, d3.max(rows, (r) => Math.max(r.hours || 0, r.usual || 0)));
  const x = d3.scaleLinear().domain([0, max]).range([lw, w - rw]);
  const svg = d3.select(el).insert('svg', ':first-child').attr('viewBox', `0 0 ${w} ${h}`).attr('height', h).attr('role', 'img').attr('aria-label', 'Work and commute hours each weekday this week, against your usual for that weekday');
  rows.forEach((r, i) => {
    const y0 = i * row, g = svg.append('g');
    g.append('text').attr('class', 'll-label').attr('x', 0).attr('y', y0 + row / 2).attr('dy', '0.35em').text(r.wd);
    if (r.usual != null) g.append('rect').attr('x', lw).attr('y', y0 + 6).attr('width', Math.max(4, x(r.usual) - lw)).attr('height', row - 12).attr('rx', 4).style('fill', LL_GL.faint);
    if (r.hours != null) g.append('rect').attr('x', lw).attr('y', y0 + 11).attr('width', Math.max(4, x(r.hours) - lw)).attr('height', row - 22).attr('rx', 4).style('fill', LL_GL.ochre);
    const txt = r.state === 'ahead' ? (r.usual != null ? 'usual ' + llH(r.usual) : '') : r.hours == null ? (r.state === 'today' ? 'nothing yet' : 'no data') : llH(r.hours) + (r.state === 'today' ? ' so far' : '');
    const t = g.append('text').attr('class', 'll-val').attr('x', w - rw + 8).attr('y', y0 + row / 2).attr('dy', '0.35em').text(txt);
    if (r.way_off) t.append('tspan').attr('class', 'gl-flag').text('  ' + (r.diff > 0 ? '+' : '\u2212') + llH(Math.abs(r.diff)));
    g.append('rect').attr('x', 0).attr('y', y0).attr('width', w).attr('height', row).style('fill', 'transparent')
      .on('pointerenter pointermove', (ev) => llTipAt(el, tip, ev, r.wd + ' ' + llShortDay(r.day) + ': ' + (r.hours == null ? (r.state === 'ahead' ? 'still ahead' : 'no data') : llH(r.hours)) + (r.usual != null ? ', usual ' + llH(r.usual) + ' (' + r.usual_n + ' weeks)' : ', no usual yet')))
      .on('pointerleave', () => { tip.hidden = true; });
  });
  const off = rows.filter((r) => r.way_off);
  el.appendChild(llEl('p', 'gl-line', off.length ? off.map((r) => r.wd + ' was ' + llH(Math.abs(r.diff)) + (r.diff > 0 ? ' more' : ' less') + ' than usual').join('; ') + '.' : 'No day this week is more than an hour from its usual.'));
});

// a small line over the weeks: points, gaps for "no data", an optional target line
const llSpark = (el, weeks, field, opt) => {
  const w = opt.w || Math.max(260, LL.width(el)), h = opt.h || 64, m = { t: 8, b: opt.axis ? 26 : 6, l: 2, r: 2 };
  const pts = weeks.map((x, i) => ({ i, x, v: x[field] }));
  const tgt = opt.target ? weeks.map((x) => opt.target(x)) : [];
  const max = Math.max(1, d3.max(pts, (p) => p.v || 0), d3.max(tgt) || 0) * 1.1;
  const lo = opt.min == null ? 0 : Math.min(opt.min, d3.min(pts, (p) => (p.v == null ? opt.min : p.v)) - 0.5);
  const xs = d3.scaleLinear().domain([0, weeks.length - 1]).range([m.l + 6, w - m.r - (opt.labels ? 44 : 6)]), ys = d3.scaleLinear().domain([lo, max]).range([h - m.b, m.t]);
  const tip = LL.tip(el);
  const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${w} ${h}`).attr('height', h).attr('role', 'img').attr('aria-label', opt.aria);
  if (opt.target) svg.append('path').attr('d', d3.line().curve(d3.curveStepAfter).x((d, i) => xs(i)).y((d) => ys(d))(tgt)).style('fill', 'none').style('stroke', LL_GL.rust).style('stroke-width', 1.5).style('stroke-dasharray', '4 3');
  svg.append('path').attr('d', d3.line().defined((p) => p.v != null).x((p) => xs(p.i)).y((p) => ys(p.v))(pts)).style('fill', 'none').style('stroke', opt.color).style('stroke-width', 2);
  svg.append('g').selectAll('circle').data(pts.filter((p) => p.v != null)).join('circle').attr('cx', (p) => xs(p.i)).attr('cy', (p) => ys(p.v)).attr('r', (p) => (p.x.this_week ? 4.5 : 3))
    .style('fill', (p) => (p.x.this_week ? 'var(--gl-panel)' : opt.color)).style('stroke', opt.color).style('stroke-width', 2);
  svg.append('g').selectAll('text').data(pts.filter((p) => p.v == null)).join('text').attr('class', 'gl-nodata').attr('x', (p) => xs(p.i)).attr('y', h - m.b - 2).attr('text-anchor', 'middle').text('\u00b7');
  if (opt.labels) {
    const last = pts[pts.length - 1], lx = xs(last.i) + 8;
    const tv = tgt.length ? tgt[tgt.length - 1] : null;
    let ly = last.v != null ? ys(last.v) : null, ty = tv != null ? ys(tv) : null;
    if (ly != null && ty != null && Math.abs(ly - ty) < 13) { if (ly < ty) { ly -= 6; ty += 6; } else { ly += 6; ty -= 6; } }
    if (ty != null) svg.append('text').attr('class', 'gl-tgt').attr('x', lx).attr('y', ty).attr('dy', '0.35em').text(tv + ' h');
    if (ly != null) svg.append('text').attr('class', 'll-val').attr('x', lx).attr('y', ly).attr('dy', '0.35em').text(last.v + ' h');
  }
  if (opt.axis) svg.append('g').selectAll('text').data([pts[0], pts[pts.length - 1]]).join('text').attr('class', 'll-label').attr('x', (p) => xs(p.i)).attr('y', h - 3)
    .attr('text-anchor', (p, i) => (i ? 'end' : 'start')).text((p, i) => (i ? 'this week' : p.x.label));
  const step = (w - 12) / Math.max(1, weeks.length - 1);
  svg.append('g').selectAll('rect').data(pts).join('rect').attr('x', (p) => xs(p.i) - step / 2).attr('width', step).attr('y', 0).attr('height', h).style('fill', 'transparent')
    .on('pointerenter pointermove', (ev, p) => llTipAt(el, tip, ev, 'Week of ' + p.x.label + (p.x.this_week ? ' (so far)' : '') + ': ' + opt.fmt(p.x)))
    .on('pointerleave', () => { tip.hidden = true; });
};

// Social and Self care: a row each, this week's hours and a small line
dash.draw('glSmall', (el) => {
  const rows = llGlState(el, 'glance_weeks'); if (!rows) return;
  el.replaceChildren();
  const now = rows[rows.length - 1];
  [['Social', 'social'], ['Self care', 'self_care']].forEach(([name, f]) => {
    const row = llEl('div', 'gl-small'); el.appendChild(row);
    const left = llEl('div', 'gl-small-txt'); row.appendChild(left);
    left.appendChild(llEl('span', 'gl-small-name', name));
    const v = llEl('span', 'gl-small-num', llH(now[f])); v.dataset.source = 'glance_weeks'; v.dataset.field = f; v.dataset.where = 'week=' + now.week; left.appendChild(v);
    const chart = llEl('div', 'gl-small-chart'); row.appendChild(chart);
    llSpark(chart, rows, f, { w: Math.max(150, (LL.width(el) || 300) - 130), h: 40, color: LL_GL.muted, aria: name + ' hours per week, last 9 weeks', fmt: (x) => llH(x[f]) });
  });
  const o = llEl('p', 'gl-line');
  o.textContent = now.other == null ? 'Fun and Appointment: no data this week.' : 'Fun ' + llH(now.fun) + ' and Appointment ' + llH(now.appointment) + ', together ' + llH(now.other) + ' this week.';
  el.appendChild(o);
});

// Trend: learning and sleep, week by week, against their targets
dash.draw('glTrend', (el) => {
  const rows = llGlState(el, 'glance_weeks'); if (!rows) return;
  el.replaceChildren();
  el.appendChild(llEl('p', 'gl-trend-name', 'Learning, hours a week'));
  const a = llEl('div', 'gl-trend'); el.appendChild(a);
  llSpark(a, rows, 'learning', { h: 100, axis: true, labels: true, color: LL_GL.olive, target: () => LL_TARGETS.learning_h, aria: 'Learning hours per week over the last 9 weeks, with the 7.5 hour target', fmt: (x) => llH(x.learning) + ' of ' + LL_TARGETS.learning_h + ' h' });
  el.appendChild(llEl('p', 'gl-trend-name', 'Sleep, average a night'));
  const b = llEl('div', 'gl-trend'); el.appendChild(b);
  llSpark(b, rows, 'sleep_avg', { h: 100, axis: true, labels: true, min: 5, color: LL_GL.olive, target: (x) => x.sleep_target, aria: 'Average sleep per night each week over the last 9 weeks, with the target', fmt: (x) => (x.sleep_avg == null ? 'no data' : x.sleep_avg + ' h over ' + x.sleep_n + ' night' + (x.sleep_n === 1 ? '' : 's')) + ', target ' + x.sleep_target + ' h' });
});

dash.draw('glWeekRows', (tb) => {
  const s = dash.data('glance_weeks');
  tb.replaceChildren();
  if (s.status !== 'ok') { const td = tb.insertRow().insertCell(); td.colSpan = 7; td.className = 'll-empty'; td.textContent = s.status === 'loading' ? 'Loading\u2026' : 'Couldn\u2019t load this.'; return; }
  s.data.slice().reverse().forEach((r) => {
    const tr = tb.insertRow(); tr.dataset.key = r.week; tr.insertCell().textContent = r.label + (r.this_week ? ' (so far)' : '');
    [llH(r.learning), r.sleep_avg == null ? 'no data' : r.sleep_avg + ' h \u00d7 ' + r.sleep_n, r.sleep_target + ' h', llH(r.social), llH(r.self_care), llH(r.other)].forEach((v) => { const c = tr.insertCell(); c.className = 'll-r'; c.textContent = v; });
  });
});

Object.assign(window, { llGlance, LL_TARGETS });
