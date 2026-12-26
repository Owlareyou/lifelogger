/**
 * LifeLog Money importer (standalone Apps Script project, separate from the
 * Shortcut web app so Gmail access never sits behind a public URL).
 *
 * What it does now:
 *   importCtbcTopups()  reads CTBC "方便付交易結果通知" mails (bank -> LINE Pay
 *                       Money top-ups) and appends them to the `spend` tab as
 *                       txn_type "transfer", counted = FALSE.
 *   saveCtbcStatements() copies each CTBC e-statement PDF (monthly mail from
 *                       ebill@estats.ctbcbank.com) into the Drive folder
 *                       "LifeLog statements", which Google Drive for desktop
 *                       syncs to the Mac; the Mac reads it (money/run_monthly.sh).
 * Safe to run any number of times: each mail becomes one row keyed by its
 * Gmail message id, and ids already in the tab are skipped; a statement file
 * already in the folder is not copied again.
 *
 * Drive is used through the Drive REST API with the drive.file scope only: the
 * script sees just the folder and files it created itself.
 *
 * Gmail is read through the Gmail REST API with the gmail.readonly scope only
 * (GmailApp would ask for full mail access). Nothing is sent, labeled or
 * deleted.
 *
 * Script Properties (Project Settings > Script Properties):
 *   SHEET_ID        the LifeLog spreadsheet id (from its URL). Required.
 *   LOOKBACK_DAYS   optional; first run looks back this far (default 400).
 *   STATEMENT_FOLDER_ID  set by saveCtbcStatements() on its first run.
 * Keep both out of the public repo.
 */

const SPEND_TAB = 'spend';
const SPEND_COLUMNS = [
  'id',          // unique per row: "<source>:<ref>", used to skip duplicates
  'date',        // yyyy-MM-dd, Taipei
  'time',        // HH:mm when known, else blank
  'amount',      // TWD, always positive; meaning comes from txn_type
  'txn_type',    // purchase | refund | transfer | investment | income | review
  'bucket',      // food | essentials | fun | learning | other; blank for transfers
  'merchant',    // store / counterparty name as the source shows it
  'source',      // ctbc_topup | einvoice | card_statement | manual ...
  'account',     // plain label, no numbers: "CTBC bank -> LINE Pay Money"
  'counted',     // TRUE = included in spending/income totals
  'match_id',    // id of the row this one duplicates (set by matching)
  'note',
  'imported_at',
  'time_of_day', // morning 5-11 | midday 11-14 | afternoon 14-17 | evening 17-21 | night 21-5
  'day_type',    // weekday | weekend
  'cal_block',   // calendar/office/logged block covering the purchase time, blank if none
  'pay_method',  // LINE Pay / card / cash when the data shows it, else blank
  'meal',        // food only: breakfast 5:00-10:30 | lunch 10:30-14:30 | afternoon snack 14:30-17:00 | dinner 17:00-21:00 | late-night 21:00-5:00
];

const CTBC_QUERY = 'from:bank.csc@inib.ctbcbank.com subject:方便付交易結果通知';

// ---------- entry points ----------

/** Run once: creates the spend tab with headers if missing. */
function setupMoney() {
  spendSheet_();
  Logger.log('spend tab ready');
}

/** Pull new CTBC top-up mails into the spend tab. */
function importCtbcTopups() {
  const props = PropertiesService.getScriptProperties();
  const days = Number(props.getProperty('LOOKBACK_DAYS') || 400);
  const ids = listMessageIds_(CTBC_QUERY + ' newer_than:' + days + 'd');

  const sh = spendSheet_();
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const seen = existingIds_(sh);
    const rows = [];
    let skipped = 0;
    ids.forEach(mid => {
      const id = 'ctbc_topup:' + mid;
      if (seen.has(id)) return;
      const msg = getMessage_(mid);
      const row = parseCtbcTopup_(msg, id);
      if (row) rows.push(row); else skipped++;
    });
    rows.sort((a, b) => (a[1] + a[2]).localeCompare(b[1] + b[2]));
    if (rows.length) {
      sh.getRange(sh.getLastRow() + 1, 1, rows.length, SPEND_COLUMNS.length).setValues(rows);
    }
    // After the first full pass, later runs only need recent mail.
    props.setProperty('LOOKBACK_DAYS', '30');
    Logger.log('found %s mails, added %s rows, could not read %s', ids.length, rows.length, skipped);
  } finally {
    lock.releaseLock();
  }
}

/** Dry run: parses the newest few mails and logs the rows without writing. */
function previewCtbcTopups() {
  listMessageIds_(CTBC_QUERY, 5).forEach(mid => {
    Logger.log(JSON.stringify(parseCtbcTopup_(getMessage_(mid), 'ctbc_topup:' + mid)));
  });
}

/** Optional, run once when you're happy: imports every morning at about 6. */
function installDailyTrigger() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'importCtbcTopups')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('importCtbcTopups').timeBased().everyDays(1).atHour(6).create();
}

// ---------- bank e-statements -> Drive ----------

const STATEMENT_QUERY = 'from:ebill@estats.ctbcbank.com subject:電子對帳單 has:attachment';
const STATEMENT_FOLDER = 'LifeLog statements';

/** Copy statement PDFs not yet in the Drive folder. Logs file names only. */
function saveCtbcStatements() {
  const folder = statementFolder_();
  const have = new Set(driveList_(folder).map(f => f.name));
  let saved = 0;
  listMessageIds_(STATEMENT_QUERY + ' newer_than:400d').forEach(mid => {
    const msg = getMessage_(mid);
    pdfParts_(msg.payload).forEach(part => {
      const name = part.filename;
      if (have.has(name)) return;
      const data = gmailGet_('https://gmail.googleapis.com/gmail/v1/users/me/messages/' + mid +
        '/attachments/' + part.body.attachmentId).data;
      driveUpload_(folder, name, Utilities.base64DecodeWebSafe(data));
      have.add(name);
      saved += 1;
      Logger.log('saved ' + name);
    });
  });
  Logger.log(saved + ' new statement(s)');
}

/** Run once: checks for new statements every day at about 7 (the mail comes mid-month). */
function installStatementTrigger() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'saveCtbcStatements')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('saveCtbcStatements').timeBased().everyDays(1).atHour(7).create();
}

function pdfParts_(payload) {
  const out = [];
  (function walk(p) {
    if (!p) return;
    if (p.filename && /\.pdf$/i.test(p.filename) && p.body && p.body.attachmentId) out.push(p);
    (p.parts || []).forEach(walk);
  })(payload);
  return out;
}

function statementFolder_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('STATEMENT_FOLDER_ID');
  if (id) return id;
  const res = driveFetch_('https://www.googleapis.com/drive/v3/files', {
    method: 'post', contentType: 'application/json',
    payload: JSON.stringify({ name: STATEMENT_FOLDER, mimeType: 'application/vnd.google-apps.folder' }),
  });
  props.setProperty('STATEMENT_FOLDER_ID', res.id);
  return res.id;
}

function driveList_(folderId) {
  const q = encodeURIComponent("'" + folderId + "' in parents and trashed = false");
  return driveFetch_('https://www.googleapis.com/drive/v3/files?pageSize=1000&fields=files(id,name)&q=' + q).files || [];
}

function driveUpload_(folderId, name, bytes) {
  const boundary = 'lifelog' + Date.now();
  const meta = JSON.stringify({ name: name, parents: [folderId], mimeType: 'application/pdf' });
  const head = Utilities.newBlob('--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' +
    meta + '\r\n--' + boundary + '\r\nContent-Type: application/pdf\r\n\r\n').getBytes();
  const tail = Utilities.newBlob('\r\n--' + boundary + '--').getBytes();
  return driveFetch_('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
    method: 'post', contentType: 'multipart/related; boundary=' + boundary,
    payload: head.concat(bytes, tail),
  });
}

function driveFetch_(url, opts) {
  const o = Object.assign({ headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true }, opts || {});
  const res = UrlFetchApp.fetch(url, o);
  if (res.getResponseCode() >= 300) {
    throw new Error('Drive API ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));
  }
  return JSON.parse(res.getContentText());
}

// ---------- parsing ----------

/**
 * Mail body (plain text) looks like:
 *   交易金額 / 2,000 / 交易日期 / 2026/12/01 / 交易類別 / 方便付交易 /
 *   連結資訊 / LINE Pay Money/... / ... / 註記 / LINE Pay Money儲值
 * Labels and values may be on the same line or the next one.
 */
function parseCtbcTopup_(msg, id) {
  const text = bodyText_(msg.payload).replace(/\r/g, '');
  const field = label => {
    const m = text.match(new RegExp(label + '[ \\t:：]*\\n?[ \\t]*([^\\n]+)'));
    return m ? m[1].trim() : '';
  };
  const amount = Number(field('交易金額').replace(/[^0-9.]/g, ''));
  const dateRaw = field('交易日期').match(/(\d{4})\/(\d{1,2})\/(\d{1,2})/);
  if (!amount || !dateRaw) return null;

  const date = dateRaw[1] + '-' + pad_(dateRaw[2]) + '-' + pad_(dateRaw[3]);
  const sent = new Date(Number(msg.internalDate));
  const sentDay = Utilities.formatDate(sent, 'Asia/Taipei', 'yyyy-MM-dd');
  const time = sentDay === date ? Utilities.formatDate(sent, 'Asia/Taipei', 'HH:mm') : '';

  const link = field('連結資訊');
  const remark = field('註記');
  const isLinePay = /LINE\s*Pay/i.test(link + ' ' + remark);

  return [
    id, date, time, amount,
    isLinePay ? 'transfer' : 'review',
    '',
    isLinePay ? 'LINE Pay Money' : (remark || link.replace(/[\/*0-9]+$/, '')),
    'ctbc_topup',
    isLinePay ? 'CTBC bank -> LINE Pay Money' : 'CTBC bank',
    false,
    '',
    isLinePay ? 'top-up' : 'unknown 方便付 type, check',
    new Date(),
    '', '', '',    // time_of_day, day_type, cal_block: filled for purchases only
    isLinePay ? 'LINE Pay' : '',
    '',            // meal: food purchases only
  ];
}

// ---------- Gmail REST (read-only) ----------

function listMessageIds_(q, limit) {
  const ids = [];
  let pageToken = '';
  do {
    const url = 'https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=100&q=' +
      encodeURIComponent(q) + (pageToken ? '&pageToken=' + pageToken : '');
    const res = gmailGet_(url);
    (res.messages || []).forEach(m => ids.push(m.id));
    pageToken = res.nextPageToken || '';
  } while (pageToken && (!limit || ids.length < limit));
  return limit ? ids.slice(0, limit) : ids;
}

function getMessage_(id) {
  return gmailGet_('https://gmail.googleapis.com/gmail/v1/users/me/messages/' + id + '?format=full');
}

function gmailGet_(url) {
  const res = UrlFetchApp.fetch(url, {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) {
    throw new Error('Gmail API ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));
  }
  return JSON.parse(res.getContentText());
}

/** Walks the MIME tree (these mails are S/MIME signed) and returns plain text. */
function bodyText_(part) {
  const plain = [], html = [];
  (function walk(p) {
    if (!p) return;
    if (p.body && p.body.data && /^text\/(plain|html)/.test(p.mimeType)) {
      const ct = ((p.headers || []).find(h => /^content-type$/i.test(h.name)) || {}).value || '';
      const cs = (ct.match(/charset="?([\w-]+)/i) || [])[1] || 'UTF-8';
      const s = Utilities.newBlob(Utilities.base64DecodeWebSafe(p.body.data)).getDataAsString(cs);
      (p.mimeType === 'text/plain' ? plain : html).push(s);
    }
    (p.parts || []).forEach(walk);
  })(part);
  if (plain.length) return plain.join('\n');
  return html.join('\n')
    .replace(/<(br|\/p|\/div|\/tr|\/td|\/th|\/li)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n');
}

// ---------- sheet helpers ----------

function spendSheet_() {
  const sheetId = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (!sheetId) throw new Error('Set the SHEET_ID script property first');
  const ss = SpreadsheetApp.openById(sheetId);
  let sh = ss.getSheetByName(SPEND_TAB);
  if (!sh) {
    sh = ss.insertSheet(SPEND_TAB);
    sh.getRange(1, 1, 1, SPEND_COLUMNS.length).setValues([SPEND_COLUMNS]);
    sh.setFrozenRows(1);
  }
  return sh;
}

function existingIds_(sh) {
  const n = sh.getLastRow() - 1;
  if (n < 1) return new Set();
  return new Set(sh.getRange(2, 1, n, 1).getValues().map(r => String(r[0])));
}

function pad_(n) { return String(n).padStart(2, '0'); }
