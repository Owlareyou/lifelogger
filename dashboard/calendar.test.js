// Checks calendar.js outside the dashboard: node dashboard/calendar.test.js [fixture.json]
// With no argument it runs on made-up events below. A fixture file (kept outside the repo)
// is {"now": "<ISO time>", "calendars": {"cal_work": <list_events answer>, ...}, "expect": {"<day>": {"<bucket>": hours}}}.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');

const load = (now) => {
  const loaders = {}, calcs = {};
  const ctx = {
    dash: { params: () => ({}), setParams: () => {}, loader: (id, o) => { loaders[id] = o.fn; }, calc: (id, o) => { calcs[id] = o; } },
    window: {}, console,
  };
  ctx.Date = class extends Date { static now() { return Date.parse(now); } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'calendar.js'), 'utf8'), ctx);
  return { loaders, calcs, ctx };
};

const ev = (start, end, extra) => Object.assign({ id: start, status: 'confirmed', start: { dateTime: start }, end: { dateTime: end } }, extra);

const sample = {
  now: '2026-12-26T12:00:00+08:00',
  calendars: {
    cal_work: { summary: 'Work', events: [ev('2026-12-23T17:30:00+08:00', '2026-12-23T19:00:00+08:00')] },
    cal_learning: { summary: 'Learning', events: [
      ev('2026-12-23T20:00:00+08:00', '2026-12-23T21:00:00+08:00'),
      ev('2026-12-23T20:30:00+08:00', '2026-12-23T21:30:00+08:00'), // overlaps the one above: 20:00-21:30 counts once
      ev('2026-12-23T08:00:00+08:00', '2026-12-23T09:00:00+08:00', { status: 'cancelled' }),
    ] },
    cal_fun: { summary: 'Fun', events: [{ id: 'allday', status: 'confirmed', start: { date: '2026-12-23' }, end: { date: '2026-12-24' } }] },
    cal_social: { summary: 'Social', events: [ev('2026-12-23T22:00:00+08:00', '2026-12-24T01:30:00+08:00')] }, // past midnight
    cal_self_care: { summary: 'Self care ', events: [ev('2026-12-23T07:20:00+08:00', '2026-12-23T07:50:00+08:00')] },
    cal_appointment: { summary: 'Appointment ', events: [] },
  },
  expect: {
    '2026-12-23': { Work: 1.5, Learning: 1.5, Fun: 0, Social: 2, 'Self care': 0.5, Appointment: 0 },
    '2026-12-24': { Work: 0, Learning: 0, Fun: 0, Social: 1.5, 'Self care': 0, Appointment: 0 },
  },
};

(async () => {
  const fx = process.argv[2] ? JSON.parse(fs.readFileSync(process.argv[2], 'utf8')) : sample;
  const { loaders, calcs } = load(fx.now);
  assert.deepStrictEqual(Object.keys(loaders).sort(), ['cal_appointment', 'cal_commute', 'cal_fun', 'cal_learning', 'cal_self_care', 'cal_sleep', 'cal_social', 'cal_work']);
  assert.deepStrictEqual([...calcs.cal_by_day.inputs], ['cal_work', 'cal_learning', 'cal_fun', 'cal_social', 'cal_self_care', 'cal_appointment'], 'Sleep and Commute stay out of the bucket totals');
  const ids = calcs.cal_by_day.inputs;
  const rows = {};
  for (const id of ids) {
    const res = await loaders[id]({ answer: fx.calendars[id], args: {}, call: async () => { throw new Error('no paging in tests'); } });
    rows[id] = res.rows;
    res.rows.forEach((r) => assert.ok(r.end === '24:00' || r.end > r.start || r.all_day, 'row ends after it starts: ' + JSON.stringify(r)));
  }
  const out = calcs.cal_by_day.fn(...ids.map((id) => rows[id]));
  assert.strictEqual(out.length, 14 * 6, '14 days x 6 buckets');
  let checked = 0;
  for (const [day, want] of Object.entries(fx.expect)) {
    for (const [bucket, hours] of Object.entries(want)) {
      const got = out.find((r) => r.day === day && r.bucket === bucket);
      assert.ok(got, 'missing ' + day + ' ' + bucket);
      assert.ok(Math.abs(got.hours - hours) < 0.011, `${day} ${bucket}: got ${got.hours}, want ${hours}`);
      checked += 1;
    }
  }
  const weeks = [...new Set(out.map((r) => r.week))];
  assert.deepStrictEqual(weeks, ['last', 'this']);
  console.log(`ok: ${checked} day/bucket totals match`);

  if (!process.argv[2]) { // Sleep and Commute, kept apart
    const sleep = await loaders.cal_sleep({ answer: { summary: 'Sleep', events: [ev('2026-12-22T00:38:00+08:00', '2026-12-22T07:30:00+08:00'), ev('2026-12-23T23:00:00+08:00', '2026-12-24T07:00:00+08:00')] }, args: {}, call: async () => {} });
    const commute = await loaders.cal_commute({ answer: { summary: 'Commute', events: [ev('2026-12-23T08:00:00+08:00', '2026-12-23T08:30:00+08:00'), ev('2026-12-23T17:45:00+08:00', '2026-12-23T18:45:00+08:00')] }, args: {}, call: async () => {} });
    const other = calcs.cal_other_by_day.fn(sleep.rows, commute.rows);
    const h = (d, b) => other.find((r) => r.day === d && r.bucket === b).hours;
    assert.strictEqual(other.length, 14 * 2);
    assert.ok(Math.abs(h('2026-12-22', 'Sleep') - 6.87) < 0.011);
    assert.strictEqual(h('2026-12-23', 'Sleep'), 1);   // 23:00-24:00
    assert.strictEqual(h('2026-12-24', 'Sleep'), 7);   // 00:00-07:00
    assert.strictEqual(h('2026-12-23', 'Commute'), 1.5);
    console.log('ok: sleep and commute hours, kept apart');
  }
})().catch((e) => { console.error('FAIL:', e.message); process.exit(1); });
