/**
 * KohRide — booking requests → Google Sheet + email (and optional Telegram).
 *
 * HOW TO SET UP (once, about 10 minutes — see "KohRide admin setup" for pictures):
 *   1. Create a new Google Sheet, name it "KohRide Bookings".
 *   2. Extensions → Apps Script. Delete what's there, paste this whole file, click Save.
 *   3. In the toolbar choose the function "setup" and click Run. Allow the permissions.
 *      (Google warns the app is unverified because you wrote it yourself:
 *       Advanced → Go to KohRide (unsafe) → Allow.)
 *   4. Deploy → New deployment → type "Web app".
 *        Execute as: Me      Who has access: Anyone
 *      Click Deploy and copy the Web app URL (ends with /exec).
 *   5. Paste that URL into Pages CMS → Settings → "Booking sheet link" and save.
 *
 * After changing this script later: Deploy → Manage deployments → edit (pencil) →
 * Version: New version → Deploy. The URL stays the same.
 */

// ---- Your settings ----------------------------------------------------------
// Leave empty to send notifications to the Google account that owns this script.
var NOTIFY_EMAIL = '';
// Optional Telegram alert: create a bot with @BotFather, paste its token here,
// send your bot any message, then put your chat id here (see the setup guide).
var TELEGRAM_BOT_TOKEN = '';
var TELEGRAM_CHAT_ID = '';
// -----------------------------------------------------------------------------

var SHEET_NAME = 'Bookings';
var HEADERS = ['Received', 'Status', 'Name', 'Phone / WhatsApp', 'Vehicle', 'Date', 'Time', 'Notes', 'Language', 'Card no.', 'Staff notes', 'Sent from'];
var STATUSES = ['New', 'Contacted', 'Confirmed', 'Picked up', 'Returned', 'Cancelled'];

/** Run once from the editor: creates the Bookings tab, headings, status dropdown and colours. */
function setup() {
  var sheet = getSheet_();
  sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS])
    .setFontWeight('bold').setBackground('#0D0D0D').setFontColor('#FAF8F5');
  sheet.setFrozenRows(1);
  sheet.setColumnWidths(1, HEADERS.length, 140);
  sheet.setColumnWidth(8, 260);
  sheet.setColumnWidth(11, 220);
  var status = sheet.getRange(2, 2, sheet.getMaxRows() - 1, 1);
  status.setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(STATUSES, true).build());
  var rules = [
    ['New', '#E9D3CC'], ['Contacted', '#F3E6C8'], ['Confirmed', '#D7E8D0'],
    ['Picked up', '#CFE0EE'], ['Returned', '#E4E4E4'], ['Cancelled', '#F2D0CC']
  ].map(function (r) {
    return SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(r[0]).setBackground(r[1]).setRanges([status]).build();
  });
  sheet.setConditionalFormatRules(rules);
  MailApp.getRemainingDailyQuota(); // asks for the email permission now, not on the first booking
}

/** The website sends each booking here. */
function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    var p = (e && e.parameter) || {};
    if (p.website) return json_({ ok: true });              // filled-in trap field: a robot, ignore quietly
    var name = clean_(p.name, 80), phone = clean_(p.phone, 40);
    if (!name || !phone) return json_({ ok: false, error: 'missing' });

    var cache = CacheService.getScriptCache();               // one request per phone number per minute
    var key = 'p' + phone.replace(/\D/g, '');
    if (cache.get(key)) return json_({ ok: true });
    cache.put(key, '1', 60);

    var row = [new Date(), 'New', name, phone, clean_(p.vehicle, 80), clean_(p.date, 20), clean_(p.time, 20),
      clean_(p.notes, 1000), clean_(p.language, 5), clean_(p.card, 10), '', clean_(p.page, 200)];
    var sheet = getSheet_();
    sheet.appendRow(row);
    notify_(row, sheet);
    return json_({ ok: true });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'server' });
  } finally {
    lock.releaseLock();
  }
}

/** Open the Web app URL in a browser to check it's running. */
function doGet() {
  return ContentService.createTextOutput('KohRide booking sheet is running.');
}

function notify_(row, sheet) {
  var url = sheet.getParent().getUrl();
  var digits = String(row[3]).replace(/\D/g, '');
  var lines = [
    'New booking request on kohride-kpg.com', '',
    'Name: ' + row[2], 'Phone / WhatsApp: ' + row[3], 'Vehicle: ' + row[4],
    'Date: ' + row[5] + ' at ' + row[6], 'Notes: ' + (row[7] || '—'),
    'Language: ' + (row[8] || 'EN'), 'Card no.: ' + row[9], '',
    'Reply on WhatsApp: https://wa.me/' + digits,
    'Open the sheet: ' + url
  ];
  var to = NOTIFY_EMAIL || Session.getEffectiveUser().getEmail();
  if (to) MailApp.sendEmail(to, 'New KohRide booking: ' + row[2] + ' — ' + row[4], lines.join('\n'));
  if (TELEGRAM_BOT_TOKEN && TELEGRAM_CHAT_ID) {
    UrlFetchApp.fetch('https://api.telegram.org/bot' + TELEGRAM_BOT_TOKEN + '/sendMessage', {
      method: 'post', muteHttpExceptions: true,
      payload: { chat_id: TELEGRAM_CHAT_ID, text: lines.join('\n'), disable_web_page_preview: 'true' }
    });
  }
}

function getSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName(SHEET_NAME) || ss.insertSheet(SHEET_NAME, 0);
}

// Keeps text short and stops a value from being read as a spreadsheet formula.
function clean_(v, max) {
  var s = String(v == null ? '' : v).trim().slice(0, max);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
