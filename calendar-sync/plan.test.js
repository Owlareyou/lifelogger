// node calendar-sync/plan.test.js: commute pairing and the 1-hour cap in planBlocks_.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const ctx = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'Code.gs'), 'utf8') + '\nthis.planBlocks_ = planBlocks_;', ctx);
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
console.log('ok: commute pairing and 1-hour cap (4 checks)');
