// node calendar-sync/plan.test.js: commute pairing and the 1-hour cap in planBlocks_.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const ctx = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'Code.gs'), 'utf8') + '\nthis.planBlocks_ = planBlocks_; this.yieldToButton_ = yieldToButton_;', ctx);
const T = s => '2026-12-21T' + s + ':00+08:00';
const ping = (type, t) => ({ id: type + t, type: type, start: T(t) });
const since = Date.parse('2026-12-20T00:00:00+08:00'), now = Date.parse('2026-12-22T00:00:00+08:00');
const plan = sig => JSON.parse(JSON.stringify(ctx.planBlocks_(sig, [], since, now).map(b => [b.title, b.start.toISOString(), b.end.toISOString()])));
const iso = t => new Date(T(t)).toISOString();

// short commute: drawn as is
assert.deepStrictEqual(plan([ping('leave_home', '08:00'), ping('arrive_work', '08:30')]), [['Commute to work', iso('08:00'), iso('08:30')]]);
// long trip home with a stop: only the first hour
assert.deepStrictEqual(plan([ping('leave_work', '17:46'), ping('arrive_home', '21:44')]), [['Commute home', iso('17:46'), iso('18:46')]]);
// exactly one hour stays one hour
assert.deepStrictEqual(plan([ping('leave_work', '18:00'), ping('arrive_home', '19:00')]), [['Commute home', iso('18:00'), iso('19:00')]]);
// past the 6 h pairing limit: no block
assert.deepStrictEqual(plan([ping('leave_work', '12:00'), ping('arrive_home', '19:00')]), []);

// Log my time wins over an evening tag where they overlap
const D = t => new Date(T(t));
const tag = { id: 'evening:x', cal: 'Fun', title: 'Evening (tagged)', start: D('20:00'), end: D('23:00') };
const y = (btn) => JSON.parse(JSON.stringify(ctx.yieldToButton_([tag], btn.map(([a, b]) => ({ start: D(a), end: D(b) }))).map(b => [b.id, b.start.toISOString(), b.end.toISOString()])));
assert.deepStrictEqual(y([]), [['evening:x', iso('20:00'), iso('23:00')]]);
assert.deepStrictEqual(y([['18:00', '19:00']]), [['evening:x', iso('20:00'), iso('23:00')]]);
assert.deepStrictEqual(y([['21:00', '22:00']]), [['evening:x:0', iso('20:00'), iso('21:00')], ['evening:x:1', iso('22:00'), iso('23:00')]]);
assert.deepStrictEqual(y([['19:30', '22:57']]), []);
assert.deepStrictEqual(y([['19:00', '23:30']]), []);
const sleepB = { id: 'sleep:1', cal: 'Sleep', title: 'Sleep', start: D('20:00'), end: D('23:00') };
assert.strictEqual(ctx.yieldToButton_([sleepB], [{ start: D('20:00'), end: D('23:00') }]).length, 1);
console.log('ok: commute pairing, 1-hour cap, Log my time wins over evening tags (10 checks)');
