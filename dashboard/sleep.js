// LifeLog dashboard: sleep.js. Sleep: sleep loader, the sleep card on the Time page, and the Sleep page.
// Each file runs in its own scope; names other files use are put on window at the end.
// Since Dec 27: nights come from the Sleep calendar (blocks LifeLog calendar sync makes from every
// Garmin night the daily puller sends), read by sleep_cal. The Sheet's old sleep tab, which stops at
// Dec 18, only fills nights the calendar doesn't have (the history). Score, deep and REM (and the
// true hours asleep) for a calendar night come from its Garmin row in the Sheet's signals tab
// (garmin_sleep), matched by the night (the date you woke up). Everything below reads sleep_all.
// ---- Sleep on the Time tab (added Dec 18) ----
dash.loader('sleep', { description: 'Turns the sleep tab into nights: night is the date you woke up; bedtime and wake time keep their own time zone offset (US Pacific before Apr 4 2026, Taipei after). Nights under 3 or over 12 hours asleep are marked as likely watch errors.', fn: ({answer}) => {
  if (answer && answer.error) throw new Error(answer.error.message || String(answer.error));
  const a = (answer && answer.values) ? answer : ((answer && answer.content) || {});
  const values = Array.isArray(a.values) ? a.values : [];
  const header = (values[0] || []).map((h) => String(h).trim());
  const get = (r, k) => { const i = header.indexOf(k); return i < 0 || r[i] == null ? '' : String(r[i]).trim(); };
  const num = (v) => { const n = parseFloat(v); return isNaN(n) ? null : n; };
  const pad = (n) => String(n).padStart(2, '0');
  const toDay = (v) => {
    if (/^[0-9]{4}-[0-9]{2}-[0-9]{2}/.test(v)) return v.slice(0, 10);
    const m = v.match(/^([0-9]{4})[/]([0-9]{1,2})[/]([0-9]{1,2})/); if (m) return m[1] + '-' + pad(m[2]) + '-' + pad(m[3]);
    const n = Number(v); if (v !== '' && !isNaN(n) && n > 20000) return new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 864e5).toISOString().slice(0, 10);
    return '';
  };
  const ts = (v) => { const t = Date.parse(v); return isNaN(t) ? null : t; };
  const rows = [];
  for (const r of values.slice(1)) {
    const night = toDay(get(r, 'night')), bed = ts(get(r, 'bedtime')), wake = ts(get(r, 'wake_time'));
    if (!night || bed == null || wake == null || wake <= bed) continue;
    const asleep = num(get(r, 'asleep_h'));
    rows.push({ night, bed_ts: bed, wake_ts: wake, bed_local: get(r, 'bedtime').slice(11, 16), wake_local: get(r, 'wake_time').slice(11, 16),
      asleep_h: asleep, deep_h: num(get(r, 'deep_h')), rem_h: num(get(r, 'rem_h')), score: num(get(r, 'score')),
      off: asleep == null || asleep < 3 || asleep > 12 || (() => { const wh = +get(r, 'wake_time').slice(11, 13), bh = +get(r, 'bedtime').slice(11, 13); return wh < 3 || wh >= 15 || (bh >= 12 && bh < 18); })(), source: get(r, 'source') });
  }
  rows.sort((x, y) => (x.night < y.night ? -1 : 1));
  return { columns: ['night', 'bed_local', 'wake_local', 'asleep_h', 'deep_h', 'rem_h', 'score', 'off', 'source', 'bed_ts', 'wake_ts'], rows };
} });

// Sleep calendar events -> nights in the same shape as the sleep tab's rows.
dash.loader('sleep_cal', { description: 'Turns each block on the Sleep calendar into a night: night is the Taipei date you woke up, bedtime and wake time are the block\u2019s start and end in Taipei time, and hours asleep is its length. The calendar has no score or sleep stages. Nights under 3 or over 12 hours are marked as likely watch errors.', fn: async ({ answer, call, args }) => {
  if (answer && answer.error) throw new Error(answer.error.message || String(answer.error));
  if (!answer || !Array.isArray(answer.events)) throw new Error('The calendar answer had no events list.');
  let events = answer.events.slice(), page = answer, pages = 1, truncated = false;
  while (page && page.nextPageToken) {
    if (pages >= 10) { truncated = true; break; }
    page = await call('list_events', Object.assign({}, args, { pageToken: page.nextPageToken }));
    if (page && page.error) throw new Error(page.error.message || String(page.error));
    events = events.concat((page && page.events) || []);
    pages += 1;
  }
  const H = 8 * 3600e3, local = (t) => new Date(t + H).toISOString();
  const rows = [];
  for (const e of events) {
    if (!e || e.status === 'cancelled' || !e.start || !e.end || !e.start.dateTime || !e.end.dateTime) continue;
    const bed = Date.parse(e.start.dateTime), wake = Date.parse(e.end.dateTime);
    if (isNaN(bed) || isNaN(wake) || !(wake > bed)) continue;
    const asleep = Math.round((wake - bed) / 36e3) / 100, wh = +local(wake).slice(11, 13), bh = +local(bed).slice(11, 13);
    rows.push({ night: local(wake).slice(0, 10), bed_ts: bed, wake_ts: wake, bed_local: local(bed).slice(11, 16), wake_local: local(wake).slice(11, 16),
      asleep_h: asleep, deep_h: null, rem_h: null, score: null, off: asleep < 3 || asleep > 12 || wh < 3 || wh >= 15 || (bh >= 12 && bh < 18), source: 'sleep_calendar' });
  }
  rows.sort((x, y) => (x.night < y.night ? -1 : 1));
  return { columns: ['night', 'bed_local', 'wake_local', 'asleep_h', 'deep_h', 'rem_h', 'score', 'off', 'source', 'bed_ts', 'wake_ts'], rows, truncated };
} });

// Garmin rows in the signals tab -> score, stages and hours asleep per night.
dash.loader('garmin_sleep', { description: 'Keeps the Garmin sleep rows of the signals tab (type sleep, source garmin): night is the date you woke up, score is the Garmin sleep score, and hours asleep, deep and REM come from the row\u2019s extra details. Other signals are left out.', fn: ({ answer }) => {
  if (answer && answer.error) throw new Error(answer.error.message || String(answer.error));
  const a = (answer && answer.values) ? answer : ((answer && answer.content) || {});
  const values = Array.isArray(a.values) ? a.values : [];
  const header = (values[0] || []).map((h) => String(h).trim());
  const get = (r, k) => { const i = header.indexOf(k); return i < 0 || r[i] == null ? '' : String(r[i]).trim(); };
  const num = (v) => { const n = parseFloat(v); return v === '' || v == null || isNaN(n) ? null : n; };
  const rows = [];
  for (const r of values.slice(1)) {
    if (get(r, 'type') !== 'sleep' || get(r, 'source') !== 'garmin') continue;
    let x = {}; try { x = JSON.parse(get(r, 'extra') || '{}') || {}; } catch (e) { x = {}; }
    const end = Date.parse(get(r, 'end'));
    const night = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(String(x.night || '')) ? x.night : (isNaN(end) ? '' : new Date(end + 8 * 3600e3).toISOString().slice(0, 10));
    if (!night) continue;
    rows.push({ night, score: num(get(r, 'value')), asleep_h: num(x.asleep_h), deep_h: num(x.deep_h), rem_h: num(x.rem_h) });
  }
  rows.sort((p, q) => (p.night < q.night ? -1 : 1));
  return { columns: ['night', 'score', 'asleep_h', 'deep_h', 'rem_h'], rows };
} });

dash.calc('sleep_all', {
  inputs: ['sleep_cal', 'garmin_sleep', 'sleep'],
  title: 'Every night',
  description: 'One row per night: every night on the Sleep calendar (from the Garmin puller), with its score, deep and REM and hours asleep taken from the matching Garmin row in the signals tab when there is one (else hours asleep is the block\u2019s length); plus nights from the Sheet\u2019s old sleep tab that the calendar doesn\u2019t have. Where both have a night, the calendar\u2019s is used; if a calendar night has two blocks, the longer one is kept. Nights under 3 or over 12 hours asleep are marked as likely watch errors.',
  fn: (sleep_cal, garmin_sleep, sleep_tab) => {
    const by = new Map();
    (sleep_tab || []).forEach((s) => by.set(s.night, s));
    const g = new Map((garmin_sleep || []).map((r) => [r.night, r]));
    const cal = new Map();
    (sleep_cal || []).forEach((s) => { const o = cal.get(s.night); if (!o || s.asleep_h > o.asleep_h) cal.set(s.night, s); });
    cal.forEach((s, n) => {
      const m = g.get(n);
      if (!m) { by.set(n, s); return; }
      const asleep = m.asleep_h != null && m.asleep_h > 0 ? m.asleep_h : s.asleep_h;
      const wh = +s.wake_local.slice(0, 2), bh = +s.bed_local.slice(0, 2);
      by.set(n, Object.assign({}, s, { asleep_h: asleep, score: m.score, deep_h: m.deep_h, rem_h: m.rem_h, source: 'sleep_calendar+garmin',
        off: asleep < 3 || asleep > 12 || wh < 3 || wh >= 15 || (bh >= 12 && bh < 18) }));
    });
    return [...by.values()].sort((x, y) => (x.night < y.night ? -1 : 1));
  },
});

dash.calc('sleep_days', {
  inputs: ['sleep_all', 'time'],
  title: 'Each day, midnight to midnight',
  description: 'For each day in the time frame (at most the latest 30, ending today in Taipei): the night that ended that morning (recorded, looks off, or no data) and the night that started that evening, clipped to the day, plus commute in, work or learning, and commute home from the time log. Minutes from midnight. Nights with no record are never filled in.',
  fn: (sleep, time) => {
    const H = 8 * 3600e3, day = (t) => new Date(t + H).toISOString().slice(0, 10);
    const start = (d) => Date.parse(d + 'T00:00:00+08:00');
    const key = (r) => String(r.event || '').toLowerCase().trim().replace(/[ -]+/g, '_');
    const ev = time.slice().sort((a, b) => a.ts - b.ts).map((r) => ({ ts: r.ts, day: r.day, k: key(r) }));
    const byNight = new Map(sleep.map((s) => [s.night, s]));
    const out = [];
    const list = llDayList(llWin(day(Date.now()), sleep.length ? sleep[0].night : null)).slice(-30);
    for (const d of list) {
      const d0 = start(d), d1 = d0 + 864e5;
      const blocks = [];
      const add = (kind, a, b, info) => { const x0 = Math.max(a, d0), x1 = Math.min(b, d1); if (x1 > x0) blocks.push({ kind, from: Math.round((x0 - d0) / 60e3), to: Math.round((x1 - d0) / 60e3), info: info || '' }); };
      const label = (s) => `Night ending ${s.night}: ${s.bed_local} to ${s.wake_local}, ${s.asleep_h} h asleep` + (s.score != null ? `, score ${s.score}` : '');
      const morning = byNight.get(d), evening = byNight.get(day(d1 + 1));
      const night_state = !morning ? 'none' : morning.off ? 'off' : 'ok';
      if (night_state === 'ok') add('sleep', morning.bed_ts, morning.wake_ts, label(morning));
      if (evening && !evening.off) add('sleep', evening.bed_ts, evening.wake_ts, label(evening));
      const arrive = ev.find((e) => e.k === 'arrive_work' && e.day === d);
      const leave = arrive ? ev.find((e) => e.k === 'leave_work' && e.ts > arrive.ts && e.ts < arrive.ts + 16 * 3600e3) : null;
      const weekend = [0, 6].includes(new Date(d + 'T00:00:00Z').getUTCDay());
      if (arrive) {
        const lh = ev.filter((e) => e.k === 'leave_home' && e.ts < arrive.ts && e.ts > arrive.ts - 4 * 3600e3).pop();
        if (lh) add('commute', lh.ts, arrive.ts, 'Commute in');
      }
      if (arrive && leave) add(weekend ? 'learning' : 'work', arrive.ts, leave.ts, weekend ? 'Learning at the office' : 'At work');
      if (leave) {
        const ah = ev.find((e) => e.k === 'arrive_home' && e.ts > leave.ts && e.ts < leave.ts + 6 * 3600e3);
        if (ah) add('commute', leave.ts, ah.ts, 'Commute home');
      }
      out.push({ day: d, night_state, night_h: night_state === 'ok' ? morning.asleep_h : null, blocks });
    }
    return out;
  },
});

dash.calc('sleep_summary', {
  inputs: ['sleep_all'],
  title: 'Sleep summary',
  description: 'Last night (the night that ended this morning, Taipei), the average hours asleep over recorded nights in the chosen time frame with how many of its nights went in, and the average since moving back on Apr 4 2026 with its count. Nights marked looks off (under 3 or over 12 hours) and nights with no record are left out; nothing is estimated.',
  fn: (sleep) => {
    const H = 8 * 3600e3, day = (t) => new Date(t + H).toISOString().slice(0, 10);
    const today = day(Date.now());
    const w = llWin(today, sleep.length ? sleep[0].night : null);
    const ok = sleep.filter((s) => !s.off);
    const recent = ok.filter((s) => s.night >= w.from && s.night <= w.to);
    const base = ok.filter((s) => s.night >= '2026-04-04');
    const avg = (rs) => rs.reduce((a, s) => a + s.asleep_h, 0) / rs.length;
    const last = sleep.find((s) => s.night === today);
    return [{
      last_night_h: !last ? 'no data' : last.off ? 'looks off' : last.asleep_h.toFixed(1) + ' h',
      last_night_day: !last ? 'nothing recorded for last night' : 'bed ' + last.bed_local + ', up ' + last.wake_local,
      avg_14: recent.length ? avg(recent).toFixed(1) + ' h' : 'no data',
      cover_14: recent.length + ' of ' + w.days + ' nights recorded',
      chart_span: w.days > 30 ? 'the latest 30 days' : 'the ' + w.days + ' days in the time frame',
      baseline: base.length ? avg(base).toFixed(1) + ' h' : 'no data',
      baseline_n: 'from ' + base.length + ' recorded nights',
      last_night: sleep.length ? sleep[sleep.length - 1].night : 'no nights yet',
    }];
  },
});

['slLastNight:last_night_h', 'slLastNightDay:last_night_day', 'slAvg:avg_14', 'slCover:cover_14', 'slBase:baseline', 'slBaseN:baseline_n', 'slLast:last_night', 'slSpan:chart_span']
  .forEach((p) => { const [n, f] = p.split(':'); dash.draw(n, LL.text('sleep_summary', f)); });

dash.draw('dayClock', (el) => {
  const s = dash.data('sleep_days');
  if (!LL.state(el, s)) return;
  el.replaceChildren();
  const rows = (s.data || []).slice().reverse();
  const kinds = [['sleep', 'Sleep', dash.colors[4] || dash.colors[0]], ['commute', 'Commute', dash.colors[1]], ['work', 'At work', dash.colors[0]], ['learning', 'Learning', dash.colors[3]]];
  const color = Object.fromEntries(kinds.map((k) => [k[0], k[2]]));
  const legend = document.createElement('div'); legend.className = 'll-legend';
  kinds.concat([['none', 'No sleep data', 'var(--color-fg-muted)']]).forEach((k) => { const sp = document.createElement('span'); const sw = document.createElement('i'); sw.style.background = k[2]; if (k[0] === 'none') sw.style.opacity = 0.35; sp.appendChild(sw); sp.appendChild(document.createTextNode(k[1])); legend.appendChild(sp); });
  el.appendChild(legend);
  const tip = LL.tip(el);
  const w = Math.max(260, LL.width(el)), row = rows.length > 16 ? 20 : 26, lw = 46, rw = w < 420 ? 62 : 84, m = { t: 4, b: 22 };
  const h = m.t + m.b + rows.length * row;
  const x = d3.scaleLinear().domain([0, 1440]).range([lw + 6, w - rw]);
  const y = d3.scaleBand().domain(rows.map((r) => r.day)).range([m.t, h - m.b]).padding(0.25);
  const svg = d3.select(el).insert('svg', '.ll-tip').attr('viewBox', `0 0 ${w} ${h}`).attr('height', h)
    .attr('role', 'img').attr('aria-label', `Sleep, commute and work placed on a 24-hour line for each of the last ${rows.length} days`);
  const hrs = w < 420 ? [0, 6, 12, 18, 24] : [0, 3, 6, 9, 12, 15, 18, 21, 24];
  svg.append('g').attr('class', 'grid').selectAll('line').data(hrs).join('line')
    .attr('x1', (v) => x(v * 60)).attr('x2', (v) => x(v * 60)).attr('y1', m.t).attr('y2', h - m.b);
  svg.append('g').attr('transform', `translate(0,${h - m.b})`).call(d3.axisBottom(x).tickValues(hrs.map((v) => v * 60)).tickFormat((v) => String(v / 60).padStart(2, '0') + ':00').tickSize(0)).call((g) => g.select('.domain').remove());
  svg.append('g').selectAll('text').data(rows).join('text').attr('class', 'll-label')
    .attr('x', lw).attr('y', (r) => y(r.day) + y.bandwidth() / 2).attr('dy', '0.35em').attr('text-anchor', 'end').text((r) => r.day.slice(5).replace('-', '/'));
  const place = (ev, r) => { const sv = el.querySelector('svg'); tip.hidden = false; tip.style.left = '0px'; tip.style.top = Math.max(0, sv.getBoundingClientRect().top - el.getBoundingClientRect().top + y(r.day) / h * sv.clientHeight - 30) + 'px'; };
  // Missing or off nights: a grey block over the early hours, clearly not sleep color.
  const gaps = rows.filter((r) => r.night_state !== 'ok');
  const gg = svg.append('g').selectAll('g').data(gaps).join('g')
    .on('pointerenter pointermove', (ev, r) => { tip.textContent = r.night_state === 'off' ? `Night ending ${r.day}: the watch's reading looks off, so it's left out` : `No sleep record for the night ending ${r.day}`; place(ev, r); })
    .on('pointerleave', () => { tip.hidden = true; });
  gg.append('rect').attr('x', x(0)).attr('width', x(420) - x(0)).attr('y', (r) => y(r.day)).attr('height', y.bandwidth()).attr('rx', 2)
    .style('fill', 'var(--color-fg-muted)').style('opacity', 0.18).style('stroke', 'var(--color-fg-muted)').style('stroke-dasharray', '3 2');
  gg.append('text').attr('class', 'll-label').attr('x', x(0) + 6).attr('y', (r) => y(r.day) + y.bandwidth() / 2).attr('dy', '0.35em')
    .style('font-size', '11px').text((r) => (r.night_state === 'off' ? 'looks off' : 'no data'));
  const hm = (mm) => Math.floor(mm / 60) + 'h ' + String(mm % 60).padStart(2, '0') + 'm';
  const clock = (mm) => String(Math.floor(mm / 60) % 24).padStart(2, '0') + ':' + String(mm % 60).padStart(2, '0');
  const segs = []; rows.forEach((r) => r.blocks.forEach((b) => segs.push({ r, b })));
  svg.append('g').selectAll('rect').data(segs).join('rect')
    .attr('x', (d) => x(d.b.from)).attr('width', (d) => Math.max(1, x(d.b.to) - x(d.b.from))).attr('y', (d) => y(d.r.day)).attr('height', y.bandwidth())
    .attr('rx', 2).style('fill', (d) => color[d.b.kind])
    .on('pointerenter pointermove', (ev, d) => { tip.textContent = d.b.kind === 'sleep' ? d.b.info : `${d.r.day} · ${d.b.info} ${clock(d.b.from)} to ${clock(d.b.to)} (${hm(d.b.to - d.b.from)})`; place(ev, d.r); })
    .on('pointerleave', () => { tip.hidden = true; });
  svg.append('g').selectAll('text').data(rows).join('text').attr('class', 'll-val')
    .attr('x', w - rw + 6).attr('y', (r) => y(r.day) + y.bandwidth() / 2).attr('dy', '0.35em')
    .text((r) => (r.night_state === 'ok' ? r.night_h.toFixed(1) + 'h sleep' : r.night_state === 'off' ? 'looks off' : 'no data'));
});

document.querySelectorAll('#ll-refresh').forEach((b) => b.addEventListener('click', () => { dash.refresh('sleep_cal'); dash.refresh('garmin_sleep'); dash.refresh('sleep'); }));
// ---- end sleep ----

// ---- Sleep tab (added Dec 18) ----
const spMin = (hhmm) => { const v = (+hhmm.slice(0, 2)) * 60 + (+hhmm.slice(3, 5)); return v >= 1080 ? v - 1440 : v; };
const spWk = (hhmm) => (+hhmm.slice(0, 2)) * 60 + (+hhmm.slice(3, 5));
const spClock = (m) => { const v = ((Math.round(m) % 1440) + 1440) % 1440; return String(Math.floor(v / 60)).padStart(2, '0') + ':' + String(v % 60).padStart(2, '0'); };
const spMean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const spSd = (a) => { const m = spMean(a); return Math.sqrt(spMean(a.map((v) => (v - m) * (v - m)))); };
const spWin = (sleep) => llWin(llDayOf(Date.now()), sleep.length ? sleep[0].night : null);
const spStats = (rs) => rs.length ? {
  nights: rs.length,
  asleep: spMean(rs.map((s) => s.asleep_h)),
  bed: spMean(rs.map((s) => spMin(s.bed_local))),
  wake: spMean(rs.map((s) => spWk(s.wake_local))),
  score: rs.some((s) => s.score != null) ? spMean(rs.filter((s) => s.score != null).map((s) => s.score)) : null,
} : { nights: 0 };

dash.calc('sleep_insight', {
  inputs: ['sleep_all'],
  title: 'Sleep in the time frame',
  description: 'Over recorded nights in the chosen time frame (ending today, Taipei): average hours asleep and how many of the frame’s nights were recorded, typical bedtime and wake-up (average clock time, each in the time zone you were in) with how much they vary, average sleep score, and average deep and REM hours. Nights marked as watch errors (under 3 or over 12 hours) are left out.',
  fn: (sleep) => {
    const w = spWin(sleep);
    const rs = sleep.filter((s) => !s.off && s.night >= w.from && s.night <= w.to);
    const st = spStats(rs), hm = (m) => (m >= 60 ? Math.floor(m / 60) + 'h ' : '') + Math.round(m % 60) + 'm';
    const deep = rs.filter((s) => s.deep_h != null), rem = rs.filter((s) => s.rem_h != null);
    return [{
      span: llShort(w.from) + ' to ' + llShort(w.to) + ', ' + rs.length + ' of ' + w.days + ' nights recorded',
      avg: rs.length ? st.asleep.toFixed(1) + ' h' : 'no data',
      count: rs.length + ' of ' + w.days + ' nights recorded',
      bed: rs.length ? spClock(st.bed) : 'no data',
      bed_spread: rs.length > 1 ? 'varies by about ' + hm(spSd(rs.map((s) => spMin(s.bed_local)))) : 'needs more nights',
      wake: rs.length ? spClock(st.wake) : 'no data',
      wake_spread: rs.length > 1 ? 'varies by about ' + hm(spSd(rs.map((s) => spWk(s.wake_local)))) : 'needs more nights',
      score: st.score != null ? String(Math.round(st.score)) : 'no data',
      stages: deep.length && rem.length ? 'deep ' + spMean(deep.map((s) => s.deep_h)).toFixed(1) + ' h, REM ' + spMean(rem.map((s) => s.rem_h)).toFixed(1) + ' h' : 'no stage data',
    }];
  },
});

dash.calc('sleep_nights', {
  inputs: ['sleep_all'],
  title: 'Each night in the time frame',
  description: 'One row per day in the chosen time frame: whether the night that ended that morning was recorded, looks off, or has no data, and for recorded nights the bedtime and wake-up as minutes from midnight (negative before midnight) and hours asleep.',
  fn: (sleep) => {
    const w = spWin(sleep), by = new Map(sleep.map((s) => [s.night, s]));
    return llDayList(w).map((d) => {
      const s = by.get(d);
      if (!s) return { day: d, state: 'none' };
      if (s.off) return { day: d, state: 'off', asleep: s.asleep_h };
      return { day: d, state: 'ok', bed: spMin(s.bed_local), wake: spWk(s.wake_local), asleep: s.asleep_h, score: s.score, bed_local: s.bed_local, wake_local: s.wake_local };
    });
  },
});

dash.calc('sleep_by_bedtime', {
  inputs: ['sleep_all'],
  title: 'Sleep by bedtime',
  description: 'Recorded nights in the time frame grouped by when you fell asleep (before 00:30, 00:30 to 01:30, 01:30 to 02:30, after 02:30), with average hours asleep, wake-up and score for each group. Groups with no nights are left out.',
  fn: (sleep) => {
    const w = spWin(sleep);
    const groups = [['Before 00:30', -9999, 30], ['00:30 to 01:30', 30, 90], ['01:30 to 02:30', 90, 150], ['After 02:30', 150, 9999]];
    const rs = sleep.filter((s) => !s.off && s.night >= w.from && s.night <= w.to);
    return groups.map(([g, a, b]) => { const st = spStats(rs.filter((s) => { const m = spMin(s.bed_local); return m >= a && m < b; })); return { group: g, nights: st.nights, asleep: st.asleep, wake: st.wake, score: st.score }; })
      .filter((r) => r.nights > 0);
  },
});

dash.calc('sleep_compare', {
  inputs: ['sleep_all'],
  title: 'Weekdays, weekends, US and Taiwan',
  description: 'Weekday mornings (Mon to Fri) and weekend mornings (Sat, Sun) within the time frame, then all recorded nights before Apr 4 2026 (US) and from Apr 4 2026 (Taiwan) regardless of the time frame. Average hours asleep, bedtime, wake-up and score. Watch-error nights left out.',
  fn: (sleep) => {
    const w = spWin(sleep), ok = sleep.filter((s) => !s.off);
    const inW = ok.filter((s) => s.night >= w.from && s.night <= w.to);
    const wkend = (s) => [0, 6].includes(new Date(s.night + 'T00:00:00Z').getUTCDay());
    return [
      ['Weekday mornings', inW.filter((s) => !wkend(s))], ['Weekend mornings', inW.filter(wkend)],
      ['In the US, to Apr 3', ok.filter((s) => s.night < '2026-04-04')], ['In Taiwan, from Apr 4', ok.filter((s) => s.night >= '2026-04-04')],
    ].map(([g, rs]) => Object.assign({ group: g }, spStats(rs)));
  },
});

dash.calc('sleep_months', {
  inputs: ['sleep_all'],
  title: 'Sleep by month',
  description: 'For each month in the time frame, newest first: recorded nights out of that month’s days inside the time frame, then average hours asleep, bedtime, wake-up, score, deep and REM hours over recorded nights. Watch-error nights are left out and not counted as recorded.',
  fn: (sleep) => {
    const w = spWin(sleep), days = new Map();
    llDayList(w).forEach((d) => days.set(d.slice(0, 7), (days.get(d.slice(0, 7)) || 0) + 1));
    const rs = sleep.filter((s) => !s.off && s.night >= w.from && s.night <= w.to);
    return [...days.keys()].sort().reverse().map((mo) => {
      const g = rs.filter((s) => s.night.slice(0, 7) === mo), st = spStats(g);
      const avgOf = (k) => { const v = g.filter((s) => s[k] != null); return v.length ? spMean(v.map((s) => s[k])) : null; };
      return Object.assign({ month: mo, days: days.get(mo), deep: avgOf('deep_h'), rem: avgOf('rem_h') }, st);
    });
  },
});

[['spSpan', 'span'], ['spAvg', 'avg'], ['spCount', 'count'], ['spBed', 'bed'], ['spBedSd', 'bed_spread'], ['spWake', 'wake'], ['spWakeSd', 'wake_spread'], ['spScore', 'score'], ['spStages', 'stages']]
  .forEach(([n, f]) => dash.draw(n, LL.text('sleep_insight', f)));

const spRows = (tb, id, cols, empty, cells) => {
  const s = dash.data(id);
  tb.replaceChildren();
  const msg = (t) => { const tr = tb.insertRow(); const td = tr.insertCell(); td.colSpan = cols; td.className = 'll-empty'; td.textContent = t; };
  if (s.status === 'loading') return msg('Loading…');
  if (s.status === 'error') return msg('Couldn’t load this.');
  if (s.status !== 'ok') return msg('—');
  if (!(s.data || []).length) return msg(empty);
  s.data.forEach((r) => { const tr = tb.insertRow(); cells(r).forEach((v, i) => { const c = tr.insertCell(); if (i) c.className = 'll-r'; c.textContent = v; }); });
};
const spH = (v) => (v == null ? '—' : v.toFixed(1) + ' h');
const spSc = (v) => (v == null ? '—' : String(Math.round(v)));
const spMonth = (m) => ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m.slice(5, 7) - 1] + ' ' + m.slice(0, 4);

dash.draw('bedGroupRows', (tb) => spRows(tb, 'sleep_by_bedtime', 5, 'No recorded nights in the time frame.', (r) => [r.group, String(r.nights), spH(r.asleep), spClock(r.wake), spSc(r.score)]));
dash.draw('compareRows', (tb) => spRows(tb, 'sleep_compare', 6, 'No recorded nights.', (r) => (r.nights ? [r.group, String(r.nights), spH(r.asleep), spClock(r.bed), spClock(r.wake), spSc(r.score)] : [r.group, '0', 'no data', '—', '—', '—'])));
dash.draw('monthRows', (tb) => spRows(tb, 'sleep_months', 8, 'No months in the time frame.', (r) => (r.nights
  ? [spMonth(r.month), r.nights + ' of ' + r.days, spH(r.asleep), spClock(r.bed), spClock(r.wake), spSc(r.score), spH(r.deep), spH(r.rem)]
  : [spMonth(r.month), '0 of ' + r.days, 'no data', '—', '—', '—', '—', '—'])));

dash.draw('bedGroupBars', (el) => {
  const s = dash.data('sleep_by_bedtime');
  if (!LL.state(el, s)) return;
  LL.hbars(el, s.data || [], { label: 'group', value: 'asleep', right: 120, color: (r, i) => dash.colors[4] || dash.colors[0],
    aria: 'Average hours asleep by bedtime group', empty: 'No recorded nights in the time frame.',
    text: (r) => r.asleep.toFixed(1) + ' h, up ' + spClock(r.wake),
    tip: (r) => `${r.group}: ${r.asleep.toFixed(1)} h asleep over ${r.nights} nights, up around ${spClock(r.wake)}` + (r.score != null ? `, score ${Math.round(r.score)}` : '') });
});

dash.draw('sleepWindow', (el) => {
  const s = dash.data('sleep_nights');
  if (!LL.state(el, s)) return;
  el.replaceChildren();
  const rows = s.data || [];
  const ok = rows.filter((r) => r.state === 'ok');
  if (!ok.length) { const p = document.createElement('p'); p.className = 'll-empty'; p.textContent = 'No recorded nights in the time frame.'; el.appendChild(p); return; }
  const tip = LL.tip(el);
  const w = Math.max(260, LL.width(el)), h = 240, m = { t: 8, r: 8, b: 40, l: 44 };
  const lo = Math.min(-120, d3.min(ok, (r) => r.bed) - 30), hi = Math.max(600, d3.max(ok, (r) => r.wake) + 30);
  const x = d3.scaleBand().domain(rows.map((r) => r.day)).range([m.l, w - m.r]).padding(rows.length > 60 ? 0.1 : 0.25);
  const y = d3.scaleLinear().domain([lo, hi]).range([m.t, h - m.b - 14]);
  const svg = d3.select(el).insert('svg', '.ll-tip').attr('viewBox', `0 0 ${w} ${h}`).attr('height', h)
    .attr('role', 'img').attr('aria-label', `Bedtime and wake-up for ${ok.length} recorded nights out of ${rows.length} days`);
  const ticks = d3.range(Math.ceil(lo / 120) * 120, hi + 1, 120);
  svg.append('g').attr('class', 'grid').selectAll('line').data(ticks).join('line').attr('x1', m.l).attr('x2', w - m.r).attr('y1', (v) => y(v)).attr('y2', (v) => y(v));
  svg.append('g').selectAll('text').data(ticks).join('text').attr('class', 'll-label').attr('x', m.l - 6).attr('y', (v) => y(v)).attr('dy', '0.35em').attr('text-anchor', 'end').text((v) => spClock(v));
  const avgBed = spMean(ok.map((r) => r.bed)), avgWake = spMean(ok.map((r) => r.wake));
  [avgBed, avgWake].forEach((v) => svg.append('line').attr('x1', m.l).attr('x2', w - m.r).attr('y1', y(v)).attr('y2', y(v))
    .style('stroke', 'var(--color-fg)').style('stroke-dasharray', '4 3').style('opacity', 0.6));
  const show = (ev, r) => {
    tip.hidden = false;
    tip.textContent = r.state === 'ok' ? `${r.day}: asleep ${r.bed_local}, up ${r.wake_local}, ${r.asleep} h` + (r.score != null ? `, score ${r.score}` : '')
      : r.state === 'off' ? `${r.day}: the watch's reading looks off, left out` : `${r.day}: no sleep data`;
    const px = x(r.day) + x.bandwidth() / 2;
    tip.style.left = Math.min(Math.max(0, px - 80), el.clientWidth - 200) + 'px'; tip.style.top = '0px';
  };
  svg.append('g').selectAll('rect').data(ok).join('rect')
    .attr('x', (r) => x(r.day)).attr('width', Math.max(1, x.bandwidth())).attr('y', (r) => y(r.bed)).attr('height', (r) => Math.max(1, y(r.wake) - y(r.bed)))
    .attr('rx', x.bandwidth() > 4 ? 2 : 0).style('fill', dash.colors[4] || dash.colors[0]);
  const sy = h - m.b - 4;
  svg.append('g').selectAll('rect').data(rows).join('rect')
    .attr('x', (r) => x(r.day)).attr('width', Math.max(1, x.bandwidth())).attr('y', sy).attr('height', 8)
    .style('fill', (r) => (r.state === 'ok' ? (dash.colors[4] || dash.colors[0]) : 'var(--color-fg-muted)'))
    .style('opacity', (r) => (r.state === 'ok' ? 1 : r.state === 'off' ? 0.45 : 0.2));
  svg.append('g').selectAll('rect').data(rows).join('rect').attr('class', 'll-hit')
    .attr('x', (r) => x(r.day) - x.step() * x.paddingInner() / 2).attr('width', x.step()).attr('y', m.t).attr('height', h - m.t - m.b + 6)
    .style('fill', 'transparent').on('pointerenter pointermove', show).on('pointerleave', () => { tip.hidden = true; });
  const every = Math.max(1, Math.ceil(rows.length / Math.max(2, Math.floor((w - m.l) / 70))));
  svg.append('g').selectAll('text').data(rows.filter((r, i) => i % every === 0 || i === rows.length - 1)).join('text').attr('class', 'll-label')
    .attr('x', (r) => x(r.day) + x.bandwidth() / 2).attr('y', h - 8).attr('text-anchor', 'middle').text((r) => llShort(r.day));
});
// ---- end sleep tab ----
