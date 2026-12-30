// node apps-script/gaps.test.js — checks the evening gap finder in Gaps.gs (item 22).
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ctx = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'Gaps.gs'), 'utf8'), ctx);
const plain = f => (...a) => JSON.parse(JSON.stringify(f(...a))); // vm arrays are another realm's
const eveningGaps_ = plain(ctx.eveningGaps_);
const { eveningDay_, signalTime_ } = ctx;

const T = s => Date.parse(s); // times written with +08:00
const span = (a, b) => ({ start: T('2026-12-26T' + a + ':00+08:00'), end: T('2026-12-26T' + b + ':00+08:00') });
const late = T('2026-12-27T01:00:00+08:00'); // after the evening, so the whole window counts
const labels = gaps => gaps.map(g => g.start.slice(11, 16) + '-' + g.end.slice(11, 16)); // start/end, what the tag saves

let n = 0;
function check(name, fn) { fn(); n++; console.log('ok', name); }

check('no events: the whole evening is one gap', () => {
  const g = eveningGaps_('2026-12-26', [], late, 30);
  assert.deepStrictEqual(labels(g), ['18:00-24:00']);
  assert.strictEqual(g[0].start, '2026-12-26T18:00:00+08:00');
  assert.strictEqual(g[0].end, '2026-12-26T24:00:00+08:00');
  assert.strictEqual(g[0].minutes, 360);
});

check('full cover: no gaps', () => {
  const c = [{ start: T('2026-12-26T17:00:00+08:00'), end: T('2026-12-27T00:30:00+08:00') }];
  assert.deepStrictEqual(eveningGaps_('2026-12-26', c, late, 30), []);
});

check('overlapping events merge, gaps between and after', () => {
  const c = [span('18:00', '19:30'), span('19:00', '20:00'), span('21:00', '22:00')];
  assert.deepStrictEqual(labels(eveningGaps_('2026-12-26', c, late, 30)), ['20:00-21:00', '22:00-24:00']);
});

check('a stretch under 30 minutes is not asked about', () => {
  const c = [span('18:00', '20:00'), { start: span('20:20', '20:20').start, end: T('2026-12-27T00:00:00+08:00') }];
  assert.deepStrictEqual(labels(eveningGaps_('2026-12-26', c, late, 30)), []);
  const c2 = [span('18:00', '20:00'), { start: span('20:30', '20:30').start, end: T('2026-12-27T00:00:00+08:00') }];
  assert.deepStrictEqual(labels(eveningGaps_('2026-12-26', c2, late, 30)), ['20:00-20:30']);
});

check('an evening tag not yet on the calendar counts as covered', () => {
  const tag = { start: signalTime_('2026-12-26T20:00:00+08:00'), end: signalTime_('2026/12/26, 10:00:00 PM') };
  const c = [span('18:00', '20:00'), tag];
  assert.deepStrictEqual(labels(eveningGaps_('2026-12-26', c, late, 30)), ['22:00-24:00']);
});

check('event inside the evening but not touching the edges', () => {
  assert.deepStrictEqual(labels(eveningGaps_('2026-12-26', [span('19:00', '20:00')], late, 30)), ['18:00-19:00', '20:00-24:00']);
});

check('runs mid-evening stop at now', () => {
  const now = T('2026-12-26T21:10:30+08:00');
  assert.deepStrictEqual(labels(eveningGaps_('2026-12-26', [span('18:00', '19:00')], now, 30)), ['19:00-21:10']);
  assert.deepStrictEqual(eveningGaps_('2026-12-26', [], T('2026-12-26T17:00:00+08:00'), 30), []);
});

check('after-midnight catch-up checks the evening before', () => {
  assert.strictEqual(eveningDay_(T('2026-12-27T01:30:00+08:00')), '2026-12-26');
  assert.strictEqual(eveningDay_(T('2026-12-27T05:59:00+08:00')), '2026-12-26');
  assert.strictEqual(eveningDay_(T('2026-12-27T06:00:00+08:00')), '2026-12-27');
  assert.strictEqual(eveningDay_(T('2026-12-26T23:30:00+08:00')), '2026-12-26');
});

check('signal times: iOS 12 AM / 12 PM, ISO without offset, junk', () => {
  assert.strictEqual(signalTime_('2026/12/27, 12:45:22 AM'), T('2026-12-27T00:45:22+08:00'));
  assert.strictEqual(signalTime_('2026/12/27, 12:05 PM'), T('2026-12-27T12:05:00+08:00'));
  assert.strictEqual(signalTime_('2026-12-26T19:00:00'), T('2026-12-26T19:00:00+08:00'));
  assert.strictEqual(signalTime_('2026-12-26T24:00:00+08:00'), T('2026-12-27T00:00:00+08:00'));
  assert.strictEqual(signalTime_(''), null);
  assert.strictEqual(signalTime_('soon'), null);
});

check('labels: 12-hour times and the event right after each gap', () => {
  const ev = (a, b, title) => Object.assign(span(a, b), { title });
  const now = T('2026-12-26T23:10:00+08:00');
  const g = eveningGaps_('2026-12-26', [ev('18:00', '18:28', 'Commute home'), ev('19:30', '21:30', 'AI meetup'), ev('19:30', '20:00', 'Call'), ev('22:00', '22:30', '')], now, 30);
  assert.deepStrictEqual(g.map(x => x.label), [
    '6:28 PM \u2192 7:30 PM, before AI meetup',
    '9:30 PM \u2192 10:00 PM, before the next event',
    '10:30 PM \u2192 11:10 PM, until now',
  ]);
  assert.strictEqual(g[0].start, '2026-12-26T18:28:00+08:00', 'start/end unchanged for the evening_tag');
  assert.strictEqual(g[0].end, '2026-12-26T19:30:00+08:00');
  assert.strictEqual(g[0].next, 'AI meetup'); assert.strictEqual(g[2].next, '');
  const m = eveningGaps_('2026-12-26', [ev('18:00', '23:00', 'Fun (tagged)')], late, 30);
  assert.deepStrictEqual(m.map(x => x.label), ['11:00 PM \u2192 12:00 AM, until midnight']);
  assert.strictEqual(m[0].end, '2026-12-26T24:00:00+08:00');
  const noon = eveningGaps_('2026-12-26', [], late, 30)[0].label;
  assert.strictEqual(noon, '6:00 PM \u2192 12:00 AM, until midnight');
});

console.log(n + ' checks passed');
