// node dashboard/health.test.js: the staleness check for the background jobs.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const loaders = {}, calcs = {};
const ctx = { dash: { loader: (id, o) => { loaders[id] = o.fn; }, calc: (id, o) => { calcs[id] = o; }, draw: () => {} }, window: {}, console };
ctx.Date = class extends Date { static now() { return Date.parse('2026-12-27T18:00:00+08:00'); } };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'health.js'), 'utf8'), ctx);
const plain = (v) => JSON.parse(JSON.stringify(v));
const hb = plain(loaders.heartbeat({ answer: { values: [['job', 'last_ok', 'detail', 'updated_at'],
  ['calendar_sync', '2026-12-27T14:30:00+08:00', 'created 0', ''], ['garmin_pull', '2026-12-27T09:20:00+08:00', '2 nights', '']] } })).rows;
let h = plain(calcs.job_health.fn(hb));
const of = (job) => h.find((r) => r.job === job);
assert.strictEqual(of('calendar_sync').hours_since, 3.5); assert.strictEqual(of('calendar_sync').stale, true, 'over 3 h');
assert.strictEqual(of('garmin_pull').hours_since, 8.7); assert.strictEqual(of('garmin_pull').stale, false);
assert.strictEqual(of('calendar_sync').last_ok, '12/27 14:30');
h = plain(calcs.job_health.fn([{ job: 'calendar_sync', last_ok: '2026-12-27T17:10:00+08:00' }]));
assert.strictEqual(of('calendar_sync').stale, false); assert.strictEqual(of('garmin_pull').stale, true, 'no record counts as stale');
assert.strictEqual(of('garmin_pull').last_ok, 'never');
h = plain(calcs.job_health.fn([{ job: 'garmin_pull', last_ok: '2026-12-26T05:00:00+08:00' }]));
assert.strictEqual(of('garmin_pull').stale, true, 'over 36 h');
console.log('ok: job staleness (3 h sync, 36 h puller, missing record)');
