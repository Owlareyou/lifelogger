/**
 * LifeLog intake endpoint: iPhone Shortcuts POST one entry, it lands as one row.
 * Bound to the "LifeLog" spreadsheet (Extensions > Apps Script).
 * @OnlyCurrentDoc   <- limits the script to this one spreadsheet
 */

// One tab per log. Columns in order; anything else sent goes into "extra" as JSON.
const TABS = {
  time: ['received_at', 'logged_at', 'event', 'note', 'source', 'extra'],
  app:  ['received_at', 'logged_at', 'app', 'action', 'source', 'extra'],
};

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

// Creates the tab with a header row the first time a log type arrives.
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
