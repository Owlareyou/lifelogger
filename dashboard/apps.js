// LifeLog dashboard: apps.js. Apps page: app loader, calcs and draws.
// Each file runs in its own scope; names other files use are put on window at the end.
dash.loader('app', { description: 'Turns the Sheet range into rows: first row is the header, times become Taipei date and clock (logged_at, or received_at when logged_at is unreadable), and a date stuck to the front of the app name is removed.', fn: ({answer}) => {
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

dash.calc('app_by_app', {
  inputs: ['app'],
  title: 'Opens per app',
  description: 'Log App entries per app, today and over the chosen time frame (Taipei days, ending today), leaving out entries whose action is close, exit or quit. Per day divides by the days in the time frame.',
  fn: (app) => {
    const day = (t) => new Date(t + 8 * 3600e3).toISOString().slice(0, 10);
    const win = llTimeWin(app), today = day(Date.now()), from = win.from;
    const opens = app.filter((r) => !/close|exit|quit/i.test(r.action || ''));
    const by = new Map();
    opens.forEach((r) => {
      const e = by.get(r.app) || { app: r.app, today: 0, in_range: 0 };
      if (r.day === today) e.today += 1;
      if (r.day >= from && r.day <= today) e.in_range += 1;
      by.set(r.app, e);
    });
    return [...by.values()].filter((e) => e.in_range > 0)
      .map((e) => ({ ...e, per_day: Math.round((e.in_range / Math.max(1, win.days)) * 10) / 10 }))
      .sort((a, b) => b.in_range - a.in_range || b.today - a.today);
  },
});

dash.calc('app_summary', {
  inputs: ['app'],
  title: 'App log summary',
  description: 'App opens today, how many different apps, and the most opened app over the chosen time frame (close, exit and quit entries left out).',
  fn: (app) => {
    const day = (t) => new Date(t + 8 * 3600e3).toISOString().slice(0, 10);
    const today = day(Date.now()), from = llTimeWin(app).from;
    const opens = app.filter((r) => !/close|exit|quit/i.test(r.action || ''));
    const t = opens.filter((r) => r.day === today);
    const counts = new Map();
    opens.filter((r) => r.day >= from).forEach((r) => counts.set(r.app, (counts.get(r.app) || 0) + 1));
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    return [{ opens_today: t.length, apps_today: new Set(t.map((r) => r.app)).size, top_app: top ? top[0] : 'none yet' }];
  },
});

dash.calc('app_by_day', {
  inputs: ['app'],
  title: 'App opens per day',
  description: 'Log App entries on each Taipei day of the chosen time frame, ending today, leaving out close, exit and quit.',
  fn: (app) => {
    const n = new Map(); app.filter((r) => !/close|exit|quit/i.test(r.action || '')).forEach((r) => n.set(r.day, (n.get(r.day) || 0) + 1));
    return llDayList(llTimeWin(app)).map((d) => ({ day: d, opens: n.get(d) || 0 }));
  },
});

dash.draw('aToday', LL.text('app_summary', 'opens_today'));
dash.draw('aApps', LL.text('app_summary', 'apps_today'));
dash.draw('aTop', LL.text('app_summary', 'top_app'));
dash.draw('appBars', (el) => {
  const s = dash.data('app_by_app');
  if (!LL.state(el, s)) return;
  el.replaceChildren();
  const rows = s.data || [];
  if (!rows.length) { const p = document.createElement('p'); p.className = 'll-empty'; p.textContent = 'No app opens in the time frame.'; el.appendChild(p); return; }
  const tip = LL.tip(el);
  const w = Math.max(260, LL.width(el)), row = 24, m = { t: 4, r: 34, b: 4 };
  const lw = Math.min(140, Math.round(w * 0.36));
  const h = m.t + m.b + rows.length * row;
  const max = d3.max(rows, (r) => r.in_range) || 1;
  const x = d3.scaleLinear().domain([0, max]).range([lw + 8, w - m.r]);
  const y = d3.scaleBand().domain(rows.map((r) => r.app)).range([m.t, h - m.b]).padding(0.25);
  const svg = d3.select(el).insert('svg', ':first-child').attr('viewBox', `0 0 ${w} ${h}`).attr('height', h)
    .attr('role', 'img').attr('aria-label', `Opens per app in the time frame, ${rows.length} apps`);
  const short = (t) => { const n = Math.max(4, Math.floor(lw / 7)); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
  svg.append('g').selectAll('text').data(rows).join('text').attr('class', 'll-label')
    .attr('x', lw).attr('y', (r) => y(r.app) + y.bandwidth() / 2).attr('dy', '0.35em').attr('text-anchor', 'end').text((r) => short(r.app));
  const show = (ev, r) => {
    tip.hidden = false; tip.textContent = `${r.app}: ${r.in_range} in the time frame, ${r.today} today`;
    tip.style.left = Math.min(lw, Math.max(0, el.clientWidth - 200)) + 'px'; tip.style.top = Math.max(0, (y(r.app) / h) * el.clientHeight - 30) + 'px';
  };
  svg.append('g').selectAll('rect').data(rows).join('rect')
    .attr('x', x(0)).attr('y', (r) => y(r.app)).attr('height', y.bandwidth())
    .attr('width', (r) => Math.max(2, x(r.in_range) - x(0))).attr('rx', 2).style('fill', dash.colors[0])
    .on('pointerenter pointermove', show).on('pointerleave', () => { tip.hidden = true; });
  svg.append('g').selectAll('text').data(rows).join('text').attr('class', 'll-val')
    .attr('x', (r) => x(r.in_range) + 4).attr('y', (r) => y(r.app) + y.bandwidth() / 2).attr('dy', '0.35em').text((r) => r.in_range);
});
dash.draw('appDays', (el) => {
  const s = dash.data('app_by_day');
  if (!LL.state(el, s)) return;
  LL.bars(el, s.data, 'opens', 'opens');
});

dash.draw('appRows', (tb) => {
  const s = dash.data('app_by_app');
  tb.replaceChildren();
  const msg = (t) => { const tr = tb.insertRow(); const td = tr.insertCell(); td.colSpan = 4; td.className = 'll-empty'; td.textContent = t; };
  if (s.status === 'loading') return msg('Loading…');
  if (s.status === 'error') return msg('Couldn’t load this.');
  if (s.status !== 'ok') return msg('—');
  if (!s.data.length) return msg('No app opens in the time frame.');
  s.data.forEach((r) => {
    const tr = tb.insertRow();
    tr.insertCell().textContent = r.app;
    [r.today, r.in_range, r.per_day.toFixed(1)].forEach((v) => { const c = tr.insertCell(); c.className = 'll-r'; c.textContent = v; });
  });
});

dash.onData(() => {
  const s = dash.data('app');
  const empty = s.status === 'ok' && (s.data || []).length === 0;
  document.querySelectorAll('#ll-app-empty').forEach((n) => { n.hidden = !empty; });
  document.querySelectorAll('#ll-app-body').forEach((n) => { n.hidden = empty; });
});


