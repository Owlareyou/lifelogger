// LifeLog dashboard: subs.js. Money > Subscriptions page.
// Each file runs in its own scope; names other files use are put on window at the end.
// ---- Subscriptions (added Dec 18): repeating charges found in mail, kept as an attached file ----
const LL_USD_NT = 32;
const llSubMonthly = (r) => (/year/.test(r.cadence) ? r.amount / 12 : /quarter|3 months/.test(r.cadence) ? r.amount / 3 : /4 weeks/.test(r.cadence) ? r.amount * 13 / 12 : r.amount);
const llSubRow = (r) => {
  const raw = String(r.amount == null ? '' : r.amount).trim(), amount = parseFloat(raw) || 0, cur = String(r.currency || '').toUpperCase();
  return { name: r.name, bucket: r.bucket, amount, currency: cur, cadence: r.cadence, status: String(r.status || 'active').toLowerCase(),
    last_charge: r.last_charge, next_expected: r.next_expected, ended: r.ended, paid_with: r.paid_with, note: r.note,
    typical: raw === '' ? 'Not known' : cur === 'USD' ? 'US$' + amount.toFixed(2) : LL_NT(amount) };
};
dash.calc('subs_rows', {
  inputs: ['subs'],
  title: 'Active subscriptions with their typical charge',
  description: 'One row per subscription in the attached file that has not ended, with amounts read as numbers and the typical charge written in its own currency.',
  fn: (subs) => subs.map(llSubRow).filter((r) => r.status !== 'ended'),
});
dash.calc('subs_ended', {
  inputs: ['subs'],
  title: 'Subscriptions that have ended',
  description: 'Rows of the attached file marked ended, newest end date first, with the last known price where the mail gave one.',
  fn: (subs) => subs.map(llSubRow).filter((r) => r.status === 'ended').sort((a, b) => (String(a.ended) < String(b.ended) ? 1 : -1)),
});
dash.calc('subs_summary', {
  inputs: ['subs_rows'],
  title: 'Monthly subscription totals',
  description: 'For active subscriptions only: sum of the typical monthly charge billed in NT$, the sum billed in US$, both together with US$ turned into NT$ at a fixed guess of 32 to the dollar, and the soonest next expected charge.',
  fn: (rows) => {
    const nt = rows.filter((r) => r.currency !== 'USD').reduce((a, r) => a + llSubMonthly(r), 0);
    const us = rows.filter((r) => r.currency === 'USD').reduce((a, r) => a + llSubMonthly(r), 0);
    const next = rows.filter((r) => r.next_expected).sort((a, b) => (a.next_expected < b.next_expected ? -1 : 1))[0];
    const fmt = (d) => { if (!d) return '—'; const m = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']; return m[+d.slice(5, 7) - 1] + ' ' + (+d.slice(8, 10)); };
    return [{ nt_month: LL_NT(nt), us_month: 'US$' + us.toFixed(2), all_month: LL_NT(nt + us * LL_USD_NT), count: rows.length,
      next_name: next ? next.name : '—', next_date: next ? fmt(next.next_expected) : '—' }];
  },
});
dash.draw('subsNt', LL.text('subs_summary', 'nt_month'));
dash.draw('subsUs', LL.text('subs_summary', 'us_month'));
dash.draw('subsAll', LL.text('subs_summary', 'all_month'));
dash.draw('subsNextName', LL.text('subs_summary', 'next_name'));
dash.draw('subsNextDate', LL.text('subs_summary', 'next_date'));
dash.draw('subsRate', (el) => { el.textContent = 'NT$' + LL_USD_NT; });
dash.draw('subsRows', (tb) => {
  const s = dash.data('subs_rows');
  if (!llRowsMsg(tb, s, 8, 'No subscriptions found yet.')) return;
  s.data.forEach((r) => { const tr = tb.insertRow(); tr.dataset.key = r.name;
    tr.insertCell().textContent = r.name; tr.insertCell().textContent = llCap(r.bucket || 'other');
    const c = tr.insertCell(); c.className = 'll-r'; c.textContent = r.typical;
    [r.cadence, r.last_charge, r.next_expected, r.paid_with, r.note].forEach((v) => { tr.insertCell().textContent = v || ''; }); });
});
dash.draw('subsEndedRows', (tb) => {
  const s = dash.data('subs_ended');
  if (!llRowsMsg(tb, s, 6, 'None ended that I could find.')) return;
  s.data.forEach((r) => { const tr = tb.insertRow(); tr.dataset.key = r.name;
    tr.insertCell().textContent = r.name; tr.insertCell().textContent = llCap(r.bucket || 'other');
    const c = tr.insertCell(); c.className = 'll-r'; c.textContent = r.typical;
    [r.cadence, r.ended, r.note].forEach((v) => { tr.insertCell().textContent = v || ''; }); });
});

