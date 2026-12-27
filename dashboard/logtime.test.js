// node dashboard/logtime.test.js: the pieces "Log my time" asks about.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const ctx = { dash: { calc: () => {}, draw: () => {}, refresh: () => {} }, document: { querySelectorAll: () => [] }, window: { LL_CAL: [], LL_CAL_OTHER: [] }, console };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'logtime.js'), 'utf8'), ctx);
const T = (s) => Date.parse('2026-12-28T' + s + ':00+08:00');
const pieces = (cov, pings, now) => JSON.parse(JSON.stringify(ctx.window.llLogPieces(cov.map(([a, b]) => [T(a), T(b)]), pings, ['2026-12-28'], now)));
const labels = (ps) => ps.map((p) => p.start + '-' + p.end);
const late = Date.parse('2026-12-29T01:00:00+08:00');

// nothing covered: 07:00-24:00 is 17 h -> 12 pieces of about 85 min, cut on 5-minute marks
let ps = pieces([], [], late);
assert.strictEqual(ps.length, 12); assert.strictEqual(ps[0].start, '07:00'); assert.strictEqual(ps[11].end, '24:00');
ps.forEach((p) => { assert.ok(p.minutes <= 90 && p.minutes >= 80, p.start + ' ' + p.minutes); assert.strictEqual(Number(p.start.slice(3)) % 5, 0); });
assert.strictEqual(ps[11].end_local, '2026-12-29T00:00:00', 'midnight is the next day 00:00 for the calendar');

// sleep until 08:00, office 09:00-18:00 from pings, dinner 19:00-20:00, rest to midnight covered
const pings = [{ k: 'arrive_work', t: T('09:00') }, { k: 'leave_work', t: T('18:00') }];
ps = pieces([['00:00', '08:00'], ['19:00', '20:00'], ['20:30', '24:00']], pings, late);
assert.deepStrictEqual(labels(ps), ['08:00-09:00', '18:00-19:00'], '20:00-20:30 is under 40 min');

// a 39-minute gap is skipped, 40 is asked
ps = pieces([['07:00', '12:00'], ['12:39', '13:00'], ['13:40', '24:00']], [], late);
assert.deepStrictEqual(labels(ps), ['13:00-13:40']);

// a 2 h 10 min gap -> 2 pieces
ps = pieces([['07:00', '18:00'], ['20:10', '24:00']], [], late);
assert.deepStrictEqual(labels(ps), ['18:00-19:05', '19:05-20:10']); assert.strictEqual(ps[0].part, '1 of 2'); assert.strictEqual(ps[0].gap, '18:00\u201320:10');

// never past now; an open arrive_work today covers until now
ps = pieces([['07:00', '09:00']], [{ k: 'arrive_work', t: T('09:10') }], T('15:00'));
assert.deepStrictEqual(labels(ps), [], '09:00-09:10 under 40 min, office from 09:10 to now');
ps = pieces([['07:00', '13:00']], [], T('14:20'));
assert.deepStrictEqual(labels(ps), ['13:00-14:20']);
ps = pieces([], [], T('06:30'));
assert.deepStrictEqual(ps, [], 'before 07:00 nothing to ask');
console.log('ok: Log my time pieces (40-minute rule, 1.5 h pieces, office pings, cut at now)');
