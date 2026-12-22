/**
 * KohRide — booking requests → Google Sheet + email (and optional Telegram),
 * and the staff portal (kohride-kpg.com/staff/).
 *
 * HOW TO SET UP (once, about 10 minutes — see "KohRide admin setup" for pictures):
 *   1. Create a new Google Sheet, name it "KohRide Bookings".
 *   2. Extensions → Apps Script. Delete what's there, paste this whole file, click Save.
 *   3. Reload the Google Sheet. A "KohRide" menu appears: choose KohRide → Set up.
 *      Allow the permissions, then choose Set up again if nothing happened.
 *      It asks for the first admin's name and PIN. PINs are never written in this file.
 *      (Google warns the app is unverified because you wrote it yourself:
 *       Advanced → Go to KohRide (unsafe) → Allow.)
 *   4. Deploy → New deployment → type "Web app".
 *        Execute as: Me      Who has access: Anyone
 *      Click Deploy and copy the Web app URL (ends with /exec).
 *   5. Paste that URL into Pages CMS → Settings → "Booking sheet link" and save.
 *
 * After changing this script later: save, run KohRide → Set up in the Sheet FIRST (so Google
 * can ask for any new permission), then Deploy → Manage deployments → edit (pencil) →
 * Version: New version → Deploy. The URL stays the same. Set up never deletes rows.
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
var HEADERS = ['Received', 'Status', 'Name', 'Phone / WhatsApp', 'Vehicle', 'Date', 'Time', 'Notes', 'Language', 'Card no.', 'Staff notes', 'Sent from',
  'Booking ID', 'Return date', 'Return time', 'Fleet ID', 'Villa', 'Daily rate', 'Deposit']; // the website fills the first 12; add new headings at the end
// The website's prices (from Pages CMS → Vehicles), used to work out the rental total.
var PRICES_URL = 'https://kohride-kpg.com/staff/prices.json';
var TIME_ZONE = 'Asia/Bangkok';
var STATUSES = ['New', 'Contacted', 'Confirmed', 'Picked up', 'Returned', 'Cancelled'];

// The staff portal's tabs. New headings may be added at the end; never rename or reorder these.
var TABS = {
  Staff: ['Staff ID', 'Name', 'Role', 'Active', 'PIN salt', 'PIN hash', 'Created'],
  Fleet: ['Fleet ID', 'Vehicle', 'Plate', 'Status', 'Km', 'Notes'],
  Rentals: ['Rental ID', 'Booking ID', 'Fleet ID', 'Status', 'Customer', 'Phone', 'Out at', 'Due back', 'Km out',
    'Fuel out', 'Helmets', 'Deposit type', 'Deposit amount', 'Photos out', 'Out by', 'Back at', 'Km in', 'Fuel in',
    'Damage', 'Photos in', 'Extra charges', 'Extra reason', 'Deposit returned', 'Total', 'In by',
    'Rates', 'Days', 'Days reason'],
  Payments: ['Payment ID', 'When', 'Rental ID', 'Direction', 'Method', 'Amount', 'Note', 'Staff', 'Booking ID', 'For'],
  Maintenance: ['Maintenance ID', 'Date', 'Fleet ID', 'Type', 'Km', 'Cost', 'Notes', 'Next due km', 'Next due date', 'Staff'],
  Log: ['When', 'Staff ID', 'Staff', 'Action', 'Item', 'Details', 'Request ID'],
  Villas: ['Villa'],
  Settings: ['Setting', 'Value']
};
// Dropdowns: [tab, heading, choices, colours (optional)]
var DROPDOWNS = [
  ['Bookings', 'Status', STATUSES, ['#E9D3CC', '#F3E6C8', '#D7E8D0', '#CFE0EE', '#E4E4E4', '#F2D0CC']],
  ['Staff', 'Role', ['staff', 'admin']],
  ['Staff', 'Active', ['Yes', 'No'], ['#D7E8D0', '#E4E4E4']],
  ['Fleet', 'Status', ['Available', 'Rented', 'Maintenance', 'Out of service'], ['#D7E8D0', '#CFE0EE', '#F3E6C8', '#F2D0CC']],
  ['Rentals', 'Status', ['Out', 'Returned'], ['#CFE0EE', '#E4E4E4']],
  ['Rentals', 'Deposit type', ['Cash', 'Passport held', 'None']],
  ['Bookings', 'Deposit', ['Cash', 'Passport held', 'None']],
  ['Rentals', 'Deposit returned', ['Yes', 'No']],
  ['Payments', 'Direction', ['In', 'Out'], ['#D7E8D0', '#F2D0CC']],
  ['Payments', 'Method', ['Cash', 'Transfer', 'Card']],
  ['Payments', 'For', ['Rental', 'Deposit']],
  ['Maintenance', 'Type', ['Oil change', 'Tyres', 'Repair', 'Other']]
];

/** Adds the "KohRide" menu to the Google Sheet. */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('KohRide')
    .addItem('Set up', 'setup')
    .addItem('Add an admin or reset a PIN', 'addAdmin')
    .addToUi();
}

/**
 * Creates any missing tabs, headings, dropdowns and colours, then asks for the first admin.
 * Safe to run again at any time: it only adds what is missing and never deletes rows.
 */
function setup() {
  SpreadsheetApp.getActiveSpreadsheet().setSpreadsheetTimeZone(TIME_ZONE);
  prepareTab_(getSheet_(), HEADERS);
  getSheet_().setColumnWidth(8, 260).setColumnWidth(11, 220);
  Object.keys(TABS).forEach(function (name) { prepareTab_(tab_(name), TABS[name]); });
  DROPDOWNS.forEach(function (d) { dropdown_(tab_(d[0]), d[1], d[2], d[3]); });
  tab_('Staff').hideColumns(TABS.Staff.indexOf('PIN salt') + 1, 2);
  pepper_();
  photoFolder_();                   // asks for the Google Drive permission now, not on the first photo
  MailApp.getRemainingDailyQuota(); // asks for the email permission now, not on the first booking
  var hasAdmin = rows_('Staff').some(function (s) { return s.Role === 'admin' && s.Active === 'Yes'; });
  if (!hasAdmin) addAdmin();
}

/** Asks for a name and PIN, then creates that admin. An existing name gets the new PIN instead. */
function addAdmin() {
  var ui = SpreadsheetApp.getUi();
  var ask = function (text) {
    var r = ui.prompt('KohRide staff portal', text, ui.ButtonSet.OK_CANCEL);
    return r.getSelectedButton() === ui.Button.OK ? r.getResponseText().trim() : null;
  };
  var name = ask('Admin name (you type this once on your phone):');
  if (!name) return ui.alert('No admin was added. Choose KohRide → Add an admin when you are ready.');
  var pin = ask('Choose a ' + PIN_LENGTH + '-digit PIN for ' + name + ':');
  if (pin === null) return ui.alert('No admin was added.');
  var problem = pinProblem_(pin);
  if (problem) return ui.alert(problem + ' Nothing was saved. Please try again.');
  if (ask('Type the same PIN again:') !== pin) return ui.alert('The two PINs were different. Nothing was saved.');

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var old = findStaff_(name);
    if (old) {
      setPin_(old, pin);
      setCells_('Staff', old._row, { Role: 'admin', Active: 'Yes' });
    } else {
      addStaff_(name, 'admin', pin);
    }
    log_({ id: '', name: 'Google Sheet' }, old ? 'Admin PIN reset' : 'Admin added', name);
  } finally {
    lock.releaseLock();
  }
  ui.alert(name + ' can now sign in at kohride-kpg.com/staff/');
}

// Writes the headings on an empty tab, or adds only the missing ones after the last column.
function prepareTab_(sheet, headers) {
  var have = sheet.getLastColumn() ? sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0] : [];
  var missing = headers.filter(function (h) { return have.indexOf(h) < 0; });
  if (missing.length) {
    var need = have.length + missing.length - sheet.getMaxColumns();
    if (need > 0) sheet.insertColumnsAfter(sheet.getMaxColumns(), need);
    sheet.getRange(1, have.length + 1, 1, missing.length).setValues([missing])
      .setFontWeight('bold').setBackground('#0D0D0D').setFontColor('#FAF8F5');
    sheet.setColumnWidths(have.length + 1, missing.length, 140);
  }
  sheet.setFrozenRows(1);
}

// A dropdown for one column, with colours. Leaves your own colour rules on other columns alone.
function dropdown_(sheet, heading, choices, colours) {
  var col = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].indexOf(heading) + 1;
  var range = sheet.getRange(2, col, sheet.getMaxRows() - 1, 1);
  range.setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(choices, true).build());
  if (!colours) return;
  var others = sheet.getConditionalFormatRules().filter(function (rule) {
    return !rule.getRanges().every(function (r) { return r.getColumn() === col && r.getNumColumns() === 1; });
  });
  sheet.setConditionalFormatRules(others.concat(choices.map(function (c, i) {
    return SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(c).setBackground(colours[i]).setRanges([range]).build();
  })));
}

/** The website sends each booking here. */
function doPost(e) {
  if (e && e.parameter && e.parameter.action) return json_(api_(e.parameter)); // the staff portal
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

// =============================================================================
// Staff portal API. The portal POSTs form-encoded: action=…&token=…&…
// Every reply is JSON: { ok: true, … } or { ok: false, error: 'code' }.
// =============================================================================

var PIN_LENGTH = 6;
var MAX_WRONG_PINS = 5;
var LOCKOUT_MS = 15 * 60 * 1000;
var SESSION_IDLE_S = 6 * 60 * 60;        // CacheService keeps things for 6 hours at most
var SESSION_MAX_MS = 12 * 60 * 60 * 1000; // then sign in again, however busy the day was

// role: who may use the action. No role = no sign-in needed (login only).
var ACTIONS = {
  login: { run: login_ },
  session: { role: 'staff', run: function (p, me) { return { name: me.name }; } },
  logout: { role: 'staff', run: logout_ },
  today: { role: 'staff', run: today_ },
  listBookings: { role: 'staff', run: listBookings_ },
  getBooking: { role: 'staff', run: getBooking_ },
  updateBooking: { role: 'staff', run: updateBooking_ },
  createBooking: { role: 'staff', run: createBooking_ },
  fleet: { role: 'staff', run: fleet_ },
  addVehicle: { role: 'admin', run: addVehicle_ },
  updateVehicle: { role: 'admin', run: updateVehicle_ },
  uploadPhoto: { role: 'staff', run: uploadPhoto_ },
  photo: { role: 'staff', run: photo_ },
  checkOut: { role: 'staff', run: checkOut_ },
  quote: { role: 'staff', run: quote_ },
  checkIn: { role: 'staff', run: checkIn_ },
  addPayment: { role: 'staff', run: addPayment_ },
  dayCash: { role: 'staff', run: dayCash_ },
  changePin: { role: 'staff', run: changePin_ },
  listStaff: { role: 'admin', run: listStaff_ },
  saveStaff: { role: 'admin', run: saveStaff_ },
  activity: { role: 'admin', run: activity_ }, // staff: today and yesterday; admins: any day
  maintenance: { role: 'staff', run: maintenance_ },
  addService: { role: 'staff', run: addService_ },
  markPaid: { role: 'staff', run: markPaid_ },
  saveSettings: { role: 'admin', run: saveSettings_ }
};

function api_(p) {
  try {
    if (!Object.prototype.hasOwnProperty.call(ACTIONS, p.action)) fail_('action');
    var action = ACTIONS[p.action];
    var me = action.role ? auth_(p.token, action.role) : null;
    var out = action.run(p, me) || {};
    out.ok = true;
    if (me) { out.ttl = me.ttl; out.role = me.role; }
    return out;
  } catch (err) {
    if (err && err.api) return err.api;
    console.error(err);
    return { ok: false, error: 'server' };
  }
}

// Stops the request and sends this error code to the portal.
function fail_(code, extra) {
  var api = extra || {};
  api.ok = false;
  api.error = code;
  throw { api: api };
}

// Only one change at a time, so two phones can't overwrite each other.
function locked_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) fail_('busy');
  try {
    return fn();
  } finally {
    SpreadsheetApp.flush();
    lock.releaseLock();
  }
}

// Runs fn once per request ID. A repeat (slow signal, double tap) gets the first answer again.
function once_(request, me, fn) {
  if (!/^[0-9a-f]{32}$/.test(String(request || ''))) fail_('invalid');
  var cache = CacheService.getScriptCache(), key = 'once_' + me.id + '_' + request;
  var before = cache.get(key);
  if (before) return JSON.parse(before);
  var out = fn();
  cache.put(key, JSON.stringify(out), SESSION_IDLE_S);
  return out;
}

function parse_(json) {
  try {
    var o = JSON.parse(json);
    if (o && typeof o === 'object') return o;
  } catch (e) { /* falls through */ }
  fail_('invalid');
}

// ---- Signing in -------------------------------------------------------------

function login_(p) {
  return locked_(function () {
    var staff = findStaff_(p.name);
    if (!staff || staff.Active !== 'Yes') fail_('login');
    checkPin_(staff, p.pin, 'login');
    var now = Date.now();
    var token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    CacheService.getScriptCache().put(sessionKey_(token),
      JSON.stringify({ id: staff['Staff ID'], since: now, pin: staff['PIN hash'] }), SESSION_IDLE_S);
    log_(person_(staff), 'Signed in');
    return { token: token, name: staff.Name, role: staff.Role, ttl: SESSION_IDLE_S };
  });
}

// Wrong tries are counted per person, so a stranger can't lock out the whole team.
// A wrong PIN stops with the error code given (or 'locked' after too many).
function checkPin_(staff, pin, code) {
  var props = PropertiesService.getScriptProperties();
  var key = 'wrong_' + staff['Staff ID'];
  var now = Date.now();
  var wrong = JSON.parse(props.getProperty(key) || 'null');
  if (!wrong || now - wrong.since >= LOCKOUT_MS) wrong = { n: 0, since: now };
  if (wrong.n >= MAX_WRONG_PINS) fail_('locked', { minutes: Math.ceil((wrong.since + LOCKOUT_MS - now) / 60000) });

  if (!sameText_(hashPin_(String(pin || ''), staff['PIN salt']), staff['PIN hash'])) {
    wrong.n++;
    if (wrong.n >= MAX_WRONG_PINS) wrong.since = now; // the full 15 minutes start at the last try
    props.setProperty(key, JSON.stringify(wrong));
    if (wrong.n < MAX_WRONG_PINS) fail_(code);
    log_(person_(staff), 'Locked out', '', MAX_WRONG_PINS + ' wrong PINs');
    fail_('locked', { minutes: LOCKOUT_MS / 60000 });
  }
  props.deleteProperty(key);
}

function logout_(p) {
  CacheService.getScriptCache().remove(sessionKey_(p.token));
}

// Checks the token, and that the person is still active with the same PIN and the right role.
function auth_(token, role) {
  if (!/^[0-9a-f]{64}$/.test(String(token || ''))) fail_('session');
  var cache = CacheService.getScriptCache();
  var key = sessionKey_(token);
  var session = JSON.parse(cache.get(key) || 'null');
  if (!session) fail_('session');
  var left = Math.floor((session.since + SESSION_MAX_MS - Date.now()) / 1000);
  var staff = rows_('Staff').filter(function (s) { return s['Staff ID'] === session.id; })[0];
  if (left < 1 || !staff || staff.Active !== 'Yes' || staff['PIN hash'] !== session.pin) {
    cache.remove(key);
    fail_('session');
  }
  if (role === 'admin' && staff.Role !== 'admin') fail_('role');
  var me = person_(staff);
  me.ttl = Math.min(SESSION_IDLE_S, left);
  cache.put(key, JSON.stringify(session), me.ttl);
  return me;
}

// Only a fingerprint of the token is kept, never the token itself.
function sessionKey_(token) {
  return 'session_' + hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token));
}

// ---- Today --------------------------------------------------------------------

// Everything for the first screen in one request, because each request takes a second or more.
function today_() {
  var now = Date.now();
  var today = Utilities.formatDate(new Date(now), TIME_ZONE, 'yyyy-MM-dd');
  var fleet = rows_('Fleet'), byId = {}, counts = {};
  fleet.forEach(function (f) {
    byId[f['Fleet ID']] = f;
    var c = counts[f.Vehicle] = counts[f.Vehicle] || {};
    c[f.Status] = (c[f.Status] || 0) + 1;
  });

  var pickups = [], requests = [];
  bookings_().forEach(function (b) {
    var item = { id: b.id, name: b.name, vehicle: b.vehicle, date: b.date, time: b.time };
    if (b.status !== 'New') item.plate = b.fleetId ? String((byId[b.fleetId] || {}).Plate || b.fleetId) : '';
    if (b.status === 'New') {
      item.received = b.received;
      requests.push(item);
    } else if (b.date === today && (b.status === 'Contacted' || b.status === 'Confirmed')) {
      item.noUnit = b.status === 'Confirmed' && !b.fleetId;
      pickups.push(item);
    } else if (b.date && b.date < today && b.status === 'Confirmed') {
      pickups.push(item); // confirmed, but nobody came: staff should call or cancel
    }
  });
  var byPickup = function (a, b) { return (a.date + a.time) < (b.date + b.time) ? -1 : 1; };
  pickups.sort(byPickup);
  requests.sort(byPickup);

  var returns = [], overdue = [];
  rows_('Rentals').forEach(function (r) {
    if (r.Status !== 'Out') return;
    var f = byId[r['Fleet ID']] || {};
    var due = isDate_(r['Due back']) ? r['Due back'].getTime() : null;
    var item = { id: String(r['Booking ID']), name: String(r.Customer), vehicle: String(f.Vehicle || ''), plate: String(f.Plate || r['Fleet ID']), due: due };
    if (due !== null && due < now) overdue.push(item);
    else if (due === null || Utilities.formatDate(new Date(due), TIME_ZONE, 'yyyy-MM-dd') === today) returns.push(item);
  });
  var byDue = function (a, b) { return a.due - b.due; };

  return {
    date: today, now: now, pickups: pickups, returns: returns.sort(byDue), overdue: overdue.sort(byDue),
    requests: requests.slice(0, 50), requestCount: requests.length, fleet: counts,
    service: withService_(readFleet_()).filter(function (f) { return f.status !== 'Out of service' && f.service.state; })
      .map(function (f) { return { id: f.id, plate: f.plate, vehicle: f.vehicle, km: f.km, due: f.service.due }; })
  };
}

// ---- Bookings -----------------------------------------------------------------

// What staff may change on a booking: field → heading in the Sheet and longest text.
var BOOKING_FIELDS = {
  status: ['Status', 20], name: ['Name', 80], phone: ['Phone / WhatsApp', 40], vehicle: ['Vehicle', 80],
  date: ['Date', 10], time: ['Time', 5], returnDate: ['Return date', 10], returnTime: ['Return time', 5],
  staffNotes: ['Staff notes', 1000], fleetId: ['Fleet ID', 30],
  villa: ['Villa', 60], rate: ['Daily rate', 7], deposit: ['Deposit', 20]
};
var OPEN_STATUSES = ['New', 'Contacted', 'Confirmed', 'Picked up'];
// "Picked up" and "Returned" are set by check-out and check-in, so no rental skips its record.
var STAFF_STATUSES = ['New', 'Contacted', 'Confirmed', 'Cancelled'];
var SOURCES = ['Walk-in', 'Phone', 'WhatsApp'];
var RECENT_DAYS = 30;

// Normally: everything open, plus the last 30 days. With older=1: a search through all bookings.
function listBookings_(p) {
  var all = bookings_(), plates = plates_(), found;
  all.forEach(function (b) { b.plate = plates[b.fleetId] || ''; });
  if (p.older) {
    found = all.filter(function (b) { return matches_(b, p); });
  } else {
    var since = Date.now() - RECENT_DAYS * 86400000;
    var day = Utilities.formatDate(new Date(since), TIME_ZONE, 'yyyy-MM-dd');
    found = all.filter(function (b) {
      return OPEN_STATUSES.indexOf(b.status) > -1 || b.date >= day || b.received >= since;
    });
  }
  found.sort(function (a, b) { return (a.date + a.time) > (b.date + b.time) ? -1 : 1; });
  return { bookings: found.slice(0, 300), more: found.length > 300 || (!p.older && found.length < all.length), settings: settings_() };
}

// Same rules as matches() in staff.js.
function matches_(b, p) {
  if (p.status && p.status.split(',').indexOf(b.status) < 0) return false;
  if (p.from && !(b.date >= p.from)) return false;
  if (p.to && !(b.date && b.date <= p.to)) return false;
  var q = String(p.q || '').trim().toLowerCase();
  if (!q) return true;
  var digits = q.replace(/\D/g, '').replace(/^0+/, '');
  return [b.name, b.phone, b.vehicle, b.plate, b.notes, b.staffNotes, b.villa, b.id].join('\n').toLowerCase().indexOf(q) > -1 ||
    (digits.length > 3 && b.phone.replace(/\D/g, '').indexOf(digits) > -1);
}

function getBooking_(p) {
  var b = withPlate_(findBooking_(bookings_(), p.id));
  var out = { booking: b };
  if (STAFF_STATUSES.indexOf(b.status) < 0) out.rental = rentalInfo_(rentalOf_(b.id));
  if (b.status !== 'New') {
    out.money = moneyOf_(b.id);
    out.money.total = expected_(b, rentalOf_(b.id));
  }
  return out;
}

function findBooking_(list, id) {
  var b = list.filter(function (x) { return x.id && x.id === id; })[0];
  if (!b) fail_('gone');
  return b;
}

// changes = { field: new value }, was = { field: the value that phone was showing }.
// If someone else changed the same field in between, nothing is saved and the portal is told.
function updateBooking_(p, me) {
  var changes = parse_(p.changes), was = parse_(p.was);
  return locked_(function () {
    var b = findBooking_(readBookings_(), p.id);
    var d = compare_(b, changes, was, BOOKING_FIELDS, 'booking'), next = d.next, done = d.done;
    if (!done.length && p.paid !== 'Yes') return { booking: withPlate_(b) };
    // A vehicle that is out can still be kept longer. After its return only the notes can change.
    if (STAFF_STATUSES.indexOf(b.status) < 0) {
      var allowed = b.status === 'Picked up' ? ['staffNotes', 'returnDate', 'returnTime', 'rate', 'villa'] : ['staffNotes', 'villa'];
      if (Object.keys(BOOKING_FIELDS).some(function (k) { return next[k] !== b[k] && allowed.indexOf(k) < 0; })) fail_('closed');
      if (next.returnDate !== b.returnDate || next.returnTime !== b.returnTime) changeDue_(next);
    }
    if (next.status !== b.status && STAFF_STATUSES.indexOf(next.status) < 0) fail_('invalid');
    if (STAFF_STATUSES.indexOf(b.status) > -1 && (done.length > 1 || (next.staffNotes === b.staffNotes && next.status !== 'Cancelled'))) {
      checkBooking_(next);
      if (next.status === 'Confirmed' && next.fleetId) checkFree_(next, readBookings_());
    }
    if (p.paid === 'Yes') {
      if (next.status === 'New' || next.status === 'Cancelled') fail_('not_confirmed_pay');
      paymentsReady_();
      if (expected_(next, rentalOf_(next.id)) === null) fail_('no_rate');
    }
    if (done.length) {
      setCells_('Bookings', b.row, d.cells);
      log_(me, 'Booking changed', b.id + ' ' + next.name, done.join('; '));
    }
    if (p.paid === 'Yes') payRest_(me, next, 'Paid when confirmed');
    next.wa = waNumber_(next.phone);
    return { booking: withPlate_(next) };
  });
}

// A walk-in or phone booking made by staff. "request" makes a repeated tap or retry harmless.
function createBooking_(p, me) {
  return locked_(function () {
    return once_(p.request, me, function () {
      var b = {};
      Object.keys(BOOKING_FIELDS).forEach(function (field) {
        b[field] = String(p[field] == null ? '' : p[field]).trim().slice(0, BOOKING_FIELDS[field][1]);
      });
      if (!b.status) b.status = 'Confirmed';
      var source = p.source ? String(p.source) : 'Staff';
      if (STAFF_STATUSES.indexOf(b.status) < 0 || (source !== 'Staff' && SOURCES.indexOf(source) < 0)) fail_('invalid');
      if (['', 'Yes', 'No'].indexOf(String(p.paid || '')) < 0) fail_('invalid');
      if (!b.name || !b.phone || !b.vehicle || !b.date) fail_('missing');
      checkBooking_(b);
      if (b.status === 'Confirmed' && b.fleetId) checkFree_(b, readBookings_());
      if (p.paid === 'Yes') {
        paymentsReady_();
        if (expected_(b, null) === null) fail_('no_rate');
      }
      b.id = newBookingId_();
      var record = { Received: new Date(), 'Booking ID': b.id, 'Sent from': source };
      Object.keys(BOOKING_FIELDS).forEach(function (field) { record[BOOKING_FIELDS[field][0]] = cell_(field, b[field], BOOKING_FIELDS[field][1]); });
      append_('Bookings', record);
      log_(me, 'Booking added', b.id + ' ' + b.name, [source, b.vehicle, b.date + (b.time ? ' ' + b.time : ''), b.villa, b.rate && 'rate ' + b.rate, b.deposit && 'deposit ' + b.deposit].filter(Boolean).join('; '), p.request);
      if (p.paid === 'Yes') payRest_(me, b, 'Paid when booked');
      return { id: b.id };
    });
  });
}

function checkBooking_(b) {
  [b.date, b.returnDate].forEach(function (d) { if (d && !realDate_(d)) fail_('invalid'); });
  [b.time, b.returnTime].forEach(function (t) { if (t && !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) fail_('invalid'); });
  if (!b.name || !b.phone) fail_('missing');
  if (b.status === 'Confirmed' && (!b.vehicle || !b.date || !b.returnDate)) fail_('return_date');
  if (b.returnDate && b.date && (b.returnDate + (b.returnTime || '24')) <= (b.date + b.time)) fail_('return_early');
  if (b.rate && !/^[1-9]\d{0,6}$/.test(b.rate)) fail_('invalid');
  if (b.deposit && DEPOSITS.indexOf(b.deposit) < 0) fail_('invalid');
  // The plate can be chosen later (at check-out), so a car booking doesn't need it now.
}

// Compares the wanted changes with the Sheet. Returns { next, cells to write, done (for the Log) }.
// Stops if someone else changed one of the same fields since that phone loaded them.
function compare_(current, changes, was, fields, kind) {
  var out = { next: JSON.parse(JSON.stringify(current)), cells: {}, done: [] };
  Object.keys(changes).forEach(function (field) {
    if (!Object.prototype.hasOwnProperty.call(fields, field)) fail_('invalid');
    var heading = fields[field][0], before = String(current[field]);
    var value = String(changes[field] == null ? '' : changes[field]).trim().slice(0, fields[field][1]);
    if (value === before) return;                         // already saved (a repeat after a lost reply)
    if (before !== String(was[field] == null ? '' : was[field])) {
      var latest = {};
      latest[kind] = kind === 'booking' ? withPlate_(current) : current;
      fail_('changed', latest);
    }
    out.next[field] = value;
    out.cells[heading] = cell_(field, value, fields[field][1]);
    out.done.push(/[Nn]otes$/.test(field) ? heading + ' changed' : heading + ': ' + (before || '–') + ' → ' + (value || '–'));
  });
  return out;
}

function realDate_(d) {
  if (!/^\d{4}-\d\d-\d\d$/.test(d)) return false;
  var x = new Date(d + 'T00:00:00Z');
  return !isNaN(x.getTime()) && x.toISOString().slice(0, 10) === d;
}

// Dates stay real dates in the Sheet. Everything else is written as plain text, so a phone number
// keeps its first 0 and a note like "1/2" doesn't turn into a date.
function cell_(field, value, max) {
  var s = clean_(value, max);
  if (!s || s.charAt(0) === "'" || field === 'date' || field === 'returnDate' || field === 'status') return s;
  return "'" + s;
}

// Every booking with a Booking ID. Website bookings get theirs the first time the portal reads them.
function bookings_() {
  var list = readBookings_(), seen = {};
  var bad = list.some(function (b) { var again = !b.id || seen[b.id]; seen[b.id] = true; return again; });
  if (!bad) return list;
  return locked_(function () {
    var sheet = getSheet_(), used = {};
    var col = headings_(sheet).indexOf('Booking ID') + 1;
    var range = sheet.getRange(2, col, sheet.getLastRow() - 1, 1), ids = range.getValues();
    readBookings_().forEach(function (b) {
      if (!b.id || used[b.id]) ids[b.row - 2][0] = newBookingId_(); // missing, or a row someone copied
      used[b.id] = true;
    });
    range.setValues(ids);
    return readBookings_();
  });
}

function newBookingId_() {
  return 'B' + Utilities.getUuid().slice(0, 8).toUpperCase();
}

// Dates come out as yyyy-MM-dd and times as HH:mm ('' if empty or unreadable).
// Google Sheets turns dates and times into its own values, so times are read as they are shown.
function readBookings_() {
  var sheet = getSheet_();
  var zone = sheet.getParent().getSpreadsheetTimeZone();
  var range = sheet.getDataRange();
  var values = range.getValues(), shown = range.getDisplayValues();
  var col = {};
  values[0].forEach(function (h, i) { col[h] = i; });
  HEADERS.forEach(function (h) { if (col[h] === undefined) fail_('sheet'); });
  var list = [];
  for (var i = 1; i < values.length; i++) {
    var v = values[i];
    if (v[col.Name] === '' && v[col['Phone / WhatsApp']] === '') continue;
    var text = function (h) { return isDate_(v[col[h]]) ? shown[i][col[h]] : String(v[col[h]]); };
    var ymd = function (h) {
      var d = v[col[h]];
      return isDate_(d) ? Utilities.formatDate(d, zone, 'yyyy-MM-dd') : (realDate_(String(d)) ? d : '');
    };
    var phone = text('Phone / WhatsApp').trim();
    if (/^[689]\d{8}$/.test(phone)) phone = '0' + phone;   // the Sheet dropped the 0 of a Thai mobile number
    var from = text('Sent from');
    list.push({
      row: i + 1, id: text('Booking ID'), status: text('Status') || 'New', name: text('Name').trim(), phone: phone,
      wa: waNumber_(phone), vehicle: text('Vehicle').trim(), date: ymd('Date'), time: time24_(shown[i][col.Time]),
      returnDate: ymd('Return date'), returnTime: time24_(shown[i][col['Return time']]),
      fleetId: text('Fleet ID'), notes: text('Notes'), staffNotes: text('Staff notes').trim(), language: text('Language'),
      villa: text('Villa').trim(), rate: text('Daily rate').replace(/[^\d]/g, ''), deposit: text('Deposit'),
      source: /^https?:/.test(from) ? 'Website' : from,
      received: isDate_(v[col.Received]) ? v[col.Received].getTime() : null
    });
  }
  return list;
}

// ---- Fleet --------------------------------------------------------------------

var FLEET_FIELDS = { plate: ['Plate', 20], status: ['Status', 20], km: ['Km', 7], notes: ['Notes', 500] };
// "Rented" is set by check-out and check-in.
var ADMIN_FLEET_STATUSES = ['Available', 'Maintenance', 'Out of service'];

// All vehicles, and when each one is taken (from about a month ago onwards).
function fleet_() {
  var since = Utilities.formatDate(new Date(Date.now() - 62 * 86400000), TIME_ZONE, 'yyyy-MM-dd');
  return { vehicles: withService_(readFleet_()), busy: busy_(bookings_()).filter(function (x) { return x.to >= since; }), settings: settings_() };
}

function readFleet_() {
  return rows_('Fleet').map(function (f) {
    return {
      row: f._row, id: String(f['Fleet ID']), vehicle: String(f.Vehicle), plate: String(f.Plate).trim(),
      status: String(f.Status), km: String(f.Km), notes: String(f.Notes).trim()
    };
  });
}

// When vehicles are taken: confirmed bookings and vehicles that are out, as 'yyyy-MM-ddTHH:mm' texts.
// A vehicle that is late stays taken until the end of today.
function busy_(bookings) {
  var tonight = Utilities.formatDate(new Date(), TIME_ZONE, 'yyyy-MM-dd') + 'T24:00';
  return bookings.filter(function (b) {
    return b.fleetId && b.date && (b.status === 'Confirmed' || b.status === 'Picked up');
  }).map(function (b) {
    return busyOne_(b, tonight);
  });
}

// From and to as 'yyyy-MM-ddTHH:mm'. Without times a vehicle changes hands at midday, so one rental can end
// and the next begin on the same day. Same as span() in staff.js.
function busyOne_(b, tonight) {
  var from = b.date + 'T' + (b.time || '12:00');
  var to = !b.returnDate ? b.date + 'T24:00' : b.returnDate + 'T' + (b.returnTime || (b.returnDate === b.date ? '24:00' : '12:00'));
  if (b.status === 'Picked up' && to < tonight) to = tonight;
  return { fleetId: b.fleetId, bookingId: b.id, name: b.name, status: b.status, from: from, to: to };
}

// Refuses a confirmed booking if its vehicle is unknown, out of service or already taken then.
// Must run inside locked_, so two phones can't take the same vehicle at the same moment.
function checkFree_(b, bookings) {
  var unit = readFleet_().filter(function (f) { return f.id === b.fleetId; })[0];
  if (!unit || unit.status === 'Out of service') fail_('unit');
  var mine = busy_([b])[0];
  var clash = busy_(bookings).filter(function (x) {
    return x.fleetId === b.fleetId && x.bookingId !== b.id && x.from < mine.to && mine.from < x.to;
  })[0];
  if (clash) fail_('taken', { by: clash.name });
}

// ---- Check-out -----------------------------------------------------------------

var FUEL = ['Full', '3/4', '1/2', '1/4', 'Empty'];
var DEPOSITS = ['Cash', 'Passport held', 'None'];
var MAX_PHOTOS = 6;
var MAX_PHOTO_CHARS = 2000000; // about 1.5 MB; the portal makes photos much smaller before sending

function checkOut_(p, me) {
  // Looked up first, because Google Drive and the website are slow and others would have to wait.
  var photos = photoFiles_(p.photos, p.id, 'out'), prices = prices_();
  return locked_(function () {
    return once_(p.request, me, function () {
      var bookings = readBookings_(), b = findBooking_(bookings, p.id);
      if (b.status === 'Picked up' || b.status === 'Returned') fail_('already_out');
      if (b.status !== 'Confirmed') fail_('not_confirmed');

      var unit = readFleet_().filter(function (f) { return f.id === p.fleetId; })[0];
      if (!unit) fail_('unit');
      if (unit.status === 'Rented' || rows_('Rentals').some(function (r) { return r['Fleet ID'] === unit.id && r.Status === 'Out'; })) fail_('is_out');
      if (unit.status !== 'Available') fail_('not_ready');

      var helmets = String(p.helmets || ''), km = String(p.km || '');
      var depositType = String(p.depositType || b.deposit || 'None');
      var amount = depositType === 'Cash' ? String(p.depositAmount || depositFor_(unit.vehicle, prices) || '') : String(p.depositAmount || '');
      if (!km) fail_('missing');
      if (!/^\d{1,7}$/.test(km) || FUEL.indexOf(p.fuel) < 0 || !/^[0-4]?$/.test(helmets)) fail_('invalid');
      if (DEPOSITS.indexOf(depositType) < 0) fail_('invalid');
      if (depositType === 'Cash' ? !/^[1-9]\d{0,6}$/.test(amount) : amount !== '') fail_(depositType === 'Cash' && !amount ? 'deposit_amount' : 'invalid');
      checkKm_(Number(km), unit.km, p.kmOk);

      var now = new Date(), today = Utilities.formatDate(now, TIME_ZONE, 'yyyy-MM-dd'), clock = Utilities.formatDate(now, TIME_ZONE, 'HH:mm');
      b.fleetId = unit.id;
      b.returnDate = String(p.returnDate || b.returnDate || '');
      // Without a time, it is due back at the time of day it went out (a same-day rental: by the evening).
      b.returnTime = String(p.returnTime || (b.returnDate === today ? '23:59' : clock));
      if (!b.returnDate) fail_('missing');
      var cells = { Status: 'Picked up', 'Fleet ID': cell_('fleetId', unit.id, 30), 'Return date': b.returnDate, 'Return time': cell_('returnTime', b.returnTime, 5) };
      if (b.date !== today || !b.time) { // the calendar shows when it really went out
        b.date = cells.Date = today;
        b.time = clock;
        cells.Time = cell_('time', b.time, 5);
      }
      if (b.deposit !== depositType) cells.Deposit = depositType;
      checkBooking_(b);
      var due = dueDate_(b);
      if (due <= now) fail_('return_early');
      checkFree_(b, bookings);

      var rental = {
        'Rental ID': 'R' + Utilities.getUuid().slice(0, 8).toUpperCase(), 'Booking ID': b.id, 'Fleet ID': cell_('fleetId', unit.id, 30), Status: 'Out',
        Customer: cell_('name', b.name, 80), Phone: cell_('phone', b.phone, 40), 'Out at': now, 'Due back': due,
        'Km out': Number(km), 'Fuel out': cell_('fuel', p.fuel, 10), Helmets: helmets === '' ? '' : Number(helmets),
        'Deposit type': depositType, 'Deposit amount': amount ? Number(amount) : '',
        'Photos out': photos.map(photoLink_).join('\n'), 'Out by': clean_(me.name, 40),
        Rates: b.rate ? 'daily ' + b.rate : ratesText_(prices && prices[unit.vehicle]) // today's prices also count if they change before the return
      };
      paymentsReady_();
      append_('Rentals', rental);
      if (amount) pay_(me, b.id, rental['Rental ID'], 'In', 'Cash', 'Deposit', Number(amount), 'Check-out');
      setCells_('Bookings', b.row, cells);
      setCells_('Fleet', unit.row, { Status: 'Rented', Km: Number(km) });
      log_(me, 'Checked out', b.id + ' ' + b.name, unit.id + ' ' + unit.plate + '; km ' + km + '; due ' + b.returnDate + ' ' + b.returnTime +
        '; deposit: ' + depositType + (amount ? ' ' + amount : '') + '; photos: ' + photos.length, p.request);
      return { id: b.id };
    });
  });
}

// A km reading below the last one, or far above it, is usually a typing mistake. Staff can insist (kmOk).
function checkKm_(km, last, ok) {
  if (ok !== '1' && last !== '' && (km < Number(last) || km > Number(last) + 5000)) fail_('km_odd', { last: Number(last) });
}

function dueDate_(b) {
  return new Date(b.returnDate + 'T' + (b.returnTime || '23:59') + ':00+07:00');
}

// The customer keeps the vehicle longer (or brings it back sooner).
function changeDue_(b) {
  checkBooking_(b);
  if (!b.returnDate || !b.returnTime) fail_('missing');
  checkFree_(b, readBookings_());
  var r = rentalOf_(b.id);
  if (r) setCells_('Rentals', r._row, { 'Due back': dueDate_(b) });
}

function rentalOf_(bookingId) {
  return rows_('Rentals').filter(function (r) { return r['Booking ID'] === bookingId; }).pop();
}

function rentalInfo_(r) {
  if (!r) return null;
  var time = function (v) { return isDate_(v) ? v.getTime() : null; };
  return {
    id: r['Rental ID'], outAt: time(r['Out at']), due: time(r['Due back']), outBy: String(r['Out by']), kmOut: String(r['Km out']),
    fuelOut: isDate_(r['Fuel out']) ? '' : String(r['Fuel out']), helmets: String(r.Helmets),
    depositType: String(r['Deposit type']), depositAmount: String(r['Deposit amount']), photosOut: photoIds_(r['Photos out']),
    backAt: time(r['Back at']), inBy: String(r['In by']), kmIn: String(r['Km in']), fuelIn: isDate_(r['Fuel in']) ? '' : String(r['Fuel in']),
    damage: String(r.Damage), photosIn: photoIds_(r['Photos in']), extra: String(r['Extra charges']), extraReason: String(r['Extra reason']),
    depositReturned: String(r['Deposit returned']), days: String(r.Days || ''), daysReason: String(r['Days reason'] || ''), total: String(r.Total)
  };
}

// ---- Check-in and the rental total ------------------------------------------------

var GRACE_MS = 2 * 60 * 60 * 1000; // a return up to 2 hours late is free
var DAY_MS = 24 * 60 * 60 * 1000;

// { nmax: { day, week, month }, … } from the website. Keeps the last good copy in case the site can't be
// reached. Returns null if there has never been one.
function prices_() {
  var cache = CacheService.getScriptCache(), props = PropertiesService.getScriptProperties();
  var text = cache.get('prices');
  if (!text) {
    try {
      var r = UrlFetchApp.fetch(PRICES_URL, { muteHttpExceptions: true });
      if (r.getResponseCode() === 200 && cleanPrices_(r.getContentText())) {
        text = r.getContentText();
        cache.put('prices', text, 600);
        props.setProperty('PRICES', text);
      }
    } catch (e) { console.error(e); }
  }
  return cleanPrices_(text || props.getProperty('PRICES'));
}

function cleanPrices_(text) {
  try {
    var raw = JSON.parse(text), out = {}, any = false;
    Object.keys(raw).forEach(function (id) {
      var n = function (v) { var x = Math.round(Number(String(v).replace(/[^\d.]/g, ''))); return x > 0 ? x : 0; };
      out[id] = { day: n(raw[id].day), week: n(raw[id].week), month: n(raw[id].month), type: /^(two|four)$/.test(raw[id].type) ? raw[id].type : '' };
      any = true;
    });
    return any ? out : null;
  } catch (e) { return null; }
}

// Rates are kept in the Rentals tab as "day 500, week 3000, month 9000".
function ratesText_(r) {
  return r && r.day ? 'day ' + r.day + ', week ' + r.week + ', month ' + r.month : '';
}

function ratesOf_(rental, unit) {
  var m = /^day (\d+), week (\d+), month (\d+)$/.exec(String(rental.Rates || ''));
  if (m) return { day: Number(m[1]), week: Number(m[2]), month: Number(m[3]) };
  var now = prices_();
  var r = now && unit && now[unit.vehicle];
  return r && r.day ? r : null;
}

// The cheapest mix of months (30 days), weeks and days that covers this many days. Same as priceFor() in staff.js.
function priceFor_(days, rates) {
  var best = null;
  for (var m = 0; m <= (rates.month ? Math.ceil(days / 30) : 0); m++) {
    var afterMonths = Math.max(0, days - m * 30);
    for (var w = 0; w <= (rates.week ? Math.ceil(afterMonths / 7) : 0); w++) {
      var d = Math.max(0, afterMonths - w * 7);
      var total = m * rates.month + w * rates.week + d * rates.day;
      if (!best || total < best.total) best = { total: total, months: m, weeks: w, days: d };
    }
  }
  return best;
}

// Days to charge: the agreed time, plus a day for each day (or part of one) after the 2 free hours.
// Coming back early doesn't make it cheaper; staff can change the days and say why.
function daysFor_(outAt, due, back) {
  var agreed = Math.max(1, Math.ceil((due - outAt - GRACE_MS) / DAY_MS));
  var late = back > due + GRACE_MS ? Math.ceil((back - due - GRACE_MS) / DAY_MS) : 0;
  return { agreed: agreed, late: late, days: agreed + late };
}

function openRental_(id) {
  var b = findBooking_(readBookings_(), id);
  if (b.status === 'Returned') fail_('already_in');
  var r = rentalOf_(id);
  if (b.status !== 'Picked up' || !r || !isDate_(r['Out at']) || !isDate_(r['Due back'])) fail_('no_rental');
  var unit = readFleet_().filter(function (f) { return f.id === r['Fleet ID']; })[0];
  var rate = rateOf_(b, r), rates = rate ? null : ratesOf_(r, unit);
  if (!rate && !rates) fail_('prices');
  return { booking: b, rental: r, unit: unit, rate: rate, rates: rates };
}

// The daily price agreed with the customer: on the booking, or kept with the rental at check-out.
function rateOf_(b, r) {
  var m = /^daily (\d+)$/.exec(String(r && r.Rates || ''));
  return Number(b.rate) || (m ? Number(m[1]) : 0);
}

// What the rental costs for this many days: the agreed daily price, or else the website's cheapest mix.
function priceOf_(days, o) {
  return o.rate ? days * o.rate : priceFor_(days, o.rates).total;
}

// What check-in shows before anything is saved.
function quote_(p) {
  var o = openRental_(String(p.id || '')), now = Date.now();
  var q = daysFor_(o.rental['Out at'].getTime(), o.rental['Due back'].getTime(), now);
  q.rates = o.rates;
  q.rate = o.rate;
  q.lateMinutes = Math.max(0, Math.floor((now - o.rental['Due back'].getTime()) / 60000));
  q.paid = moneyOf_(o.booking.id).paid;
  return { quote: q, booking: withPlate_(o.booking), rental: rentalInfo_(o.rental) };
}

function checkIn_(p, me) {
  var photos = photoFiles_(p.photos, p.id, 'in');
  prices_(); // fills the cache before others have to wait
  return locked_(function () {
    return once_(p.request, me, function () {
      var o = openRental_(String(p.id || '')), b = o.booking, r = o.rental, now = new Date();
      var km = String(p.km || ''), damage = clean_(p.damage, 500), after = p.after;
      var extra = String(p.extra || '0'), extraReason = clean_(p.extraReason, 200), daysReason = clean_(p.daysReason, 200);
      if (!km) fail_('missing');
      if (!/^\d{1,7}$/.test(km) || FUEL.indexOf(p.fuel) < 0 || !/^\d{1,7}$/.test(extra) || !/^[1-9]\d{0,2}$/.test(String(p.days || ''))) fail_('invalid');
      if (['Available', 'Maintenance'].indexOf(after) < 0) fail_('invalid');
      var hasDeposit = r['Deposit type'] === 'Cash' || r['Deposit type'] === 'Passport held';
      if (hasDeposit ? ['Yes', 'No'].indexOf(p.depositReturned) < 0 : p.depositReturned) fail_('invalid');
      checkKm_(Number(km), String(r['Km out']), p.kmOk);

      var q = daysFor_(r['Out at'].getTime(), r['Due back'].getTime(), now.getTime()), days = Number(p.days);
      if (Number(extra) && !extraReason) fail_('reason');
      var total = priceOf_(days, o) + Number(extra);
      // The phone must have shown this same total, or the customer was told something else.
      if (String(p.suggested) !== String(q.days) || String(p.total) !== String(total)) fail_('total');
      if (days !== q.days && !daysReason) fail_('reason');
      paymentsReady_();
      // A cash deposit goes back out of the drawer, less any part that was given back earlier.
      var money = moneyOf_(b.id), back = 0;
      if (r['Deposit type'] === 'Cash' && p.depositReturned === 'Yes') {
        back = money.list.some(function (x) { return x.purpose === 'Deposit'; }) ? money.held : Number(r['Deposit amount']) || 0;
      }

      setCells_('Rentals', r._row, {
        'Back at': now, 'Km in': Number(km), 'Fuel in': cell_('fuel', p.fuel, 10), Damage: cell_('damage', damage, 500),
        'Photos in': photos.map(photoLink_).join('\n'), 'Extra charges': Number(extra), 'Extra reason': cell_('reason', extraReason, 200),
        'Deposit returned': p.depositReturned || '', Rates: o.rate ? 'daily ' + o.rate : ratesText_(o.rates), Days: days,
        'Days reason': days === q.days ? '' : cell_('reason', daysReason, 200), Total: total, 'In by': clean_(me.name, 40), Status: 'Returned'
      });
      if (o.unit) setCells_('Fleet', o.unit.row, { Status: after, Km: Number(km) });
      setCells_('Bookings', b.row, { Status: 'Returned' });
      if (back > 0) pay_(me, b.id, r['Rental ID'], 'Out', 'Cash', 'Deposit', back, 'Check-in');
      log_(me, 'Checked in', b.id + ' ' + b.name, (o.unit ? o.unit.id + ' ' + o.unit.plate : r['Fleet ID']) + '; km ' + km + '; days ' + days +
        (days === q.days ? '' : ' instead of ' + q.days + ' (' + daysReason + ')') + '; extra ' + extra + (extraReason ? ' (' + extraReason + ')' : '') +
        '; total ' + total + '; deposit returned: ' + (p.depositReturned || 'no deposit') + (damage ? '; damage: ' + damage : '') +
        '; photos: ' + photos.length + '; vehicle: ' + after, p.request);
      return { id: b.id, total: total };
    });
  });
}

// ---- Payments -------------------------------------------------------------------
// Payments are only ever added. A mistake is put right with a second payment the other way, so the
// cash total of a day never changes without a trace.

var METHODS = ['Cash', 'Transfer', 'Card'];

// Stops before anything is saved if the Payments tab misses a heading (run KohRide → Set up).
function paymentsReady_() {
  var heads = headings_(tab_('Payments'));
  if (TABS.Payments.some(function (h) { return heads.indexOf(h) < 0; })) fail_('sheet');
}

function pay_(me, bookingId, rentalId, direction, method, purpose, amount, note) {
  append_('Payments', {
    'Payment ID': 'P' + Utilities.getUuid().slice(0, 8).toUpperCase(), When: new Date(), 'Rental ID': rentalId || '', 'Booking ID': bookingId,
    Direction: direction, Method: method, For: purpose, Amount: amount, Note: cell_('note', note, 200), Staff: clean_(me.name, 40)
  });
}

function readPayments_() {
  return rows_('Payments').map(function (r) {
    return {
      id: String(r['Payment ID']), when: isDate_(r.When) ? r.When.getTime() : null, booking: String(r['Booking ID'] || ''), direction: String(r.Direction),
      method: String(r.Method), purpose: String(r.For || 'Rental'), amount: Number(r.Amount) || 0, note: String(r.Note), by: String(r.Staff)
    };
  });
}

// One booking's payments: what was paid for the rental, and how much deposit we hold.
function moneyOf_(bookingId) {
  var money = { paid: 0, held: 0 };
  money.list = readPayments_().filter(function (p) { return p.booking === bookingId; });
  money.list.forEach(function (p) {
    money[p.purpose === 'Deposit' ? 'held' : 'paid'] += p.direction === 'Out' ? -p.amount : p.amount;
  });
  return money;
}

// What the rental costs so far: the total after the return; while it is out, the agreed days plus any
// late days until now; before that, days × the daily price. null if that can't be known yet.
function expected_(b, r) {
  if (b.status === 'Cancelled') return null;
  if (r && r.Status === 'Returned' && r.Total !== '') return Number(r.Total) || 0;
  var rate = Number(b.rate);
  if (r && r.Status === 'Out' && isDate_(r['Out at']) && isDate_(r['Due back'])) {
    rate = rate || rateOf_(b, r);
    return rate ? daysFor_(r['Out at'].getTime(), r['Due back'].getTime(), Date.now()).days * rate : null;
  }
  if (!rate || !b.date || !b.returnDate) return null;
  return nights_(b.date, b.returnDate) * rate;
}

// Days between two dates, at least one (a same-day rental is a day).
function nights_(from, to) {
  return Math.max(1, Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / DAY_MS));
}

// Records the rest of what the rental costs so far as paid in cash. Must run inside locked_.
function payRest_(me, b, note) {
  var r = rentalOf_(b.id), total = expected_(b, r);
  if (total === null) fail_('no_rate');
  var rest = total - moneyOf_(b.id).paid;
  if (rest <= 0) return 0;
  pay_(me, b.id, r && r['Rental ID'], 'In', 'Cash', 'Rental', rest, note);
  log_(me, 'Payment in', b.id + ' ' + b.name, rest + ' Cash, Rental (' + note + ')');
  return rest;
}

// The "Paid" button: the customer paid what the phone showed as still owed.
function markPaid_(p, me) {
  return locked_(function () {
    return once_(p.request, me, function () {
      var b = findBooking_(readBookings_(), p.id);
      if (b.status === 'New' || b.status === 'Cancelled') fail_('not_confirmed_pay');
      paymentsReady_();
      var total = expected_(b, rentalOf_(b.id));
      if (total === null) fail_('no_rate');
      var rest = total - moneyOf_(b.id).paid;
      if (rest <= 0) fail_('paid_already');
      if (String(p.amount) !== String(rest)) fail_('owed_changed', { last: rest }); // a late day began meanwhile
      payRest_(me, b, 'Paid');
      return { paid: rest };
    });
  });
}

function addPayment_(p, me) {
  return locked_(function () {
    return once_(p.request, me, function () {
      var b = findBooking_(readBookings_(), p.id), amount = String(p.amount || ''), note = clean_(p.note, 200);
      if (b.status === 'New') fail_('not_confirmed_pay');
      if (!/^[1-9]\d{0,6}$/.test(amount) || ['In', 'Out'].indexOf(p.direction) < 0 || METHODS.indexOf(p.method) < 0 || ['Rental', 'Deposit'].indexOf(p.purpose) < 0) fail_('invalid');
      paymentsReady_();
      if (p.direction === 'Out') {
        var money = moneyOf_(b.id), most = p.purpose === 'Deposit' ? money.held : money.paid;
        if (Number(amount) > most) fail_('too_much', { last: Math.max(0, most) }); // can't give back more than we got
        if (p.purpose === 'Rental' && !note) fail_('reason');
      }
      var rental = rentalOf_(b.id);
      pay_(me, b.id, rental && rental['Rental ID'], p.direction, p.method, p.purpose, Number(amount), note);
      log_(me, p.direction === 'In' ? 'Payment in' : 'Payment out', b.id + ' ' + b.name, amount + ' ' + p.method + ', ' + p.purpose + (note ? ' (' + note + ')' : ''), p.request);
      return { saved: [p.direction, p.method, p.purpose, amount].join() };
    });
  });
}

// Everything paid in and out on one day, for closing the shift.
function dayCash_(p, me) {
  var now = Date.now(), ymd = function (ms) { return Utilities.formatDate(new Date(ms), TIME_ZONE, 'yyyy-MM-dd'); };
  var today = ymd(now), yesterday = ymd(now - DAY_MS), date = String(p.date || today);
  if (!realDate_(date)) fail_('invalid');
  if (me.role !== 'admin' && date !== today && date !== yesterday) fail_('role');
  var names = {}, totals = {};
  METHODS.forEach(function (m) { totals[m] = { In: 0, Out: 0 }; });
  var list = readPayments_().filter(function (x) { return x.when !== null && ymd(x.when) === date; });
  if (list.length) readBookings_().forEach(function (b) { names[b.id] = b.name; });
  list.forEach(function (x) {
    x.name = names[x.booking] || '';
    if (totals[x.method] && totals[x.method][x.direction] !== undefined) totals[x.method][x.direction] += x.amount;
  });
  return { date: date, today: today, totals: totals, list: list.sort(function (a, b) { return b.when - a.when; }) };
}

// ---- Villas and the cash deposit (Admin → Villas and deposit) ----------------------

// { villas: ['Villa 1', …], depositScooter: '2000', depositCar: '5000' }
function settings_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), out = { villas: [], depositScooter: '', depositCar: '' };
  if (ss.getSheetByName('Villas')) out.villas = rows_('Villas').map(function (v) { return String(v.Villa).trim(); }).filter(Boolean);
  if (ss.getSheetByName('Settings')) rows_('Settings').forEach(function (r) {
    var n = String(r.Value).replace(/[^\d]/g, '');
    if (r.Setting === 'Cash deposit, scooter') out.depositScooter = n;
    if (r.Setting === 'Cash deposit, car') out.depositCar = n;
  });
  return out;
}

// The cash deposit for this model: the scooter amount for two-wheelers, the car amount otherwise.
function depositFor_(model, prices) {
  var type = prices && prices[model] ? prices[model].type : '';
  if (!type) return '';
  var s = settings_();
  return type === 'two' ? s.depositScooter : s.depositCar;
}

function saveSettings_(p, me) {
  var villas = parse_(p.villas);
  if (!Array.isArray(villas) || villas.length > 30) fail_('invalid');
  villas = villas.map(function (v) { return String(v == null ? '' : v).trim().slice(0, 60); }).filter(Boolean);
  var seen = {};
  villas.forEach(function (v) { var k = nameKey_(v); if (seen[k]) fail_('villa_twice'); seen[k] = true; });
  var amounts = [String(p.depositScooter || ''), String(p.depositCar || '')];
  if (amounts.some(function (a) { return !/^([1-9]\d{0,6})?$/.test(a); })) fail_('invalid');
  return locked_(function () {
    var sheet = tab_('Villas'), last = sheet.getLastRow();
    if (last > 1) sheet.getRange(2, 1, last - 1, Math.max(1, sheet.getLastColumn())).clearContent();
    if (villas.length) sheet.getRange(2, 1, villas.length, 1).setValues(villas.map(function (v) { return [cell_('villa', v, 60)]; }));
    var set = tab_('Settings'), rows = rows_('Settings');
    [['Cash deposit, scooter', amounts[0]], ['Cash deposit, car', amounts[1]]].forEach(function (x) {
      var row = rows.filter(function (r) { return r.Setting === x[0]; })[0];
      if (row) setCells_('Settings', row._row, { Value: x[1] ? Number(x[1]) : '' });
      else append_('Settings', { Setting: x[0], Value: x[1] ? Number(x[1]) : '' });
    });
    log_(me, 'Settings changed', 'Villas and deposit', villas.length + ' villas; deposit scooter ' + (amounts[0] || '–') + ', car ' + (amounts[1] || '–'));
    return { settings: settings_() };
  });
}

// ---- Maintenance ------------------------------------------------------------------

var SERVICE_TYPES = ['Oil change', 'Tyres', 'Repair', 'Other'];
var SOON_KM = 300, SOON_DAYS = 7; // a service shows as due this long before it is

function readService_() {
  var ymd = function (v) {
    if (isDate_(v)) return Utilities.formatDate(v, tab_('Maintenance').getParent().getSpreadsheetTimeZone(), 'yyyy-MM-dd');
    return realDate_(String(v)) ? String(v) : '';
  };
  var num = function (v) { return v === '' || isNaN(Number(v)) ? '' : String(Number(v)); };
  return rows_('Maintenance').map(function (r) {
    return {
      row: r._row, id: String(r['Maintenance ID']), date: ymd(r.Date), fleetId: String(r['Fleet ID']), type: String(r.Type), km: num(r.Km),
      cost: num(r.Cost), notes: String(r.Notes), nextKm: num(r['Next due km']), nextDate: ymd(r['Next due date']), by: String(r.Staff)
    };
  });
}

// For each vehicle: the next service of each type, from the latest entry of that type.
// state: 'over' (overdue), 'soon' (due within SOON_KM or SOON_DAYS) or '' (not yet).
function withService_(fleet) {
  var today = Utilities.formatDate(new Date(), TIME_ZONE, 'yyyy-MM-dd'), soonDate = Utilities.formatDate(new Date(Date.now() + SOON_DAYS * DAY_MS), TIME_ZONE, 'yyyy-MM-dd');
  var latest = {};
  readService_().forEach(function (s) {
    var key = s.fleetId + '|' + s.type, before = latest[key];
    if (!before || s.date >= before.date) latest[key] = s;
  });
  fleet.forEach(function (f) {
    var due = [];
    Object.keys(latest).forEach(function (key) {
      var s = latest[key];
      if (s.fleetId !== f.id || (!s.nextKm && !s.nextDate)) return;
      var kmLeft = s.nextKm && f.km !== '' ? Number(s.nextKm) - Number(f.km) : null;
      var state = (kmLeft !== null && kmLeft < 0) || (s.nextDate && s.nextDate < today) ? 'over'
        : (kmLeft !== null && kmLeft <= SOON_KM) || (s.nextDate && s.nextDate <= soonDate) ? 'soon' : '';
      due.push({ type: s.type, nextKm: s.nextKm, nextDate: s.nextDate, kmLeft: kmLeft, state: state });
    });
    var rank = { over: 0, soon: 1, '': 2 };
    due.sort(function (a, b) { return rank[a.state] - rank[b.state]; });
    f.service = { state: due.length ? due[0].state : '', due: due };
  });
  return fleet;
}

function maintenance_(p) {
  var list = readService_().filter(function (s) { return s.fleetId === p.id; });
  list.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : b.row - a.row; });
  return { list: list.slice(0, 50).map(function (s) { delete s.row; return s; }) };
}

function addService_(p, me) {
  return locked_(function () {
    return once_(p.request, me, function () {
      var f = readFleet_().filter(function (x) { return x.id === p.id; })[0];
      if (!f) fail_('gone_vehicle');
      var today = Utilities.formatDate(new Date(), TIME_ZONE, 'yyyy-MM-dd'), date = String(p.date || '');
      var km = String(p.km || ''), cost = String(p.cost || ''), nextKm = String(p.nextKm || ''), nextDate = String(p.nextDate || ''), notes = clean_(p.notes, 500);
      if (!date) fail_('missing');
      if (SERVICE_TYPES.indexOf(p.type) < 0 || !realDate_(date) || date > today || !/^\d{0,7}$/.test(km) || !/^\d{0,7}$/.test(cost) || !/^\d{0,7}$/.test(nextKm)) fail_('invalid');
      if (nextDate && (!realDate_(nextDate) || nextDate <= date)) fail_('next_date');
      if (nextKm && (!km || Number(nextKm) <= Number(km))) fail_('next_km');
      if ((p.type === 'Repair' || p.type === 'Other') && !notes) fail_('reason');
      if (km && date === today) checkKm_(Number(km), f.km, p.kmOk);
      var ready = f.status === 'Maintenance' ? p.ready : '';
      if (f.status === 'Maintenance' ? ['Yes', 'No'].indexOf(ready) < 0 : p.ready) fail_('invalid');

      append_('Maintenance', {
        'Maintenance ID': 'M' + Utilities.getUuid().slice(0, 8).toUpperCase(), Date: date, 'Fleet ID': cell_('fleetId', f.id, 30), Type: p.type,
        Km: km === '' ? '' : Number(km), Cost: cost === '' ? '' : Number(cost), Notes: cell_('notes', notes, 500),
        'Next due km': nextKm === '' ? '' : Number(nextKm), 'Next due date': nextDate, Staff: clean_(me.name, 40)
      });
      var cells = {};
      if (km && (f.km === '' || Number(km) > Number(f.km))) cells.Km = Number(km);
      if (ready === 'Yes') cells.Status = 'Available';
      if (Object.keys(cells).length) setCells_('Fleet', f.row, cells);
      log_(me, 'Maintenance', f.id + ' ' + f.plate, p.type + ' on ' + date + (km ? '; km ' + km : '') + (cost ? '; cost ' + cost : '') + (notes ? '; ' + notes : '') +
        (nextKm || nextDate ? '; next: ' + [nextKm && nextKm + ' km', nextDate].filter(String).join(' or ') : '') + (ready === 'Yes' ? '; ready to rent again' : ''), p.request);
      return { id: f.id };
    });
  });
}

// ---- Admin: staff and the activity log ----------------------------------------------

function listStaff_(p, me) {
  return {
    me: me.id,
    staff: rows_('Staff').map(function (s) {
      return { id: String(s['Staff ID']), name: String(s.Name), role: s.Role === 'admin' ? 'admin' : 'staff', active: s.Active === 'Yes', created: isDate_(s.Created) ? s.Created.getTime() : null };
    }).sort(function (a, b) { return a.active !== b.active ? (a.active ? -1 : 1) : nameKey_(a.name) < nameKey_(b.name) ? -1 : 1; })
  };
}

// Adds a person (p.id empty) or changes one. A PIN is only sent when it is new; it is never logged.
// Nobody can take away their own admin rights or switch themselves off, so there is always an admin.
function saveStaff_(p, me) {
  return locked_(function () {
    return once_(p.request, me, function () {
      var name = clean_(p.name, 40).replace(/\s+/g, ' '), pin = String(p.pin || ''), all = rows_('Staff');
      var old = p.id ? all.filter(function (s) { return s['Staff ID'] === p.id; })[0] : null;
      if (p.id && !old) fail_('gone_staff');
      if (!name || (!old && !pin)) fail_('missing');
      if (['staff', 'admin'].indexOf(p.role) < 0 || ['Yes', 'No'].indexOf(p.active) < 0 || /^'/.test(name)) fail_('invalid');
      if (pin && pinProblem_(pin)) fail_('pin_weak');
      if (all.some(function (s) { return s !== old && nameKey_(s.Name) === nameKey_(name); })) fail_('name_taken');
      if (old && old['Staff ID'] === me.id && (p.role !== 'admin' || p.active !== 'Yes')) fail_('self');
      if (!old) {
        addStaff_(name, p.role, pin);
        if (p.active === 'No') setCells_('Staff', rows_('Staff').pop()._row, { Active: 'No' });
        log_(me, 'Staff added', name, p.role + (p.active === 'No' ? ', switched off' : ''), p.request);
        return { saved: true };
      }
      var done = [], cells = {};
      if (name !== old.Name) { cells.Name = name; done.push('name: ' + old.Name + ' → ' + name); }
      if (p.role !== old.Role) { cells.Role = p.role; done.push('role: ' + p.role); }
      if (p.active !== old.Active) { cells.Active = p.active; done.push(p.active === 'Yes' ? 'switched on' : 'switched off'); }
      if (Object.keys(cells).length) setCells_('Staff', old._row, cells);
      if (pin) { setPin_(old, pin); done.push('new PIN'); } // a new PIN also signs them out everywhere
      if (done.length) log_(me, 'Staff changed', name, done.join('; '), p.request);
      return { saved: true };
    });
  });
}

// Anyone can change their own PIN, which also signs them out on their other phones.
function changePin_(p, me) {
  return locked_(function () {
    var staff = rows_('Staff').filter(function (s) { return s['Staff ID'] === me.id; })[0];
    checkPin_(staff, p.old, 'old_pin');
    var pin = String(p.pin || '');
    if (pinProblem_(pin)) fail_('pin_weak');
    if (pin === String(p.old)) fail_('pin_same');
    setPin_(staff, pin);
    var token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''), cache = CacheService.getScriptCache();
    cache.remove(sessionKey_(p.token));
    cache.put(sessionKey_(token), JSON.stringify({ id: me.id, since: Date.now(), pin: rows_('Staff').filter(function (s) { return s['Staff ID'] === me.id; })[0]['PIN hash'] }), SESSION_IDLE_S);
    log_(me, 'PIN changed', me.name);
    return { token: token };
  });
}

// The Log tab, newest first, 50 at a time.
function activity_(p) {
  var who = String(p.who || ''), quiet = p.quiet === '1', from = Number(p.from) || 0;
  var list = rows_('Log').reverse().filter(function (l) {
    return (!who || l['Staff ID'] === who) && (!quiet || ['Signed in', 'Locked out'].indexOf(l.Action) < 0);
  });
  return {
    list: list.slice(from, from + 50).map(function (l) {
      return { when: isDate_(l.When) ? l.When.getTime() : null, by: String(l.Staff), action: String(l.Action), item: String(l.Item), details: String(l.Details) };
    }),
    more: list.length > from + 50
  };
}

// ---- Photos --------------------------------------------------------------------
// Saved in a private folder in the Google Drive of the person who owns this script.

function photoFolder_() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('PHOTO_FOLDER');
  if (id) {
    try {
      var found = DriveApp.getFolderById(id);
      if (!found.isTrashed()) return found;
    } catch (e) { /* deleted for good: make a new one */ }
  }
  var folder = DriveApp.createFolder('KohRide rental photos');
  props.setProperty('PHOTO_FOLDER', folder.getId());
  return folder;
}

// One photo per request, so a lost signal only costs one photo. "photo" is a random ID made by the
// phone: sending the same photo again gives back the first copy.
function uploadPhoto_(p) {
  if (!/^[0-9a-f]{32}$/.test(String(p.photo || '')) || ['out', 'in'].indexOf(p.stage) < 0) fail_('invalid');
  var data = String(p.data || '');
  if (data.length > MAX_PHOTO_CHARS) fail_('photo_big');
  findBooking_(readBookings_(), p.id);
  var name = p.id + '-' + p.stage + '-' + p.photo + '.jpg', folder = photoFolder_();
  var same = folder.getFilesByName(name);
  if (same.hasNext()) return { file: same.next().getId() };
  var bytes;
  try { bytes = Utilities.base64Decode(data); } catch (e) { fail_('invalid'); }
  if (bytes.length < 100 || (bytes[0] & 255) !== 0xFF || (bytes[1] & 255) !== 0xD8) fail_('invalid'); // not a JPEG
  return { file: folder.createFile(Utilities.newBlob(bytes, 'image/jpeg', name)).getId() };
}

// Checks that these photos were uploaded for this booking. Returns their file IDs.
function photoFiles_(json, bookingId, stage) {
  var ids = parse_(json || '[]');
  if (!Array.isArray(ids) || ids.length > MAX_PHOTOS) fail_('invalid');
  return ids.map(function (id) {
    var name = '';
    try { name = DriveApp.getFileById(String(id)).getName(); } catch (e) { /* unknown file */ }
    if (name.indexOf(bookingId + '-' + stage + '-') !== 0) fail_('photo_gone');
    return String(id);
  });
}

// Sends one photo to the portal, but only a photo that belongs to that booking's rental.
function photo_(p) {
  var r = rentalOf_(String(p.id || ''));
  if (!r || photoIds_(r['Photos out']).concat(photoIds_(r['Photos in'])).indexOf(p.file) < 0) fail_('photo_gone');
  var blob;
  try { blob = DriveApp.getFileById(p.file).getBlob(); } catch (e) { fail_('photo_gone'); }
  return { data: Utilities.base64Encode(blob.getBytes()) };
}

function photoLink_(id) {
  return 'https://drive.google.com/file/d/' + id + '/view';
}

function photoIds_(cell) {
  return (String(cell || '').match(/\/d\/[\w-]+/g) || []).map(function (x) { return x.slice(3); });
}

function addVehicle_(p, me) {
  return locked_(function () {
    return once_(p.request, me, function () {
      var type = String(p.vehicle || '');
      if (!/^[A-Za-z0-9_-]{1,24}$/.test(type)) fail_('invalid');
      var fleet = readFleet_(), last = 0;
      fleet.forEach(function (f) {
        var m = f.id.indexOf(type + '-') === 0 && /^\d+$/.exec(f.id.slice(type.length + 1));
        if (m) last = Math.max(last, Number(m[0]));
      });
      var v = { id: type + '-' + (last + 1) };
      Object.keys(FLEET_FIELDS).forEach(function (k) { v[k] = String(p[k] == null ? '' : p[k]).trim().slice(0, FLEET_FIELDS[k][1]); });
      checkVehicle_(v, fleet);
      append_('Fleet', {
        'Fleet ID': cell_('id', v.id, 30), Vehicle: cell_('vehicle', type, 24), Plate: cell_('plate', v.plate, 20),
        Status: v.status, Km: v.km === '' ? '' : Number(v.km), Notes: cell_('notes', v.notes, 500)
      });
      log_(me, 'Vehicle added', v.id + ' ' + v.plate, '', p.request);
      return { id: v.id };
    });
  });
}

function updateVehicle_(p, me) {
  var changes = parse_(p.changes), was = parse_(p.was);
  return locked_(function () {
    var fleet = readFleet_();
    var v = fleet.filter(function (f) { return f.id === p.id; })[0];
    if (!v) fail_('gone');
    var d = compare_(v, changes, was, FLEET_FIELDS, 'vehicle');
    if (!d.done.length) return { vehicle: v };
    if (d.next.status !== v.status) {
      var out = readBookings_().some(function (b) { return b.fleetId === v.id && b.status === 'Picked up'; });
      if (out) fail_('is_out');
    }
    checkVehicle_(d.next, fleet, d.next.status === v.status);
    if (d.cells.Km) d.cells.Km = Number(d.next.km);
    setCells_('Fleet', v.row, d.cells);
    log_(me, 'Vehicle changed', v.id + ' ' + d.next.plate, d.done.join('; '));
    return { vehicle: d.next };
  });
}

function checkVehicle_(v, fleet, sameStatus) {
  if (!v.plate) fail_('missing');
  if (!/^\d{0,7}$/.test(v.km) || (!sameStatus && ADMIN_FLEET_STATUSES.indexOf(v.status) < 0)) fail_('invalid');
  var key = plateKey_(v.plate);
  if (fleet.some(function (f) { return f.id !== v.id && plateKey_(f.plate) === key; })) fail_('plate');
}

function plateKey_(plate) {
  return plate.replace(/[\s-]/g, '').toUpperCase();
}

function plates_() {
  var map = {};
  readFleet_().forEach(function (f) { map[f.id] = f.plate; });
  return map;
}

function withPlate_(b) {
  b.plate = b.fleetId ? plates_()[b.fleetId] || '' : '';
  return b;
}

// Digits for a wa.me link, with country code. Numbers without one are taken as Thai. '' if unusable.
function waNumber_(phone) {
  var s = String(phone).replace(/[^\d+]/g, '');
  var digits = s.replace(/\D/g, '');
  if (digits.indexOf('00') === 0) digits = digits.slice(2);
  else if (s.charAt(0) !== '+' && /^0\d{8,9}$/.test(digits)) digits = '66' + digits.slice(1);
  if (/^660\d{8,9}$/.test(digits)) digits = '66' + digits.slice(3); // +66 081… typed with the 0
  return digits.length >= 8 && digits.length <= 15 ? digits : '';
}

// '9:00 AM' or '09:00:00' → '09:00'
function time24_(text) {
  var m = /^(\d{1,2}):(\d\d)(?::\d\d)?\s*([AP]M)?$/i.exec(String(text).trim());
  if (!m) return '';
  var h = Number(m[1]);
  if (m[3]) h = h % 12 + (m[3].toUpperCase() === 'PM' ? 12 : 0);
  return ('0' + h).slice(-2) + ':' + m[2];
}

function isDate_(v) {
  return Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime());
}

// ---- Staff and PINs ---------------------------------------------------------

function person_(staff) {
  return { id: staff['Staff ID'], name: staff.Name, role: staff.Role === 'admin' ? 'admin' : 'staff' };
}

function findStaff_(name) {
  var key = nameKey_(name);
  return key ? rows_('Staff').filter(function (s) { return nameKey_(s.Name) === key; })[0] : undefined;
}

function nameKey_(name) {
  return String(name == null ? '' : name).normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

function pinProblem_(pin) {
  if (!new RegExp('^[0-9]{' + PIN_LENGTH + '}$').test(pin)) return 'The PIN must be exactly ' + PIN_LENGTH + ' digits.';
  if (/^(\d)\1+$/.test(pin) || '01234567890'.indexOf(pin) > -1 || '09876543210'.indexOf(pin) > -1) return 'That PIN is too easy to guess.';
  return '';
}

function addStaff_(name, role, pin) {
  var salt = newSalt_();
  append_('Staff', {
    'Staff ID': 'S' + Utilities.getUuid().slice(0, 8), Name: clean_(name, 40), Role: role, Active: 'Yes',
    'PIN salt': salt, 'PIN hash': hashPin_(pin, salt), Created: new Date()
  });
}

// A new PIN also signs the person out everywhere and clears a lockout.
function setPin_(staff, pin) {
  var salt = newSalt_();
  setCells_('Staff', staff._row, { 'PIN salt': salt, 'PIN hash': hashPin_(pin, salt) });
  PropertiesService.getScriptProperties().deleteProperty('wrong_' + staff['Staff ID']);
}

function newSalt_() {
  return 's' + Utilities.getUuid().replace(/-/g, '');
}

// The hash also needs a secret that lives in the script's own storage, not in the Sheet.
// Without it, a copy of the Staff tab can't be used to work out anyone's PIN.
function hashPin_(pin, salt) {
  return 'h' + hex_(Utilities.computeHmacSha256Signature(salt + ':' + pin, pepper_()));
}

function pepper_() {
  var props = PropertiesService.getScriptProperties();
  var secret = props.getProperty('PIN_SECRET');
  if (!secret) {
    secret = Utilities.getUuid() + Utilities.getUuid();
    props.setProperty('PIN_SECRET', secret);
  }
  return secret;
}

function sameText_(a, b) {
  a = String(a); b = String(b);
  var diff = a.length ^ b.length;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function hex_(bytes) {
  return bytes.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}

// ---- Reading and writing tabs by heading --------------------------------------

function tab_(name) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName(name) || ss.insertSheet(name, ss.getSheets().length);
}

function headings_(sheet) {
  return sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
}

// Every filled row as { heading: value, _row: row number }.
function rows_(name) {
  var values = tab_(name).getDataRange().getValues();
  var heads = values.shift();
  return values.map(function (v, i) {
    var o = { _row: i + 2 };
    heads.forEach(function (h, c) { if (h) o[h] = v[c]; });
    return o;
  }).filter(function (o) { return o[heads[0]] !== ''; });
}

// Text passed to append_ and setCells_ must already have been through clean_.
function append_(name, record) {
  var sheet = tab_(name);
  var heads = headings_(sheet);
  sheet.appendRow(heads.map(function (h) { return record[h] === undefined ? '' : record[h]; }));
}

function setCells_(name, row, changes) {
  var sheet = tab_(name);
  var heads = headings_(sheet);
  var names = Object.keys(changes);
  // A new heading is missing: run KohRide → Set up. Checked first, so nothing is half-saved.
  if (names.some(function (h) { return heads.indexOf(h) < 0; })) fail_('sheet');
  names.forEach(function (h) {
    sheet.getRange(row, heads.indexOf(h) + 1).setValue(changes[h]);
  });
}

// Who did what and when.
function log_(who, action, item, details, requestId) {
  append_('Log', {
    When: new Date(), 'Staff ID': who.id, Staff: clean_(who.name, 40), Action: action,
    Item: clean_(item, 80), Details: clean_(details, 500), 'Request ID': clean_(requestId, 40)
  });
}
