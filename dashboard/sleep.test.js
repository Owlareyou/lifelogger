// node dashboard/sleep.test.js: the Sleep calendar loader and the merge with the old sleep tab.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const loaders = {}, calcs = {};
const ctx = {
  dash: { loader: (id, o) => { loaders[id] = o.fn; }, calc: (id, o) => { calcs[id] = o; }, draw: () => {}, refresh: () => {} },
  document: { querySelectorAll: () => [] }, LL: { text: () => () => {} }, window: {}, console,
};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'sleep.js'), 'utf8'), ctx);
const plain = (v) => JSON.parse(JSON.stringify(v));
const ev = (s, e, extra) => Object.assign({ id: s, status: 'confirmed', start: { dateTime: s }, end: { dateTime: e } }, extra);

(async () => {
  const res = plain(await loaders.sleep_cal({ args: {}, call: async () => { throw new Error('no paging'); }, answer: { summary: 'Sleep', events: [
    ev('2026-12-24T00:53:00+08:00', '2026-12-24T07:07:00+08:00'),
    ev('2026-12-21T23:30:00+08:00', '2026-12-22T07:30:00+08:00'),               // bed before midnight
    ev('2026-12-20T13:00:00+08:00', '2026-12-20T14:00:00+08:00'),               // a nap: looks off
    ev('2026-12-19T01:00:00+08:00', '2026-12-19T08:00:00+08:00', { status: 'cancelled' }),
  ] } }));
  assert.deepStrictEqual(res.rows.map((r) => r.night), ['2026-12-20', '2026-12-22', '2026-12-24']);
  const n24 = res.rows[2];
  assert.strictEqual(n24.bed_local, '00:53'); assert.strictEqual(n24.wake_local, '07:07'); assert.strictEqual(n24.asleep_h, 6.23); assert.strictEqual(n24.off, false);
  assert.strictEqual(res.rows[1].bed_local, '23:30'); assert.strictEqual(res.rows[1].asleep_h, 8); assert.strictEqual(res.rows[1].off, false);
  assert.strictEqual(res.rows[0].off, true);
  assert.strictEqual(n24.score, null);

  const sig = plain(loaders.garmin_sleep({ answer: { values: [
    ['id', 'start', 'end', 'type', 'value', 'source', 'received_at', 'extra'],
    ['garmin:sleep:2026-12-24', '2026-12-24T00:53:00+08:00', '2026-12-24T07:07:00+08:00', 'sleep', '47', 'garmin', '', '{"night":"2026-12-24","asleep_h":6.13,"deep_h":0.9,"rem_h":1.2}'],
    ['geofence:arrive_home:x', '2026-12-24T19:00:00+08:00', '', 'arrive_home', '', 'geofence', '', ''],
    ['garmin:sleep:2026-12-22', '2026-12-21T23:30:00+08:00', '2026-12-22T07:30:00+08:00', 'sleep', '', 'garmin', '', 'not json'],
  ] } }));
  assert.deepStrictEqual(sig.rows.map((r) => [r.night, r.score]), [['2026-12-22', null], ['2026-12-24', 47]], 'Garmin rows only, night from extra or the wake date');
  const tab = [{ night: '2026-04-10', asleep_h: 7, score: 80 }, { night: '2026-12-22', asleep_h: 6.5, score: 70 }];
  const all = plain(calcs.sleep_all.fn(res.rows, sig.rows, tab));
  const a24 = all.find((r) => r.night === '2026-12-24');
  assert.strictEqual(a24.score, 47); assert.strictEqual(a24.deep_h, 0.9); assert.strictEqual(a24.rem_h, 1.2);
  assert.strictEqual(a24.asleep_h, 6.13, 'Garmin hours asleep replace the block length');
  assert.strictEqual(all.find((r) => r.night === '2026-12-22').asleep_h, 8, 'no Garmin hours: block length kept');
  assert.deepStrictEqual(all.map((r) => r.night), ['2026-04-10', '2026-12-20', '2026-12-22', '2026-12-24']);
  assert.ok(all.find((r) => r.night === '2026-12-22').source.startsWith('sleep_calendar'), 'calendar wins where both have the night');
  assert.strictEqual(all.find((r) => r.night === '2026-12-20').score, null, 'no Garmin row: no score');
  assert.strictEqual(all[0].score, 80, 'history kept from the tab');
  for (const [id, c] of Object.entries(calcs)) if (id !== 'sleep_all') assert.ok(!c.inputs.includes('sleep'), id + ' reads sleep_all, not the old tab');
  console.log('ok: Sleep calendar nights, Garmin score and stages, merge with the old tab (' + Object.keys(calcs).length + ' calcs)');
})().catch((e) => { console.error('FAIL:', e.message); process.exit(1); });
