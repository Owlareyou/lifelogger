// LifeLog dashboard: time.js. Time page: time loader and calcs, work and commute, time draws.
// Each file runs in its own scope; names other files use are put on window at the end.

dash.loader('time', { description: 'Turns the Sheet range into rows: first row is the header, times become Taipei date and clock (logged_at, or received_at when logged_at is unreadable), and a date stuck to the front of the event name is removed.', fn: ({answer}) => {
  if (answer && answer.error) throw new Error(answer.error.message || String(answer.error));
  const a = (answer && answer.values) ? answer : ((answer && answer.content) || {});
  const values = Array.isArray(a.values) ? a.values : [];
  const header = (values[0] || []).map((h) => String(h).trim());
  const H = 8 * 3600e3; // Taipei is UTC+8, no daylight saving
  const gaps = String.fromCharCode(0xA0, 0x2009, 0x202F); // no-break spaces iOS puts before AM/PM
  const ascii = (v) => String(v == null ? '' : v).replace(/[^ -~]/g, (c) => (gaps.includes(c) ? ' ' : '#'));
  const local = (y, mo, d, h, mi, s) => Date.UTC(+y, +mo - 1, +d, +h, +mi, +(s || 0)) - H;
  const parse = (v) => {
    const s = ascii(v).trim();
    let m;
    if (/^[0-9]{4}-[0-9]{2}-[0-9]{2}T/.test(s)) {
      const t = Date.parse(/(Z|[+-][0-9]{2}:?[0-9]{2})$/.test(s) ? s : s + '+08:00');
      return isNaN(t) ? null : t;
    }
    if ((m = s.match(/^([0-9]{4})[/-]([0-9]{1,2})[/-]([0-9]{1,2}),? +([0-9]{1,2}):([0-9]{2})(?::([0-9]{2}))? *(AM|PM)?/i))) {
      let h = +m[4];
      if (m[7]) { const pm = /pm/i.test(m[7]); if (h === 12) h = pm ? 12 : 0; else if (pm) h += 12; }
      return local(m[1], m[2], m[3], h, m[5], m[6]);
    }
    if ((m = s.match(/^([0-9]{1,2})[/]([0-9]{1,2})[/]([0-9]{4}) +([0-9]{1,2}):([0-9]{2})(?::([0-9]{2}))?/))) {
      return local(m[3], m[1], m[2], m[4], m[5], m[6]);
    }
    return null;
  };
  const fmt = (t) => {
    const d = new Date(t + H), p = (n) => String(n).padStart(2, '0');
    return { day: d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()), clock: p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) };
  };
  const stripDate = (v) => {
    const s = String(v == null ? '' : v);
    const m = ascii(s).match(/^[0-9]{4}[/-][0-9]{1,2}[/-][0-9]{1,2}(,? +|T)[0-9]{1,2}:[0-9]{2}(:[0-9]{2}([.][0-9]+)?)? *(AM|PM|Z|[+-][0-9]{2}:?[0-9]{2})? */i);
    return (m ? s.slice(m[0].length) : s).trim();
  };
  const nameCol = header.includes('event') ? 'event' : 'app';
  const rows = [];
  for (const r of values.slice(1)) {
    const o = {};
    header.forEach((h, i) => { o[h] = r[i] == null ? '' : String(r[i]); });
    const t = parse(o.logged_at) ?? parse(o.received_at);
    if (t == null) continue;
    const f = fmt(t);
    const out = { ts: t, when: f.day + ' ' + f.clock, day: f.day, clock: f.clock };
    out[nameCol] = stripDate(o[nameCol]) || '(blank)';
    if (nameCol === 'app') out.action = (o.action || '').trim();
    else out.note = (o.note || '').trim();
    out.source = (o.source || '').trim();
    rows.push(out);
  }
  rows.sort((x, y) => x.ts - y.ts);
  const columns = nameCol === 'app' ? ['when', 'day', 'clock', 'app', 'action', 'source', 'ts'] : ['when', 'day', 'clock', 'event', 'note', 'source', 'ts'];
  return { columns, rows };
} });
dash.calc('time_summary', {
  inputs: ['time'],
  title: 'Time log summary',
  description: 'Logs today and in the chosen time frame (Taipei dates, ending today), days with any log, and the latest entry.',
  fn: (time) => {
    const day = (t) => new Date(t + 8 * 3600e3).toISOString().slice(0, 10);
    const now = Date.now(), today = day(now), weekAgo = llTimeWin(time).from;
    const last = time.length ? time[time.length - 1] : null;
    return [{
      entries_today: time.filter((r) => r.day === today).length,
      entries_range: time.filter((r) => r.day >= weekAgo && r.day <= today).length,
      days_logged: new Set(time.map((r) => r.day)).size,
      last_event: last ? last.event : 'none yet',
      last_when: last ? last.when : 'none yet',
    }];
  },
});

dash.calc('time_by_day', {
  inputs: ['time'],
  title: 'Time logs per day',
  description: 'Number of Log Event entries on each Taipei day of the chosen time frame, ending today.',
  fn: (time) => {
    const n = new Map(); time.forEach((r) => n.set(r.day, (n.get(r.day) || 0) + 1));
    return llDayList(llTimeWin(time)).map((d) => ({ day: d, entries: n.get(d) || 0 }));
  },
});

dash.calc('time_by_event', {
  inputs: ['time'],
  title: 'Hours by event in the time frame',
  description: 'For each entry in the chosen time frame, the time until the next entry on the same day, added up under the earlier entry’s event. The last entry of each day adds nothing.',
  fn: (time) => {
    const from = llTimeWin(time).from;
    const rows = time.filter((r) => r.day >= from).slice().sort((a, b) => a.ts - b.ts);
    const by = new Map();
    rows.forEach((r, i) => {
      const next = rows[i + 1];
      const gap = next && next.day === r.day ? (next.ts - r.ts) / 3600e3 : 0;
      const e = by.get(r.event) || { event: r.event, hours: 0, entries: 0 };
      e.hours += gap; e.entries += 1; by.set(r.event, e);
    });
    return [...by.values()].map((e) => ({ event: e.event, hours: Math.round(e.hours * 10) / 10, entries: e.entries }))
      .sort((a, b) => b.hours - a.hours || b.entries - a.entries);
  },
});

dash.calc('work_commute', {
  inputs: ['time'],
  title: 'Work and commute per day',
  description: 'For each day with arrive_work or leave_work in the chosen time frame (Taipei days, ending today): commute in is arrive_work minus the last leave_home in the 4 hours before it; work is leave_work minus arrive_work on weekdays (learning on Saturday and Sunday); commute home is the first arrive_home within 6 hours after leave_work minus leave_work. Minutes; blank when a timestamp is missing.',
  fn: (time) => {
    const day = (t) => new Date(t + 8 * 3600e3).toISOString().slice(0, 10);
    const from = llTimeWin(time).from;
    const key = (r) => String(r.event || '').toLowerCase().trim().replace(/[ -]+/g, '_');
    const ev = time.slice().sort((a, b) => a.ts - b.ts).map((r) => ({ ts: r.ts, day: r.day, k: key(r) }));
    const days = new Map();
    const rec = (d) => { if (!days.has(d)) days.set(d, { day: d, arrive: null, leave: null }); return days.get(d); };
    ev.forEach((e) => {
      if (e.k === 'arrive_work') { const r = rec(e.day); if (r.arrive == null) r.arrive = e.ts; }
      if (e.k === 'leave_work') { const r = rec(e.day); r.leave = e.ts; }
    });
    const mins = (a, b) => Math.round((b - a) / 60e3);
    const out = [];
    [...days.values()].filter((r) => r.day >= from).sort((a, b) => (a.day < b.day ? -1 : 1)).forEach((r) => {
      let toWork = null, work = null, home = null;
      if (r.arrive != null) {
        const lh = ev.filter((e) => e.k === 'leave_home' && e.ts < r.arrive && e.ts > r.arrive - 4 * 3600e3).pop();
        if (lh) toWork = mins(lh.ts, r.arrive);
      }
      let learn = null;
      if (r.arrive != null && r.leave != null && r.leave > r.arrive) {
        if ([0, 6].includes(new Date(r.day + 'T00:00:00Z').getUTCDay())) learn = mins(r.arrive, r.leave); else work = mins(r.arrive, r.leave);
      }
      if (r.leave != null) {
        const ah = ev.find((e) => e.k === 'arrive_home' && e.ts > r.leave && e.ts < r.leave + 6 * 3600e3);
        if (ah) home = mins(r.leave, ah.ts);
      }
      out.push({ day: r.day, to_work_min: toWork, work_min: work, learn_min: learn, home_min: home });
    });
    return out;
  },
});

dash.calc('work_by_day', {
  inputs: ['time'],
  title: 'Work hours per day',
  description: 'For each Taipei day of the chosen time frame, ending today: hours from the first arrive_work of the day to the first leave_work after it (within 16 hours). Weekday hours are work; Saturday and Sunday hours are learning. 0 when either is missing.',
  fn: (time) => {
    const day = (t) => new Date(t + 8 * 3600e3).toISOString().slice(0, 10);
    const key = (r) => String(r.event || '').toLowerCase().trim().replace(/[ -]+/g, '_');
    const ev = time.slice().sort((a, b) => a.ts - b.ts).map((r) => ({ ts: r.ts, day: r.day, k: key(r) }));
    const worked = new Map();
    ev.forEach((e) => {
      if (e.k !== 'arrive_work' || worked.has(e.day)) return;
      const lw = ev.find((x) => x.k === 'leave_work' && x.ts > e.ts && x.ts < e.ts + 16 * 3600e3);
      if (lw) worked.set(e.day, (lw.ts - e.ts) / 3600e3);
    });
    const out = [];
    llDayList(llTimeWin(time)).forEach((d) => {
      const h = worked.get(d), wk = [0, 6].includes(new Date(d + 'T00:00:00Z').getUTCDay());
      const r1 = (v) => Math.round(v * 10) / 10;
      out.push({ day: d, hours: h == null || wk ? 0 : r1(h), learning: h == null || !wk ? 0 : r1(h), logged: h != null && !wk });
    });
    return out;
  },
});

dash.calc('work_summary', {
  inputs: ['time'],
  title: 'Work time summary',
  description: 'Hours at work today, this week (Monday to today, Taipei), the average over weekdays in the chosen time frame with both arrive_work and leave_work, and learning hours (Saturday and Sunday office time) in the time frame.',
  fn: (time) => {
    const day = (t) => new Date(t + 8 * 3600e3).toISOString().slice(0, 10);
    const key = (r) => String(r.event || '').toLowerCase().trim().replace(/[ -]+/g, '_');
    const ev = time.slice().sort((a, b) => a.ts - b.ts).map((r) => ({ ts: r.ts, day: r.day, k: key(r) }));
    const worked = new Map();
    ev.forEach((e) => {
      if (e.k !== 'arrive_work' || worked.has(e.day)) return;
      const lw = ev.find((x) => x.k === 'leave_work' && x.ts > e.ts && x.ts < e.ts + 16 * 3600e3);
      if (lw) worked.set(e.day, (lw.ts - e.ts) / 3600e3);
    });
    const dow = (new Date(Date.now() + 8 * 3600e3).getUTCDay() + 6) % 7;
    const today = day(Date.now()), monday = day(Date.now() - dow * 864e5), from = llTimeWin(time).from;
    const f = (h) => h.toFixed(1) + ' h';
    let week = 0, learn = 0; const recent = [];
    const weekend = (d) => [0, 6].includes(new Date(d + 'T00:00:00Z').getUTCDay());
    worked.forEach((h, d) => {
      if (d < from || d > today) return;
      if (weekend(d)) { learn += h; return; }
      if (d >= monday) week += h;
      recent.push(h);
    });
    const avg = recent.length ? recent.reduce((a, h) => a + h, 0) / recent.length : 0;
    const todayH = worked.has(today) && !weekend(today) ? f(worked.get(today)) : (weekend(today) ? 'weekend' : 'not yet');
    return [{ today: todayH, week: f(week), avg: recent.length ? f(avg) : 'none yet', days: recent.length, learning_range: f(learn) }];
  },
});

dash.draw('lastEvent', LL.text('time_summary', 'last_event'));
dash.draw('lastWhen', LL.text('time_summary', 'last_when'));
dash.draw('tToday', LL.text('time_summary', 'entries_today'));
dash.draw('t7', LL.text('time_summary', 'entries_range'));
dash.draw('tDays', LL.text('time_summary', 'days_logged'));

dash.draw('timeDays', (el) => {
  const s = dash.data('time_by_day');
  if (!LL.state(el, s)) return;
  LL.bars(el, s.data, 'entries', 'logs');
});
dash.draw('wToday', LL.text('work_summary', 'today'));
dash.draw('wWeek', LL.text('work_summary', 'week'));
dash.draw('wAvg', LL.text('work_summary', 'avg'));
dash.draw('wLearn', LL.text('work_summary', 'learning_range'));
dash.draw('workDays', (el) => {
  const s = dash.data('work_by_day');
  if (!LL.state(el, s)) return;
  LL.bars(el, s.data, 'hours', 'hours at work');
});
dash.draw('commute', (el) => {
  const s = dash.data('work_commute');
  if (!LL.state(el, s)) return;
  el.replaceChildren();
  const rows = (s.data || []).slice().reverse();
  if (!rows.length) { const p = document.createElement('p'); p.className = 'll-empty'; p.textContent = 'No arrive_work or leave_work entries in the time frame.'; el.appendChild(p); return; }
  const parts = [['to_work_min', 'Commute in'], ['work_min', 'At work'], ['learn_min', 'Learning'], ['home_min', 'Commute home']];
  const col = (i) => dash.colors[[1, 0, 3, 2][i]];
  const hm = (m) => (m == null ? 'not logged' : Math.floor(m / 60) + 'h ' + String(m % 60).padStart(2, '0') + 'm');
  const legend = document.createElement('div'); legend.className = 'll-legend';
  parts.forEach((p, i) => { const sp = document.createElement('span'); const sw = document.createElement('i'); sw.style.background = col(i); sp.appendChild(sw); sp.appendChild(document.createTextNode(p[1])); legend.appendChild(sp); });
  el.appendChild(legend);
  const tip = LL.tip(el);
  const w = Math.max(260, LL.width(el)), row = rows.length > 20 ? 20 : 30, lw = 46, m = { t: 4, r: 52, b: 4 };
  const h = m.t + m.b + rows.length * row;
  const total = (r) => parts.reduce((a, p) => a + (r[p[0]] || 0), 0);
  const max = Math.max(60, d3.max(rows, total) || 0);
  const x = d3.scaleLinear().domain([0, max]).range([lw + 6, w - m.r]);
  const y = d3.scaleBand().domain(rows.map((r) => r.day)).range([m.t, h - m.b]).padding(0.25);
  const svg = d3.select(el).insert('svg', '.ll-tip').attr('viewBox', `0 0 ${w} ${h}`).attr('height', h)
    .attr('role', 'img').attr('aria-label', `Commute in, time at work and commute home for ${rows.length} days`);
  svg.append('g').selectAll('text').data(rows).join('text').attr('class', 'll-label')
    .attr('x', lw).attr('y', (r) => y(r.day) + y.bandwidth() / 2).attr('dy', '0.35em').attr('text-anchor', 'end').text((r) => r.day.slice(5).replace('-', '/'));
  const segs = [];
  rows.forEach((r) => { let acc = 0; parts.forEach((p, i) => { const v = r[p[0]]; if (v) { segs.push({ r, i, x0: acc, v }); acc += v; } }); });
  svg.append('g').selectAll('rect').data(segs).join('rect')
    .attr('x', (s2) => x(s2.x0)).attr('y', (s2) => y(s2.r.day)).attr('height', y.bandwidth())
    .attr('width', (s2) => Math.max(1, x(s2.x0 + s2.v) - x(s2.x0) - 1)).attr('rx', 2).style('fill', (s2) => col(s2.i))
    .on('pointerenter pointermove', (ev, s2) => {
      const r = s2.r; tip.hidden = false;
      tip.textContent = `${r.day} · in ${hm(r.to_work_min)} · ${r.learn_min != null ? 'learning ' + hm(r.learn_min) : 'work ' + hm(r.work_min)} · home ${hm(r.home_min)}`;
      tip.style.left = '0px'; tip.style.top = Math.max(0, el.querySelector('svg').getBoundingClientRect().top - el.getBoundingClientRect().top + y(r.day) / h * el.querySelector('svg').clientHeight - 30) + 'px';
    })
    .on('pointerleave', () => { tip.hidden = true; });
  svg.append('g').selectAll('text').data(rows).join('text').attr('class', 'll-val')
    .attr('x', (r) => x(total(r)) + 4).attr('y', (r) => y(r.day) + y.bandwidth() / 2).attr('dy', '0.35em')
    .text((r) => (r.learn_min != null ? (r.learn_min / 60).toFixed(1) + 'h learn' : r.work_min == null ? 'work ?' : (r.work_min / 60).toFixed(1) + 'h'));
});

dash.draw('commuteRows', (tb) => {
  const s = dash.data('work_commute');
  tb.replaceChildren();
  const msg = (t) => { const tr = tb.insertRow(); const td = tr.insertCell(); td.colSpan = 5; td.className = 'll-empty'; td.textContent = t; };
  if (s.status === 'loading') return msg('Loading…');
  if (s.status === 'error') return msg('Couldn’t load this.');
  if (s.status !== 'ok') return msg('—');
  if (!s.data.length) return msg('No work days logged yet.');
  const hm = (m) => (m == null ? '—' : Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0'));
  s.data.slice().reverse().forEach((r) => {
    const tr = tb.insertRow(); tr.dataset.key = r.day;
    tr.insertCell().textContent = r.day.slice(5).replace('-', '/');
    [r.to_work_min, r.work_min, r.learn_min, r.home_min].forEach((v) => { const c = tr.insertCell(); c.className = 'll-r'; c.textContent = hm(v); });
  });
});

dash.draw('dayline', (el) => {
  const s = dash.data('time');
  if (!LL.state(el, s)) return;
  el.replaceChildren();
  const rows = s.data || [];
  if (!rows.length) { const p = document.createElement('p'); p.className = 'll-empty'; p.textContent = 'No entries yet.'; el.appendChild(p); return; }
  const lastDay = rows[rows.length - 1].day;
  const dayRows = rows.filter((r) => r.day === lastDay);
  const tip = LL.tip(el);
  const w = Math.max(260, LL.width(el)), h = 90, m = { l: 10, r: 10 };
  const mins = (r) => { const [hh, mm] = r.clock.split(':').map(Number); return hh * 60 + mm; };
  const x = d3.scaleLinear().domain([0, 1440]).range([m.l, w - m.r]);
  const svg = d3.select(el).insert('svg', ':first-child').attr('viewBox', `0 0 ${w} ${h}`).attr('height', h)
    .attr('role', 'img').attr('aria-label', `${dayRows.length} time log entries on ${lastDay}, placed by hour`);
  svg.append('text').attr('class', 'll-val').attr('x', m.l).attr('y', 12).text(lastDay);
  svg.append('line').attr('x1', x(0)).attr('x2', x(1440)).attr('y1', 46).attr('y2', 46).style('stroke', 'var(--cds-chart-grid)').style('stroke-width', 6).attr('stroke-linecap', 'round');
  const hrs = w < 420 ? [0, 6, 12, 18, 24] : [0, 3, 6, 9, 12, 15, 18, 21, 24];
  svg.append('g').attr('transform', 'translate(0,64)').call(d3.axisBottom(x).tickValues(hrs.map((v) => v * 60)).tickFormat((v) => String(v / 60).padStart(2, '0') + ':00').tickSize(0)).call((g) => g.select('.domain').remove());
  svg.append('g').selectAll('circle').data(dayRows).join('circle')
    .attr('cx', (r) => x(mins(r))).attr('cy', 46).attr('r', 6).style('fill', dash.colors[0]).style('stroke', 'var(--color-panel)').style('stroke-width', 2)
    .on('pointerenter pointermove', (ev, r) => {
      tip.hidden = false; tip.textContent = `${r.clock} · ${r.event}`;
      const px = x(mins(r)) / w * el.clientWidth;
      tip.style.left = Math.min(Math.max(0, px - 40), el.clientWidth - 160) + 'px'; tip.style.top = '14px';
    })
    .on('pointerleave', () => { tip.hidden = true; });
});

dash.draw('eventRows', (tb) => {
  const s = dash.data('time_by_event');
  tb.replaceChildren();
  const msg = (t) => { const tr = tb.insertRow(); const td = tr.insertCell(); td.colSpan = 3; td.className = 'll-empty'; td.textContent = t; };
  if (s.status === 'loading') return msg('Loading…');
  if (s.status === 'error') return msg('Couldn’t load this.');
  if (s.status !== 'ok') return msg('—');
  if (!s.data.length) return msg('No entries in the time frame.');
  s.data.forEach((r) => {
    const tr = tb.insertRow();
    tr.insertCell().textContent = r.event;
    const h = tr.insertCell(); h.className = 'll-r'; h.textContent = r.hours.toFixed(1);
    const n = tr.insertCell(); n.className = 'll-r'; n.textContent = r.entries;
  });
});

dash.draw('recentRows', (tb) => {
  const s = dash.data('time');
  tb.replaceChildren();
  const msg = (t) => { const tr = tb.insertRow(); const td = tr.insertCell(); td.colSpan = 3; td.className = 'll-empty'; td.textContent = t; };
  if (s.status === 'loading') return msg('Loading…');
  if (s.status === 'error') return msg('Couldn’t load this.');
  if (s.status !== 'ok') return msg('—');
  if (!s.data.length) return msg('No entries yet.');
  s.data.slice(-12).reverse().forEach((r) => {
    const tr = tb.insertRow(); tr.dataset.key = String(r.ts);
    tr.insertCell().textContent = r.when.slice(5).replace('-', '/');
    tr.insertCell().textContent = r.event;
    tr.insertCell().textContent = r.source;
  });
});

