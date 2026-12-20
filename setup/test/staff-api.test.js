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
  assert.equal(row.length, 12);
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
  const tabs = ['Bookings', 'Staff', 'Fleet', 'Rentals', 'Payments', 'Maintenance', 'Log'];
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
  g.run.getSheet_().getRange(1, 1, 1, 13).setValues([[...g.run.HEADERS, 'My column']]);
  g.run.setup();
  assert.equal(g.tab('Bookings').getRange(1, 13).getValues()[0][0], 'My column');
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
  assert.deepEqual(today(g).requests, [{ name: 'Anna', vehicle: 'Yamaha NMAX 155cc', date: '2027-01-12', time: '09:00', received: g.now }]);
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
