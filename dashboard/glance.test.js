// node dashboard/glance.test.js: the "This week" page numbers (targets, pace, sleep target rule, weekday usual).
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const ctx = { dash: { calc: () => {}, draw: () => {}, data: () => ({}) }, document: { querySelectorAll: () => [] }, window: { LL_CAL: [], LL_CAL_OTHER: [] }, console };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'glance.js'), 'utf8'), ctx);
const g = (inp, now) => JSON.parse(JSON.stringify(ctx.window.llGlance(inp, Date.parse(now))));
const at = (d, hm) => Date.parse(d + 'T' + hm + ':00+08:00');
const ev = (d, a, b) => ({ day: d, start_ts: at(d, a), end_ts: b === '24:00' ? at(d, '00:00') + 864e5 : at(d, b), all_day: false });
const NOW = '2026-12-31T12:00:00+08:00'; // Thursday; Monday is Dec 28

// learning: Monday to now, with weekend office counted; pace = 7.5 x share of the week gone
let r = g({ cal: { Learning: [ev('2026-12-28', '20:00', '22:00'), ev('2026-12-31', '19:00', '21:00')] } }, NOW);
assert.strictEqual(r.monday, '2026-12-28');
assert.strictEqual(r.learning.done, 2, 'only the part before now counts');
assert.strictEqual(r.learning.planned, 2, 'tonight is planned');
assert.strictEqual(r.learning.pace, 3.8, '3.5 of 7 days gone: 7.5 x 0.5 = 3.75');
assert.strictEqual(r.learning.ahead, -1.7); // -1.75 rounds to -1.7
r = g({ cal: { Learning: [ev('2026-12-01', '20:00', '21:00')] }, time: [{ event: 'arrive_work', ts: at('2026-12-27', '10:00') }, { event: 'leave_work', ts: at('2026-12-27', '13:00') }] }, NOW);
assert.strictEqual(r.weeks[1].learning, 3, 'Sunday office time is learning for last week');

// no data is not zero: a week with nothing on any bucket calendar
r = g({ cal: { Fun: [ev('2026-12-29', '19:00', '20:00')], Learning: [ev('2026-12-15', '19:00', '20:00')], Social: [ev('2026-12-01', '19:00', '20:00')] } }, NOW);
assert.strictEqual(r.weeks[0].learning, 0, 'a tracked week with no learning is 0');
assert.strictEqual(r.weeks[0].social, 0);
assert.strictEqual(r.weeks[3].learning, null, 'before the Learning calendar\'s first event: no data');
assert.strictEqual(r.weeks[3].social, 0, 'Social started earlier, so that week is 0');
assert.strictEqual(r.weeks[5].learning, null, 'an empty week is no data');
assert.strictEqual(r.weeks[5].social, null);
assert.strictEqual(r.weeks[0].other, 1);
r = g({ cal: { Social: [ev('2026-12-15', '19:00', '20:00')], Work: [ev('2026-11-10', '19:00', '21:00')] } }, NOW);
assert.strictEqual(r.weeks[1].social, 0, 'after tracking starts an empty week is 0');
assert.strictEqual(r.weeks[1].learning, null, 'a calendar never used is no data');
assert.strictEqual(r.weeks[3].social, null, 'before the first bucket event: no data, even with Work overtime that week');

// sleep target: 7 h, then 8 h after 5 nights in a row at 7+, back to 7 after 2 nights in a row under 8
const n = (night, h) => ({ night, asleep_h: h, off: false });
const nights = [n('2026-12-29', 7.2), n('2026-12-30', 7.0), n('2026-12-31', 7.5), n('2027-01-01', 6.5), n('2027-01-02', 7.1), n('2027-01-03', 7.3),
  n('2027-01-04', 7.4), n('2027-01-05', 7.0), n('2027-01-06', 7.6), n('2027-01-07', 8.2), n('2027-01-08', 7.9), n('2027-01-09', 7.5)];
r = g({ nights }, '2027-01-10T12:00:00+08:00'); // Sunday
const tg = Object.fromEntries(r.sleepNights.map((x) => [x.day, x.target]));
// streak 29,30,31 broken on Jan 1; Jan 2..6 make five -> 8 h from Jan 7; Jan 8, 9 under 8 -> 7 h from Jan 10
assert.deepStrictEqual(tg, { '2027-01-04': 7, '2027-01-05': 7, '2027-01-06': 7, '2027-01-07': 8, '2027-01-08': 8, '2027-01-09': 8, '2027-01-10': 7 });
assert.strictEqual(r.sleepNights[3].state, 'met'); assert.strictEqual(r.sleepNights[4].state, 'under'); assert.strictEqual(r.sleepNights[6].state, 'none');
assert.strictEqual(r.sleep.target, 7); assert.strictEqual(r.sleep.nights, 6); assert.strictEqual(r.sleep.met, 4);
r = g({ nights: [n('2026-12-29', 6), { night: '2026-12-30', asleep_h: 2, off: true }] }, NOW);
assert.strictEqual(r.sleepNights[2].state, 'none', 'a watch error is no data');
assert.strictEqual(r.sleep.avg, 6);

// work and commute: usual per weekday over the 8 weeks before; finished days > 1 h off are flagged
const time = [];
const office = (d, a, b) => { time.push({ event: 'arrive_work', ts: at(d, a) }, { event: 'leave_work', ts: at(d, b) }); };
office('2026-12-21', '09:00', '18:00'); office('2026-12-14', '09:00', '18:00'); // two Mondays: usual 9 h + commute
office('2026-12-28', '09:00', '20:30'); // this Monday 11.5 h + commute
office('2026-12-22', '09:00', '18:00'); office('2026-12-29', '09:00', '17:30'); // Tuesday 9 h usual, 8.5 h now
office('2026-12-31', '09:00', '19:00'); // today, open-ended counts until now only via leave; here left later than now
const commute = [ev('2026-12-21', '08:00', '08:45'), ev('2026-12-14', '08:00', '08:45'), ev('2026-12-28', '08:15', '09:00')];
r = g({ time, other: { Commute: commute } }, NOW);
const wd = Object.fromEntries(r.workdays.map((x) => [x.wd, x]));
assert.strictEqual(wd.Mon.usual, 9.8); assert.strictEqual(wd.Mon.usual_n, 2); assert.strictEqual(wd.Mon.hours, 12.3); assert.strictEqual(wd.Mon.way_off, true);
assert.strictEqual(wd.Tue.usual, 9); assert.strictEqual(wd.Tue.hours, 8.5); assert.strictEqual(wd.Tue.way_off, false, 'half an hour is not way off');
assert.strictEqual(wd.Wed.hours, null, 'no ping, no block: no data'); assert.strictEqual(wd.Wed.state, 'done');
assert.strictEqual(wd.Thu.state, 'today'); assert.strictEqual(wd.Thu.hours, 3, 'today counts up to now'); assert.strictEqual(wd.Thu.way_off, false);
assert.strictEqual(wd.Fri.state, 'ahead'); assert.strictEqual(wd.Fri.hours, null);
console.log('ok: This week page (pace, weekend learning, no data vs zero, sleep target rule, weekday usual and way off)');
