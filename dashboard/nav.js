// LifeLog dashboard: nav.js. Top bar: time-frame slider and its range calcs, Section dropdown and tabs, refresh button.
// Each file runs in its own scope; names other files use are put on window at the end.
dash.calc('range_spend', {
  inputs: ['spend'],
  title: 'Spending time frame',
  description: 'The days the chosen time frame covers on the Spending tab: it counts back from the newest receipt.',
  fn: (spend) => { const w = llSpendWin(spend); return [{ span: w.from ? llShort(w.from) + ' to ' + llShort(w.to) + ' (' + w.days + ' days)' : 'no receipts yet', from: w.from, to: w.to, days: w.days }]; },
});
dash.calc('range_time', {
  inputs: ['time'],
  title: 'Time and Apps time frame',
  description: 'The days the chosen time frame covers on the Time and Apps tabs: it ends today (Taipei).',
  fn: (time) => { const w = llTimeWin(time); return [{ span: llShort(w.from) + ' to ' + llShort(w.to) + ' (' + w.days + ' days)', from: w.from, to: w.to, days: w.days }]; },
});
dash.draw('rangeSpend', LL.text('range_spend', 'span'));
dash.draw('rangeTime', LL.text('range_time', 'span'));
// Slider: listeners only; it sets the client-side 'range' setting, the calcs above read it.
const llRangeUI = (idx) => {
  document.querySelectorAll('#ll-range-input').forEach((inp) => { if (document.activeElement !== inp) inp.value = String(idx); inp.setAttribute('aria-valuetext', LL_RANGES[idx].label); });
  document.querySelectorAll('.ll-range-stops span').forEach((sp) => sp.classList.toggle('ll-on', Number(sp.dataset.stop) === idx));
};
const llSetRange = (idx) => {
  idx = Math.max(0, Math.min(LL_RANGES.length - 1, Number(idx) || 0));
  llRangeUI(idx);
  if (llRange().v === LL_RANGES[idx].v) return;
  Object.keys(window.LL_SEL || {}).forEach((k) => { window.LL_SEL[k] = null; });
  dash.setParams({ range: LL_RANGES[idx].v });
};
document.querySelectorAll('#ll-range-input').forEach((inp) => {
  inp.addEventListener('input', () => llRangeUI(Number(inp.value)));
  inp.addEventListener('change', () => llSetRange(inp.value));
});
document.querySelectorAll('.ll-range-stops span').forEach((sp) => sp.addEventListener('click', () => llSetRange(sp.dataset.stop)));
llRangeUI(Math.max(0, LL_RANGES.indexOf(llRange())));

// Navigation: a Section dropdown (Time, Sleep, Money) and the pages inside it as tabs.
const LL_PAGES = { glance: 'time', time: 'time', apps: 'time', week: 'time', logtime: 'time', sleep: 'sleep', money: 'money', ideal: 'money', subs: 'money' };
const LL_GROUP_FIRST = { time: 'glance', sleep: 'sleep', money: 'money' };
const llShow = (id, push) => {
  if (!LL_PAGES[id]) id = 'glance';
  const g = LL_PAGES[id];
  const sel = document.getElementById('ll-group'); if (sel && sel.value !== g) sel.value = g;
  let shown = 0;
  document.querySelectorAll('.ll-tab').forEach((b) => { const on = b.dataset.group === g; b.hidden = !on; if (on) shown += 1; b.setAttribute('aria-selected', b.dataset.tab === id ? 'true' : 'false'); });
  const row = document.getElementById('ll-subtabs'); if (row) row.hidden = shown < 2;
  document.querySelectorAll('section[role=tabpanel]').forEach((sec) => { sec.hidden = sec.id !== id; });
  if (push) dash.setLink(id);
};
document.querySelectorAll('.ll-tab').forEach((b) => b.addEventListener('click', () => llShow(b.dataset.tab, true)));
document.querySelectorAll('#ll-logtime-open').forEach((b) => b.addEventListener('click', () => llShow('logtime', true)));
document.querySelectorAll('#ll-group').forEach((sel) => sel.addEventListener('change', () => llShow(LL_GROUP_FIRST[sel.value] || 'time', true)));
const llPageFor = (k) => (LL_PAGES[k] ? k : !k || k.indexOf('glance-') === 0 ? 'glance' : k.indexOf('app-') === 0 ? 'apps' : k.indexOf('week-') === 0 ? 'week' : k.indexOf('spend-') === 0 ? 'money' : k.indexOf('ideal-') === 0 ? 'ideal' : k.indexOf('subs-') === 0 ? 'subs' : k.indexOf('sleep-') === 0 ? 'sleep' : 'time');
llShow(llPageFor((location.hash || '').slice(1)), false);
window.addEventListener('hashchange', () => { const k = (location.hash || '').slice(1); if (k) llShow(llPageFor(k), false); });

document.querySelectorAll('#ll-refresh').forEach((b) => b.addEventListener('click', () => { dash.refresh('time'); dash.refresh('app'); dash.refresh('spend'); dash.refresh('spend_items'); (window.LL_CAL || []).forEach((c) => dash.refresh(c.id)); }));

