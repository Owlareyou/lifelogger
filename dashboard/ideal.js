// LifeLog dashboard: ideal.js. Money > Ideal page: plan targets, actual vs plan.
// Each file runs in its own scope; names other files use are put on window at the end.
// ---- Ideal spending (added Dec 18): suggested plan, actual vs plan by week and month ----
// Example figures only: set your own take-home pay, investing, savings and bucket targets here.
const LL_IDEAL = {
  take_home: 50000, invest: 15000, cash: 10000, bank_paid: 5000,
  month: { food: 8000, essentials: 6000, fun: 4000, learning: 1000, other: 1000 },
  why: {
    food: 'Groceries, eating out and snacks.',
    essentials: 'Bills, transport, household and pet supplies.',
    fun: 'Going out, hobbies and other shopping.',
    learning: 'Room for books and courses.',
    other: 'A small buffer for things that fit nowhere else.',
  },
};
const llWeekTarget = (m) => Math.round((m * 12 / 52) / 10) * 10;
const LL_IDEAL_WEEK = {}; LL_BUCKETS.forEach((b) => { LL_IDEAL_WEEK[b] = llWeekTarget(LL_IDEAL.month[b]); });
const LL_IDEAL_MONTH_TOTAL = LL_BUCKETS.reduce((a, b) => a + LL_IDEAL.month[b], 0);
const LL_IDEAL_WEEK_TOTAL = LL_BUCKETS.reduce((a, b) => a + LL_IDEAL_WEEK[b], 0);
const llMonthDays = (m) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
const llMonthAdd = (m, n) => { const d = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const llMonthName = (m) => ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m.slice(5, 7) - 1] + ' ' + m.slice(0, 4);
const llSigned = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + LL_NT(Math.abs(v));

dash.calc('ideal_plan', {
  inputs: ['spend'],
  title: 'Suggested monthly and weekly plan per bucket',
  description: 'Fixed suggested targets per bucket (weekly = monthly × 12 ÷ 52, rounded to NT$10), with your normal: the average of the last three full calendar months before the month of your newest receipt.',
  fn: (spend) => {
    const last = spend.length ? spend[spend.length - 1].day.slice(0, 7) : null;
    const months = last ? [llMonthAdd(last, -3), llMonthAdd(last, -2), llMonthAdd(last, -1)] : [];
    const first = spend.length ? spend[0].day.slice(0, 7) : null;
    const use = months.filter((m) => first && m >= first);
    const tot = {}; LL_BUCKETS.forEach((b) => { tot[b] = 0; });
    spend.forEach((r) => { if (use.indexOf(r.day.slice(0, 7)) >= 0) tot[r.bucket] += r.amount; });
    const rows = LL_BUCKETS.map((b) => ({ bucket: b, month_target: LL_IDEAL.month[b], week_target: LL_IDEAL_WEEK[b], normal: use.length ? Math.round(tot[b] / use.length) : 0, why: LL_IDEAL.why[b] }));
    rows.push({ bucket: 'total', month_target: LL_IDEAL_MONTH_TOTAL, week_target: LL_IDEAL_WEEK_TOTAL, normal: rows.reduce((a, r) => a + r.normal, 0), why: '' });
    return rows;
  },
});

dash.calc('ideal_month_now', {
  inputs: ['spend'],
  title: 'This month against the plan',
  description: 'For the calendar month of your newest receipt: spent per bucket from the 1st to that receipt’s day, the plan pro-rated to that day, and the full monthly plan.',
  fn: (spend) => {
    if (!spend.length) return [];
    const last = spend[spend.length - 1].day, m = last.slice(0, 7), frac = (+last.slice(8, 10)) / llMonthDays(m);
    const o = {}; LL_BUCKETS.forEach((b) => { o[b] = 0; });
    spend.forEach((r) => { if (r.day.slice(0, 7) === m && r.day <= last) o[r.bucket] += r.amount; });
    return LL_BUCKETS.map((b) => ({ bucket: b, spent: Math.round(o[b]), pace: Math.round(LL_IDEAL.month[b] * frac), target: LL_IDEAL.month[b], from: m + '-01', to: last }));
  },
});

dash.calc('ideal_week_now', {
  inputs: ['spend'],
  title: 'This week against the plan',
  description: 'For the Monday-to-Sunday week of your newest receipt: spent per bucket from Monday to that receipt’s day, against the weekly plan for those days.',
  fn: (spend) => {
    if (!spend.length) return [];
    const last = spend[spend.length - 1].day, ws = llWeekStart(last), days = Math.round((Date.parse(last) - Date.parse(ws)) / 864e5) + 1;
    const o = {}; LL_BUCKETS.forEach((b) => { o[b] = 0; });
    spend.forEach((r) => { if (r.day >= ws && r.day <= last) o[r.bucket] += r.amount; });
    return LL_BUCKETS.map((b) => ({ bucket: b, spent: Math.round(o[b]), pace: Math.round(LL_IDEAL_WEEK[b] * days / 7), target: LL_IDEAL_WEEK[b], from: ws, to: last }));
  },
});

dash.calc('ideal_months', {
  inputs: ['spend'],
  title: 'Month by month against the plan',
  description: 'Each calendar month inside the chosen time frame (counting back from your newest receipt): receipts, the monthly plan cut to the days the time frame covers, the gap, and the bucket furthest over its own share.',
  fn: (spend) => {
    const win = llInWin(spend);
    if (!win.rows.length) return [];
    const out = [];
    for (let m = win.from.slice(0, 7); m <= win.to.slice(0, 7); m = llMonthAdd(m, 1)) {
      const a = m + '-01' < win.from ? win.from : m + '-01';
      const endM = m + '-' + String(llMonthDays(m)).padStart(2, '0');
      const b = endM > win.to ? win.to : endM;
      const frac = (Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1) / llMonthDays(m);
      const o = {}; LL_BUCKETS.forEach((k) => { o[k] = 0; });
      win.rows.forEach((r) => { if (r.day >= a && r.day <= b) o[r.bucket] += r.amount; });
      const spent = LL_BUCKETS.reduce((x, k) => x + o[k], 0), plan = LL_IDEAL_MONTH_TOTAL * frac;
      let worst = '', wv = 0;
      LL_BUCKETS.forEach((k) => { const over = o[k] - LL_IDEAL.month[k] * frac; if (over > wv) { wv = over; worst = k; } });
      out.push({ month: m, label: llMonthName(m) + (frac < 0.999 ? ' (part)' : ''), spent: Math.round(spent), plan: Math.round(plan), diff: Math.round(spent - plan), worst: worst ? llCap(worst) + ' ' + llSigned(Math.round(wv)) : 'None', from: a, to: b });
    }
    return out;
  },
});

dash.calc('ideal_weeks', {
  inputs: ['spend'],
  title: 'Week by week against the plan',
  description: 'Each Monday-to-Sunday week inside the chosen time frame: receipts against the weekly plan, cut down for weeks the time frame or your newest receipt only partly covers.',
  fn: (spend) => {
    const win = llInWin(spend);
    if (!win.rows.length) return [];
    const out = [];
    for (let ws = llWeekStart(win.from); ws <= win.to; ws = llAddDays(ws, 7)) {
      const a = ws < win.from ? win.from : ws, e = llAddDays(ws, 6), b = e > win.to ? win.to : e;
      const days = Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;
      const spent = win.rows.reduce((x, r) => x + (r.day >= a && r.day <= b ? r.amount : 0), 0);
      const plan = LL_IDEAL_WEEK_TOTAL * days / 7;
      out.push({ week: ws, label: llShort(a) + (days < 7 ? ' (' + days + 'd)' : ''), spent: Math.round(spent), plan: Math.round(plan), diff: Math.round(spent - plan), from: a, to: b });
    }
    return out;
  },
});

dash.calc('ideal_summary', {
  inputs: ['spend', 'ideal_month_now', 'ideal_week_now', 'ideal_weeks', 'ideal_plan'],
  title: 'Ideal spending summary',
  description: 'Spent so far this month against the plan by that day and what is left of the monthly plan, the spans the cards cover, and how many weeks in the time frame stayed inside the weekly plan.',
  fn: (spend, mnow, wnow, weeks) => {
    if (!spend.length) return [{ month_spent: '—', month_pace: '—', month_left: '—', month_span: 'no receipts yet', week_span: '—', normal_span: '—', weeks_note: 'No receipts yet.' }];
    const last = spend[spend.length - 1].day, m = last.slice(0, 7);
    const spent = mnow.reduce((a, r) => a + r.spent, 0), pace = mnow.reduce((a, r) => a + r.pace, 0);
    const full = weeks.filter((w) => Math.round((Date.parse(w.to) - Date.parse(w.from)) / 864e5) + 1 === 7);
    const inside = full.filter((w) => w.diff <= 0).length;
    const first = spend[0].day.slice(0, 7);
    const ms = [llMonthAdd(m, -3), llMonthAdd(m, -1)].map((x) => (x < first ? first : x));
    return [{
      month_spent: LL_NT(spent), month_pace: LL_NT(pace), month_left: LL_IDEAL_MONTH_TOTAL - spent >= 0 ? LL_NT(LL_IDEAL_MONTH_TOTAL - spent) : 'Over by ' + LL_NT(spent - LL_IDEAL_MONTH_TOTAL),
      month_span: llShort(m + '-01') + ' to ' + llShort(last), week_span: wnow.length ? llShort(wnow[0].to) : '—',
      normal_span: llMonthName(ms[0]).slice(0, 3) + ' to ' + llMonthName(ms[1]),
      weeks_note: full.length ? `${inside} of ${full.length} full weeks in the time frame stayed inside the weekly plan.` : 'No full week in the time frame yet.',
    }];
  },
});

const llPlanBars = (calc, aria, nameFn) => (el) => {
  const s = dash.data(calc);
  if (!LL.state(el, s)) return;
  LL.hbars(el, s.data || [], { label: 'bucket', value: 'spent', mark: 'pace', right: 140, name: (r) => llCap(r.bucket), color: (r) => llBucketColor(r.bucket), aria, empty: 'No receipts yet.',
    text: (r) => LL_NT(r.spent).replace('NT$', '$') + ' of ' + LL_NT(r.target).replace('NT$', '$'),
    tip: (r) => `${llCap(r.bucket)}: ${LL_NT(r.spent)} spent, plan by now ${LL_NT(r.pace)}, full plan ${LL_NT(r.target)}` });
};
dash.draw('idealMonthBars', llPlanBars('ideal_month_now', 'Spend per bucket this month against the plan by this day'));
dash.draw('idealWeekBars', llPlanBars('ideal_week_now', 'Spend per bucket this week against the plan for the days so far'));
dash.draw('idealMonthSpent', LL.text('ideal_summary', 'month_spent'));
dash.draw('idealMonthPace', LL.text('ideal_summary', 'month_pace'));
dash.draw('idealMonthLeft', LL.text('ideal_summary', 'month_left'));
dash.draw('idealMonthSpan', LL.text('ideal_summary', 'month_span'));
dash.draw('idealWeekSpan', LL.text('ideal_summary', 'week_span'));
dash.draw('idealNormalSpan', LL.text('ideal_summary', 'normal_span'));
dash.draw('idealWeeksNote', LL.text('ideal_summary', 'weeks_note'));
const llTotalBars = (calc, aria, key) => (el) => {
  const s = dash.data(calc);
  if (!LL.state(el, s)) return;
  LL.hbars(el, s.data || [], { label: key, value: 'spent', mark: 'plan', right: 84, name: (r) => r.label, aria, empty: 'No receipts in the time frame.',
    color: (r) => (r.diff > 0 ? (dash.colors[3] || dash.colors[0]) : dash.colors[0]),
    text: (r) => llSigned(r.diff).replace('NT$', '$'),
    tip: (r) => `${r.label}: ${LL_NT(r.spent)} spent, plan ${LL_NT(r.plan)}` });
};
dash.draw('idealMonthsBars', llTotalBars('ideal_months', 'Receipts per month against the plan', 'month'));
dash.draw('idealWeeksBars', llTotalBars('ideal_weeks', 'Receipts per week against the plan', 'week'));
const llRowsMsg = (tb, s, cols, empty) => {
  tb.replaceChildren();
  const msg = (t) => { const tr = tb.insertRow(); const td = tr.insertCell(); td.colSpan = cols; td.className = 'll-empty'; td.textContent = t; };
  if (s.status === 'loading') { msg('Loading…'); return false; }
  if (s.status === 'error') { msg('Couldn’t load this.'); return false; }
  if (s.status !== 'ok') { msg('—'); return false; }
  if (!(s.data || []).length) { msg(empty); return false; }
  return true;
};
dash.draw('idealPlanRows', (tb) => {
  const s = dash.data('ideal_plan');
  if (!llRowsMsg(tb, s, 5, 'No receipts yet.')) return;
  s.data.forEach((r) => { const tr = tb.insertRow(); tr.dataset.key = r.bucket; tr.insertCell().textContent = r.bucket === 'total' ? 'Total' : llCap(r.bucket);
    [LL_NT(r.month_target), LL_NT(r.week_target), LL_NT(r.normal)].forEach((v) => { const c = tr.insertCell(); c.className = 'll-r'; c.textContent = v; });
    tr.insertCell().textContent = r.why; });
});
dash.draw('idealMonthsRows', (tb) => {
  const s = dash.data('ideal_months');
  if (!llRowsMsg(tb, s, 5, 'No receipts in the time frame.')) return;
  s.data.forEach((r) => { const tr = tb.insertRow(); tr.dataset.key = r.month; tr.insertCell().textContent = r.label;
    [LL_NT(r.spent), LL_NT(r.plan), llSigned(r.diff)].forEach((v, i) => { const c = tr.insertCell(); c.className = 'll-r' + (i === 2 && r.diff > 0 ? ' ll-over' : ''); c.textContent = v; });
    tr.insertCell().textContent = r.worst; });
});

Object.assign(window, { llRowsMsg });
