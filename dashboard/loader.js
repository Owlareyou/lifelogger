({answer}) => {
  if (answer && answer.error) throw new Error(answer.error.message || String(answer.error));
  const a = (answer && answer.values) ? answer : ((answer && answer.content) || {});
  const values = Array.isArray(a.values) ? a.values : [];
  const header = (values[0] || []).map((h) => String(h).trim());
  const H = 8 * 3600e3; // Taipei is UTC+8, no daylight saving
  const gaps = String.fromCharCode(0xA0, 0x2009, 0x202F); // no-break spaces iOS puts before AM/PM
  const ascii = (v) => String(v == null ? '' : v).replace(/[^ -~]/g, (c) => (gaps.includes(c) ? ' ' : '#'));
  const local = (y, mo, d, h, mi, s) => Date.UTC(+y, +mo - 1, +d, +h, +mi, +(s || 0)) - H;
  const parse = (v) => {
    const s = ascii(v).trim();
    let m;
    if (/^[0-9]{4}-[0-9]{2}-[0-9]{2}T/.test(s)) {
      const t = Date.parse(/(Z|[+-][0-9]{2}:?[0-9]{2})$/.test(s) ? s : s + '+08:00');
      return isNaN(t) ? null : t;
    }
    if ((m = s.match(/^([0-9]{4})[/-]([0-9]{1,2})[/-]([0-9]{1,2}),? +([0-9]{1,2}):([0-9]{2})(?::([0-9]{2}))? *(AM|PM)?/i))) {
      let h = +m[4];
      if (m[7]) { const pm = /pm/i.test(m[7]); if (h === 12) h = pm ? 12 : 0; else if (pm) h += 12; }
      return local(m[1], m[2], m[3], h, m[5], m[6]);
    }
    if ((m = s.match(/^([0-9]{1,2})[/]([0-9]{1,2})[/]([0-9]{4}) +([0-9]{1,2}):([0-9]{2})(?::([0-9]{2}))?/))) {
      return local(m[3], m[1], m[2], m[4], m[5], m[6]);
    }
    return null;
  };
  const fmt = (t) => {
    const d = new Date(t + H), p = (n) => String(n).padStart(2, '0');
    return { day: d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()), clock: p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) };
  };
  const stripDate = (v) => {
    const s = String(v == null ? '' : v);
    const m = ascii(s).match(/^[0-9]{4}[/-][0-9]{1,2}[/-][0-9]{1,2}(,? +|T)[0-9]{1,2}:[0-9]{2}(:[0-9]{2}([.][0-9]+)?)? *(AM|PM|Z|[+-][0-9]{2}:?[0-9]{2})? */i);
    return (m ? s.slice(m[0].length) : s).trim();
  };
  const nameCol = header.includes('event') ? 'event' : 'app';
  const rows = [];
  for (const r of values.slice(1)) {
    const o = {};
    header.forEach((h, i) => { o[h] = r[i] == null ? '' : String(r[i]); });
    const t = parse(o.logged_at) ?? parse(o.received_at);
    if (t == null) continue;
    const f = fmt(t);
    const out = { ts: t, when: f.day + ' ' + f.clock, day: f.day, clock: f.clock };
    out[nameCol] = stripDate(o[nameCol]) || '(blank)';
    if (nameCol === 'app') out.action = (o.action || '').trim();
    else out.note = (o.note || '').trim();
    out.source = (o.source || '').trim();
    rows.push(out);
  }
  rows.sort((x, y) => x.ts - y.ts);
  const columns = nameCol === 'app' ? ['when', 'day', 'clock', 'app', 'action', 'source', 'ts'] : ['when', 'day', 'clock', 'event', 'note', 'source', 'ts'];
  return { columns, rows };
}
