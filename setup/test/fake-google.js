// A small stand-in for Google Sheets and Apps Script, so the script can be tested without Google.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const SCRIPT = path.join(__dirname, '..', 'booking-sheet-script.gs');

// What Google Sheets does to a value when it is written to a normal cell.
function coerce(v) {
  if (typeof v !== 'string') return v === undefined || v === null ? '' : v;
  if (v[0] === "'") return v.slice(1);
  if (v[0] === '=') return '#FORMULA';
  if (/^[+-]?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(v)) return Number(v);
  if (/^[1-9]\d?\/[1-9]\d?$/.test(v)) return new Date(2027, 0, 1); // "1/2" becomes a date
  if (/^\d{4}-\d\d-\d\d$/.test(v)) return new Date(v + 'T00:00:00+07:00');
  if (/^\d{1,2}:\d\d( [AP]M)?$/i.test(v)) return Object.assign(new Date(-2209161600000), { shown: v }); // times become a date in 1899
  return v;
}

class Range {
  constructor(sheet, r, c, nr = 1, nc = 1) {
    if (r < 1 || c < 1 || nr < 1 || nc < 1) throw new Error('Bad range');
    if (c + nc - 1 > sheet.maxCols) throw new Error('Range outside the sheet');
    Object.assign(this, { sheet, r, c, nr, nc });
  }
  getValues() {
    return Array.from({ length: this.nr }, (_, i) => Array.from({ length: this.nc }, (_, j) => (this.sheet.data[this.r - 1 + i] || [])[this.c - 1 + j] ?? ''));
  }
  getDisplayValues() { return this.getValues().map(r => r.map(v => (v instanceof Date ? v.shown || v.toString() : String(v)))); }
  setValues(v) {
    if (v.length !== this.nr || v.some(x => x.length !== this.nc)) throw new Error('Size mismatch');
    v.forEach((row, i) => row.forEach((x, j) => this.sheet.put(this.r + i, this.c + j, x)));
    return this;
  }
  setValue(v) { this.sheet.put(this.r, this.c, v); return this; }
  clearContent() { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) this.sheet.put(this.r + i, this.c + j, ''); return this; }
  setFontWeight() { return this; }
  setBackground() { return this; }
  setFontColor() { return this; }
  setDataValidation(v) { this.sheet.validations[this.c] = v; return this; }
  getColumn() { return this.c; }
  getNumColumns() { return this.nc; }
}

class Sheet {
  constructor(name, book) { Object.assign(this, { name, book, data: [], maxCols: 26, rules: [], validations: {}, hidden: [] }); }
  put(r, c, v) { while (this.data.length < r) this.data.push([]); this.data[r - 1][c - 1] = coerce(v); }
  getRange(r, c, nr, nc) { return new Range(this, r, c, nr, nc); }
  getLastRow() { let n = this.data.length; while (n && !this.data[n - 1].some(x => x !== '' && x !== undefined)) n--; return n; }
  getLastColumn() { return Math.max(0, ...this.data.map(r => { let n = r.length; while (n && (r[n - 1] === '' || r[n - 1] === undefined)) n--; return n; })); }
  getDataRange() { return new Range(this, 1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
  getMaxRows() { return 1000; }
  getMaxColumns() { return this.maxCols; }
  insertColumnsAfter(_, n) { this.maxCols += n; }
  appendRow(row) { const r = this.getLastRow() + 1; row.forEach((v, i) => this.put(r, i + 1, v)); return this; }
  setFrozenRows() { return this; }
  setColumnWidth() { return this; }
  setColumnWidths() { return this; }
  hideColumns(c, n) { this.hidden = [c, n]; }
  getConditionalFormatRules() { return this.rules.slice(); }
  setConditionalFormatRules(r) { this.rules = r; }
  getParent() { return this.book; }
}

function load() {
  const g = { now: Date.parse('2027-01-10T02:00:00Z'), answers: [], alerts: [], mails: [], props: {}, cache: new Map(), errors: [], menu: [], drive: { folders: [], files: [] }, fetched: [],
    site: { code: 200, text: '{"nmax":{"day":"500","week":"3,000","month":"9000","type":"two"},"toyota":{"day":"1,200","week":"5000","month":"12,000","type":"four"},"mazda":{"day":"1200","week":"5000","month":"12000","type":"four"}}' } };
  const book = {
    sheets: [], zone: 'America/New_York',
    setSpreadsheetTimeZone(z) { this.zone = z; },
    getSpreadsheetTimeZone() { return this.zone; },
    getSheetByName(n) { return this.sheets.find(s => s.name === n) || null; },
    insertSheet(n, at) { const s = new Sheet(n, this); this.sheets.splice(at, 0, s); return s; },
    getSheets() { return this.sheets.slice(); },
    getUrl() { return 'https://docs.google.com/fake'; }
  };
  g.book = book;
  const ui = {
    ButtonSet: { OK_CANCEL: 1 }, Button: { OK: 'ok', CANCEL: 'cancel' },
    prompt() { const a = g.answers.shift(); return { getSelectedButton: () => (a === undefined || a === null ? 'cancel' : 'ok'), getResponseText: () => a || '' }; },
    alert(t) { g.alerts.push(t); },
    createMenu() { const m = { addItem(l, f) { g.menu.push([l, f]); return m; }, addToUi() {} }; return m; }
  };
  const rule = () => { const r = { when: '', ranges: [], whenTextEqualTo(x) { r.when = x; return r; }, setBackground() { return r; }, setRanges(x) { r.ranges = x; return r; }, build: () => ({ when: r.when, getRanges: () => r.ranges }) }; return r; };
  const valid = () => { const v = { requireValueInList(l) { v.list = l; return v; }, build: () => v.list }; return v; };
  const bytes = b => Array.from(b, x => (x > 127 ? x - 256 : x)); // Apps Script bytes are signed
  let held = false;
  const lock = () => { if (held) return false; held = true; return true; };
  class FakeDate extends Date {
    constructor(...a) { if (a.length) super(...a); else super(g.now); }
    static now() { return g.now; }
  }
  const ctx = {
    Date: FakeDate,
    console: { error: e => g.errors.push(e), log() {} },
    SpreadsheetApp: { getActiveSpreadsheet: () => book, getUi: () => ui, newDataValidation: valid, newConditionalFormatRule: rule, flush() {} },
    LockService: { getScriptLock: () => ({ tryLock: lock, waitLock() { if (!lock()) throw new Error('Lock timeout'); }, releaseLock() { held = false; } }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => g.props[k] ?? null, setProperty(k, v) { g.props[k] = String(v); }, deleteProperty(k) { delete g.props[k]; } }) },
    CacheService: { getScriptCache: () => ({
      get(k) { const x = g.cache.get(k); if (!x || x.until <= g.now) return null; return x.v; },
      put(k, v, s = 600) {
        if (s < 1 || s > 21600 || k.length > 250) throw new Error('Bad cache argument'); // 6 hours is Google's limit
        g.cache.set(k, { v: String(v), until: g.now + s * 1000 });
      },
      remove(k) { g.cache.delete(k); }
    }) },
    Utilities: {
      formatDate(d, timeZone, f) { if (f === 'HH:mm') return new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d); if (f !== 'yyyy-MM-dd') throw new Error('Not faked: ' + f); return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d); },
      DigestAlgorithm: { SHA_256: 'sha256' },
      base64Decode: t => { if (!/^[A-Za-z0-9+/]*=*$/.test(t)) throw new Error('Bad base64'); return bytes(Buffer.from(t, 'base64')); },
      base64Encode: b => Buffer.from(b.map(x => x & 255)).toString('base64'),
      newBlob: (b, type, name) => ({ b, type, name, getBytes: () => b }),
      getUuid: () => crypto.randomUUID(),
      computeDigest: (a, t) => bytes(crypto.createHash(a).update(t).digest()),
      computeHmacSha256Signature: (t, k) => bytes(crypto.createHmac('sha256', k).update(t).digest())
    },
    DriveApp: {
      createFolder(name) { const f = { id: 'folder' + g.drive.folders.length, name, trashed: false, getId: () => f.id, isTrashed: () => f.trashed,
        createFile(blob) { const x = { id: 'file_' + crypto.randomBytes(8).toString('hex'), blob, getId: () => x.id, getName: () => blob.name, getBlob: () => blob }; g.drive.files.push(x); return x; },
        getFilesByName(n) { const l = g.drive.files.filter(x => x.blob.name === n); return { hasNext: () => l.length > 0, next: () => l.shift() }; } };
        g.drive.folders.push(f); return f; },
      getFolderById(id) { const f = g.drive.folders.find(x => x.id === id); if (!f) throw new Error('No folder'); return f; },
      getFileById(id) { const f = g.drive.files.find(x => x.id === id); if (!f) throw new Error('No file'); return f; }
    },
    MailApp: { getRemainingDailyQuota: () => 100, sendEmail: (...a) => g.mails.push(a) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) },
    UrlFetchApp: { fetch(url) { g.fetched.push(url); if (g.site === null) throw new Error('No internet'); return { getResponseCode: () => g.site.code, getContentText: () => g.site.text }; } },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ text: t, setMimeType() { return this; } }) }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(SCRIPT, 'utf8'), ctx, { filename: SCRIPT });
  g.run = ctx;
  g.post = parameter => JSON.parse(ctx.doPost({ parameter }).text);
  g.tab = name => book.getSheetByName(name);
  g.rows = name => { const [h, ...r] = g.tab(name).getDataRange().getValues(); return r.map(v => Object.fromEntries(h.map((k, i) => [k, v[i]]))); };
  g.wait = minutes => { g.now += minutes * 60000; };
  return g;
}
module.exports = { load };
