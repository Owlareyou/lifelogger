// LifeLog dashboard: spending.js. Money > Spending page: receipt loaders, calcs and draws.
// Each file runs in its own scope; names other files use are put on window at the end.
dash.loader('spend', { description: 'Turns the spend tab into receipts: first row is the header; keeps rows marked counted that are purchases; date and time become a Taipei day and clock.', fn: ({answer}) => {
  if (answer && answer.error) throw new Error(answer.error.message || String(answer.error));
  const a = (answer && answer.values) ? answer : ((answer && answer.content) || {});
  const values = Array.isArray(a.values) ? a.values : [];
  const header = (values[0] || []).map((h) => String(h).trim());
  const col = (name) => header.indexOf(name);
  const get = (r, name) => { const i = col(name); return i < 0 || r[i] == null ? '' : String(r[i]).trim(); };
  const pad = (n) => String(n).padStart(2, '0');
  const toDay = (v) => {
    if (/^[0-9]{4}-[0-9]{2}-[0-9]{2}/.test(v)) return v.slice(0, 10);
    const m = v.match(/^([0-9]{4})[/]([0-9]{1,2})[/]([0-9]{1,2})/); if (m) return m[1] + '-' + pad(m[2]) + '-' + pad(m[3]);
    const n = Number(v); if (v !== '' && !isNaN(n) && n > 20000) return new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 864e5).toISOString().slice(0, 10);
    return '';
  };
  const toClock = (v) => {
    const m = v.match(/^([0-9]{1,2}):([0-9]{2})/); if (m) return pad(m[1]) + ':' + m[2];
    const n = Number(v); if (v !== '' && !isNaN(n) && n >= 0 && n < 1) { const mins = Math.round(n * 1440); return pad(Math.floor(mins / 60) % 24) + ':' + pad(mins % 60); }
    return '00:00';
  };
  const rows = [];
  values.slice(1).forEach((r) => {
    const day = toDay(get(r, 'date'));
    const amount = Number(get(r, 'amount').replace(/[^0-9.\-]/g, ''));
    const counted = /^(true|yes|1)$/i.test(get(r, 'counted'));
    const type = get(r, 'txn_type').toLowerCase() || 'purchase';
    if (!day || !counted || type !== 'purchase' || !(amount > 0)) return;
    const clock = toClock(get(r, 'time'));
    let bucket = get(r, 'bucket').toLowerCase(); if (LL_BUCKETS.indexOf(bucket) < 0) bucket = 'other';
    rows.push({ id: get(r, 'id') || (day + clock + amount), day, clock, amount, bucket, merchant: get(r, 'merchant'),
      tod: get(r, 'time_of_day') || '', day_type: get(r, 'day_type') || '', block: get(r, 'cal_block') || '', pay: get(r, 'pay_method') || '',
      meal: bucket === 'food' ? (LL_MEALS.indexOf(get(r, 'meal').toLowerCase()) >= 0 ? get(r, 'meal').toLowerCase() : llMealAt(clock)) : '',
      ts: Date.parse(day + 'T' + clock + ':00+08:00') });
  });
  rows.sort((x, y) => x.ts - y.ts);
  return { columns: ['id', 'day', 'clock', 'amount', 'bucket', 'merchant', 'tod', 'day_type', 'block', 'pay', 'meal', 'ts'], rows };
} });

dash.calc('spend_week', {
  inputs: ['spend'],
  title: 'Latest week against normal, by bucket',
  description: 'Weeks run Monday to Sunday. The latest week is the one holding the newest receipt, counted from Monday to that receipt’s day. Normal is the average for the same days of the week over the 12 weeks before, counting only weeks after your first receipt.',
  fn: (spend) => {
    if (!spend.length) return [];
    const first = spend[0].day, last = spend[spend.length - 1].day;
    const ws = llWeekStart(last), upto = Math.round((Date.parse(last) - Date.parse(ws)) / 864e5);
    const sum = (from, to) => { const o = {}; LL_BUCKETS.forEach((b) => { o[b] = 0; }); spend.forEach((r) => { if (r.day >= from && r.day <= to) o[r.bucket] += r.amount; }); return o; };
    const now = sum(ws, last);
    const prior = [];
    for (let k = 1; k <= 12; k++) { const s = llAddDays(ws, -7 * k); if (llAddDays(s, 6) < first) break; prior.push(sum(s, llAddDays(s, upto))); }
    return LL_BUCKETS.map((b) => {
      const normal = prior.length ? Math.round(prior.reduce((a, p) => a + p[b], 0) / prior.length) : 0;
      return { bucket: b, this_week: Math.round(now[b]), normal, diff: Math.round(now[b]) - normal, from: ws, to: last };
    });
  },
});

dash.calc('spend_summary', {
  inputs: ['spend', 'spend_week'],
  title: 'Spending summary',
  description: 'Totals for the latest week (Monday to the newest receipt), its normal from the 12 weeks before, the month of the newest receipt, the 7 days up to the newest receipt, and the newest receipt’s day.',
  fn: (spend, week) => {
    if (!spend.length) return [{ week_total: '—', week_normal: '—', month_total: '—', seven_total: '—', latest_day: 'no receipts yet' }];
    const last = spend[spend.length - 1].day, month = last.slice(0, 7);
    const wt = week.reduce((a, r) => a + r.this_week, 0), wn = week.reduce((a, r) => a + r.normal, 0);
    const mt = spend.filter((r) => r.day.slice(0, 7) === month).reduce((a, r) => a + r.amount, 0);
    const s7 = spend.filter((r) => r.day > llAddDays(last, -7) && r.day <= last).reduce((a, r) => a + r.amount, 0);
    return [{ week_total: LL_NT(wt), week_normal: LL_NT(wn), month_total: LL_NT(mt), seven_total: LL_NT(s7), latest_day: last }];
  },
});

dash.calc('spend_by_month', {
  inputs: ['spend'],
  title: 'Spend by bucket per month',
  description: 'NT$ per bucket in each calendar month that has receipts inside the chosen time frame (counting back from the newest receipt); months cut by the time frame count only the days inside it.',
  fn: (spend) => {
    const by = new Map();
    const win = llInWin(spend);
    win.rows.forEach((r) => {
      const m = r.day.slice(0, 7);
      const o = by.get(m) || { month: m, food: 0, essentials: 0, fun: 0, learning: 0, other: 0, total: 0 };
      o[r.bucket] += r.amount; o.total += r.amount; by.set(m, o);
    });
    return [...by.values()].sort((a, b) => (a.month < b.month ? -1 : 1)).map((o) => { const c = {}; Object.keys(o).forEach((k) => { c[k] = k === 'month' ? o[k] : Math.round(o[k]); });
      c.from = o.month + '-01' < win.from ? win.from : o.month + '-01'; c.to = o.month + '-31' > win.to ? win.to : o.month + '-31'; return c; });
  },
});

const llLast90 = llInWin;

dash.calc('spend_by_tod', {
  inputs: ['spend'],
  title: 'Spend by time of day in the time frame',
  description: 'NT$ and receipts in each part of the day over the chosen time frame, counting back from the newest receipt.',
  fn: (spend) => {
    const { rows, from, to } = llLast90(spend);
    const parts = ['morning', 'midday', 'afternoon', 'evening', 'night'];
    return parts.map((p) => { const rs = rows.filter((r) => r.tod === p); return { tod: p, amount: Math.round(rs.reduce((a, r) => a + r.amount, 0)), receipts: rs.length, from, to }; });
  },
});

dash.calc('spend_by_daytype', {
  inputs: ['spend'],
  title: 'Weekday or weekend in the time frame',
  description: 'Average NT$ per calendar day on weekdays and on weekend days, over the chosen time frame counting back from the newest receipt.',
  fn: (spend) => {
    const { rows, from, to } = llLast90(spend);
    if (!rows.length) return [];
    let wd = 0, we = 0;
    for (let d = from; d <= to; d = llAddDays(d, 1)) { const g = new Date(d + 'T00:00:00Z').getUTCDay(); if (g === 0 || g === 6) we++; else wd++; }
    const isWe = (r) => { const g = new Date(r.day + 'T00:00:00Z').getUTCDay(); return g === 0 || g === 6; };
    const a1 = rows.filter((r) => !isWe(r)).reduce((a, r) => a + r.amount, 0), a2 = rows.filter(isWe).reduce((a, r) => a + r.amount, 0);
    return [{ day_type: 'Weekday', per_day: Math.round(a1 / Math.max(1, wd)), amount: Math.round(a1), days: wd, from, to },
            { day_type: 'Weekend', per_day: Math.round(a2 / Math.max(1, we)), amount: Math.round(a2), days: we, from, to }];
  },
});

dash.calc('spend_by_block', {
  inputs: ['spend'],
  title: 'Spend by calendar block',
  description: 'NT$ and receipts by the block covering each receipt (calendar event, office time or a logged block) in the chosen time frame, never before September 21, 2026, when the calendar starts.',
  fn: (spend) => {
    const by = new Map();
    const win = llInWin(spend), from = win.from > '2026-09-21' ? win.from : '2026-09-21';
    win.rows.filter((r) => r.day >= from).forEach((r) => {
      const k = r.block || 'No block';
      const o = by.get(k) || { block: k, amount: 0, receipts: 0 };
      o.amount += r.amount; o.receipts += 1; by.set(k, o);
    });
    return [...by.values()].map((o) => ({ block: o.block, amount: Math.round(o.amount), receipts: o.receipts, from, to: win.to })).sort((a, b) => b.amount - a.amount);
  },
});

dash.loader('spend_items', { description: 'Turns the spend_items tab into receipt lines: first row is the header; keeps the receipt id, item name, quantity, line amount and line type (item, discount or free).', fn: ({answer}) => {
  if (answer && answer.error) throw new Error(answer.error.message || String(answer.error));
  const a = (answer && answer.values) ? answer : ((answer && answer.content) || {});
  const values = Array.isArray(a.values) ? a.values : [];
  const header = (values[0] || []).map((h) => String(h).trim());
  const at = (r, n) => { const i = header.indexOf(n); return i < 0 || r[i] == null ? '' : String(r[i]).trim(); };
  const rows = values.slice(1).map((r) => ({ id: at(r, 'id'), item: at(r, 'item'), qty: Number(at(r, 'qty')) || 0,
    subtotal: Number(at(r, 'subtotal').replace(/[^0-9.\-]/g, '')) || 0, line_type: at(r, 'line_type') || 'item' })).filter((r) => r.id);
  return { columns: ['id', 'item', 'qty', 'subtotal', 'line_type'], rows };
} });

dash.calc('spend_7d', {
  inputs: ['spend'],
  title: 'Past 7 days by day and bucket',
  description: 'NT$ per bucket on each of the 7 days ending on the newest receipt, days with no receipts included.',
  fn: (spend) => {
    if (!spend.length) return [];
    const last = spend[spend.length - 1].day, out = [];
    for (let i = 6; i >= 0; i--) {
      const d = llAddDays(last, -i), o = { day: d, food: 0, essentials: 0, fun: 0, learning: 0, other: 0, total: 0, receipts: 0 };
      spend.forEach((r) => { if (r.day === d) { o[r.bucket] += r.amount; o.total += r.amount; o.receipts += 1; } });
      Object.keys(o).forEach((k) => { if (k !== 'day') o[k] = Math.round(o[k]); });
      out.push(o);
    }
    return out;
  },
});

dash.draw('s7Total', LL.text('spend_summary', 'seven_total'));

dash.draw('sevenBars', (el) => {
  const s = dash.data('spend_7d');
  if (!LL.state(el, s)) return;
  el.replaceChildren();
  const rows = s.data || [];
  if (!rows.length) { const p = document.createElement('p'); p.className = 'll-empty'; p.textContent = 'No receipts yet.'; el.appendChild(p); return; }
  const legend = document.createElement('div'); legend.className = 'll-legend';
  LL_BUCKETS.forEach((b) => { const sp = document.createElement('span'); const sw = document.createElement('i'); sw.style.background = llBucketColor(b); sp.appendChild(sw); sp.appendChild(document.createTextNode(llCap(b))); legend.appendChild(sp); });
  el.appendChild(legend);
  const tip = LL.tip(el);
  const w = Math.max(260, LL.width(el)), h = 190, m = { t: 18, r: 4, b: 22, l: 4 };
  const x = d3.scaleBand().domain(rows.map((r) => r.day)).range([m.l, w - m.r]).padding(0.22);
  const y = d3.scaleLinear().domain([0, d3.max(rows, (r) => r.total) || 1]).range([h - m.b, m.t]);
  const svg = d3.select(el).insert('svg', '.ll-tip').attr('viewBox', `0 0 ${w} ${h}`).attr('height', h).attr('role', 'img').attr('aria-label', 'Spend on each of the past 7 days, split by bucket');
  const wd = (d) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(d + 'T00:00:00Z').getUTCDay()];
  svg.append('g').attr('transform', `translate(0,${h - m.b})`).call(d3.axisBottom(x).tickSizeOuter(0).tickFormat((d) => wd(d) + ' ' + (+d.slice(8))));
  const segs = [];
  rows.forEach((r) => { let acc = 0; LL_BUCKETS.forEach((b) => { if (r[b] > 0) { segs.push({ r, b, y0: acc, v: r[b] }); acc += r[b]; } }); });
  const sel = LL_SEL.seven;
  svg.append('g').selectAll('rect').data(segs).join('rect').attr('class', 'll-hit')
    .attr('x', (g) => x(g.r.day)).attr('width', x.bandwidth())
    .attr('y', (g) => y(g.y0 + g.v)).attr('height', (g) => Math.max(0, y(g.y0) - y(g.y0 + g.v) - 1)).style('fill', (g) => llBucketColor(g.b))
    .style('opacity', (g) => (sel && sel.id !== 'd-' + g.r.day + '-' + g.b && sel.id !== 'd-' + g.r.day ? 0.35 : 1))
    .on('pointerenter pointermove', (ev, g) => {
      tip.hidden = false; tip.textContent = `${wd(g.r.day)} ${llShort(g.r.day)}: ${llCap(g.b)} ${LL_NT(g.v)} of ${LL_NT(g.r.total)}`;
      tip.style.left = Math.min(Math.max(0, x(g.r.day) / w * el.clientWidth - 40), el.clientWidth - 220) + 'px'; tip.style.top = '24px';
    })
    .on('pointerleave', () => { tip.hidden = true; })
    .on('click', (ev, g) => { tip.hidden = true; LL.select('seven', { id: 'd-' + g.r.day + '-' + g.b, label: llCap(g.b) + ' on ' + wd(g.r.day) + ' ' + llShort(g.r.day), from: g.r.day, to: g.r.day, bucket: g.b }, 'sevenBars'); });
  svg.append('g').selectAll('text').data(rows).join('text').attr('class', 'll-val')
    .attr('x', (r) => x(r.day) + x.bandwidth() / 2).attr('y', (r) => y(r.total) - 4).attr('text-anchor', 'middle').text((r) => (r.total ? r.total.toLocaleString('en-US') : ''));
});

LL.detail = (key) => (el) => {
  el.replaceChildren();
  const sp = LL_SEL[key];
  if (!sp) return;
  const s = dash.data('spend');
  if (s.status !== 'ok') return;
  const recs = (s.data || []).filter((r) => llMatch(r, sp));
  const total = recs.reduce((a, r) => a + r.amount, 0);
  const box = document.createElement('div'); box.className = 'll-detail-box';
  const head = document.createElement('p'); head.className = 'll-detail-head';
  const ht = document.createElement('span'); ht.textContent = `${sp.label}: ${LL_NT(total)} over ${recs.length} receipt${recs.length === 1 ? '' : 's'}`;
  const close = document.createElement('button'); close.type = 'button'; close.className = 'll-btn'; close.textContent = 'Close';
  close.addEventListener('click', () => { LL_SEL[key] = null; dash.draw({ week: 'weekBars', month: 'monthBars', tod: 'todBars', dayType: 'dayTypeBars', block: 'blockBars', seven: 'sevenBars', meal: 'mealBars' }[key]); dash.draw(key + 'Detail'); });
  head.appendChild(ht); head.appendChild(close); box.appendChild(head);
  const cols = document.createElement('div'); cols.className = 'll-detail-cols';
  const list = (title, items, rest, restLabel, note) => {
    const wrap = document.createElement('div');
    const h4 = document.createElement('h4'); h4.textContent = title; wrap.appendChild(h4);
    const ol = document.createElement('ol');
    if (note) { const li = document.createElement('li'); li.className = 'll-rest'; const a = document.createElement('span'); a.textContent = note; li.appendChild(a); ol.appendChild(li); }
    items.forEach((it) => { const li = document.createElement('li'); const a = document.createElement('span'); a.textContent = it[0]; a.title = it[0]; const b = document.createElement('span'); b.textContent = it[1]; li.appendChild(a); li.appendChild(b); ol.appendChild(li); });
    if (rest > 0) { const li = document.createElement('li'); li.className = 'll-rest'; const a = document.createElement('span'); a.textContent = restLabel; const b = document.createElement('span'); b.textContent = LL_NT(rest); li.appendChild(a); li.appendChild(b); ol.appendChild(li); }
    wrap.appendChild(ol); cols.appendChild(wrap);
  };
  const shops = new Map();
  recs.forEach((r) => { const k = r.merchant || 'Unknown shop'; const o = shops.get(k) || { amt: 0, n: 0 }; o.amt += r.amount; o.n += 1; shops.set(k, o); });
  const topShops = [...shops.entries()].sort((a, b) => b[1].amt - a[1].amt).slice(0, 5);
  list('Top shops', topShops.map(([k, o]) => [k + (o.n > 1 ? ` (${o.n})` : ''), LL_NT(o.amt)]), total - topShops.reduce((a, e) => a + e[1].amt, 0), 'Every other shop');
  const it = dash.data('spend_items');
  if (it.status === 'ok') {
    const ids = new Set(recs.map((r) => r.id)), by = new Map();
    (it.data || []).forEach((l) => { if (l.line_type === 'item' && ids.has(l.id)) by.set(l.item, (by.get(l.item) || 0) + l.subtotal); });
    const all = [...by.entries()].sort((a, b) => b[1] - a[1]), top = all.slice(0, 5);
    const itemsTotal = all.reduce((a, e) => a + e[1], 0);
    list('Top items', top.map(([k, v]) => [k, LL_NT(v)]), itemsTotal - top.reduce((a, e) => a + e[1], 0), 'Every other item', top.length ? '' : 'No item lines on these receipts.');
  } else {
    list('Top items', [], 0, '', it.status === 'loading' ? 'Loading items…' : 'Items couldn’t load. Press Load new entries to try again.');
  }
  box.appendChild(cols); el.appendChild(box);
};
['week', 'month', 'tod', 'dayType', 'block', 'seven', 'meal'].forEach((k) => dash.draw(k + 'Detail', LL.detail(k)));

dash.draw('sLatest', LL.text('spend_summary', 'latest_day'));
dash.draw('sWeek', LL.text('spend_summary', 'week_total'));
dash.draw('sNormal', LL.text('spend_summary', 'week_normal'));
dash.draw('sMonth', LL.text('spend_summary', 'month_total'));

dash.draw('weekBars', (el) => {
  const s = dash.data('spend_week');
  if (!LL.state(el, s)) return;
  LL.hbars(el, s.data || [], { label: 'bucket', value: 'this_week', mark: 'normal', name: (r) => llCap(r.bucket), color: (r) => llBucketColor(r.bucket),
    aria: 'Spend per bucket in the latest week against the normal for the same days', empty: 'No receipts yet.',
    tap: { key: 'week', draw: 'weekBars', spec: (r) => ({ id: 'week-' + r.bucket, label: llCap(r.bucket) + ', ' + llShort(r.from) + ' to ' + llShort(r.to), from: r.from, to: r.to, bucket: r.bucket }) },
    text: (r) => (r.diff > 0 ? '+' : r.diff < 0 ? '−' : '±') + LL_NT(Math.abs(r.diff)).replace('NT$', '$'),
    tip: (r) => `${llCap(r.bucket)}: ${LL_NT(r.this_week)} so far, normal ${LL_NT(r.normal)}` });
});
dash.draw('weekRows', (tb) => {
  const s = dash.data('spend_week');
  tb.replaceChildren();
  const msg = (t) => { const tr = tb.insertRow(); const td = tr.insertCell(); td.colSpan = 4; td.className = 'll-empty'; td.textContent = t; };
  if (s.status === 'loading') return msg('Loading…');
  if (s.status === 'error') return msg('Couldn’t load this.');
  if (s.status !== 'ok') return msg('—');
  if (!s.data.length) return msg('No receipts yet.');
  s.data.forEach((r) => { const tr = tb.insertRow(); tr.dataset.key = r.bucket; tr.insertCell().textContent = llCap(r.bucket);
    [LL_NT(r.this_week), LL_NT(r.normal), (r.diff > 0 ? '+' : r.diff < 0 ? '−' : '') + LL_NT(Math.abs(r.diff))].forEach((v) => { const c = tr.insertCell(); c.className = 'll-r'; c.textContent = v; }); });
});

dash.draw('monthBars', (el) => {
  const s = dash.data('spend_by_month');
  if (!LL.state(el, s)) return;
  el.replaceChildren();
  const rows = s.data || [];
  if (!rows.length) { const p = document.createElement('p'); p.className = 'll-empty'; p.textContent = 'No receipts yet.'; el.appendChild(p); return; }
  const legend = document.createElement('div'); legend.className = 'll-legend';
  LL_BUCKETS.forEach((b) => { const sp = document.createElement('span'); const sw = document.createElement('i'); sw.style.background = llBucketColor(b); sp.appendChild(sw); sp.appendChild(document.createTextNode(llCap(b))); legend.appendChild(sp); });
  el.appendChild(legend);
  const tip = LL.tip(el);
  const w = Math.max(260, LL.width(el)), h = 200, m = { t: 18, r: 4, b: 22, l: 4 };
  const x = d3.scaleBand().domain(rows.map((r) => r.month)).range([m.l, w - m.r]).padding(0.25);
  const y = d3.scaleLinear().domain([0, d3.max(rows, (r) => r.total) || 1]).range([h - m.b, m.t]);
  const svg = d3.select(el).insert('svg', '.ll-tip').attr('viewBox', `0 0 ${w} ${h}`).attr('height', h).attr('role', 'img').attr('aria-label', `Spend per month split by bucket, ${rows.length} months`);
  const mon = (k) => ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+k.slice(5) - 1];
  svg.append('g').attr('transform', `translate(0,${h - m.b})`).call(d3.axisBottom(x).tickSizeOuter(0).tickFormat(mon));
  const segs = [];
  rows.forEach((r) => { let acc = 0; LL_BUCKETS.forEach((b) => { if (r[b] > 0) { segs.push({ r, b, y0: acc, v: r[b] }); acc += r[b]; } }); });
  svg.append('g').selectAll('rect').data(segs).join('rect')
    .attr('x', (g) => x(g.r.month)).attr('width', x.bandwidth())
    .attr('y', (g) => y(g.y0 + g.v)).attr('height', (g) => Math.max(0, y(g.y0) - y(g.y0 + g.v) - 1)).style('fill', (g) => llBucketColor(g.b))
    .attr('class', 'll-hit').style('opacity', (g) => { const sel = LL_SEL.month; return sel && sel.id !== 'm-' + g.r.month + '-' + g.b ? 0.35 : 1; })
    .on('click', (ev, g) => { tip.hidden = true; LL.select('month', { id: 'm-' + g.r.month + '-' + g.b, label: llCap(g.b) + ' in ' + mon(g.r.month), from: g.r.from, to: g.r.to, bucket: g.b }, 'monthBars'); })
    .on('pointerenter pointermove', (ev, g) => {
      tip.hidden = false; tip.textContent = `${mon(g.r.month)}: ${llCap(g.b)} ${LL_NT(g.v)} of ${LL_NT(g.r.total)}`;
      tip.style.left = Math.min(Math.max(0, x(g.r.month) / w * el.clientWidth - 40), el.clientWidth - 200) + 'px'; tip.style.top = '24px';
    })
    .on('pointerleave', () => { tip.hidden = true; });
  svg.append('g').selectAll('text').data(rows).join('text').attr('class', 'll-val')
    .attr('x', (r) => x(r.month) + x.bandwidth() / 2).attr('y', (r) => y(r.total) - 4).attr('text-anchor', 'middle').text((r) => (r.total >= 1000 ? (r.total / 1000).toFixed(r.total >= 10000 ? 0 : 1) + 'k' : r.total));
});
dash.draw('monthRows', (tb) => {
  const s = dash.data('spend_by_month');
  tb.replaceChildren();
  const msg = (t) => { const tr = tb.insertRow(); const td = tr.insertCell(); td.colSpan = 7; td.className = 'll-empty'; td.textContent = t; };
  if (s.status === 'loading') return msg('Loading…');
  if (s.status === 'error') return msg('Couldn’t load this.');
  if (s.status !== 'ok') return msg('—');
  if (!s.data.length) return msg('No receipts yet.');
  s.data.slice().reverse().forEach((r) => { const tr = tb.insertRow(); tr.dataset.key = r.month; tr.insertCell().textContent = r.month;
    LL_BUCKETS.concat(['total']).forEach((k) => { const c = tr.insertCell(); c.className = 'll-r'; c.textContent = Math.round(r[k]).toLocaleString('en-US'); }); });
});

dash.draw('todBars', (el) => {
  const s = dash.data('spend_by_tod');
  if (!LL.state(el, s)) return;
  const rows = (s.data || []).some((r) => r.receipts) ? s.data : [];
  LL.hbars(el, rows, { label: 'tod', value: 'amount', name: (r) => llCap(r.tod),
    tap: { key: 'tod', draw: 'todBars', spec: (r) => ({ id: 'tod-' + r.tod, label: llCap(r.tod) + ', ' + llShort(r.from) + ' to ' + llShort(r.to), from: r.from, to: r.to, tod: r.tod }) }, aria: 'Spend by time of day in the time frame', empty: 'No receipts in the time frame.',
    text: (r) => LL_NT(r.amount), tip: (r) => `${llCap(r.tod)}: ${LL_NT(r.amount)} over ${r.receipts} receipts` });
});
dash.draw('dayTypeBars', (el) => {
  const s = dash.data('spend_by_daytype');
  if (!LL.state(el, s)) return;
  LL.hbars(el, s.data || [], { label: 'day_type', value: 'per_day',
    tap: { key: 'dayType', draw: 'dayTypeBars', spec: (r) => ({ id: 'dt-' + r.day_type, label: r.day_type + 's, ' + llShort(r.from) + ' to ' + llShort(r.to), from: r.from, to: r.to, weekend: r.day_type === 'Weekend' }) }, color: (r, i) => dash.colors[i === 0 ? 0 : 2], aria: 'Average spend per weekday and per weekend day', empty: 'No receipts in the time frame.',
    text: (r) => LL_NT(r.per_day) + ' a day', tip: (r) => `${r.day_type}: ${LL_NT(r.amount)} over ${r.days} days` });
});
dash.draw('blockBars', (el) => {
  const s = dash.data('spend_by_block');
  if (!LL.state(el, s)) return;
  LL.hbars(el, s.data || [], { label: 'block', value: 'amount',
    tap: { key: 'block', draw: 'blockBars', spec: (r) => ({ id: 'block-' + r.block, label: r.block + ', ' + llShort(r.from) + ' to ' + llShort(r.to), from: r.from, to: r.to, block: r.block === 'No block' ? '' : r.block }) }, color: (r) => (r.block === 'No block' ? 'var(--color-fg-muted)' : dash.colors[0]), aria: 'Spend by calendar block in the time frame', empty: 'No receipts in the time frame since September 21.',
    text: (r) => LL_NT(r.amount), tip: (r) => `${r.block}: ${LL_NT(r.amount)} over ${r.receipts} receipts` });
});
dash.draw('spendRows', (tb) => {
  const s = dash.data('spend');
  tb.replaceChildren();
  const msg = (t) => { const tr = tb.insertRow(); const td = tr.insertCell(); td.colSpan = 5; td.className = 'll-empty'; td.textContent = t; };
  if (s.status === 'loading') return msg('Loading…');
  if (s.status === 'error') return msg('Couldn’t load this.');
  if (s.status !== 'ok') return msg('—');
  if (!s.data.length) return msg('No receipts yet.');
  const inWin = llInWin(s.data).rows;
  if (!inWin.length) return msg('No receipts in the time frame.');
  inWin.slice(-15).reverse().forEach((r) => { const tr = tb.insertRow(); tr.dataset.key = r.id;
    tr.insertCell().textContent = r.day.slice(5).replace('-', '/') + ' ' + r.clock;
    tr.insertCell().textContent = r.merchant; tr.insertCell().textContent = llCap(r.bucket); tr.insertCell().textContent = r.block || '—';
    const c = tr.insertCell(); c.className = 'll-r'; c.textContent = Math.round(r.amount).toLocaleString('en-US'); });
});

dash.onData(() => {
  const s = dash.data('spend');
  const empty = s.status === 'ok' && (s.data || []).length === 0;
  document.querySelectorAll('#ll-spend-empty').forEach((n) => { n.hidden = !empty; });
  document.querySelectorAll('#ll-spend-body').forEach((n) => { n.hidden = empty; });
});

dash.calc('spend_by_meal', {
  inputs: ['spend'],
  title: 'Food by meal in the time frame',
  description: 'Food receipts in the chosen time frame (counting back from the newest receipt), grouped by meal from the receipt time (the spend tab’s meal column, or the time when it is blank): breakfast 5:00-10:30, lunch 10:30-14:30, afternoon snack 14:30-17:00, dinner 17:00-21:00, late-night 21:00-5:00. NT$, receipts, average per receipt and the shop with the most spent.',
  fn: (spend) => {
    const win = llInWin(spend);
    const food = win.rows.filter((r) => r.bucket === 'food');
    return LL_MEALS.map((m) => {
      const rs = food.filter((r) => r.meal === m), amt = rs.reduce((a, r) => a + r.amount, 0);
      const shops = new Map(); rs.forEach((r) => shops.set(r.merchant || 'Unknown shop', (shops.get(r.merchant || 'Unknown shop') || 0) + r.amount));
      const top = [...shops.entries()].sort((a, b) => b[1] - a[1])[0];
      return { meal: m, amount: Math.round(amt), receipts: rs.length, avg: rs.length ? Math.round(amt / rs.length) : 0, top_shop: top ? top[0] : '—', from: win.from, to: win.to };
    });
  },
});


dash.draw('mealBars', (el) => {
  const s = dash.data('spend_by_meal');
  if (!LL.state(el, s)) return;
  const rows = (s.data || []).some((r) => r.receipts) ? s.data : [];
  LL.hbars(el, rows, { label: 'meal', value: 'amount', name: (r) => llCap(r.meal), color: (r, i) => dash.colors[i % dash.colors.length],
    tap: { key: 'meal', draw: 'mealBars', spec: (r) => ({ id: 'meal-' + r.meal, label: llCap(r.meal) + ', ' + llShort(r.from) + ' to ' + llShort(r.to), from: r.from, to: r.to, bucket: 'food', meal: r.meal }) },
    aria: 'Food spend by meal in the time frame', empty: 'No food receipts in the time frame.',
    text: (r) => LL_NT(r.amount), tip: (r) => `${llCap(r.meal)}: ${LL_NT(r.amount)} over ${r.receipts} receipts, ${LL_NT(r.avg)} each on average` });
});
dash.draw('mealRows', (tb) => {
  const s = dash.data('spend_by_meal');
  tb.replaceChildren();
  const msg = (t) => { const tr = tb.insertRow(); const td = tr.insertCell(); td.colSpan = 5; td.className = 'll-empty'; td.textContent = t; };
  if (s.status === 'loading') return msg('Loading…');
  if (s.status === 'error') return msg('Couldn’t load this.');
  if (s.status !== 'ok') return msg('—');
  if (!(s.data || []).some((r) => r.receipts)) return msg('No food receipts in the time frame.');
  s.data.forEach((r) => { const tr = tb.insertRow(); tr.dataset.key = r.meal; tr.insertCell().textContent = llCap(r.meal);
    [String(r.receipts), LL_NT(r.amount), LL_NT(r.avg)].forEach((v) => { const c = tr.insertCell(); c.className = 'll-r'; c.textContent = v; });
    tr.insertCell().textContent = r.top_shop; });
});


