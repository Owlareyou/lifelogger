// LifeLog dashboard: week.js. Week page: calendar hours per bucket, this week against last week.
// Each file runs in its own scope; names other files use are put on window at the end.
// Reads cal_by_day and cal_other_by_day (Sleep, Commute; shown apart) from calendar.js.

dash.calc('cal_week', {
  inputs: ['cal_by_day'],
  title: 'Calendar hours per bucket, this week and last',
  description: 'For each bucket calendar: hours on the calendar from Monday to Sunday this week (events still ahead this week included) and last week, and the change.',
  fn: (cal_by_day) => {
    const names = ['Work', 'Learning', 'Fun', 'Social', 'Self care', 'Appointment'];
    const r1 = (v) => Math.round(v * 10) / 10;
    return names.map((bucket) => {
      const rows = (cal_by_day || []).filter((r) => r.bucket === bucket);
      const sum = (w) => rows.filter((r) => r.week === w).reduce((a, r) => a + r.hours, 0);
      const tw = r1(sum('this')), lw = r1(sum('last'));
      return { bucket, this_week: tw, last_week: lw, diff: r1(tw - lw) };
    });
  },
});

dash.calc('cal_week_summary', {
  inputs: ['cal_by_day'],
  title: 'Calendar week totals',
  description: 'Hours on all six bucket calendars this week (Monday to Sunday) and last week, and the dates each week covers.',
  fn: (cal_by_day) => {
    const rows = cal_by_day || [];
    const days = (w) => rows.filter((r) => r.week === w).map((r) => r.day).sort();
    const total = (w) => Math.round(rows.filter((r) => r.week === w).reduce((a, r) => a + r.hours, 0) * 10) / 10;
    const span = (w) => { const d = days(w); return d.length ? llShort(d[0]) + ' to ' + llShort(d[d.length - 1]) : '—'; };
    const tw = total('this'), lw = total('last'), diff = Math.round((tw - lw) * 10) / 10;
    return [{ this_total: tw + ' h', last_total: lw + ' h', change: (diff > 0 ? '+' : diff < 0 ? '−' : '±') + Math.abs(diff) + ' h', this_span: span('this'), last_span: span('last') }];
  },
});

dash.calc('cal_week_other', {
  inputs: ['cal_other_by_day'],
  title: 'Sleep and commute hours, this week and last',
  description: 'Hours on the Sleep and Commute calendars from Monday to Sunday this week and last week, the change, and the average per day that has a block. Not part of the six-bucket totals.',
  fn: (rows) => ['Sleep', 'Commute'].map((kind) => {
    const r1 = (v) => Math.round(v * 10) / 10;
    const mine = (rows || []).filter((r) => r.bucket === kind);
    const sum = (w) => mine.filter((r) => r.week === w).reduce((a, r) => a + r.hours, 0);
    const daysWith = (w) => mine.filter((r) => r.week === w && r.hours > 0).length;
    const tw = r1(sum('this')), lw = r1(sum('last')), dw = daysWith('this');
    return { kind, this_week: tw, last_week: lw, diff: r1(tw - lw), days: dw, per_day: dw ? r1(tw / dw) : 0 };
  }),
});

const llHours = (v) => (Math.round((v || 0) * 10) / 10) + ' h';
const llSigned = (v) => (v > 0 ? '+' : v < 0 ? '−' : '±') + llHours(Math.abs(v));

['this_total', 'last_total', 'change', 'this_span', 'last_span'].forEach((f) => dash.draw('wk_' + f, LL.text('cal_week_summary', f)));

dash.draw('wkBars', (el) => {
  const s = dash.data('cal_week');
  if (!LL.state(el, s)) return;
  LL.hbars(el, s.data || [], { label: 'bucket', value: 'this_week', mark: 'last_week', color: (r, i) => dash.colors[i % dash.colors.length],
    aria: 'Hours per bucket calendar this week, with a line at last week', empty: 'Nothing on the bucket calendars yet.',
    text: (r) => llHours(r.this_week) + ' (' + llSigned(r.diff) + ')',
    tip: (r) => `${r.bucket}: ${llHours(r.this_week)} this week, ${llHours(r.last_week)} last week` });
});

dash.draw('wkRows', (tb) => {
  const s = dash.data('cal_week');
  tb.replaceChildren();
  const msg = (t) => { const tr = tb.insertRow(); const td = tr.insertCell(); td.colSpan = 4; td.className = 'll-empty'; td.textContent = t; };
  if (s.status === 'loading') return msg('Loading…');
  if (s.status === 'error') return msg('Couldn’t load this.');
  if (s.status !== 'ok') return msg('—');
  if (!s.data.length) return msg('Nothing on the bucket calendars yet.');
  s.data.forEach((r) => {
    const tr = tb.insertRow(); tr.dataset.key = r.bucket; tr.insertCell().textContent = r.bucket;
    [llHours(r.this_week), llHours(r.last_week), llSigned(r.diff)].forEach((v) => { const c = tr.insertCell(); c.className = 'll-r'; c.textContent = v; });
  });
});

dash.draw('wkOtherRows', (tb) => {
  const s = dash.data('cal_week_other');
  tb.replaceChildren();
  const msg = (t) => { const tr = tb.insertRow(); const td = tr.insertCell(); td.colSpan = 5; td.className = 'll-empty'; td.textContent = t; };
  if (s.status === 'loading') return msg('Loading…');
  if (s.status === 'error') return msg('Couldn’t load this.');
  if (s.status !== 'ok') return msg('—');
  s.data.forEach((r) => {
    const tr = tb.insertRow(); tr.dataset.key = r.kind; tr.insertCell().textContent = r.kind;
    [llHours(r.this_week), llHours(r.last_week), llSigned(r.diff), r.days ? llHours(r.per_day) + ' × ' + r.days : '—'].forEach((v) => { const c = tr.insertCell(); c.className = 'll-r'; c.textContent = v; });
  });
});
