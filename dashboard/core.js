// LifeLog dashboard: core.js. Shared helpers: time-frame range, LL drawing helpers, bucket constants, hbars, selection.
// Each file runs in its own scope; names other files use are put on window at the end.
// Time frame (top slider). A client-side setting: no query names it, so changing it re-runs only the calcs below.
const LL_RANGES = [{ v: '7', days: 7, label: '7 days' }, { v: '30', days: 30, label: '30 days' }, { v: '90', days: 90, label: '90 days' }, { v: '180', days: 182, label: '6 months' }, { v: 'all', days: 0, label: 'All' }];
const llRange = () => { let v; try { v = String(((dash.params && dash.params()) || {}).range || '30'); } catch (e) { v = '30'; } return LL_RANGES.find((r) => r.v === v) || LL_RANGES[1]; };
const llDayOf = (t) => new Date(t + 8 * 3600e3).toISOString().slice(0, 10);
const llShift = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
// Window ending on `to`; 'All' starts at `first`.
const llWin = (to, first) => { const r = llRange(); const from = r.days ? llShift(to, 1 - r.days) : (first || to); const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1; return { from, to, days, label: r.label }; };
const llTimeWin = (rows) => llWin(llDayOf(Date.now()), rows && rows.length ? rows.reduce((m, r) => (r.day && r.day < m ? r.day : m), rows[0].day) : null);
const llDayList = (w) => { const out = []; for (let d = w.from; d <= w.to; d = llShift(d, 1)) out.push(d); return out; };
window.LL = {
  state(el, s, emptyIsDash) {
    if (s.status === 'loading') return false;
    el.classList.remove('dash-skeleton');
    if (s.status === 'ok') return true;
    if (s.status === 'error') { el.textContent = 'Couldn’t load this. Press Load new entries to try again.'; }
    else { el.textContent = '—'; }
    return false;
  },
  text(id, field) {
    return (el) => {
      const s = dash.data(id);
      if (!LL.state(el, s)) return;
      const r = (s.data || [])[0];
      el.textContent = r && r[field] != null ? String(r[field]) : '—';
    };
  },
  width(el) {
    if (el.clientWidth) return el.clientWidth;
    const box = document.querySelector('.ll');
    return box ? Math.max(0, box.clientWidth - 34) : 0;
  },
  tip(el) {
    let t = el.querySelector(':scope > .ll-tip');
    if (!t) { t = document.createElement('div'); t.className = 'll-tip'; t.hidden = true; el.appendChild(t); }
    return t;
  },
  bars(el, rows, yKey, unit) {
    el.querySelectorAll(':scope > svg').forEach((n) => n.remove());
    const tip = LL.tip(el);
    const w = Math.max(260, LL.width(el)), h = 170, m = { t: 16, r: 4, b: 22, l: 4 };
    const x = d3.scaleBand().domain(rows.map((r) => r.day)).range([m.l, w - m.r]).padding(0.2);
    const max = d3.max(rows, (r) => r[yKey]) || 1;
    const y = d3.scaleLinear().domain([0, max]).range([h - m.b, m.t]);
    const svg = d3.select(el).insert('svg', ':first-child').attr('viewBox', `0 0 ${w} ${h}`).attr('height', h)
      .attr('role', 'img').attr('aria-label', `${unit} per day over ${rows.length} days`);
    const every = Math.ceil(rows.length / Math.max(2, Math.floor(w / 56)));
    svg.append('g').attr('transform', `translate(0,${h - m.b})`)
      .call(d3.axisBottom(x).tickSizeOuter(0).tickValues(rows.filter((_, i) => (rows.length - 1 - i) % every === 0).map((r) => r.day)).tickFormat((d) => d.slice(5).replace('-', '/')));
    svg.append('g').selectAll('rect').data(rows).join('rect')
      .attr('x', (r) => x(r.day)).attr('width', x.bandwidth())
      .attr('y', (r) => y(r[yKey])).attr('height', (r) => Math.max(0, y(0) - y(r[yKey])))
      .attr('rx', 2).style('fill', dash.colors[0])
      .on('pointerenter pointermove', (ev, r) => {
        tip.hidden = false; tip.textContent = `${r.day}: ${r[yKey]} ${unit}`;
        const bx = x(r.day) / w * el.clientWidth;
        tip.style.left = Math.min(Math.max(0, bx - 40), el.clientWidth - 140) + 'px'; tip.style.top = '0px';
      })
      .on('pointerleave', () => { tip.hidden = true; });
    svg.append('g').selectAll('text').data(rows.length > 31 ? [] : rows.filter((r) => r[yKey] > 0)).join('text').attr('class', 'll-val')
      .attr('x', (r) => x(r.day) + x.bandwidth() / 2).attr('y', (r) => y(r[yKey]) - 3).attr('text-anchor', 'middle').text((r) => r[yKey]);
  },
};

const LL_BUCKETS = ['food', 'essentials', 'fun', 'learning', 'other'];
const LL_NT = (v) => 'NT$' + Math.round(v || 0).toLocaleString('en-US');
const LL_MEALS = ['breakfast', 'lunch', 'afternoon snack', 'dinner', 'late-night'];
const llMealAt = (clock) => { const [h, m] = String(clock || '00:00').split(':').map(Number); const t = h * 60 + m; return t >= 300 && t < 630 ? 'breakfast' : t >= 630 && t < 870 ? 'lunch' : t >= 870 && t < 1020 ? 'afternoon snack' : t >= 1020 && t < 1260 ? 'dinner' : 'late-night'; };
const llSpendWin = (spend) => (spend.length ? llWin(spend[spend.length - 1].day, spend[0].day) : { from: '', to: '', days: 0, label: llRange().label });
const llInWin = (spend) => { const w = llSpendWin(spend); return { rows: spend.filter((r) => r.day >= w.from && r.day <= w.to), from: w.from, to: w.to, days: w.days }; };

const llWeekStart = (day) => { const t = Date.parse(day + 'T00:00:00Z'); const dow = (new Date(t).getUTCDay() + 6) % 7; return new Date(t - dow * 864e5).toISOString().slice(0, 10); };
const llAddDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

LL.hbars = (el, rows, opt) => {
  el.querySelectorAll(':scope > svg, :scope > .ll-empty').forEach((n) => n.remove());
  if (!rows.length) { const p = document.createElement('p'); p.className = 'll-empty'; p.textContent = opt.empty || 'Nothing to show yet.'; el.appendChild(p); return; }
  const tip = LL.tip(el);
  const w = Math.max(260, LL.width(el)), row = 26, m = { t: 4, r: opt.right || 96, b: 4 };
  const lw = Math.min(110, Math.round(w * 0.3));
  const h = m.t + m.b + rows.length * row;
  const max = d3.max(rows, (r) => Math.max(r[opt.value], opt.mark ? r[opt.mark] : 0)) || 1;
  const x = d3.scaleLinear().domain([0, max]).range([lw + 8, w - m.r]);
  const y = d3.scaleBand().domain(rows.map((r) => r[opt.label])).range([m.t, h - m.b]).padding(0.25);
  const svg = d3.select(el).insert('svg', ':first-child').attr('viewBox', `0 0 ${w} ${h}`).attr('height', h).attr('role', 'img').attr('aria-label', opt.aria);
  svg.append('g').selectAll('text').data(rows).join('text').attr('class', 'll-label')
    .attr('x', lw).attr('y', (r) => y(r[opt.label]) + y.bandwidth() / 2).attr('dy', '0.35em').attr('text-anchor', 'end').text((r) => opt.name ? opt.name(r) : r[opt.label]);
  const show = (ev, r) => { tip.hidden = false; tip.textContent = opt.tip(r); tip.style.left = Math.min(lw, Math.max(0, el.clientWidth - 220)) + 'px'; tip.style.top = Math.max(0, (y(r[opt.label]) / h) * el.clientHeight - 30) + 'px'; };
  svg.append('g').selectAll('rect').data(rows).join('rect')
    .attr('x', x(0)).attr('y', (r) => y(r[opt.label])).attr('height', y.bandwidth())
    .attr('width', (r) => Math.max(2, x(r[opt.value]) - x(0))).attr('rx', 2).style('fill', (r, i) => opt.color ? opt.color(r, i) : dash.colors[0])
    .style('opacity', (r) => { const sel = opt.tap && LL_SEL[opt.tap.key]; return sel && sel.id !== opt.tap.spec(r).id ? 0.35 : 1; })
    .on('pointerenter pointermove', show).on('pointerleave', () => { tip.hidden = true; });
  if (opt.tap) {
    svg.append('g').selectAll('rect').data(rows).join('rect').attr('class', 'll-hit')
      .attr('x', 0).attr('y', (r) => y(r[opt.label]) - y.step() * y.paddingInner() / 2).attr('width', w).attr('height', y.step())
      .style('fill', 'transparent')
      .on('pointerenter pointermove', show).on('pointerleave', () => { tip.hidden = true; })
      .on('click', (ev, r) => { tip.hidden = true; LL.select(opt.tap.key, opt.tap.spec(r), opt.tap.draw); });
  }
  if (opt.mark) {
    svg.append('g').selectAll('line').data(rows.filter((r) => r[opt.mark] > 0)).join('line')
      .attr('x1', (r) => x(r[opt.mark])).attr('x2', (r) => x(r[opt.mark]))
      .attr('y1', (r) => y(r[opt.label]) - 3).attr('y2', (r) => y(r[opt.label]) + y.bandwidth() + 3)
      .style('stroke', 'var(--color-fg)').style('stroke-width', 2);
  }
  svg.append('g').selectAll('text').data(rows).join('text').attr('class', 'll-val')
    .attr('x', (r) => Math.max(x(r[opt.value]), opt.mark ? x(r[opt.mark]) : 0) + 5).attr('y', (r) => y(r[opt.label]) + y.bandwidth() / 2).attr('dy', '0.35em').text((r) => opt.text(r));
};
const llCap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const llBucketColor = (b) => dash.colors[Math.max(0, LL_BUCKETS.indexOf(b))];

window.LL_SEL = window.LL_SEL || {};
const llShort = (d) => (d ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+d.slice(5, 7) - 1] + ' ' + (+d.slice(8, 10)) : '');
LL.select = (key, spec, chartDraw) => {
  LL_SEL[key] = LL_SEL[key] && LL_SEL[key].id === spec.id ? null : spec;
  dash.draw(chartDraw);
  dash.draw(key + 'Detail');
};
const llMatch = (r, sp) => {
  if (sp.from && r.day < sp.from) return false;
  if (sp.to && r.day > sp.to) return false;
  if (sp.bucket && r.bucket !== sp.bucket) return false;
  if (sp.tod && r.tod !== sp.tod) return false;
  if (sp.weekend != null) { const g = new Date(r.day + 'T00:00:00Z').getUTCDay(); if ((g === 0 || g === 6) !== sp.weekend) return false; }
  if (sp.block != null && (r.block || '') !== sp.block) return false;
  if (sp.meal && r.meal !== sp.meal) return false;
  return true;
};

Object.assign(window, { LL_RANGES, llRange, llDayOf, llWin, llTimeWin, llDayList, LL_BUCKETS, LL_NT, LL_MEALS, llMealAt, llSpendWin, llInWin, llWeekStart, llAddDays, llCap, llBucketColor, llShort, llMatch });
