/**
 * LifeLog intake endpoint: iPhone Shortcuts POST one entry, it lands as one row.
 * Bound to the "LifeLog" spreadsheet (Extensions > Apps Script).
 * @OnlyCurrentDoc   <- limits the script to this one spreadsheet
 *
 * Dec 14 2026: adds log "sleep". The Log Sleep Shortcut sends the last few days
 * of Apple Health sleep samples (written there by Garmin Connect). Samples are
 * kept in `sleep_samples` (deduplicated), and one summary row per night is kept
 * in `sleep` (upserted by night), so running the Shortcut twice never doubles. *
 * Dec 26 2026: adds log "signals": one tab for raw time signals (Garmin sleep,
 * geofence pings, evening tags), start | end | type | value | source. Rows are
 * upserted by id, so re-sending or re-tagging replaces instead of doubling.
 *
 * Dec 26 2026: adds log "spend": bank statement rows (from money/ctbc_statement.py
 * and money/match_spend.py on the Mac) go straight into the existing `spend` tab,
 * matched to its header by name and upserted by id. Only rows whose source is
 * ctbc_stmt can be replaced, so e-invoice and top-up rows are never touched.
 * Incoming bank debits are matched to e-invoices already in the tab (same
 * amount, same day else +-1 day, each invoice once; rules in money/README.md):
 * a matched bank row gets counted FALSE and match_id = the e-invoice id.
 *
 * Dec 27 2026: adds log "gaps" (Gaps.gs): returns the evening stretches that no
 * bucket or Commute calendar event, and no evening tag, covers yet, so the phone
 * asks only about those. Reads calendars (calendar.readonly), writes nothing.
 *
 * Dec 27 2026: adds log "heartbeat": a job on the Mac (the Garmin puller) reports a
 * successful run; one row per job in the `heartbeat` tab (job | last_ok | detail |
 * updated_at), replaced each time, so the dashboard can warn when a job went quiet.
 */

const TZ = 'Asia/Taipei';

// One tab per log. Columns in order; anything else sent goes into "extra" as JSON.
const TABS = {
  time: ['received_at', 'logged_at', 'event', 'note', 'source', 'extra'],
  app:  ['received_at', 'logged_at', 'app', 'action', 'source', 'extra'],
};

const SAMPLE_COLS = ['start', 'end', 'stage', 'raw_value', 'source', 'received_at'];
const NIGHT_COLS = ['night', 'bedtime', 'wake_time', 'asleep_h', 'in_bed_h', 'deep_h',
  'light_h', 'rem_h', 'awake_h', 'score', 'source', 'updated_at'];

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return reply_({ ok: false, error: 'body is not JSON' });
  }

  const token = PropertiesService.getScriptProperties().getProperty('LOG_TOKEN');
  if (!token || body.token !== token) {
    return reply_({ ok: false, error: 'bad token' });
  }

  if (body.log === 'gaps') {
    try {
      return reply_(logGaps_(body));
    } catch (err) {
      return reply_({ ok: false, error: String(err && err.message || err) });
    }
  }

  if (body.log === 'heartbeat') {
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      return reply_(logHeartbeat_(body));
    } finally {
      lock.releaseLock();
    }
  }

  if (body.log === 'signals') {
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      return reply_(logSignals_(body));
    } finally {
      lock.releaseLock();
    }
  }

  if (body.log === 'spend') {
    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      return reply_(logSpend_(body));
    } finally {
      lock.releaseLock();
    }
  }

  if (body.log === 'sleep') {
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      return reply_(logSleep_(body));
    } finally {
      lock.releaseLock();
    }
  }

  const columns = TABS[body.log];
  if (!columns) {
    return reply_({ ok: false, error: 'unknown log: ' + body.log });
  }

  const known = new Set(columns.concat(['token', 'log']));
  const extra = {};
  Object.keys(body).forEach(k => { if (!known.has(k)) extra[k] = body[k]; });

  const row = columns.map(col => {
    if (col === 'received_at') return new Date();
    if (col === 'extra') return Object.keys(extra).length ? JSON.stringify(extra) : '';
    return body[col] === undefined ? '' : body[col];
  });

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    sheet_(body.log, columns).appendRow(row);
  } finally {
    lock.releaseLock();
  }
  return reply_({ ok: true, log: body.log });
}

// ---------- signals ----------

// One row per signal. A span (sleep, an evening block) has start and end; a moment
// (a geofence ping) has start only. id defaults to source:type:start, and an
// evening tag's id is evening:<start> so tapping a block again replaces the bucket.
const SIGNAL_COLS = ['id', 'start', 'end', 'type', 'value', 'source', 'received_at', 'extra'];
const SIGNAL_KNOWN = new Set(SIGNAL_COLS.concat(['token', 'log', 'rows']));

function signalRow_(r, now) {
  const start = String(r.start || '').trim();
  const type = String(r.type || '').trim();
  if (!start || !type) return null;
  const source = String(r.source || '').trim();
  const id = String(r.id || (type === 'evening_tag' ? 'evening:' + start : source + ':' + type + ':' + start));
  const extra = {};
  Object.keys(r).forEach(k => { if (!SIGNAL_KNOWN.has(k)) extra[k] = r[k]; });
  return [id, start, String(r.end || '').trim(), type, r.value === undefined ? '' : String(r.value), source, now,
    Object.keys(extra).length ? JSON.stringify(extra) : ''];
}

// body.rows: a list of signals (the Garmin puller sends a batch), or the signal's
// fields on the body itself (a Shortcut sends one).
function logSignals_(body) {
  const list = Array.isArray(body.rows) ? body.rows : [body];
  const now = new Date();
  const rows = [];
  let skipped = 0;
  list.forEach(r => { const row = signalRow_(r || {}, now); if (row) rows.push(row); else skipped += 1; });
  const sh = sheet_('signals', SIGNAL_COLS);
  const last = sh.getLastRow();
  const at = new Map();
  if (last > 1) sh.getRange(2, 1, last - 1, 1).getValues().forEach((v, i) => at.set(String(v[0]), i + 2));
  let added = 0, replaced = 0;
  rows.forEach(row => {
    const r = at.get(row[0]);
    if (r) { sh.getRange(r, 1, 1, row.length).setValues([row]); replaced += 1; }
    else { sh.appendRow(row); at.set(row[0], sh.getLastRow()); added += 1; }
  });
  return { ok: true, log: 'signals', added: added, replaced: replaced, skipped: skipped };
}

// ---------- spend ----------

// body.rows: spend rows as objects keyed by the `spend` tab's column names.
const SPEND_SOURCES = new Set(['ctbc_stmt']);

function logSpend_(body) {
  const list = Array.isArray(body.rows) ? body.rows : [];
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('spend');
  if (!sh) return { ok: false, error: 'no spend tab' };
  const header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  const idCol = header.indexOf('id');
  const srcCol = header.indexOf('source');
  if (idCol < 0 || srcCol < 0) return { ok: false, error: 'spend tab has no id/source column' };
  const last = sh.getLastRow();
  const at = new Map();
  if (last > 1) {
    sh.getRange(2, 1, last - 1, header.length).getValues().forEach((v, i) =>
      at.set(String(v[idCol]), { row: i + 2, source: String(v[srcCol]) }));
  }
  const matched = matchSpend_(sh, header, list);
  let added = 0, replaced = 0, skipped = 0;
  const append = [];
  list.forEach(r => {
    r = r || {};
    const id = String(r.id || '');
    if (!id || !SPEND_SOURCES.has(String(r.source || ''))) { skipped += 1; return; }
    const row = header.map(h => (r[h] === undefined || r[h] === null) ? '' : r[h]);
    const hit = at.get(id);
    if (hit) {
      if (!SPEND_SOURCES.has(hit.source)) { skipped += 1; return; }
      sh.getRange(hit.row, 1, 1, row.length).setValues([row]);
      replaced += 1;
    } else {
      append.push(row);
      at.set(id, { row: -1, source: String(r.source) });
      added += 1;
    }
  });
  if (append.length) sh.getRange(sh.getLastRow() + 1, 1, append.length, header.length).setValues(append);
  return { ok: true, log: 'spend', added: added, replaced: replaced, skipped: skipped, matched: matched };
}

// Same rule as money/match_spend.py. Changes the incoming rows in place.
function matchSpend_(sh, header, list) {
  const col = n => header.indexOf(n);
  const last = sh.getLastRow();
  const data = last > 1 ? sh.getRange(2, 1, last - 1, header.length).getValues() : [];
  const day = v => (v instanceof Date) ? Utilities.formatDate(v, TZ, 'yyyy-MM-dd') : String(v).slice(0, 10);
  const cents = v => Math.round(Number(String(v).replace(/,/g, '')) * 100);
  const used = new Set();
  const incomingIds = new Set(list.map(r => String((r || {}).id || '')));
  data.forEach(v => {
    const m = String(v[col('match_id')] || '');
    if (m && !incomingIds.has(String(v[col('id')]))) used.add(m);
  });
  list.forEach(r => { if (r && r.match_id) used.add(String(r.match_id)); });
  const byAmount = new Map();
  data.forEach(v => {
    if (String(v[col('source')]) !== 'einvoice' || String(v[col('txn_type')]) !== 'purchase') return;
    const k = cents(v[col('amount')]);
    if (!byAmount.has(k)) byAmount.set(k, []);
    byAmount.get(k).push({ id: String(v[col('id')]), date: day(v[col('date')]),
      merchant: String(v[col('merchant')] || ''), bucket: String(v[col('bucket')] || '') });
  });
  const isOut = r => SPEND_SOURCES.has(String(r.source)) && (r.txn_type === 'purchase' ||
    (r.txn_type === 'review' && /money out/.test(String(r.note || ''))));
  const toDays = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 864e5;
  let n = 0;
  list.filter(r => r && !r.match_id && isOut(r))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))
    .forEach(r => {
      let best = null;
      (byAmount.get(cents(r.amount)) || []).forEach(inv => {
        if (used.has(inv.id)) return;
        const gap = Math.abs(toDays(inv.date) - toDays(String(r.date)));
        if (gap <= 1 && (!best || gap < best.gap)) best = { gap: gap, inv: inv };
      });
      if (!best) return;
      used.add(best.inv.id);
      r.counted = 'FALSE';
      r.match_id = best.inv.id;
      if (!r.merchant || /name from OCR/.test(String(r.note || ''))) r.merchant = best.inv.merchant;
      if (!r.bucket) r.bucket = best.inv.bucket;
      if (r.txn_type === 'review') r.txn_type = 'purchase';
      n += 1;
    });
  return n;
}

// ---------- sleep ----------

// Health's sleep values, in English and Traditional Chinese, mapped to one stage name.
const STAGE_WORDS = [
  ['in_bed', ['in bed', 'inbed', '臥床', '在床上', '躺在床上']],
  ['awake',  ['awake', '清醒']],
  ['deep',   ['deep', '深層', '深度']],
  ['rem',    ['rem', '快速動眼']],
  ['light',  ['core', 'light', '核心', '淺層']],
  ['asleep', ['asleep', 'unspecified', '睡眠中', '睡眠', '入睡']],
];

function stageOf_(raw) {
  const v = String(raw || '').trim().toLowerCase();
  for (const [stage, words] of STAGE_WORDS) {
    if (words.some(w => v === w || v.indexOf(w) !== -1)) return stage;
  }
  return 'other';
}

// "samples" is text, one sample per line: start|end|value|source
// (dates as ISO 8601 with offset). An array of objects also works.
function parseSamples_(samples) {
  let lines = samples;
  if (typeof samples === 'string') lines = samples.split(/\r?\n/);
  const out = [];
  (lines || []).forEach(l => {
    let s;
    if (typeof l === 'string') {
      const p = l.split('|').map(x => x.trim());
      if (p.length < 3 || !p[0]) return;
      s = { start: p[0], end: p[1], value: p[2], source: p[3] || '' };
    } else {
      s = { start: l.start, end: l.end, value: l.value, source: l.source || '' };
    }
    const a = new Date(s.start), b = new Date(s.end);
    if (isNaN(a) || isNaN(b) || b <= a) return;
    out.push({ a: a, b: b, stage: stageOf_(s.value), raw: String(s.value), source: String(s.source) });
  });
  return out;
}

function logSleep_(body) {
  const incoming = parseSamples_(body.samples);
  if (!incoming.length) return { ok: true, log: 'sleep', added: 0, nights: 0 };

  // 1) keep raw samples, skipping ones already stored
  const sh = sheet_('sleep_samples', SAMPLE_COLS);
  const have = new Set();
  const last = sh.getLastRow();
  const stored = last > 1 ? sh.getRange(2, 1, last - 1, 5).getValues() : [];
  const key = (a, b, raw, src) => [+new Date(a), +new Date(b), raw, src].join('|');
  stored.forEach(r => have.add(key(r[0], r[1], r[3], r[4])));
  const now = new Date();
  const fresh = incoming.filter(s => {
    const k = key(s.a, s.b, s.raw, s.source);
    if (have.has(k)) return false;
    have.add(k);
    return true;
  });
  if (fresh.length) {
    sh.getRange(sh.getLastRow() + 1, 1, fresh.length, SAMPLE_COLS.length).setValues(
      fresh.map(s => [s.a, s.b, s.stage, s.raw, s.source, now]));
  }

  // 2) rebuild the summary for every night these samples touch, from all stored samples
  const all = stored.map(r => ({ a: new Date(r[0]), b: new Date(r[1]), stage: r[2], source: String(r[4]) }))
    .concat(fresh.map(s => ({ a: s.a, b: s.b, stage: s.stage, source: s.source })));
  const touched = new Set(nightsFrom_(incoming).map(n => n.night));
  const nights = nightsFrom_(all).filter(n => touched.has(n.night));
  upsertNights_(nights, now);
  return { ok: true, log: 'sleep', added: fresh.length, nights: nights.length };
}

// Groups samples into sleep sessions (gaps under 90 min join), then keeps the longest
// session per night. A night is named by the Taipei date you woke up on.
// Garmin samples win over others (e.g. iPhone bedtime "In Bed") when both exist.
function nightsFrom_(samples) {
  const garmin = samples.filter(s => /garmin|connect/i.test(s.source));
  const use = (garmin.length ? garmin : samples).slice().sort((x, y) => x.a - y.a);
  const sessions = [];
  use.forEach(s => {
    const cur = sessions[sessions.length - 1];
    if (cur && s.a - cur.b <= 90 * 60e3) {
      cur.items.push(s);
      if (s.b > cur.b) cur.b = s.b;
    } else {
      sessions.push({ a: s.a, b: s.b, items: [s] });
    }
  });
  const best = new Map();
  sessions.forEach(ss => {
    const night = Utilities.formatDate(ss.b, TZ, 'yyyy-MM-dd');
    const prev = best.get(night);
    if (!prev || (ss.b - ss.a) > (prev.b - prev.a)) best.set(night, ss);
  });
  const out = [];
  best.forEach((ss, night) => {
    const sum = { in_bed: 0, awake: 0, deep: 0, rem: 0, light: 0, asleep: 0, other: 0 };
    ss.items.forEach(s => { sum[s.stage] = (sum[s.stage] || 0) + (s.b - s.a) / 3600e3; });
    const asleep = sum.deep + sum.rem + sum.light + sum.asleep;
    const r2 = v => Math.round(v * 100) / 100;
    const srcs = Array.from(new Set(ss.items.map(s => s.source))).join(', ');
    out.push({
      night: night,
      bedtime: Utilities.formatDate(ss.a, TZ, "yyyy-MM-dd'T'HH:mm:ssXXX"),
      wake_time: Utilities.formatDate(ss.b, TZ, "yyyy-MM-dd'T'HH:mm:ssXXX"),
      asleep_h: asleep ? r2(asleep) : '',
      in_bed_h: r2((ss.b - ss.a) / 3600e3),
      deep_h: r2(sum.deep), light_h: r2(sum.light), rem_h: r2(sum.rem), awake_h: r2(sum.awake),
      source: 'health:' + srcs,
    });
  });
  return out;
}

// One row per night. Re-sent nights replace their row; a score already there
// (from the Garmin export backfill) is kept.
function upsertNights_(nights, now) {
  if (!nights.length) return;
  const sh = sheet_('sleep', NIGHT_COLS);
  const last = sh.getLastRow();
  const rows = last > 1 ? sh.getRange(2, 1, last - 1, NIGHT_COLS.length).getValues() : [];
  const at = new Map();
  rows.forEach((r, i) => {
    const k = r[0] instanceof Date ? Utilities.formatDate(r[0], TZ, 'yyyy-MM-dd') : String(r[0]);
    at.set(k, i);
  });
  nights.forEach(n => {
    const i = at.get(n.night);
    const keepScore = i != null ? rows[i][NIGHT_COLS.indexOf('score')] : '';
    const row = NIGHT_COLS.map(c => c === 'updated_at' ? now : c === 'score' ? (n.score || keepScore || '') : n[c]);
    if (i != null) {
      sh.getRange(i + 2, 1, 1, NIGHT_COLS.length).setValues([row]);
    } else {
      sh.appendRow(row);
      at.set(n.night, sh.getLastRow() - 2);
      rows.push(row);
    }
  });
  sh.getRange(2, 1, sh.getLastRow() - 1, NIGHT_COLS.length).sort({ column: 1, ascending: true });
}

// ---------- shared ----------

// Creates the tab with a header row the first time a log type arrives.
const HEARTBEAT_COLS = ['job', 'last_ok', 'detail', 'updated_at'];
const HEARTBEAT_JOBS = ['garmin_pull', 'statements'];

// One row per job, replaced on each report. last_ok is the job's own time if it sends one.
function logHeartbeat_(body) {
  const job = String(body.job || '').trim();
  if (HEARTBEAT_JOBS.indexOf(job) < 0) return { ok: false, error: 'unknown job: ' + job };
  const now = new Date();
  const t = body.last_ok ? new Date(body.last_ok) : now;
  const lastOk = Utilities.formatDate(isNaN(t) ? now : t, TZ, "yyyy-MM-dd'T'HH:mm:ssXXX");
  const row = [job, lastOk, String(body.detail || '').slice(0, 200), Utilities.formatDate(now, TZ, "yyyy-MM-dd'T'HH:mm:ssXXX")];
  const sh = sheet_('heartbeat', HEARTBEAT_COLS);
  const last = sh.getLastRow();
  const jobs = last > 1 ? sh.getRange(2, 1, last - 1, 1).getValues().map(v => String(v[0])) : [];
  const i = jobs.indexOf(job);
  if (i >= 0) sh.getRange(i + 2, 1, 1, row.length).setValues([row]); else sh.appendRow(row);
  return { ok: true, log: 'heartbeat', job: job, last_ok: lastOk };
}

function sheet_(name, columns) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(columns);
    sh.setFrozenRows(1);
  }
  return sh;
}

function reply_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// Run once from the editor to check everything without the phone.
function testPost() {
  const token = PropertiesService.getScriptProperties().getProperty('LOG_TOKEN');
  const fake = { postData: { contents: JSON.stringify({
    token: token, log: 'time', logged_at: new Date().toISOString(),
    event: 'test', note: 'from editor', source: 'manual',
  }) } };
  Logger.log(doPost(fake).getContent());
}

// Run from the editor to see what a signals post does. It writes two rows with
// source "editor test"; run it twice and the second run replaces them. Delete them after.
function testSignals() {
  const token = PropertiesService.getScriptProperties().getProperty('LOG_TOKEN');
  const fake = { postData: { contents: JSON.stringify({ token: token, log: 'signals', rows: [
    { start: '2026-01-01T20:00:00+08:00', end: '2026-01-01T22:00:00+08:00', type: 'evening_tag', value: 'Learning', source: 'editor test' },
    { start: '2026-01-01T08:10:00+08:00', type: 'leave_home', source: 'editor test' },
  ] }) } };
  Logger.log(doPost(fake).getContent());
}

// Run from the editor to see what a sleep post does. It writes to the sleep tabs
// with source "editor test"; delete those rows after (or tell Claude to).
function testSleep() {
  const token = PropertiesService.getScriptProperties().getProperty('LOG_TOKEN');
  const lines = [
    '2026-01-01T23:40:00+08:00|2026-01-02T01:10:00+08:00|Core|editor test',
    '2026-01-02T01:10:00+08:00|2026-01-02T02:00:00+08:00|Deep|editor test',
    '2026-01-02T02:00:00+08:00|2026-01-02T02:20:00+08:00|Awake|editor test',
    '2026-01-02T02:20:00+08:00|2026-01-02T07:05:00+08:00|REM|editor test',
  ].join('\n');
  const fake = { postData: { contents: JSON.stringify({ token: token, log: 'sleep', samples: lines }) } };
  Logger.log(doPost(fake).getContent());
}
