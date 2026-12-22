// Run with: node --test setup/test/
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { load } = require('./fake-google.js');

const PIN = '482915', OTHER = '730264';
function ready() {
  const g = load();
  g.answers = ['Nok', PIN, PIN];
  g.run.setup();
  return g;
}
function addStaff(g, name, pin) { g.run.addStaff_(name, 'staff', pin); }
const login = (g, name = 'Nok', pin = PIN) => g.post({ action: 'login', name, pin });
const BOOKING = { name: 'Anna', phone: '+49 170 1234567', vehicle: 'Yamaha NMAX 155cc', date: '2027-01-12', time: '9:00 AM', notes: '=1+1', language: 'EN', card: '1234', page: 'https://kohride-kpg.com/book.html', website: '' };

test('public booking still saves the same 12 columns and sends the email', () => {
  const g = ready();
  assert.deepEqual(g.post(BOOKING), { ok: true });
  const row = g.tab('Bookings').getDataRange().getValues()[1];
  assert.ok(row.slice(12).every(x => x === ''), 'only the first 12 columns are written');
  assert.deepEqual(row.slice(1, 5), ['New', 'Anna', '+49 170 1234567', 'Yamaha NMAX 155cc']);
  assert.equal(row[7], '=1+1', 'a formula is stored as plain text');
  assert.equal(g.mails.length, 1);
  assert.match(g.mails[0][1], /Anna/);
  g.post(BOOKING);
  assert.equal(g.rows('Bookings').length, 1, 'repeat within a minute is ignored');
  assert.deepEqual(g.post({ name: 'x' }), { ok: false, error: 'missing' });
  assert.deepEqual(g.post({ ...BOOKING, phone: '1', website: 'spam' }), { ok: true });
  assert.equal(g.rows('Bookings').length, 1);
});

test('public booking works before setup has been run again', () => {
  const g = load();
  assert.deepEqual(g.post(BOOKING), { ok: true });
});

test('setup creates every tab and can be repeated without losing anything', () => {
  const g = ready();
  g.post(BOOKING);
  const tabs = ['Bookings', 'Staff', 'Fleet', 'Rentals', 'Payments', 'Maintenance', 'Log', 'Villas', 'Settings'];
  const before = JSON.stringify(g.book.sheets.map(s => s.data)), rules = g.tab('Bookings').rules.length;
  assert.deepEqual(g.book.sheets.map(s => s.name), tabs);
  const own = { getRanges: () => [g.tab('Bookings').getRange(2, 5, 10, 1)] };
  g.tab('Bookings').rules.push(own);
  g.run.setup();
  assert.equal(JSON.stringify(g.book.sheets.map(s => s.data)), before);
  assert.equal(g.tab('Bookings').rules.length, rules + 1);
  assert.ok(g.tab('Bookings').rules.includes(own), 'the owner\'s own colour rule is kept');
  assert.equal(g.rows('Staff').length, 1);
});

test('setup keeps extra columns the owner added', () => {
  const g = load();
  g.run.getSheet_().getRange(1, 1, 1, 13).setValues([[...g.run.HEADERS.slice(0, 12), 'My column']]);
  g.run.setup();
  assert.equal(g.tab('Bookings').getRange(1, 13).getValues()[0][0], 'My column');
  g.answers = ['Nok', PIN, PIN]; g.run.addAdmin(); g.post(BOOKING);
  const b = g.post({ action: 'listBookings', token: login(g).token }).bookings[0];
  assert.match(b.id, /^B[0-9A-F]{8}$/);
  assert.equal(g.tab('Bookings').getRange(2, 13).getValues()[0][0], '', 'the owner\'s column is not used');
});

test('no PIN is ever stored, and weak or mistyped PINs are refused', () => {
  const g = ready();
  assert.ok(!JSON.stringify([g.book.sheets.map(s => s.data), g.props, [...g.cache]]).includes(PIN));
  for (const a of [['A', '1234'], ['A', '111111'], ['A', '123456'], ['A', '987654'], ['A', 'abcdef'], ['A', PIN, OTHER], ['A'], []]) {
    g.answers = a;
    g.run.addAdmin();
  }
  assert.equal(g.rows('Staff').length, 1);
});

test('login, session and logout', () => {
  const g = ready();
  const r = login(g, '  nOK ');
  assert.equal(r.ok, true);
  assert.deepEqual([r.name, r.role, r.ttl], ['Nok', 'admin', 21600]);
  assert.match(r.token, /^[0-9a-f]{64}$/);
  assert.ok(![...g.cache.keys()].some(k => k.includes(r.token)));
  assert.equal(g.post({ action: 'session', token: r.token }).name, 'Nok');
  assert.equal(g.post({ action: 'logout', token: r.token }).ok, true);
  assert.equal(g.post({ action: 'session', token: r.token }).error, 'session');
  assert.deepEqual(g.rows('Log').map(l => l.Action), ['Admin added', 'Signed in']);
});

test('bad requests are refused', () => {
  const g = ready();
  assert.equal(g.post({ action: 'nope' }).error, 'action');
  assert.equal(g.post({ action: 'constructor' }).error, 'action');
  for (const token of [undefined, '', 'x', 'a'.repeat(64)]) assert.equal(g.post({ action: 'session', token }).error, 'session');
  assert.equal(login(g, 'Nobody').error, 'login');
  assert.equal(login(g, '').error, 'login');
  assert.equal(g.post({ action: 'login', name: 'Nok' }).error, 'login');
  assert.equal(g.errors.length, 0);
});

test('5 wrong PINs lock only that person, for 15 minutes', () => {
  const g = ready();
  addStaff(g, 'Som', OTHER);
  for (let i = 0; i < 4; i++) assert.equal(login(g, 'Nok', '000000').error, 'login');
  assert.deepEqual(login(g, 'Nok', '000000'), { ok: false, error: 'locked', minutes: 15 });
  assert.equal(login(g).error, 'locked', 'even the right PIN waits');
  assert.equal(login(g, 'Som', OTHER).ok, true);
  g.wait(14);
  assert.deepEqual(login(g), { ok: false, error: 'locked', minutes: 1 });
  g.wait(1);
  assert.equal(login(g).ok, true);
  assert.equal(g.rows('Log').filter(l => l.Action === 'Locked out').length, 1);
});

test('a right PIN clears the count, and old wrong tries expire', () => {
  const g = ready();
  for (let i = 0; i < 4; i++) login(g, 'Nok', '000000');
  assert.equal(login(g).ok, true);
  for (let i = 0; i < 4; i++) login(g, 'Nok', '000000');
  g.wait(15);
  assert.equal(login(g, 'Nok', '000000').error, 'login');
});

test('signed out after 6 idle hours, or 12 hours in total', () => {
  const g = ready();
  const idle = login(g).token;
  g.wait(6 * 60);
  assert.equal(g.post({ action: 'session', token: idle }).error, 'session');
  const busy = login(g).token;
  for (let h = 1; h < 12; h++) { g.wait(60); assert.equal(g.post({ action: 'session', token: busy }).ok, true, 'hour ' + h); }
  assert.equal(g.post({ action: 'session', token: busy }).ttl, 3600);
  g.wait(60);
  assert.equal(g.post({ action: 'session', token: busy }).error, 'session');
});

test('removed staff and reset PINs lose access at once', () => {
  const g = ready();
  addStaff(g, 'Som', OTHER);
  const som = login(g, 'Som', OTHER).token, nok = login(g).token;
  g.run.setCells_('Staff', 3, { Active: 'No' });
  assert.equal(g.post({ action: 'session', token: som }).error, 'session');
  assert.equal(login(g, 'Som', OTHER).error, 'login');
  g.answers = ['nok', OTHER, OTHER];
  g.run.addAdmin();
  assert.equal(g.rows('Staff').length, 2, 'same name is a reset, not a second person');
  assert.equal(g.post({ action: 'session', token: nok }).error, 'session');
  assert.equal(login(g).error, 'login');
  assert.equal(login(g, 'Nok', OTHER).ok, true);
});

test('staff cannot use admin actions', () => {
  const g = ready();
  addStaff(g, 'Som', OTHER);
  g.run.ACTIONS.adminOnly = { role: 'admin', run: () => ({}) };
  assert.equal(g.post({ action: 'adminOnly', token: login(g, 'Som', OTHER).token }).error, 'role');
  assert.equal(g.post({ action: 'adminOnly', token: login(g).token }).ok, true);
});

// The pretend clock starts on 10 January 2027, 09:00 on Koh Phangan.
const at = s => new Date(s + '+07:00');
function book(g, name, status, date, time) {
  g.tab('Bookings').appendRow([new Date(g.now), status, name, '+49 1', 'Yamaha NMAX 155cc', date, time, '', 'EN', '1', '', '']);
}
const today = g => g.post({ action: 'today', token: login(g).token });
const names = list => list.map(x => x.name);

test('today needs a sign-in', () => {
  assert.equal(ready().post({ action: 'today' }).error, 'session');
});

test('today: an empty Sheet', () => {
  const t = today(ready());
  assert.equal(t.date, '2027-01-10');
  assert.deepEqual([t.pickups, t.returns, t.overdue, t.requests, t.requestCount, t.fleet], [[], [], [], [], 0, {}]);
});

test('today: pickups and web requests', () => {
  const g = ready();
  book(g, 'Afternoon', 'Confirmed', '2027-01-10', '2:00 PM');
  book(g, 'Morning', 'Contacted', '2027-01-10', '10:00 AM');
  book(g, 'Noon', 'Confirmed', '2027-01-10', '12:00 PM');
  book(g, 'Missed', 'Confirmed', '2027-01-09', '10:00 AM');
  book(g, 'Old chat', 'Contacted', '2027-01-09', '10:00 AM');
  book(g, 'Tomorrow', 'Confirmed', '2027-01-11', '10:00 AM');
  book(g, 'Gone', 'Picked up', '2027-01-10', '8:00 AM');
  book(g, 'Cancelled', 'Cancelled', '2027-01-10', '8:00 AM');
  book(g, 'Web later', 'New', '2027-01-20', '9:00 AM');
  book(g, 'Web today', 'New', '2027-01-10', '9:00 AM');
  const t = today(g);
  assert.deepEqual(names(t.pickups), ['Missed', 'Morning', 'Noon', 'Afternoon']);
  assert.deepEqual(t.pickups.map(p => p.time), ['10:00', '10:00', '12:00', '14:00']);
  assert.deepEqual(names(t.requests), ['Web today', 'Web later']);
  assert.ok(!JSON.stringify(t).includes('+49'), 'phone numbers are not sent when the screen does not need them');
});

test('today: a real website booking shows up as a request', () => {
  const g = ready();
  g.post(BOOKING);
  const [r] = today(g).requests;
  assert.match(r.id, /^B/);
  assert.deepEqual(r, { id: r.id, name: 'Anna', vehicle: 'Yamaha NMAX 155cc', date: '2027-01-12', time: '09:00', received: g.now });
});

test('today: the day changes at midnight on Koh Phangan, not in London', () => {
  const g = ready();
  g.now = at('2027-01-11T00:30:00').getTime();
  assert.equal(today(g).date, '2027-01-11');
});

test('today: returns, overdue and fleet counts', () => {
  const g = ready();
  const car = (id, type, status) => g.run.append_('Fleet', { 'Fleet ID': id, Vehicle: type, Plate: 'P-' + id, Status: status });
  car('n1', 'nmax', 'Rented'); car('n2', 'nmax', 'Available'); car('m1', 'mazda', 'Maintenance');
  const out = (name, due, status = 'Out') => g.run.append_('Rentals', { 'Rental ID': name, 'Fleet ID': 'n1', Status: status, Customer: name, 'Due back': due });
  out('Later', at('2027-01-10T18:00:00')); out('Soon', at('2027-01-10T09:30:00'));
  out('Just late', at('2027-01-10T08:00:00')); out('Very late', at('2027-01-07T10:00:00'));
  out('Tomorrow', at('2027-01-11T10:00:00')); out('Back', at('2027-01-07T10:00:00'), 'Returned'); out('No date', '');
  const t = today(g);
  assert.deepEqual(names(t.overdue), ['Very late', 'Just late']);
  assert.deepEqual(names(t.returns).sort(), ['Later', 'No date', 'Soon']);
  assert.equal(t.overdue[0].plate, 'P-n1');
  assert.deepEqual(t.fleet, { nmax: { Rented: 1, Available: 1 }, mazda: { Maintenance: 1 } });
});

test('times are read however the Sheet shows them', () => {
  const f = load().run.time24_;
  assert.deepEqual(['9:00 AM', '12:00 AM', '12:30 PM', '7:00 pm', '14:05', '9:00:00', '', 'noon'].map(x => f(x)),
    ['09:00', '00:00', '12:30', '19:00', '14:05', '09:00', '', '']);
});

// ---- Bookings ----
const REQ = 'ab'.repeat(16);
const WALKIN = { name: 'Som', phone: '0812345678', vehicle: 'Mazda2 sedan', date: '2027-01-10', time: '10:30', returnDate: '2027-01-12', returnTime: '10:30', fleetId: 'mazda-1', staffNotes: '1/2', status: 'Confirmed', source: 'Walk-in', request: REQ };
function desk() {
  const g = ready(), token = login(g).token;
  g.call = (action, data = {}) => g.post({ action, token, ...data });
  g.update = (b, changes, was = b) => g.call('updateBooking', { id: b.id, changes: JSON.stringify(changes), was: JSON.stringify(was) });
  let n = 0;
  g.car = (vehicle, plate, extra) => g.call('addVehicle', { vehicle, plate, km: 12000, status: 'Available', request: String(++n).padStart(32, '0'), ...extra });
  g.car('nmax', '1กข 1'); g.car('mazda', '1234');
  g.list = p => g.call('listBookings', p).bookings;
  return g;
}

test('booking actions need a sign-in', () => {
  const g = ready();
  for (const action of ['listBookings', 'getBooking', 'updateBooking', 'createBooking']) assert.equal(g.post({ action }).error, 'session');
});

test('website bookings get a lasting ID; copied rows get their own', () => {
  const g = desk();
  g.post(BOOKING);
  const [b] = g.list();
  assert.equal(g.list()[0].id, b.id);
  assert.deepEqual([b.name, b.phone, b.wa, b.date, b.time, b.source, b.status], ['Anna', '+49 170 1234567', '491701234567', '2027-01-12', '09:00', 'Website', 'New']);
  g.tab('Bookings').data.push(g.tab('Bookings').data[1].slice());
  const ids = g.list().map(x => x.id);
  assert.equal(new Set(ids).size, 2);
  assert.ok(ids.includes(b.id));
});

test('confirming needs a return date, after the pickup', () => {
  const g = desk();
  g.post(BOOKING);
  const [b] = g.list();
  assert.equal(g.update(b, { status: 'Contacted' }).booking.status, 'Contacted');
  const c = g.call('getBooking', { id: b.id }).booking;
  assert.equal(g.update(c, { status: 'Confirmed' }).error, 'return_date');
  assert.equal(g.update(c, { status: 'Confirmed', returnDate: '2027-01-11' }).error, 'return_early');
  assert.equal(g.update(c, { returnDate: '2027-02-30' }).error, 'invalid');
  assert.equal(g.update(c, { status: 'Confirmed', returnDate: '2027-01-12', returnTime: '08:00' }).error, 'return_early');
  assert.equal(g.call('getBooking', { id: b.id }).booking.status, 'Contacted', 'nothing is saved after an error');
  assert.equal(g.update(c, { status: 'Confirmed', returnDate: '2027-01-14', fleetId: 'x-9' }).error, 'unit');
  const ok = g.update(c, { status: 'Confirmed', returnDate: '2027-01-14', returnTime: '09:00', fleetId: 'nmax-1' });
  assert.equal(ok.booking.plate, '1กข 1');
  assert.deepEqual([ok.booking.status, ok.booking.returnDate, ok.booking.returnTime], ['Confirmed', '2027-01-14', '09:00']);
  assert.deepEqual(g.call('getBooking', { id: b.id }).booking, ok.booking);
  assert.match(g.rows('Log').at(-1).Details, /Status: Contacted → Confirmed; Return date: – → 2027-01-14/);
});

test('two phones cannot overwrite each other, and a repeat is harmless', () => {
  const g = desk();
  g.post(BOOKING);
  const [b] = g.list();
  g.update(b, { staffNotes: 'Wants two helmets' });
  const clash = g.update(b, { staffNotes: 'Called' });
  assert.equal(clash.error, 'changed');
  assert.equal(clash.booking.staffNotes, 'Wants two helmets');
  const logs = g.rows('Log').length;
  assert.equal(g.update(b, { staffNotes: 'Wants two helmets' }).ok, true);
  assert.equal(g.rows('Log').length, logs);
  assert.equal(g.update(b, { status: 'Cancelled' }).ok, true, 'another field is still free to change');
});

test('only check-out and check-in may set Picked up or Returned', () => {
  const g = desk();
  g.post(BOOKING);
  const [b] = g.list();
  for (const status of ['Picked up', 'Returned', 'Nonsense', '']) assert.equal(g.update(b, { status }).error, 'invalid');
  assert.equal(g.update(b, { row: 1 }).error, 'invalid');
  assert.equal(g.call('updateBooking', { id: b.id, changes: 'x', was: '{}' }).error, 'invalid');
  assert.equal(g.update({ id: 'B0' }, { status: 'New' }).error, 'gone');
  g.run.setCells_('Bookings', 2, { Status: 'Picked up' });
  const out = g.list()[0];
  assert.equal(g.update(out, { status: 'New' }).error, 'closed');
  assert.equal(g.update(out, { name: 'X', staffNotes: 'y' }).error, 'closed');
  assert.equal(g.update(out, { name: 'X', returnDate: '2027-01-20' }).error, 'closed');
  assert.equal(g.update(out, { staffNotes: 'Flat tyre' }).ok, true);
});

test('walk-in booking: saved once, as plain text, without an email', () => {
  const g = desk();
  const r = g.call('createBooking', WALKIN);
  assert.equal(r.ok, true);
  assert.deepEqual(g.call('createBooking', WALKIN).id, r.id, 'a double tap gives the same booking');
  assert.equal(g.rows('Bookings').length, 1);
  const b = g.call('getBooking', { id: r.id }).booking;
  for (const k of ['name', 'phone', 'vehicle', 'date', 'time', 'returnDate', 'returnTime', 'fleetId', 'staffNotes', 'status', 'source']) assert.equal(b[k], WALKIN[k], k);
  assert.equal(b.wa, '66812345678');
  assert.equal(g.mails.length, 0);
  assert.deepEqual(names(today(g).pickups), ['Som']);
  const next = { ...WALKIN, request: 'cd'.repeat(16) };
  assert.equal(g.call('createBooking', { ...next, name: ' ' }).error, 'missing');
  assert.equal(g.call('createBooking', { ...next, returnDate: '' }).error, 'return_date');
  assert.equal(g.call('createBooking', { ...next, source: 'Hacker' }).error, 'invalid');
  assert.equal(g.call('createBooking', { ...next, request: '' }).error, 'invalid');
  assert.equal(g.call('createBooking', { ...next, name: '=HYPERLINK("x")', date: '2027-02-01', returnDate: '2027-02-02' }).ok, true);
  assert.equal(g.rows('Bookings')[1].Name, '=HYPERLINK("x")', 'kept as text, not run as a formula');
});

test('WhatsApp numbers', () => {
  const wa = load().run.waNumber_;
  for (const [a, b] of [['0812345678', '66812345678'], ['+66 81 234 5678', '66812345678'], ['+66 (0)81 234 5678', '66812345678'], ['0049 170 1234567', '491701234567'], ['+44 7700 900123', '447700900123'], ['66812345678', '66812345678'], ['-', ''], ['123', '']]) assert.equal(wa(a), b, a);
});

test('a Thai number that lost its 0 in the Sheet is repaired', () => {
  const g = desk();
  g.post({ ...BOOKING, phone: '0812345678' });
  assert.equal(g.rows('Bookings')[0]['Phone / WhatsApp'], 812345678);
  const [b] = g.list();
  assert.deepEqual([b.phone, b.wa], ['0812345678', '66812345678']);
});

test('the list keeps open and recent bookings; older ones by search', () => {
  const g = desk();
  book(g, 'Old done', 'Returned', '2026-10-01', '9:00 AM');
  book(g, 'Old open', 'Confirmed', '2026-10-01', '9:00 AM');
  g.tab('Bookings').data.slice(1).forEach(r => { r[0] = at('2026-09-30T09:00:00'); });
  book(g, 'Recent', 'Cancelled', '2027-01-02', '9:00 AM');
  const r = g.call('listBookings');
  assert.deepEqual(names(r.bookings), ['Recent', 'Old open']);
  assert.equal(r.more, true);
  assert.deepEqual(names(g.list({ older: 1, q: 'old' })).sort(), ['Old done', 'Old open']);
  assert.deepEqual(names(g.list({ older: 1, status: 'Returned,Cancelled', from: '2026-09-01', to: '2026-12-31' })), ['Old done']);
});

test('a Sheet that was not set up again gives a clear error, and bookings still arrive', () => {
  const g = ready();
  g.tab('Bookings').data[0].length = 12;
  assert.equal(g.post({ action: 'listBookings', token: login(g).token }).error, 'sheet');
  assert.equal(g.post(BOOKING).ok, true);
});

// ---- Fleet ----
const trip = (g, name, from, to, extra) => {
  const [date, time = ''] = from.split(' '), [returnDate, returnTime = ''] = to.split(' ');
  return g.call('createBooking', { ...WALKIN, name, date, time: time || '00:00', returnDate, returnTime, request: require('crypto').randomBytes(16).toString('hex'), ...extra });
};

test('a vehicle cannot be booked twice for overlapping times', () => {
  const g = desk();
  assert.equal(trip(g, 'First', '2027-01-12 10:00', '2027-01-15 10:00').ok, true);
  for (const [from, to] of [['2027-01-12 10:00', '2027-01-15 10:00'], ['2027-01-13 09:00', '2027-01-14 09:00'], ['2027-01-10 09:00', '2027-01-20 09:00'], ['2027-01-15 09:59', '2027-01-16 09:00'], ['2027-01-11 09:00', '2027-01-12 10:01'], ['2027-01-11 09:00', '2027-01-12']]) {
    const r = trip(g, 'Clash', from, to);
    assert.deepEqual([r.error, r.by], ['taken', 'First'], from + ' – ' + to);
  }
  assert.equal(trip(g, 'After', '2027-01-15 10:00', '2027-01-16 10:00').ok, true, 'back to back is fine');
  assert.equal(trip(g, 'Before', '2027-01-11 10:00', '2027-01-12 10:00').ok, true);
  assert.equal(trip(g, 'Other car', '2027-01-12 10:00', '2027-01-15 10:00', { fleetId: 'nmax-1' }).ok, true);
  assert.equal(g.rows('Bookings').length, 4);
});

test('moving or confirming a booking is checked too; cancelled and unconfirmed ones do not block', () => {
  const g = desk();
  const a = trip(g, 'A', '2027-01-12 10:00', '2027-01-15 10:00').id;
  const b = trip(g, 'B', '2027-01-20 10:00', '2027-01-22 10:00').id;
  const c = trip(g, 'C', '2027-01-13 10:00', '2027-01-14 10:00', { status: 'Contacted' }).id;
  const get = id => g.call('getBooking', { id }).booking;
  assert.equal(g.update(get(b), { date: '2027-01-14' }).error, 'taken');
  assert.equal(g.update(get(c), { status: 'Confirmed' }).error, 'taken');
  assert.equal(get(c).status, 'Contacted');
  assert.equal(g.update(get(a), { returnDate: '2027-01-16' }).ok, true, 'a booking does not clash with itself');
  assert.equal(g.update(get(a), { status: 'Cancelled' }).ok, true);
  assert.equal(g.update(get(c), { status: 'Confirmed' }).ok, true);
  assert.equal(g.update(get(a), { status: 'Confirmed' }).error, 'taken', 'bringing a cancelled one back is checked');
});

test('a vehicle that is late counts as taken until tonight', () => {
  const g = desk();
  const id = trip(g, 'Late', '2027-01-05 10:00', '2027-01-08 10:00').id;
  g.run.setCells_('Bookings', 2, { Status: 'Picked up' });
  assert.equal(trip(g, 'Today', '2027-01-10 15:00', '2027-01-11 10:00').error, 'taken');
  assert.equal(trip(g, 'Tomorrow', '2027-01-11 08:00', '2027-01-12 10:00').ok, true);
  assert.equal(g.call('fleet').busy.find(x => x.bookingId === id).to, '2027-01-10T24:00');
});

test('fleet: anyone signed in can look, only admins can change', () => {
  const g = desk();
  addStaff(g, 'Som', OTHER);
  const token = login(g, 'Som', OTHER).token;
  assert.equal(g.post({ action: 'fleet', token }).vehicles.length, 2);
  assert.equal(g.post({ action: 'addVehicle', token, vehicle: 'nmax', plate: 'X' }).error, 'role');
  assert.equal(g.post({ action: 'updateVehicle', token, id: 'nmax-1', changes: '{"km":"1"}', was: '{}' }).error, 'role');
  assert.equal(g.post({ action: 'fleet' }).error, 'session');
});

test('fleet: add and change vehicles', () => {
  const g = desk();
  const change = (changes, was) => g.call('updateVehicle', { id: 'nmax-1', changes: JSON.stringify(changes), was: JSON.stringify(was || g.call('fleet').vehicles[0]) });
  assert.equal(g.car('nmax', '2กข 2').id, 'nmax-2');
  assert.equal(g.call('fleet').vehicles[1].plate, '1234', 'a plate of only digits stays text');
  assert.equal(g.car('nmax', '1กข1').error, 'plate', 'the same plate with other spacing');
  assert.equal(g.car('nmax', '').error, 'missing');
  assert.equal(g.car('nmax', 'P', { km: '12k' }).error, 'invalid');
  assert.equal(g.car('nmax', 'P', { status: 'Rented' }).error, 'invalid');
  assert.equal(g.car('=x', 'P').error, 'invalid');
  assert.equal(change({ status: 'Maintenance', km: '12500', notes: 'Oil' }).vehicle.km, '12500');
  assert.strictEqual(g.rows('Fleet')[0].Km, 12500);
  assert.equal(change({ km: '13000' }, { km: '12000' }).error, 'changed');
  assert.equal(change({ status: 'Rented' }).error, 'invalid');
  assert.equal(change({ id: 'x' }).error, 'invalid');
  assert.match(g.rows('Log').at(-1).Details, /Status: Available → Maintenance; Km: 12000 → 12500; Notes changed/);
});

test('fleet: out of service cannot be booked; a vehicle that is out keeps its status', () => {
  const g = desk();
  const v = () => g.call('fleet').vehicles[1];
  const set = status => g.call('updateVehicle', { id: 'mazda-1', changes: JSON.stringify({ status }), was: JSON.stringify(v()) });
  set('Out of service');
  assert.equal(trip(g, 'A', '2027-01-12 10:00', '2027-01-13 10:00').error, 'unit');
  assert.equal(trip(g, 'A', '2027-01-12 10:00', '2027-01-13 10:00', { fleetId: 'mazda-9' }).error, 'unit');
  set('Available');
  trip(g, 'A', '2027-01-12 10:00', '2027-01-13 10:00');
  g.run.setCells_('Bookings', 2, { Status: 'Picked up' });
  g.run.setCells_('Fleet', 3, { Status: 'Rented' });
  assert.equal(set('Available').error, 'is_out');
  assert.equal(g.call('updateVehicle', { id: 'mazda-1', changes: '{"notes":"Scratch"}', was: '{"notes":""}' }).ok, true);
});

test('bookings can be found by plate, and pickups show it', () => {
  const g = desk();
  trip(g, 'Today', '2027-01-10 15:00', '2027-01-11 10:00', { fleetId: 'nmax-1' });
  assert.equal(g.list()[0].plate, '1กข 1');
  assert.deepEqual(names(g.list({ older: 1, q: '1กข' })), ['Today']);
  const [p] = today(g).pickups;
  assert.deepEqual([p.plate, p.noUnit], ['1กข 1', false]);
});

// ---- Check-out ----
const hex = () => require('crypto').randomBytes(16).toString('hex');
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 7)]).toString('base64');
function pickup() {
  const g = desk();
  g.id = trip(g, 'Som', '2027-01-10 10:00', '2027-01-12 10:00').id;
  g.photo = (extra = {}) => g.call('uploadPhoto', { id: g.id, stage: 'out', photo: hex(), data: JPEG, ...extra });
  g.out = (extra = {}) => g.call('checkOut', { id: g.id, request: hex(), fleetId: 'mazda-1', km: '12010', fuel: '1/2', helmets: '0', depositType: 'Cash', depositAmount: '3000', returnDate: '2027-01-12', returnTime: '10:00', photos: '[]', ...extra });
  g.get = () => g.call('getBooking', { id: g.id });
  return g;
}

test('check-out: booking, rental, vehicle and log are all updated, once', () => {
  const g = pickup(), files = [g.photo().file, g.photo().file], request = hex();
  assert.equal(g.out({ request, photos: JSON.stringify(files) }).ok, true);
  assert.equal(g.out({ request, photos: JSON.stringify(files) }).ok, true, 'a repeat is harmless');
  const [r, ...more] = g.rows('Rentals');
  assert.equal(more.length, 0);
  assert.deepEqual([r.Status, r['Fleet ID'], r.Customer, r.Phone, r['Km out'], r['Fuel out'], r['Deposit type'], r['Deposit amount'], r['Out by']], ['Out', 'mazda-1', 'Som', '0812345678', 12010, '1/2', 'Cash', 3000, 'Nok']);
  assert.equal(r['Due back'].getTime(), at('2027-01-12T10:00:00').getTime());
  assert.equal(r['Out at'].getTime(), g.now);
  const { booking, rental } = g.get();
  assert.equal(booking.status, 'Picked up');
  assert.deepEqual([rental.photosOut, rental.fuelOut, rental.kmOut], [files, '1/2', '12010']);
  assert.deepEqual([g.rows('Fleet')[1].Status, g.rows('Fleet')[1].Km], ['Rented', 12010]);
  assert.match(g.rows('Log').at(-1).Details, /mazda-1 1234; km 12010; due 2027-01-12 10:00; deposit: Cash 3000; photos: 2/);
  assert.equal(g.out().error, 'already_out');
  assert.equal(g.errors.length, 0);
});

test('check-out: wrong or missing details are refused and nothing is saved', () => {
  const g = pickup();
  for (const [extra, code] of [[{ km: '' }, 'missing'], [{ km: '12k' }, 'invalid'], [{ fuel: 'Lots' }, 'invalid'], [{ helmets: '9' }, 'invalid'], [{ depositType: 'Passport AB123' }, 'invalid'],
    [{ depositAmount: '' }, 'deposit_amount'], [{ depositAmount: '0' }, 'invalid'], [{ depositType: 'Passport held', depositAmount: 'AB123456' }, 'invalid'], [{ returnDate: '2027-01-09' }, 'return_early'],
    [{ fleetId: 'x-1' }, 'unit'], [{ request: '' }, 'invalid'], [{ id: 'B0' }, 'gone'], [{ photos: '["nope"]' }, 'photo_gone'], [{ photos: JSON.stringify(Array(7).fill('a')) }, 'invalid']]) {
    assert.equal(g.out(extra).error, code, JSON.stringify(extra));
  }
  assert.equal(g.rows('Rentals').length, 0);
  assert.equal(g.get().booking.status, 'Confirmed');
  assert.equal(g.out({ depositType: 'Passport held', depositAmount: '' }).ok, true);
});

test('check-out: odd km must be confirmed', () => {
  const g = pickup();
  assert.deepEqual(g.out({ km: '1201' }), { ok: false, error: 'km_odd', last: 12000 });
  assert.equal(g.out({ km: '120100' }).error, 'km_odd');
  assert.equal(g.out({ km: '1201', kmOk: '1' }).ok, true);
});

test('check-out: only a confirmed booking and a vehicle that is ready', () => {
  const g = pickup();
  g.update(g.get().booking, { status: 'Contacted' });
  assert.equal(g.out().error, 'not_confirmed');
  g.update(g.get().booking, { status: 'Confirmed' });
  g.run.setCells_('Fleet', 3, { Status: 'Maintenance' });
  assert.equal(g.out().error, 'not_ready');
  g.run.setCells_('Fleet', 3, { Status: 'Rented' });
  assert.equal(g.out().error, 'is_out');
  g.car('mazda', '5555');
  assert.equal(trip(g, 'Next', '2027-01-11 10:00', '2027-01-13 10:00', { fleetId: 'mazda-2' }).ok, true);
  assert.equal(g.out({ fleetId: 'mazda-2' }).error, 'taken', 'booked by someone else before the return');
  assert.equal(g.out({ fleetId: 'mazda-2', returnDate: '2027-01-11' }).ok, true, 'another vehicle than booked is fine');
  assert.equal(g.get().booking.fleetId, 'mazda-2');
});

test('check-out on another day than booked moves the pickup date', () => {
  const g = pickup();
  g.now = at('2027-01-11T15:20:00').getTime();
  g.token2 = login(g).token;
  assert.equal(g.post({ action: 'checkOut', token: g.token2, id: g.id, request: hex(), fleetId: 'mazda-1', km: '12010', fuel: 'Full', helmets: '0', depositType: 'None', returnDate: '2027-01-12', returnTime: '10:00' }).ok, true);
  const b = g.post({ action: 'getBooking', token: g.token2, id: g.id }).booking;
  assert.deepEqual([b.date, b.time], ['2027-01-11', '15:20']);
});

test('keeping a vehicle longer updates the rental and is checked for clashes', () => {
  const g = pickup();
  g.out();
  assert.equal(g.update(g.get().booking, { returnDate: '2027-01-14' }).ok, true);
  assert.equal(g.rows('Rentals')[0]['Due back'].getTime(), at('2027-01-14T10:00:00').getTime());
  trip(g, 'Next', '2027-01-15 10:00', '2027-01-16 10:00');
  assert.equal(g.update(g.get().booking, { returnDate: '2027-01-15', returnTime: '12:00' }).error, 'taken');
  assert.equal(g.update(g.get().booking, { returnDate: '' }).error, 'missing');
  assert.equal(g.rows('Rentals')[0]['Due back'].getTime(), at('2027-01-14T10:00:00').getTime());
  assert.equal(g.get().booking.returnDate, '2027-01-14');
  assert.equal(g.update(g.get().booking, { date: '2027-01-11' }).error, 'closed');
});

test('today links a return to its booking', () => {
  const g = pickup();
  g.out({ returnDate: '2027-01-10', returnTime: '18:00' });
  assert.deepEqual(today(g).returns.map(r => r.id), [g.id]);
  g.wait(10 * 60);
  assert.deepEqual(today(g).overdue.map(r => r.id), [g.id]);
});

test('photos: only small JPEGs, saved once, and only shown for their own rental', () => {
  const g = pickup(), photo = hex();
  const first = g.photo({ photo }).file;
  assert.equal(g.photo({ photo }).file, first);
  assert.equal(g.drive.files.length, 1);
  assert.equal(g.photo({ data: Buffer.alloc(300, 60).toString('base64') }).error, 'invalid');
  assert.equal(g.photo({ data: '<svg>' }).error, 'invalid');
  assert.equal(g.photo({ data: 'A'.repeat(2000001) }).error, 'photo_big');
  assert.equal(g.photo({ stage: '../x' }).error, 'invalid');
  assert.equal(g.photo({ id: 'B0' }).error, 'gone');
  assert.equal(g.post({ action: 'uploadPhoto' }).error, 'session');
  assert.equal(g.call('photo', { id: g.id, file: first }).error, 'photo_gone', 'not part of a rental yet');
  const other = trip(g, 'Other', '2027-01-10 10:00', '2027-01-12 10:00', { fleetId: 'nmax-1' }).id;
  assert.equal(g.out({ photos: JSON.stringify([g.photo({ id: other }).file]) }).error, 'photo_gone');
  g.out({ photos: JSON.stringify([first]) });
  assert.equal(g.call('photo', { id: g.id, file: first }).data, JPEG);
  assert.equal(g.call('photo', { id: other, file: first }).error, 'photo_gone');
});

test('the photo folder is made once, and again if it was deleted', () => {
  const g = ready();
  g.run.setup(); g.run.photoFolder_();
  assert.equal(g.drive.folders.length, 1);
  g.drive.folders[0].trashed = true;
  g.run.photoFolder_();
  assert.equal(g.drive.folders.length, 2);
});

// ---- Check-in ----
// The Mazda goes out on 10 January at 09:00 (the pretend clock) and is due on 12 January at 10:00: 2 days, 2400.
function rented(out) {
  const g = pickup();
  assert.equal(g.out(out).ok, true);
  g.back = (iso, extra = {}) => {
    if (iso) g.now = at(iso).getTime();
    const token = login(g).token;
    g.call = (action, data = {}) => g.post({ action, token, ...data });
    const q = g.call('quote', { id: g.id }).quote || {};
    return g.call('checkIn', { id: g.id, request: hex(), km: '12100', fuel: '1/2', damage: '', after: 'Available', days: q.days, suggested: q.days, extra: '0', total: q.rates && g.run.priceFor_(Number(extra.days || q.days), q.rates).total + Number(extra.extra || 0), depositReturned: 'Yes', photos: '[]', ...extra });
  };
  return g;
}

test('price: the cheapest mix of days, weeks and months', () => {
  const g = load(), car = { day: 1200, week: 5000, month: 12000 }, bike = { day: 500, week: 3000, month: 9000 };
  const p = (n, r) => g.run.priceFor_(n, r).total;
  for (const [n, total] of [[1, 1200], [4, 4800], [5, 5000], [7, 5000], [8, 6200], [14, 10000], [17, 12000], [30, 12000], [31, 13200], [37, 17000], [60, 24000]]) assert.equal(p(n, car), total, n + ' days by car');
  for (const [n, total] of [[1, 500], [6, 3000], [7, 3000], [10, 4500], [21, 9000], [30, 9000], [35, 11500]]) assert.equal(p(n, bike), total, n + ' days by scooter');
  assert.equal(p(10, { day: 100, week: 0, month: 0 }), 1000, 'works without week and month prices');
});

test('days: agreed time, 2 free hours, then a day for each day late', () => {
  const g = load(), h = 3600000, out = 0, due = 72 * h;
  const d = back => g.run.daysFor_(out, due, back * h).days;
  assert.deepEqual([72, 74, 74.1, 98, 98.1, 20].map(d), [3, 3, 4, 4, 5, 3]);
  assert.equal(g.run.daysFor_(0, 3 * h, 3 * h).days, 1);
  assert.equal(g.run.daysFor_(0, 73.5 * h, 73 * h).days, 3, 'picked up a little early');
});

test('check-in: rental, vehicle, booking and log', () => {
  const g = rented(), file = g.photo({ stage: 'in' }).file, request = hex();
  const r = g.back('2027-01-12T10:30:00', { request, extra: '300', extraReason: 'Lost key ring', damage: 'Scratch, left door', photos: JSON.stringify([file]), after: 'Maintenance' });
  assert.deepEqual([r.ok, r.total], [true, 2700]);
  const [row] = g.rows('Rentals');
  assert.deepEqual([row.Status, row['Km in'], row['Fuel in'], row.Damage, row['Extra charges'], row['Extra reason'], row['Deposit returned'], row.Days, row.Total, row['In by']],
    ['Returned', 12100, '1/2', 'Scratch, left door', 300, 'Lost key ring', 'Yes', 2, 2700, 'Nok']);
  assert.deepEqual([g.rows('Fleet')[1].Status, g.rows('Fleet')[1].Km], ['Maintenance', 12100]);
  const { booking, rental } = g.call('getBooking', { id: g.id });
  assert.equal(booking.status, 'Returned');
  assert.deepEqual([rental.photosIn, rental.total, rental.backAt], [[file], '2700', g.now]);
  assert.equal(g.call('photo', { id: g.id, file }).data, JPEG);
  assert.match(g.rows('Log').at(-1).Details, /days 2; extra 300 \(Lost key ring\); total 2700; deposit returned: Yes; damage: Scratch/);
  assert.equal(g.back(null).error, 'already_in');
  assert.equal(g.errors.length, 0);
});

test('check-in: a repeat with the same request is harmless', () => {
  const g = rented(), request = hex();
  const data = { id: g.id, request, km: '12100', fuel: 'Full', after: 'Available', days: '2', suggested: '2', total: '2400', depositReturned: 'Yes' };
  assert.equal(g.call('checkIn', data).total, 2400);
  assert.equal(g.call('checkIn', data).total, 2400);
  assert.equal(g.rows('Log').filter(l => l.Action === 'Checked in').length, 1);
});

test('check-in: late return costs extra days; staff can change the days with a reason', () => {
  const late = rented();
  assert.equal(late.back('2027-01-12T12:30:00').total, 3600);
  const g = rented();
  assert.equal(g.back('2027-01-12T12:30:00', { days: '2' }).error, 'reason');
  assert.equal(g.back(null, { days: '2', daysReason: 'Our shop was closed' }).total, 2400);
  assert.equal(g.rows('Rentals')[0]['Days reason'], 'Our shop was closed');
  assert.match(g.rows('Log').at(-1).Details, /days 2 instead of 3 \(Our shop was closed\)/);
});

test('check-in: wrong details are refused and nothing is saved', () => {
  const g = rented();
  for (const [extra, code] of [[{ km: '' }, 'missing'], [{ km: 'x' }, 'invalid'], [{ fuel: '' }, 'invalid'], [{ after: 'Rented' }, 'invalid'], [{ days: '0' }, 'invalid'], [{ extra: '-5' }, 'invalid'],
    [{ extra: '100' }, 'reason'], [{ total: '1' }, 'total'], [{ suggested: '9' }, 'total'], [{ depositReturned: '' }, 'invalid'], [{ km: '11000' }, 'km_odd'], [{ km: '20000' }, 'km_odd'], [{ photos: '["x"]' }, 'photo_gone']]) {
    assert.equal(g.back('2027-01-12T10:00:00', extra).error, code, JSON.stringify(extra));
  }
  assert.equal(g.rows('Rentals')[0].Status, 'Out');
  assert.equal(g.rows('Fleet')[1].Status, 'Rented');
  assert.equal(g.back(null, { km: '20000', kmOk: '1' }).ok, true);
});

test('check-in: no deposit means nothing to return', () => {
  const g = rented({ depositType: 'None', depositAmount: '' });
  assert.equal(g.back('2027-01-12T10:00:00').error, 'invalid');
  assert.equal(g.back(null, { depositReturned: '' }).ok, true);
});

test('prices: fixed at check-out, and the last copy is used if the website is down', () => {
  const g = rented();
  g.site.text = '{"mazda":{"day":"9999","week":"","month":""}}';
  g.wait(11);
  assert.equal(g.call('quote', { id: g.id }).quote.rates.day, 1200, 'a price change does not touch a running rental');
  g.run.setCells_('Rentals', 2, { Rates: '' });
  assert.deepEqual({ ...g.call('quote', { id: g.id }).quote.rates }, { day: 9999, week: 0, month: 0, type: '' }, 'without stored rates: today\'s price');
  g.site = null; g.wait(11);
  assert.equal(g.call('quote', { id: g.id }).quote.rates.day, 9999);
  const fresh = desk(); fresh.site = { code: 404, text: 'Not found' };
  fresh.id = trip(fresh, 'Som', '2027-01-10 10:00', '2027-01-12 10:00').id;
  const o = fresh.call('checkOut', { id: fresh.id, request: hex(), fleetId: 'mazda-1', km: '12010', fuel: 'Full', helmets: '0', depositType: 'None', returnDate: '2027-01-12', returnTime: '10:00' });
  assert.equal(o.ok, true, 'check-out works without prices');
  assert.equal(fresh.call('quote', { id: fresh.id }).error, 'prices');
});

test('check-in needs a check-out, and an old Sheet gives a clear error', () => {
  const g = pickup();
  assert.equal(g.call('quote', { id: g.id }).error, 'no_rental');
  g.run.setCells_('Bookings', 2, { Status: 'Picked up' });
  assert.equal(g.call('quote', { id: g.id }).error, 'no_rental');
  const old = rented();
  old.tab('Rentals').data[0].length = 25;
  assert.equal(old.back('2027-01-12T10:00:00').error, 'sheet');
  assert.deepEqual([old.rows('Rentals')[0].Status, old.rows('Rentals')[0]['Km in']], ['Out', ''], 'nothing half-saved');
});

// ---- Payments ----
const pay = (g, extra) => g.call('addPayment', { id: g.id, request: hex(), direction: 'In', method: 'Cash', purpose: 'Rental', amount: '2400', note: '', ...extra });
const money = g => { const { paid, held } = g.call('getBooking', { id: g.id }).money; return [paid, held]; };

test('payments: the cash deposit is recorded at check-out and check-in by itself', () => {
  const g = rented();
  assert.deepEqual(money(g), [0, 3000]);
  assert.equal(g.back('2027-01-12T10:00:00').ok, true);
  assert.deepEqual(money(g), [0, 0]);
  const [a, b] = g.rows('Payments');
  assert.deepEqual([a.Direction, a.Method, a.For, a.Amount, a['Booking ID'], a['Rental ID']], ['In', 'Cash', 'Deposit', 3000, g.id, g.rows('Rentals')[0]['Rental ID']]);
  assert.deepEqual([b.Direction, b.Amount, b.Staff], ['Out', 3000, 'Nok']);
});

test('payments: a kept deposit, a passport and a part given back earlier', () => {
  const kept = rented();
  kept.back('2027-01-12T10:00:00', { depositReturned: 'No' });
  assert.deepEqual(money(kept), [0, 3000]);
  const passport = rented({ depositType: 'Passport held', depositAmount: '' });
  passport.back('2027-01-12T10:00:00');
  assert.equal(passport.rows('Payments').length, 0);
  const part = rented();
  assert.equal(pay(part, { direction: 'Out', purpose: 'Deposit', amount: '1000' }).ok, true);
  part.back('2027-01-12T10:00:00');
  assert.deepEqual([money(part), part.rows('Payments').at(-1).Amount], [[0, 0], 2000]);
  const before = rented(); // checked out before payments existed
  before.tab('Payments').data.length = 1;
  before.back('2027-01-12T10:00:00');
  assert.equal(before.rows('Payments')[0].Amount, 3000);
});

test('payments: add, repeat, refund and refuse', () => {
  const g = rented(), request = hex();
  assert.equal(pay(g, { request, note: '=1+1' }).saved, 'In,Cash,Rental,2400');
  assert.equal(pay(g, { request, amount: '9' }).saved, 'In,Cash,Rental,2400', 'a repeat tells what was saved the first time');
  assert.equal(g.rows('Payments').length, 2);
  assert.equal(g.call('quote', { id: g.id }).quote.paid, 2400);
  for (const [extra, code] of [[{ amount: '0' }, 'invalid'], [{ amount: '-5' }, 'invalid'], [{ amount: '1.5' }, 'invalid'], [{ method: 'Gold' }, 'invalid'], [{ direction: 'x' }, 'invalid'], [{ purpose: '' }, 'invalid'],
    [{ direction: 'Out', amount: '2401', note: 'x' }, 'too_much'], [{ direction: 'Out', amount: '100' }, 'reason'], [{ direction: 'Out', purpose: 'Deposit', amount: '3001' }, 'too_much'], [{ id: 'B0' }, 'gone'], [{ request: '' }, 'invalid']]) assert.equal(pay(g, extra).error, code, JSON.stringify(extra));
  assert.equal(pay(g, { direction: 'Out', amount: '400', note: 'Typed too much' }).ok, true);
  assert.deepEqual(money(g), [2000, 3000]);
  assert.match(g.rows('Log').at(-1).Details, /400 Cash, Rental \(Typed too much\)/);
  assert.equal(g.errors.length, 0);
});

test('cash of the day: totals by method, Bangkok days, and who may look', () => {
  const g = rented();
  pay(g); pay(g, { method: 'Transfer', amount: '700' }); pay(g, { direction: 'Out', amount: '100', note: 'Discount' });
  const d = g.call('dayCash');
  assert.deepEqual(JSON.parse(JSON.stringify(d.totals)), { Cash: { In: 5400, Out: 100 }, Transfer: { In: 700, Out: 0 }, Card: { In: 0, Out: 0 } });
  assert.deepEqual([d.list.length, d.list[0].name], [4, 'Som']);
  addStaff(g, 'Lek', OTHER);
  g.now = at('2027-01-11T00:30:00').getTime();
  const as = (token, date) => g.post({ action: 'dayCash', token, date });
  const lek = login(g, 'Lek', OTHER).token, nok = login(g).token;
  assert.equal(as(lek, '').list.length, 0, 'a new day after midnight in Thailand');
  assert.equal(as(lek, '2027-01-10').list.length, 4, 'staff can still close yesterday');
  assert.equal(as(lek, '2027-01-09').error, 'role');
  assert.equal(as(nok, '2026-12-01').ok, true);
  assert.equal(as(nok, 'x').error, 'invalid');
});

test('payments: an old Payments tab stops check-out before anything is saved', () => {
  const g = pickup();
  g.tab('Payments').data[0].length = 8;
  assert.equal(g.out().error, 'sheet');
  assert.equal(g.rows('Rentals').length, 0);
  assert.equal(pay(g).error, 'sheet');
});

// ---- Maintenance ----
// The pretend clock: 10 January 2027. The Mazda has 12,000 km.
function garage() {
  const g = desk();
  g.service = extra => g.call('addService', { id: 'mazda-1', request: hex(), type: 'Oil change', date: '2027-01-10', km: '12000', cost: '450', notes: '', nextKm: '15000', nextDate: '', ...extra });
  g.due = () => g.call('fleet').vehicles.find(f => f.id === 'mazda-1').service;
  return g;
}

test('maintenance: saved, listed newest first, km and log updated', () => {
  const g = garage(), request = hex();
  assert.equal(g.service({ date: '2027-01-02', km: '11000', nextKm: '14000' }).ok, true);
  assert.equal(g.service({ request, km: '12300', notes: '=bad' }).ok, true);
  assert.equal(g.service({ request, km: '12300' }).ok, true, 'a repeat is harmless');
  const list = g.call('maintenance', { id: 'mazda-1' }).list;
  assert.deepEqual(list.map(s => [s.date, s.km, s.cost, s.nextKm, s.by]), [['2027-01-10', '12300', '450', '15000', 'Nok'], ['2027-01-02', '11000', '450', '14000', 'Nok']]);
  assert.equal(list[0].notes, '=bad', 'stored as text, not as a formula');
  assert.equal(g.rows('Fleet')[1].Km, 12300);
  assert.match(g.rows('Log').at(-1).Details, /Oil change on 2027-01-10; km 12300; cost 450; '=bad; next: 15000 km/);
  assert.equal(g.call('maintenance', { id: 'nmax-1' }).list.length, 0);
});

test('maintenance: reminders by km and by date, from the latest entry of each type', () => {
  const g = garage();
  g.service({ nextKm: '12500' });
  assert.deepEqual([g.due().state, g.due().due[0].kmLeft], ['', 500]);
  g.service({ nextKm: '12250' });
  assert.equal(g.due().state, 'soon', 'the latest entry counts');
  g.run.setCells_('Fleet', 3, { Km: 12300 });
  assert.equal(g.due().state, 'over');
  assert.equal(g.service({ type: 'Tyres', km: '12300', nextKm: '', nextDate: '2027-01-15' }).ok, true);
  assert.deepEqual(g.due().due.map(d => [d.type, d.state]), [['Oil change', 'over'], ['Tyres', 'soon']]);
  g.service({ km: '12300', nextKm: '15300' });
  assert.equal(g.due().state, 'soon');
  const today = g.call('today').service;
  assert.deepEqual([today.length, today[0].plate, today[0].due[0].type], [1, '1234', 'Tyres']);
  g.now = at('2027-01-16T09:00:00').getTime();
  const token = login(g).token; // signed out after 12 hours
  g.call = (action, data = {}) => g.post({ action, token, ...data });
  assert.equal(g.due().state, 'over');
  g.run.setCells_('Fleet', 3, { Status: 'Out of service' });
  assert.equal(g.call('today').service.length, 0, 'not for vehicles out of service');
});

test('maintenance: wrong details are refused', () => {
  const g = garage();
  for (const [extra, code] of [[{ type: 'Wash' }, 'invalid'], [{ date: '' }, 'missing'], [{ date: '2027-01-11' }, 'invalid'], [{ date: '2027-02-30' }, 'invalid'], [{ km: '1.5' }, 'invalid'], [{ cost: '-1' }, 'invalid'],
    [{ nextKm: '12000' }, 'next_km'], [{ km: '', nextKm: '13000' }, 'next_km'], [{ nextDate: '2027-01-10' }, 'next_date'], [{ nextDate: 'soon' }, 'next_date'], [{ type: 'Repair' }, 'reason'],
    [{ km: '20000', nextKm: '' }, 'km_odd'], [{ km: '100', nextKm: '' }, 'km_odd'], [{ id: 'x-1' }, 'gone_vehicle'], [{ ready: 'Yes' }, 'invalid']]) assert.equal(g.service(extra).error, code, JSON.stringify(extra));
  assert.equal(g.rows('Maintenance').length, 0);
  assert.equal(g.service({ date: '2027-01-01', km: '100', nextKm: '3000' }).ok, true, 'an old entry may have fewer km');
  assert.equal(g.rows('Fleet')[1].Km, 12000);
  assert.equal(g.service({ km: '20000', kmOk: '1', nextKm: '' }).ok, true);
});

test('maintenance: a repaired vehicle can be made ready to rent again by staff', () => {
  const g = garage();
  g.run.setCells_('Fleet', 3, { Status: 'Maintenance' });
  assert.equal(g.service({ type: 'Repair', notes: 'New mirror', nextKm: '' }).error, 'invalid', 'must say whether it is ready');
  assert.equal(g.service({ type: 'Repair', notes: 'Waiting for parts', nextKm: '', ready: 'No' }).ok, true);
  assert.equal(g.rows('Fleet')[1].Status, 'Maintenance');
  addStaff(g, 'Lek', OTHER);
  const lek = login(g, 'Lek', OTHER).token;
  assert.equal(g.post({ action: 'addService', token: lek, id: 'mazda-1', request: hex(), type: 'Repair', date: '2027-01-10', notes: 'New mirror', ready: 'Yes' }).ok, true);
  assert.equal(g.rows('Fleet')[1].Status, 'Available');
  assert.match(g.rows('Log').at(-1).Details, /ready to rent again/);
});

// ---- Admin ----
function office() {
  const g = desk();
  g.save = (extra, token) => g.post({ action: 'saveStaff', token: token || g.token, request: hex(), id: '', name: 'Lek', role: 'staff', active: 'Yes', pin: OTHER, ...extra });
  g.token = login(g).token;
  g.staff = () => g.call('listStaff').staff;
  return g;
}

test('admin: add, rename, switch off and on, make admin; no PIN in the Sheet or log', () => {
  const g = office();
  assert.equal(g.save({ name: '  Lek  ' }).ok, true);
  const lek = g.staff().find(s => s.name === 'Lek');
  assert.deepEqual([lek.role, lek.active], ['staff', true]);
  const lekToken = login(g, 'Lek', OTHER).token;
  assert.ok(lekToken);
  assert.equal(g.post({ action: 'listStaff', token: lekToken }).error, 'role');
  assert.equal(g.save({}, lekToken).error, 'role');
  assert.equal(g.save({ id: lek.id, name: 'Lek K.', active: 'No', pin: '' }).ok, true);
  assert.equal(g.post({ action: 'today', token: lekToken }).error, 'session', 'switched off = signed out at once');
  assert.equal(login(g, 'Lek K.', OTHER).error, 'login');
  assert.equal(g.save({ id: lek.id, name: 'Lek K.', active: 'Yes', role: 'admin', pin: '' }).ok, true);
  assert.equal(login(g, 'lek k.', OTHER).role, 'admin');
  assert.deepEqual(g.rows('Log').filter(l => /^Staff/.test(l.Action)).map(l => l.Details), ['staff', 'name: Lek → Lek K.; switched off', 'role: admin; switched on']);
  assert.ok(!JSON.stringify([g.book.sheets.map(s => s.data), [...g.cache]]).includes(OTHER), 'the PIN is stored nowhere');
});

test('admin: a new PIN works at once and signs the person out', () => {
  const g = office();
  g.save();
  const lek = g.staff().find(s => s.name === 'Lek'), old = login(g, 'Lek', OTHER).token;
  for (let i = 0; i < 4; i++) login(g, 'Lek', '000000');
  assert.equal(g.save({ id: lek.id, pin: '275318' }).ok, true);
  assert.equal(g.post({ action: 'today', token: old }).error, 'session');
  assert.equal(login(g, 'Lek', OTHER).error, 'login');
  assert.equal(login(g, 'Lek', '275318').ok, true, 'and wrong tries are forgotten');
  assert.match(g.rows('Log').at(-2).Details, /new PIN/);
});

test('admin: wrong details are refused, and nobody can lock themselves out', () => {
  const g = office(), me = g.staff().find(s => s.name === 'Nok');
  assert.equal(g.call('listStaff').me, me.id);
  g.save();
  for (const [extra, code] of [[{ name: '' }, 'missing'], [{ pin: '' }, 'missing'], [{ name: 'nok' }, 'name_taken'], [{ name: ' LEK ' }, 'name_taken'], [{ pin: '123456' }, 'pin_weak'], [{ pin: '12345' }, 'pin_weak'],
    [{ role: 'boss' }, 'invalid'], [{ active: '' }, 'invalid'], [{ name: '=x' }, 'invalid'], [{ id: 'S0' }, 'gone_staff'], [{ id: me.id, name: 'Nok', role: 'staff', pin: '' }, 'self'], [{ id: me.id, name: 'Nok', active: 'No', pin: '' }, 'self']]) {
    assert.equal(g.save(extra).error, code, JSON.stringify(extra));
  }
  assert.equal(g.save({ id: me.id, name: 'Nok P.', role: 'admin', pin: '' }).ok, true, 'renaming yourself is fine');
  assert.equal(g.staff().length, 2);
});

test('anyone can change their own PIN; the old one stops working', () => {
  const g = office();
  g.save();
  let token = login(g, 'Lek', OTHER).token, other = login(g, 'Lek', OTHER).token;
  const change = (old, pin) => g.post({ action: 'changePin', token, old, pin });
  assert.equal(change('111222', '275318').error, 'old_pin');
  assert.equal(change(OTHER, '123456').error, 'pin_weak');
  assert.equal(change(OTHER, OTHER).error, 'pin_same');
  const r = change(OTHER, '275318');
  assert.equal(r.ok, true);
  assert.equal(g.post({ action: 'today', token: r.token }).ok, true, 'this phone stays signed in');
  assert.equal(g.post({ action: 'today', token }).error, 'session');
  assert.equal(g.post({ action: 'today', token: other }).error, 'session', 'other phones are signed out');
  assert.equal(login(g, 'Lek', '275318').ok, true);
  token = r.token;
  for (let i = 0; i < 4; i++) change('000000', '864213');
  assert.equal(change('000000', '864213').error, 'locked', 'guessing the old PIN counts as wrong tries');
  assert.equal(g.rows('Log').filter(l => l.Action === 'PIN changed').length, 1);
});

test('activity log: newest first, by person, without sign-ins, 50 at a time', () => {
  const g = office();
  g.save();
  const lek = g.staff().find(s => s.name === 'Lek');
  const lekToken = login(g, 'Lek', OTHER).token;
  for (let i = 0; i < 60; i++) g.post({ action: 'createBooking', token: lekToken, request: hex(), name: 'Guest ' + i, phone: '0812345678', vehicle: 'Mazda2 sedan', date: '2027-02-01', time: '10:00', returnDate: '', returnTime: '', notes: '', staffNotes: '', source: 'Walk-in', status: 'New' });
  const page = g.call('activity', { who: lek.id, quiet: '1' });
  assert.equal(page.list.length, 50);
  assert.equal(page.more, true);
  assert.deepEqual([page.list[0].item.split(' ').slice(1).join(' '), page.list[0].by, page.list[0].action], ['Guest 59', 'Lek', 'Booking added']);
  const next = g.call('activity', { who: lek.id, quiet: '1', from: 50 });
  assert.deepEqual([next.list.length, next.more], [10, false]);
  assert.equal(g.call('activity', { who: lek.id }).list.at(-1).action, 'Booking added');
  assert.equal(g.call('activity', { who: lek.id, from: 60 }).list[0].action, 'Signed in');
});

// ---- Simpler bookings: dates only, villa, daily rate, deposit, one-tap "Paid" ----
const ploy = (g, extra) => g.call('createBooking', { name: 'Ploy', phone: '0811111111', vehicle: 'Mazda2 sedan', date: '2027-01-10', returnDate: '2027-01-14',
  villa: 'Villa Sunset', rate: '900', deposit: 'Passport held', paid: 'No', request: hex(), ...extra });

test('new booking: dates only, villa, daily rate and deposit; a car needs no plate yet', () => {
  const g = desk();
  const r = ploy(g, { paid: 'Yes' });
  assert.equal(r.ok, true);
  const { booking: b, money } = g.call('getBooking', { id: r.id });
  assert.deepEqual([b.status, b.time, b.fleetId, b.villa, b.rate, b.deposit], ['Confirmed', '', '', 'Villa Sunset', '900', 'Passport held']);
  assert.deepEqual([money.total, money.paid], [3600, 3600], '4 days × 900, paid at the start');
  const [p] = g.rows('Payments');
  assert.deepEqual([p.Direction, p.Method, p.For, p.Amount, p['Booking ID']], ['In', 'Cash', 'Rental', 3600, r.id]);
  assert.equal(g.rows('Bookings')[0]['Sent from'], 'Staff');
  const count = g.rows('Bookings').length;
  for (const [extra, code] of [[{ rate: 'abc' }, 'invalid'], [{ rate: '0' }, 'invalid'], [{ deposit: 'Gold' }, 'invalid'], [{ paid: 'maybe' }, 'invalid'],
    [{ rate: '', paid: 'Yes' }, 'no_rate'], [{ returnDate: '', status: 'Contacted', paid: 'Yes' }, 'no_rate'], [{ source: 'Hacker' }, 'invalid']]) {
    assert.equal(ploy(g, extra).error, code, JSON.stringify(extra));
  }
  assert.equal(g.rows('Bookings').length, count, 'nothing saved after an error');
  assert.equal(g.rows('Payments').length, 1);
  const unpaid = g.call('getBooking', { id: ploy(g, { villa: '' }).id });
  assert.deepEqual([unpaid.money.total, unpaid.money.paid, unpaid.booking.villa], [3600, 0, '']);
});

test('dates only: one rental can end and the next begin on the same day', () => {
  const g = desk();
  const day = (name, date, returnDate) => g.call('createBooking', { name, phone: '0811111111', vehicle: 'Mazda2 sedan', date, returnDate, fleetId: 'mazda-1', request: hex() });
  assert.equal(day('A', '2027-01-10', '2027-01-12').ok, true);
  assert.equal(day('B', '2027-01-12', '2027-01-15').ok, true, 'handed over on the 12th');
  assert.equal(day('C', '2027-01-11', '2027-01-13').error, 'taken');
  assert.equal(day('D', '2027-01-15', '2027-01-15').ok, true, 'a same-day rental after a return that day');
  assert.equal(day('E', '2027-01-14', '2027-01-14').error, 'taken');
});

test('confirming a website booking can record it as paid', () => {
  const g = desk();
  g.post(BOOKING);
  const [b] = g.list();
  const confirm = (extra, changes) => g.call('updateBooking', { id: b.id, changes: JSON.stringify(changes), was: JSON.stringify(b), ...extra });
  assert.equal(confirm({ paid: 'Yes' }, { status: 'Confirmed', returnDate: '2027-01-14', fleetId: 'nmax-1' }).error, 'no_rate');
  assert.equal(g.call('getBooking', { id: b.id }).booking.status, 'New', 'nothing saved');
  const ok = confirm({ paid: 'Yes' }, { status: 'Confirmed', returnDate: '2027-01-14', fleetId: 'nmax-1', rate: '450', villa: 'Villa Sunset', deposit: 'Cash' });
  assert.equal(ok.booking.status, 'Confirmed');
  const { money } = g.call('getBooking', { id: b.id });
  assert.deepEqual([money.total, money.paid], [900, 900], '12 → 14 January: 2 days × 450');
  assert.equal(confirm({ paid: 'Yes' }, {}).ok, true, 'a repeat pays nothing more');
  assert.equal(g.rows('Payments').length, 1);
});

test('the Paid button: what is still owed, late days, deposit from the settings, check-in by daily rate', () => {
  const g = desk();
  g.call('saveSettings', { villas: '["Villa Sunset"]', depositScooter: '2000', depositCar: '4000' });
  g.id = ploy(g, { rate: '1000', returnDate: '2027-01-12', fleetId: 'mazda-1', deposit: 'Cash' }).id;
  const get = () => g.call('getBooking', { id: g.id });
  const out = g.call('checkOut', { id: g.id, request: hex(), fleetId: 'mazda-1', km: '12010', fuel: '1/2', photos: '[]' });
  assert.equal(out.ok, true);
  const [r] = g.rows('Rentals');
  assert.deepEqual([r['Deposit type'], r['Deposit amount'], r.Helmets, r.Rates], ['Cash', 4000, '', 'daily 1000'], 'the car deposit from the settings');
  assert.deepEqual(g.rows('Payments').map(p => [p.For, p.Amount]), [['Deposit', 4000]]);
  assert.equal(get().booking.returnTime, '09:00', 'due back at the time of day it went out');
  assert.deepEqual([get().money.total, get().money.paid], [2000, 0]);
  const paid = amount => g.call('markPaid', { id: g.id, request: hex(), amount: String(amount) });
  assert.deepEqual([paid(1500).error, paid(1500).last], ['owed_changed', 2000]);
  assert.equal(paid(2000).paid, 2000);
  assert.equal(paid(0).error, 'paid_already');
  g.now = at('2027-01-12T13:00:00').getTime();
  const token = login(g).token;   // a new day: sign in again
  g.call = (action, data = {}) => g.post({ action, token, ...data });
  assert.deepEqual([get().money.total, get().money.paid], [3000, 2000], 'a late day is owed');
  assert.equal(paid(1000).paid, 1000);
  const q = g.call('quote', { id: g.id }).quote;
  assert.deepEqual([q.rate, q.days], [1000, 3]);
  const back = g.call('checkIn', { id: g.id, request: hex(), km: '12100', fuel: '1/2', damage: '', after: 'Available', days: 3, suggested: 3, extra: '0', total: 3000, depositReturned: 'Yes', photos: '[]' });
  assert.equal(back.total, 3000);
  assert.deepEqual([get().money.total, get().money.paid, get().money.held], [3000, 3000, 0]);
  assert.equal(g.call('checkIn', { id: g.id, request: hex() }).error, 'already_in');
});

test('check-out asks for the deposit amount only when none is set', () => {
  const g = desk();
  g.id = ploy(g, { fleetId: 'mazda-1', deposit: 'Cash', returnDate: '2027-01-12' }).id;
  const out = extra => g.call('checkOut', { id: g.id, request: hex(), fleetId: 'mazda-1', km: '12010', fuel: '1/2', photos: '[]', ...extra });
  assert.equal(out().error, 'deposit_amount');
  assert.equal(out({ depositAmount: '2500' }).ok, true);
  assert.equal(g.rows('Rentals')[0]['Deposit amount'], 2500);
});

test('villas and deposit: only admins change them; everyone reads them', () => {
  const g = desk();
  addStaff(g, 'Lek', OTHER);
  const lek = login(g, 'Lek', OTHER).token;
  assert.equal(g.post({ action: 'saveSettings', token: lek, villas: '["X"]' }).error, 'role');
  const s = g.call('saveSettings', { villas: JSON.stringify(['Villa Sunset', ' Villa Palm ', '']), depositScooter: '2000', depositCar: '' }).settings;
  assert.deepEqual(s, { villas: ['Villa Sunset', 'Villa Palm'], depositScooter: '2000', depositCar: '' });
  assert.deepEqual(g.post({ action: 'fleet', token: lek }).settings.villas, ['Villa Sunset', 'Villa Palm']);
  assert.deepEqual(g.post({ action: 'listBookings', token: lek }).settings.villas, ['Villa Sunset', 'Villa Palm']);
  assert.equal(g.call('saveSettings', { villas: '["A","a"]' }).error, 'villa_twice');
  assert.equal(g.call('saveSettings', { villas: '["A"]', depositCar: '-5' }).error, 'invalid');
  assert.deepEqual(g.call('saveSettings', { villas: '["=1+1"]' }).settings.villas, ['=1+1']);
  assert.equal(g.rows('Villas').length, 1, 'a shorter list leaves no old names behind');
  assert.equal(g.rows('Settings').length, 2);
  assert.match(g.rows('Log').at(-1).Details, /1 villas/);
});
