/* KohRide staff portal */
(function () {
  'use strict';

  var API = document.body.getAttribute('data-api') || '';
  var PIN_LENGTH = 6;      // same as in setup/booking-sheet-script.gs
  var TIMEOUT_MS = 30000;  // Google can be slow on island data
  var $ = function (id) { return document.getElementById(id); };

  /* ---------- Saved on this phone: name, session token, language ---------- */
  var memory = {};         // used when the browser blocks storage
  function load(key) { try { return localStorage.getItem(key); } catch (e) { return memory[key] || null; } }
  function save(key, value) {
    memory[key] = value;
    try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch (e) { /* private mode */ }
  }
  function loadSession() { try { return JSON.parse(load('kr-staff-session')); } catch (e) { return null; } }

  /* ---------- Words (from _data/staff_text.yml), same data-i18n idea as the public site ---------- */
  var TEXT = window.KR_STAFF_TEXT || {};
  // Thai or English. The first time, Thai if the phone or the public website is set to Thai.
  var lang = load('kr-staff-lang') || (load('kr-lang') === 'th' || /^th/i.test(navigator.language || '') ? 'th' : 'en');
  function t(key, values) {
    var entry = TEXT[key] || {};
    return String(entry[lang] || entry.en || key).replace(/\{(\w+)\}/g, function (all, k) {
      return values && values[k] !== undefined ? values[k] : all;
    });
  }
  // Fixed words in the page. Screens drawn later use t() directly and are drawn again after a switch.
  function applyText() {
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-i18n]').forEach(function (el) { el.textContent = t(el.getAttribute('data-i18n')); });
    document.querySelectorAll('[data-i18n-ph]').forEach(function (el) { el.placeholder = t(el.getAttribute('data-i18n-ph')); });
    document.querySelectorAll('[data-i18n-aria]').forEach(function (el) { el.setAttribute('aria-label', t(el.getAttribute('data-i18n-aria'))); });
    $('langBtn').textContent = lang === 'th' ? 'EN' : 'ไทย';
    $('langBtn').lang = lang === 'th' ? 'en' : 'th';
  }
  applyText();

  /* ---------- Talking to the Google script ---------- */
  var session = null;      // { token, name, role, until }

  // Resolves with the reply, or rejects with { code, minutes }.
  function api(action, data, timeout) {
    if (!API) return Promise.reject({ code: 'setup' });
    var token = session && session.token;
    var body = new URLSearchParams(data || {});
    body.set('action', action);
    if (token) body.set('token', token);
    var stop = new AbortController();
    var timer = setTimeout(function () { stop.abort(); }, timeout || TIMEOUT_MS);
    return fetch(API, { method: 'POST', body: body, signal: stop.signal, credentials: 'omit' })
      .then(function (r) { return r.json(); })
      .catch(function () { throw { code: 'network' }; })
      .then(function (reply) {
        clearTimeout(timer);
        if (!reply.ok) throw { code: reply.error, minutes: reply.minutes, booking: reply.booking, vehicle: reply.vehicle, by: reply.by, last: reply.last };
        if (session && session.token === token && reply.ttl) keepSession(reply);
        return reply;
      }, function (err) { clearTimeout(timer); throw err; });
  }

  function keepSession(reply) {
    session = {
      token: reply.token || session.token, name: reply.name || session.name, role: reply.role || session.role,
      until: Date.now() + reply.ttl * 1000
    };
    save('kr-staff-session', JSON.stringify(session));
  }
  function dropSession() { session = null; save('kr-staff-session', null); save('kr-staff-today', null); save('kr-staff-draft', null); wipe(); }

  /* ---------- Screens ---------- */
  function note(text, bad) {
    $('note').textContent = text || '';
    $('note').classList.toggle('bad', !!bad);
  }
  function errorText(err) {
    var key = 'err_' + err.code;
    return t(TEXT[key] ? key : 'err_server', err);
  }
  function show(id) {
    ['nameScreen', 'pinScreen', 'homeScreen', 'listScreen', 'bookingScreen', 'formScreen', 'checkScreen', 'fleetScreen', 'vehicleScreen', 'cashScreen', 'adminScreen'].forEach(function (s) { $(s).hidden = s !== id; });
    var inside = id !== 'nameScreen' && id !== 'pinScreen';
    $('signOut').hidden = $('nav').hidden = !inside;
    $('adminLink').hidden = !inside || !session || session.role !== 'admin';
    document.body.classList.toggle('has-nav', inside);
    window.scrollTo(0, 0);
  }

  function showSignIn() {
    var name = load('kr-staff-name');
    setPin('');
    if (!name) { show('nameScreen'); $('nameInput').focus(); return; }
    $('pinHello').textContent = t('hello', { name: name });
    show('pinScreen');
  }

  // Which screen: #today, #bookings, #booking/ID, #edit/ID, #confirm/ID, #checkout/ID, #checkin/ID, #pay/ID, #new,
  // #fleet, #vehicle/ID, #vehicle-edit/ID, #vehicle-new, #service/ID, #cash, #cash/DATE,
  // #pin (change my PIN), #admin, #staff/ID, #staff-new, #activity.
  // Using the address means the phone's own Back button works.
  function route() {
    if (!session) return;
    var parts = location.hash.slice(1).split('/'), page = parts[0];
    note(flash && flash.text, flash && flash.bad);
    flash = null;
    if (page === 'bookings') showList();
    else if (page === 'booking' && parts[1]) showBooking(parts[1]);
    else if ((page === 'edit' || page === 'confirm') && parts[1]) showForm(parts[1], page === 'confirm');
    else if (page === 'checkout' && parts[1]) showCheckOut(parts[1]);
    else if (page === 'checkin' && parts[1]) showCheckIn(parts[1]);
    else if (page === 'cash') showCash(parts[1]);
    else if (page === 'new') showForm(null);
    else if (page === 'fleet') showFleet();
    else if (page === 'vehicle' && parts[1]) showVehicle(parts[1]);
    else if (page === 'vehicle-edit' && parts[1]) showVehicleForm(parts[1]);
    else if (page === 'vehicle-new') showVehicleForm(null);
    else if (page === 'service' && parts[1]) showService(parts[1]);
    else if (page === 'pin') showMyPin();
    else if (page === 'admin') showAdmin();
    else if (page === 'staff' && parts[1]) showStaffForm(parts[1]);
    else if (page === 'staff-new') showStaffForm(null);
    else if (page === 'activity') showActivity();
    else if (page === 'villas') showVillas();
    else showToday();
    var tab = /^(admin|staff|activity|staff-new|pin|villas)$/.test(page) ? '' : /^(fleet|vehicle|service)/.test(page) ? 'fleet' : page === 'new' || page === 'bookings' ? page : /^(booking|edit|confirm|checkout|checkin)$/.test(page) ? 'bookings' : 'today';
    $('nav').querySelectorAll('a').forEach(function (a) {
      if (a.getAttribute('href') === '#' + tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }
  var previous = '', flash = null;   // the screen before this one; a message to show on the next one
  window.addEventListener('hashchange', function (e) {
    previous = e.oldURL.split('#')[1] || '';
    route();
  });
  // Goes back if that is where we came from, so the phone's Back button never shows a screen twice.
  function goBack(to, text, bad) {
    flash = text ? { text: text, bad: bad } : null;
    if (previous === to) { history.back(); return; }
    history.replaceState(null, '', '#' + to);
    route();
  }
  document.addEventListener('click', function (e) {
    var a = e.target.closest('a.st-back');
    if (!a || a.getAttribute('href') !== '#' + previous) return;
    e.preventDefault();
    goBack(previous);
  });

  // Nothing about customers stays on the page after signing out.
  function wipe() {
    ['today', 'list', 'bookingScreen', 'formScreen', 'checkScreen', 'fleetList', 'vehicleScreen'].forEach(function (id) { $(id).textContent = ''; });
    $('q').value = '';
    check = null; bookings = {}; listAt = 0; listError = null; older = false; listY = 0; fleet = null; fleetAt = 0;
  }

  function showToday() {
    drawWho();
    show('homeScreen');
    var saved = null;      // the last known day, shown at once while the new one loads
    try { saved = JSON.parse(load('kr-staff-today')); } catch (e) { /* ignore */ }
    if (saved && saved.date === bangkokDay(Date.now())) drawToday(saved);
    else { $('today').textContent = ''; $('todayDate').textContent = day(bangkokDay(Date.now())); }
    loadToday();
  }

  function drawWho() {
    $('who').textContent = session.name + ' · ' + t(session.role === 'admin' ? 'role_admin' : 'role_staff') + ' · ';
    $('who').appendChild(link('', t('change_my_pin'), '#pin'));
  }

  /* ---------- Today ---------- */
  var loading = null, loadedAt = 0;   // loading = the token of the request under way

  function loadToday() {
    var token = session.token;
    if (loading === token) return;
    loading = token;
    $('refresh').disabled = true;
    $('updated').textContent = t('updating');
    var mine = function () { return session && session.token === token; }; // still the same person?
    var done = function () { if (loading === token) { loading = null; $('refresh').disabled = false; } };
    api('today').then(function (data) {
      done();
      if (!mine()) return;
      loadedAt = Date.now();
      data.at = loadedAt;
      save('kr-staff-today', JSON.stringify(data));
      note('');
      drawWho();
      drawToday(data);
    }, function (err) {
      done();
      if (!mine()) return;
      $('updated').textContent = shownAt ? t('updated', { time: clock(shownAt) }) : '';
      failed(err);
    });
  }
  $('refresh').addEventListener('click', loadToday);

  // Dates are always Koh Phangan time, whatever the phone is set to.
  function bangkokDay(ms) { return new Date(ms + 7 * 3600000).toISOString().slice(0, 10); }
  function clock(ms) { return new Date(ms + 7 * 3600000).toISOString().slice(11, 16); }
  function day(ymd, short) {
    if (!ymd) return t('no_date');
    return new Date(ymd + 'T12:00:00Z').toLocaleDateString(lang === 'th' ? 'th-TH' : 'en-GB',
      { timeZone: 'UTC', weekday: short ? 'short' : 'long', day: 'numeric', month: short ? 'short' : 'long' });
  }
  function late(ms) {
    var min = Math.max(1, Math.floor(ms / 60000));
    if (min < 60) return t('late_min', { n: min });
    if (min < 48 * 60) return t('late_hours', { n: Math.floor(min / 60) });
    return t('late_days', { n: Math.floor(min / 1440) });
  }
  function vehicleName(id) {
    var names = window.KR_VEHICLES || {};
    return Object.prototype.hasOwnProperty.call(names, id) ? names[id] : id;
  }

  // Customers' words are only ever added as text, never as HTML.
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function section(title, count, cls) {
    var s = el('section', 'st-sec' + (cls ? ' ' + cls : '')), h = el('h2');
    h.appendChild(el('span', '', title));
    if (count !== null) h.appendChild(el('span', '', String(count)));
    s.appendChild(h);
    $('today').appendChild(s);
    return s;
  }
  // rows: [name, second line, right side, third line in red (optional), booking ID or #page to open (optional)]
  function list(parent, rows, empty) {
    if (!rows.length) { parent.appendChild(el('p', 'st-none', empty)); return; }
    var ul = el('ul', 'st-list');
    rows.forEach(function (r) {
      var li = el('li'), left = el('div');
      left.appendChild(el('b', '', r[0] || t('no_name')));
      left.appendChild(el('span', '', r[1]));
      if (r[3]) left.appendChild(el('span', 'warn', r[3]));
      var box = li;
      if (r[4]) { box = el('a'); box.href = r[4].charAt(0) === '#' ? r[4] : '#booking/' + r[4]; li.appendChild(box); }
      box.appendChild(left);
      box.appendChild(el('div', 'when', r[2]));
      ul.appendChild(li);
    });
    parent.appendChild(ul);
  }

  var shownAt = 0;
  function drawToday(d) {
    shownAt = d.at;
    $('todayDate').textContent = day(d.date);
    $('updated').textContent = loading ? t('updating') : t('updated', { time: clock(d.at) });
    $('today').textContent = '';
    var car = function (x) { return vehicleName(x.vehicle) + (x.plate ? ' · ' + x.plate.replace(/ /g, '\u00a0') : ''); };

    if (d.overdue.length) {
      list(section(t('overdue'), d.overdue.length, 'st-late'), d.overdue.map(function (x) {
        return [x.name, car(x), late(d.now - x.due), '', x.id];
      }));
    }
    list(section(t('pickups'), d.pickups.length), d.pickups.map(function (x) {
      return [x.name, car({ vehicle: x.vehicle, plate: x.plate }), x.time,
        x.date < d.date ? t('missed', { date: day(x.date, true) }) : x.noUnit && isTwoWheels(x.vehicle) ? t('no_unit') : '', x.id];
    }), t('no_pickups'));
    list(section(t('returns'), d.returns.length), d.returns.map(function (x) {
      return [x.name, car(x), x.due === null ? t('no_date') : clock(x.due), '', x.id];
    }), t('no_returns'));

    var req = section(t('requests'), d.requestCount);
    list(req, d.requests.map(function (x) {
      var past = x.date && x.date < d.date;
      return [x.name, x.vehicle, past ? x.time : (x.date === d.date ? t('today') : day(x.date, true)) + (x.time ? ', ' + x.time : ''),
        past ? t('date_passed', { date: day(x.date, true) }) : '', x.id];
    }), t('no_requests'));
    if (d.requestCount > d.requests.length) {
      var all = el('a', 'st-back', t('more', { n: d.requestCount }));
      all.href = '#bookings';
      req.appendChild(all);
    }

    if (d.service && d.service.length) {
      list(section(t('service_due'), d.service.length), d.service.map(function (f) {
        var first = f.due[0];
        return [f.plate, vehicleName(f.vehicle) + ' · ' + serviceType(first.type), '', serviceWhen(first), '#vehicle/' + f.id];
      }));
    }
    drawFleet(d.fleet);
    $('today').appendChild(link('st-act st-edit', t('cash_today'), '#cash'));
  }

  function drawFleet(fleet) {
    var states = [['Available', 'st_available'], ['Rented', 'st_rented'], ['Maintenance', 'st_maintenance'], ['Out of service', 'st_out']];
    var ids = Object.keys(fleet), box = section(t('vehicles'), null);
    if (!ids.length) { box.appendChild(el('p', 'st-none', t('no_vehicles'))); return; }
    var counts = el('div', 'st-counts');
    states.forEach(function (s) {
      var n = ids.reduce(function (sum, id) { return sum + (fleet[id][s[0]] || 0); }, 0);
      if (!n && s[0] === 'Out of service') return;
      var cell = el('div');
      cell.appendChild(el('b', '', String(n)));
      cell.appendChild(el('span', '', t(s[1])));
      counts.appendChild(cell);
    });
    box.appendChild(counts);
    var ul = el('ul', 'st-list');
    ids.forEach(function (id) {
      var total = Object.keys(fleet[id]).reduce(function (sum, s) { return sum + fleet[id][s]; }, 0);
      var li = el('li');
      li.appendChild(el('div', '', vehicleName(id)));
      li.appendChild(el('div', '', t('of_total', { n: fleet[id].Available || 0, total: total })));
      ul.appendChild(li);
    });
    box.appendChild(ul);
  }

  // For every request made while signed in.
  function failed(err) {
    if (err.code === 'session') { dropSession(); showSignIn(); note(errorText(err)); return; }
    note(errorText(err), true);
    window.scrollTo(0, 0);
  }

  /* ---------- Bookings: list ---------- */
  var bookings = {};       // id → booking, kept in memory only
  var listAt = 0, listError = null, listLoading = false, hasOlder = false, older = false, limit = 50, listY = 0;
  var saving = false;
  var OPEN = ['New', 'Contacted', 'Confirmed', 'Picked up'];
  var FILTERS = [['ongoing', OPEN], ['done', ['Returned', 'Cancelled']]];
  var filter = 0;
  var view = load('kr-staff-view') === 'list' ? 'list' : 'cal';   // calendar or list, remembered on this phone
  var settings = { villas: [], depositScooter: '', depositCar: '' }; // from the Sheet (Admin → Villas and deposit)
  function keepSettings(r) { if (r && r.settings) settings = r.settings; }

  function slug(s) { return s.toLowerCase().replace(/[^a-z]+/g, '_'); }
  function statusText(s) { var k = 'bk_' + slug(s); return TEXT[k] ? t(k) : s; }
  function tag(status) { return el('span', 'st-tag is-' + slug(status).replace(/_/g, '-'), statusText(status)); }
  function addDays(ymd, n) { return new Date(Date.parse(ymd + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10); }

  FILTERS.forEach(function (f, i) {
    var b = el('button', 'st-chip', t(f[0]));
    b.type = 'button';
    b.setAttribute('data-i18n', f[0]);
    b.addEventListener('click', function () { filter = i; filtered(); });
    $('statusChips').appendChild(b);
  });
  [['calendar', 'cal'], ['list_view', 'list']].forEach(function (o) {
    var b = el('button', 'st-chip', t(o[0]));
    b.type = 'button';
    b.setAttribute('data-i18n', o[0]);
    b.setAttribute('data-view', o[1]);
    b.addEventListener('click', function () { view = o[1]; save('kr-staff-view', view); drawList(); });
    $('viewChips').appendChild(b);
  });
  $('q').addEventListener('input', filtered);
  $('q').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('q').blur(); });
  function filtered() { limit = 50; older = false; drawList(); }

  function conditions() {
    return { q: $('q').value.trim(), status: FILTERS[filter][1].join(','), from: '', to: '' };
  }
  // Same rules as matches_() in the Google script.
  function matches(b, c) {
    if (c.status && c.status.split(',').indexOf(b.status) < 0) return false;
    if (c.from && !(b.date >= c.from)) return false;
    if (c.to && !(b.date && b.date <= c.to)) return false;
    var q = c.q.toLowerCase();
    if (!q) return true;
    var digits = q.replace(/\D/g, '').replace(/^0+/, '');
    return [b.name, b.phone, b.vehicle, b.plate, b.notes, b.staffNotes, b.villa, b.id].join('\n').toLowerCase().indexOf(q) > -1 ||
      (digits.length > 3 && b.phone.replace(/\D/g, '').indexOf(digits) > -1);
  }

  function showList() {
    var y = listY;
    show('listScreen');
    drawList();
    window.scrollTo(0, y);
    if (Date.now() - listAt > 60000) loadList();
  }
  window.addEventListener('scroll', function () { if (!$('listScreen').hidden) listY = window.scrollY; }, { passive: true });

  function loadList(search) {
    if (listLoading) return;
    listLoading = true;
    listError = null;
    var token = session.token;
    var mine = function () { return session && session.token === token; };
    drawList();
    api('listBookings', search).then(function (r) {
      listLoading = false;
      if (!mine()) return;
      keepSettings(r);
      if (search) older = true;
      else { bookings = {}; listAt = Date.now(); hasOlder = r.more; }
      r.bookings.forEach(function (b) { bookings[b.id] = b; });
      drawList();
    }, function (err) {
      listLoading = false;
      if (!mine()) return;
      listError = err;
      drawList();
      if (err.code === 'session' || !$('listScreen').hidden) failed(err);
    });
  }
  $('older').addEventListener('click', function () {
    if (listError && !listAt) { note(''); loadList(); return; }
    var c = conditions();
    c.older = '1';
    note('');
    loadList(c);
  });

  function drawList() {
    if ($('listScreen').hidden) return;
    Array.prototype.forEach.call($('viewChips').children, function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-view') === view)); });
    $('calBox').hidden = view !== 'cal';
    $('listBox').hidden = view === 'cal';
    if (view === 'cal') { drawCalendarView(); return; }
    var c = conditions(), now = bangkokDay(Date.now());
    Array.prototype.forEach.call($('statusChips').children, function (b, i) { b.setAttribute('aria-pressed', String(i === filter)); });
    var found = Object.keys(bookings).map(function (id) { return bookings[id]; }).filter(function (b) { return matches(b, c); });
    var soonestFirst = filter === 0;   // ongoing ones by pickup date, finished ones newest first
    found.sort(function (a, b) {
      var x = a.date + a.time, y = b.date + b.time;
      return x === y ? 0 : (x < y) === soonestFirst ? -1 : 1;
    });
    $('listInfo').textContent = listLoading ? t('loading') : found.length === 1 ? t('found_1') : found.length || !listAt ? (listAt ? t('found', { n: found.length }) : '') : t('none_found');
    $('list').textContent = '';
    var ul = el('ul', 'st-list');
    found.slice(0, limit).forEach(function (b) {
      var li = el('li'), a = el('a'), left = el('div');
      a.href = '#booking/' + b.id;
      left.appendChild(el('b', '', b.name || t('no_name')));
      left.appendChild(el('span', '', [b.vehicle + (b.plate ? ' · ' + b.plate.replace(/ /g, '\u00a0') : ''), b.villa].filter(Boolean).join(' · ')));
      left.appendChild(tag(b.status));
      a.appendChild(left);
      a.appendChild(el('div', 'when' + (b.date && b.date < now && filter === 0 && b.status !== 'Picked up' ? ' warn' : ''),
        (b.date === now ? t('today') : day(b.date, true)) + (b.returnDate ? ' →\n' + day(b.returnDate, true) : '')));
      li.appendChild(a);
      ul.appendChild(li);
    });
    if (found.length) $('list').appendChild(ul);
    if (found.length > limit) {
      var more = el('button', 'btn btn--ghost st-wide', t('show_more'));
      more.type = 'button';
      more.addEventListener('click', function () { limit += 50; drawList(); });
      $('list').appendChild(more);
    }
    var retry = listError && !listAt;
    $('older').hidden = !retry && (older || !hasOlder || !listAt);
    $('older').disabled = listLoading;
    $('older').textContent = t(retry ? 'refresh' : 'older');
  }

  /* ---------- Bookings: calendar, one row per villa ---------- */
  var calStart = '';                 // the first day shown
  var CAL_DAYS = 28, CAL_W = 44;     // days shown, and the width of one day in pixels
  // Days of a rental: nights between the dates, at least one. Same as nights_() in the Google script.
  function nights(from, to) {
    if (!from || !to) return 1;
    return Math.max(1, Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000));
  }
  function daysBetween(a, b) { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000); }

  function drawCalendarView() {
    var box = $('calBox'), today = bangkokDay(Date.now()), keepX = null;
    var old = box.querySelector('.st-pms-scroll');
    if (old && calStart) keepX = old.scrollLeft;
    if (!calStart) calStart = addDays(today, -3);
    box.textContent = '';

    var bar = el('div', 'st-pms-nav');
    bar.appendChild(button('st-chip', '‹', function () { calStart = addDays(calStart, -7); drawCalendarView(); }));
    bar.appendChild(button('st-chip', t('today'), function () { calStart = addDays(today, -3); drawCalendarView(); box.querySelector('.st-pms-scroll').scrollLeft = 0; }));
    bar.appendChild(button('st-chip', '›', function () { calStart = addDays(calStart, 7); drawCalendarView(); }));
    var info = el('span', 'st-hint st-small', listLoading ? t('loading') : '');
    info.setAttribute('aria-live', 'polite');
    bar.appendChild(info);
    box.appendChild(bar);

    // Rows: the villas in the order the admin gave, then villas only old bookings mention, then "No villa".
    var rows = settings.villas.slice(), shown = Object.keys(bookings).map(function (id) { return bookings[id]; }).filter(function (b) {
      return b.date && b.status !== 'Cancelled';
    });
    shown.forEach(function (b) { if (b.villa && rows.indexOf(b.villa) < 0) rows.push(b.villa); });
    rows.push('');

    var end = addDays(calStart, CAL_DAYS);
    var scroll = el('div', 'st-pms-scroll'), grid = el('div', 'st-pms');
    grid.style.width = (CAL_W * CAL_DAYS) + 'px';
    var head = el('div', 'st-pms-row st-pms-head');
    head.appendChild(el('div', 'st-pms-name', ''));
    var cells = el('div', 'st-pms-days');
    cells.style.width = (CAL_W * CAL_DAYS) + 'px';
    for (var i = 0; i < CAL_DAYS; i++) {
      var d = addDays(calStart, i), date = new Date(d + 'T12:00:00Z');
      var cell = el('div', 'st-pms-day' + (d === today ? ' is-today' : '') + (date.getUTCDay() === 0 || date.getUTCDay() === 6 ? ' is-weekend' : ''));
      cell.appendChild(el('span', '', date.toLocaleDateString(lang === 'th' ? 'th-TH' : 'en-GB', { timeZone: 'UTC', weekday: 'narrow' })));
      cell.appendChild(el('b', '', String(date.getUTCDate())));
      if (date.getUTCDate() === 1 || i === 0) cell.appendChild(el('span', 'st-pms-month', date.toLocaleDateString(lang === 'th' ? 'th-TH' : 'en-GB', { timeZone: 'UTC', month: 'short' })));
      cells.appendChild(cell);
    }
    head.appendChild(cells);
    grid.appendChild(head);

    rows.forEach(function (villa) {
      var mine = shown.filter(function (b) { return (b.villa || '') === villa; }).map(function (b) {
        var last = b.returnDate && b.returnDate >= b.date ? b.returnDate : b.date;
        if (b.status === 'Picked up' && last < today) last = today;            // late: still out
        // Bars run from midday to midday, like a hotel calendar; a same-day rental fills its day.
        var from = daysBetween(calStart, b.date) + (last === b.date ? 0.1 : 0.5), to = daysBetween(calStart, last) + (last === b.date ? 0.9 : 0.5);
        return { b: b, from: from, to: to };
      }).filter(function (x) { return x.to > 0 && x.from < CAL_DAYS; }).sort(function (a, b) { return a.from - b.from; });
      var lanes = [];                    // several vehicles at one villa at once: one line each
      mine.forEach(function (x) {
        for (var l = 0; l < lanes.length && lanes[l] > x.from; l++);
        lanes[l] = x.to;
        x.lane = l;
      });
      var row = el('div', 'st-pms-row');
      row.appendChild(el('div', 'st-pms-name', villa || t('no_villa')));
      var track = el('div', 'st-pms-days st-pms-track');
      track.style.height = (Math.max(1, lanes.length) * 38 + 6) + 'px';
      track.style.width = (CAL_W * CAL_DAYS) + 'px';
      var off = daysBetween(calStart, today);
      if (off >= 0 && off < CAL_DAYS) { var line = el('div', 'st-pms-now'); line.style.left = (off * CAL_W) + 'px'; line.style.width = CAL_W + 'px'; track.appendChild(line); }
      mine.forEach(function (x) {
        var b = x.b, a = link('st-pms-bar is-' + slug(b.status).replace(/_/g, '-'), undefined, '#booking/' + b.id);
        var left = Math.max(0, x.from), right = Math.min(CAL_DAYS, x.to);
        a.style.left = (left * CAL_W) + 'px';
        a.style.width = Math.max(CAL_W * 0.8, (right - left) * CAL_W - 2) + 'px';
        a.style.top = (x.lane * 38 + 4) + 'px';
        var n = nights(b.date, b.returnDate || b.date);
        a.appendChild(el('b', '', b.name || t('no_name')));
        a.appendChild(el('span', '', [b.plate || b.vehicle, t('n_days', { n: n })].filter(Boolean).join(' · ')));
        a.title = (b.name || '') + ' · ' + (b.vehicle || '') + ' · ' + day(b.date, true) + ' → ' + day(b.returnDate || b.date, true);
        track.appendChild(a);
      });
      row.appendChild(track);
      grid.appendChild(row);
    });
    scroll.appendChild(grid);
    box.appendChild(scroll);
    if (keepX !== null) scroll.scrollLeft = keepX;

    var key = el('div', 'st-pms-key');
    [['New', 'bk_new'], ['Confirmed', 'bk_confirmed'], ['Picked up', 'bk_picked_up'], ['Returned', 'bk_returned']].forEach(function (k) {
      key.appendChild(el('span', 'st-pms-bar is-' + slug(k[0]).replace(/_/g, '-'), t(k[1])));
    });
    box.appendChild(key);
    if (!settings.villas.length && session && session.role === 'admin') box.appendChild(link('st-act st-edit', t('villas_add'), '#villas'));
    if (listError && !listAt) box.appendChild(button('btn btn--ghost st-wide', t('refresh'), function () { note(''); loadList(); }));
    if (calStart < addDays(today, -RECENT_SHOWN)) box.appendChild(el('p', 'st-hint st-small', t('cal_older')));
  }
  var RECENT_SHOWN = 30;   // the list holds everything open plus the last 30 days

  /* ---------- Bookings: one booking ---------- */
  function onPage(page, id) { return session && location.hash === '#' + page + '/' + id; }

  // Shows what this phone already knows at once, then asks for the latest.
  function withBooking(id, page, draw) {
    var known = bookings[id];
    if (known) draw(known);
    api('getBooking', { id: id }).then(function (r) {
      if (r.rental) r.booking.rental = r.rental;
      if (r.money) r.booking.money = r.money;
      bookings[id] = r.booking;
      if (onPage(page, id) && !saving && (!known || JSON.stringify(known) !== JSON.stringify(r.booking))) draw(r.booking);
    }, function (err) {
      if (err.code === 'gone') delete bookings[id];
      if (onPage(page, id) || err.code === 'session') failed(err);
    });
  }

  // Sends only the changed fields, with the old values, so nobody's work is overwritten.
  // extra: { paid: 'Yes' } records the rental as paid in the same step.
  function change(b, changes, extra) {
    var was = {}, data = { id: b.id, changes: JSON.stringify(changes) };
    Object.keys(changes).forEach(function (k) { was[k] = b[k]; });
    data.was = JSON.stringify(was);
    Object.keys(extra || {}).forEach(function (k) { data[k] = extra[k]; });
    saving = true;
    note('');
    return api('updateBooking', data).then(function (r) {
      saving = false;
      if (b.rental) r.booking.rental = b.rental;
      if (b.money && !(extra && extra.paid)) r.booking.money = b.money;
      bookings[b.id] = r.booking;
      loadedAt = fleetAt = 0;
      return r.booking;
    }, function (err) {
      saving = false;
      if (err.booking) bookings[b.id] = err.booking;
      throw err;
    });
  }

  function link(cls, text, href) {
    var a = el('a', cls, text);
    a.href = href;
    return a;
  }
  function button(cls, text, fn) {
    var b = el('button', cls, text);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  }

  function showBooking(id) {
    show('bookingScreen');
    $('bookingScreen').textContent = '';
    $('bookingScreen').appendChild(el('p', 'st-hint', t('loading')));
    withBooking(id, 'booking', drawBooking);
  }

  function depositText(type) { return type ? t('dep_' + slug(type)) : ''; }
  function isTwoWheels(vehicle) { return (window.KR_TWO_WHEELS || []).indexOf(modelId(vehicle)) > -1; }

  function drawBooking(b) {
    var box = $('bookingScreen');
    box.textContent = '';
    var closed = b.status === 'Picked up' || b.status === 'Returned';

    box.appendChild(link('st-back', '← ' + t('bookings'), '#bookings'));
    box.appendChild(el('h1', 'st-hed', b.name || t('no_name')));
    box.appendChild(tag(b.status));

    var facts = el('dl', 'st-facts');
    [['phone', b.phone], ['villa', b.villa || (b.status === 'New' ? '' : t('no_villa'))], ['vehicle', b.vehicle || t('not_set')],
      ['plate', b.plate || b.fleetId], ['pickup', b.date ? day(b.date, true) : t('not_set')], ['return', b.returnDate ? day(b.returnDate, true) : t('not_set')],
      ['daily_rate', b.rate ? baht(b.rate) : ''], ['deposit', depositText(b.deposit)], ['customer_notes', b.notes], ['language', b.language]].forEach(function (f) {
      if (!f[1]) return;
      var row = el('div');
      row.appendChild(el('dt', '', t(f[0])));
      row.appendChild(el('dd', '', f[1]));
      facts.appendChild(row);
    });
    box.appendChild(facts);

    if (b.status === 'New' || b.status === 'Contacted') box.appendChild(link('st-act st-act--main st-go', t('confirm_booking'), '#confirm/' + b.id));
    if (b.status === 'Confirmed') box.appendChild(link('st-act st-act--main st-go', t('check_out'), '#checkout/' + b.id));
    if (b.status === 'Picked up') {
      box.appendChild(link('st-act st-act--main st-go', t('check_in'), '#checkin/' + b.id));
      box.appendChild(link('st-act st-edit', t('extend'), '#edit/' + b.id));
    }
    if (b.money) drawMoney(box, b);
    if (b.rental) drawRental(box, b);
    if (!closed && b.status !== 'Cancelled') box.appendChild(link('st-act st-edit', t('edit'), '#edit/' + b.id));
  }
  function lock(box, yes) {
    box.querySelectorAll('button,input,select,textarea').forEach(function (x) { x.disabled = yes; });
  }

  /* ---------- Bookings: new / edit form ---------- */
  function randomId() {
    return Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(16)), function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
  }

  function showForm(id, confirming) {
    show('formScreen');
    $('formScreen').textContent = '';
    $('formScreen').removeAttribute('data-touched');
    if (id) {
      $('formScreen').appendChild(el('p', 'st-hint', t('loading')));
      withBooking(id, confirming ? 'confirm' : 'edit', function (b) {
        if (!$('formScreen').getAttribute('data-touched')) drawForm(b, confirming); // never wipe what someone is typing
      });
      return;
    }
    drawForm({ name: '', phone: '', vehicle: '', villa: '', date: bangkokDay(Date.now()), returnDate: '', rate: '', deposit: '' }, false);
  }

  // When a booking takes a vehicle. Same as busyOne_() in the Google script: without times, midday.
  function span(date, time, returnDate, returnTime) {
    return { from: date + 'T' + (time || '12:00'), to: !returnDate ? date + 'T24:00' : returnDate + 'T' + (returnTime || (returnDate === date ? '24:00' : '12:00')) };
  }

  function drawForm(b, confirming) {
    if (b.status === 'Picked up') { drawExtend(b); return; }
    var form = $('formScreen'), isNew = !b.id, request = isNew ? randomId() : '';
    var asking = isNew || confirming;           // deposit and "paid?" are asked when the booking is made or confirmed
    form.textContent = '';
    if (!isNew) form.appendChild(link('st-back', '← ' + t('back'), '#booking/' + b.id));
    form.appendChild(el('h1', 'st-hed', t(isNew ? 'new_booking' : confirming ? 'confirm_title' : 'edit_title')));

    var inputs = {}, v = { deposit: b.deposit || '', paid: '' }, groups = {};
    var touched = function () { form.setAttribute('data-touched', '1'); };
    var field = function (parent, key, label, input, value) {
      var lab = el('label', parent === form ? 'st-lab' : '');
      input.className = 'st-input';
      input.value = value || '';
      lab.appendChild(el('span', '', t(label)));
      lab.appendChild(input);
      parent.appendChild(lab);
      inputs[key] = input;
      input.addEventListener('input', function () { input.classList.remove('st-bad'); touched(); });
      return input;
    };
    var input = function (type, max) { var i = el('input'); i.type = type; if (max) i.maxLength = max; i.autocomplete = 'off'; return i; };
    var select = function (options) {
      var s = el('select');
      options.forEach(function (o) { var x = el('option', '', o[1]); x.value = o[0]; s.appendChild(x); });
      return s;
    };

    field(form, 'name', 'name', input('text', 80), b.name);
    field(form, 'phone', 'phone', input('tel', 40), b.phone);
    var villa = field(form, 'villa', 'villa', el('select'), '');
    var drawVillas = function () {
      var names = settings.villas.slice(), now = villa.value || b.villa || '';
      if (now && names.indexOf(now) < 0) names.push(now);
      villa.textContent = '';
      [['', t('no_villa')]].concat(names.map(function (n) { return [n, n]; })).forEach(function (o) { var x = el('option', '', o[1]); x.value = o[0]; villa.appendChild(x); });
      villa.value = now;
    };
    drawVillas();
    var cars = Object.keys(window.KR_VEHICLES || {}).map(function (k) { return window.KR_VEHICLES[k]; });
    if (b.vehicle && cars.indexOf(b.vehicle) < 0) cars.push(b.vehicle);
    field(form, 'vehicle', 'vehicle', select([['', t('choose')]].concat(cars.map(function (c) { return [c, c]; }))), b.vehicle);
    var unitAt = el('div');
    form.appendChild(unitAt);
    var dates = el('div', 'st-two st-lab-row');
    form.appendChild(dates);
    field(dates, 'date', 'pickup_date', input('date'), b.date);
    field(dates, 'returnDate', 'return_day', input('date'), b.returnDate);
    inputs.returnDate.min = inputs.date.value;
    inputs.date.addEventListener('input', function () { inputs.returnDate.min = inputs.date.value; });

    // The daily price: the website's price for that vehicle, until someone types the agreed one.
    var rate = field(form, 'rate', 'daily_rate_thb', input('text', 9), b.rate);
    rate.inputMode = 'numeric';
    var rateTyped = !!b.rate;
    var sum = el('p', 'st-hint');
    sum.setAttribute('aria-live', 'polite');
    form.appendChild(sum);
    var cleanRate = function () { return rate.value.replace(/[ ,.]/g, ''); };
    var drawSum = function () {
      var r = cleanRate(), n = inputs.date.value && inputs.returnDate.value && inputs.returnDate.value >= inputs.date.value ? nights(inputs.date.value, inputs.returnDate.value) : 0;
      sum.textContent = /^[1-9]\d{0,6}$/.test(r) && n ? t('days_x_rate', { n: n, rate: thousands(r), total: baht(n * Number(r)) }) : '';
    };
    var suggestRate = function () {
      if (rateTyped) return;
      var price = (window.KR_DAY_RATES || {})[modelId(inputs.vehicle.value)];
      rate.value = price ? String(price) : '';
    };
    rate.addEventListener('input', function () { rateTyped = !!rate.value; drawSum(); });
    inputs.vehicle.addEventListener('input', function () { suggestRate(); drawSum(); });
    ['date', 'returnDate'].forEach(function (k) { inputs[k].addEventListener('input', drawSum); });
    suggestRate();
    drawSum();

    groups.deposit = choice(form, 'deposit', [['Cash', t('dep_cash')], ['Passport held', t('dep_passport_held')], ['None', t('dep_none')]], v.deposit,
      function (x) { v.deposit = x; touched(); });
    if (asking) groups.paid = choice(form, 'paid_q', [['Yes', t('ans_yes')], ['No', t('ans_no')]], v.paid, function (x) { v.paid = x; touched(); });

    // Which vehicle of that model: needed now for a scooter, can wait until check-out for a car.
    var unit = field(unitAt, 'fleetId', 'which_one', el('select'), '');
    unit.parentNode.className = 'st-lab';
    var unitHint = el('p', 'st-hint st-small');
    unitAt.appendChild(unitHint);
    var wanted = b.fleetId || '';
    unit.addEventListener('change', function () { wanted = unit.value; });
    var drawUnits = function () {
      if (!fleet || !unit.isConnected) return;
      var model = modelId(inputs.vehicle.value), two = isTwoWheels(inputs.vehicle.value);
      var units = fleet.vehicles.filter(function (f) { return (!model || f.vehicle === model) && (f.status !== 'Out of service' || f.id === b.fleetId); });
      var hasDates = inputs.date.value && inputs.returnDate.value;
      var when = span(inputs.date.value, b.time, inputs.returnDate.value, b.returnTime);
      var free = units.filter(function (f) { return f.status !== 'Out of service' && !(hasDates && clash(f.id, when.from, when.to, b.id)); });
      var isFree = function (id) { return free.some(function (f) { return f.id === id; }); };
      unit.textContent = '';
      var add = function (value, text, off) { var o = el('option', '', text); o.value = value; o.disabled = !!off; unit.appendChild(o); };
      add('', two || !inputs.vehicle.value ? t('choose') : t('later_at_checkout'));
      units.forEach(function (f) {
        var why = f.status === 'Out of service' ? t('st_out') : !isFree(f.id) ? t('booked_then') : f.status === 'Maintenance' ? t('st_maintenance') : '';
        add(f.id, f.plate + (model ? '' : ' · ' + vehicleName(f.vehicle)) + (why ? ' – ' + why : ''), !isFree(f.id));
      });
      if (wanted && isFree(wanted)) unit.value = wanted;
      else if (two && hasDates && (asking || b.status === 'Confirmed')) { // suggest a scooter that is ready now, or else any free one
        var best = free.filter(function (f) { return f.status === 'Available'; })[0] || free[0];
        unit.value = best ? best.id : '';
      } else unit.value = '';
      if (unit.value) unit.classList.remove('st-bad');
      unitHint.textContent = !inputs.vehicle.value ? '' : !units.length ? t('no_units') : hasDates ? t('free_count', { n: free.length, total: units.length }) + (two ? '' : ' ' + t('plate_optional')) : t('pick_dates');
    };
    ['vehicle', 'date', 'returnDate'].forEach(function (k) { inputs[k].addEventListener('input', drawUnits); });
    unitHint.textContent = t('loading');
    drawUnits();
    loadFleet(function () { keepSettings(fleet); drawVillas(); drawUnits(); }, function (err) { if (unit.isConnected) { unitHint.textContent = ''; failed(err); } });

    var label = t(isNew ? 'add_booking' : confirming ? 'save_confirm' : 'save');
    var submit = el('button', 'btn', label);
    submit.type = 'submit';
    form.appendChild(submit);

    // Cancelling: tap twice, so it doesn't happen by accident.
    if (!isNew && b.status !== 'Cancelled') {
      var sure = false, cancel = button('st-act st-edit st-cancel', t('cancel_booking'), function () {
        if (saving) return;
        if (!sure) { sure = true; cancel.textContent = t('cancel_sure'); cancel.classList.add('st-act--danger'); return; }
        lock(form, true);
        cancel.textContent = t('saving');
        change(b, { status: 'Cancelled' }).then(function () {
          if (session) goBack('booking/' + b.id, t('cancelled_done'));
        }, function (err) { lock(form, false); cancel.textContent = t('cancel_booking'); sure = false; failed(err); });
      });
      form.appendChild(cancel);
    }

    form.onsubmit = function (e) {
      e.preventDefault();
      if (saving) return;
      var val = {};
      Object.keys(inputs).forEach(function (k) { val[k] = inputs[k].value.trim(); });
      val.rate = cleanRate();
      val.deposit = v.deposit;
      var status = asking ? 'Confirmed' : b.status, bad = [];
      var need = ['name', 'phone'];
      if (asking || status === 'Confirmed') need = need.concat(['vehicle', 'date', 'returnDate']);
      if (asking) need = need.concat(['rate']);
      if ((asking || status === 'Confirmed') && isTwoWheels(val.vehicle)) need.push('fleetId');
      need.forEach(function (k) { if (!val[k]) bad.push(k); });
      if (val.rate && !/^[1-9]\d{0,6}$/.test(val.rate)) bad.push('rate');
      var early = !bad.length && val.returnDate && val.date && val.returnDate < val.date;
      if (early) bad.push('returnDate');
      Object.keys(inputs).forEach(function (k) { inputs[k].classList.toggle('st-bad', bad.indexOf(k) > -1); });
      var missingChoice = Object.keys(groups).filter(function (k) { var w = !v[k] && (asking || k !== 'deposit'); groups[k].classList.toggle('st-bad', w); return w; });
      if (bad.length || missingChoice.length) {
        note(t(early ? 'err_return_early' : bad.join() !== 'fleetId' ? 'err_missing' : unit.querySelector('option:not([value=""]):not(:disabled)') ? 'err_unit' : 'err_none_free'), true);
        (bad.length ? inputs[bad[0]] : groups[missingChoice[0]]).scrollIntoView({ block: 'center' });
        return;
      }
      var changes = {}, job, extra = asking && v.paid === 'Yes' ? { paid: 'Yes' } : null;
      ['name', 'phone', 'villa', 'vehicle', 'fleetId', 'date', 'returnDate', 'rate', 'deposit'].forEach(function (k) {
        if (k === 'fleetId' && !fleet) return;
        if (isNew ? val[k] : val[k] !== (b[k] || '')) changes[k] = val[k];
      });
      if (!isNew) {
        if (confirming) changes.status = 'Confirmed';
        if (!Object.keys(changes).length && !extra) { location.hash = '#booking/' + b.id; return; }
        job = change(b, changes, extra);
      } else {
        saving = true;
        note('');
        changes.request = request;   // the same for every retry, so a booking is never added twice
        changes.paid = v.paid;
        job = api('createBooking', changes).then(function (r) { saving = false; loadedAt = listAt = fleetAt = 0; return r; }, function (err) { saving = false; throw err; });
      }
      var at = location.hash;
      lock(form, true);
      submit.textContent = t('saving');
      job.then(function (r) {
        if (location.hash !== at || !session) return;
        if (extra) delete bookings[b.id];     // fetch the payment too
        goBack('booking/' + r.id, t('saved'));
      }, function (err) {
        if (location.hash !== at && err.code !== 'session') return;
        lock(form, false);
        submit.textContent = label;
        if (err.code === 'changed') goBack('booking/' + b.id, errorText(err), true);
        else failed(err);
        if (err.code === 'taken' || err.code === 'unit') { fleetAt = 0; loadFleet(drawUnits, function () {}); }
      });
    };
  }

  /* ---------- Keeping a vehicle longer ---------- */
  function labelled(parent, label, input, value) {
    var lab = el('label', 'st-lab');
    input.className = 'st-input';
    input.value = value || '';
    lab.appendChild(el('span', '', t(label)));
    lab.appendChild(input);
    parent.appendChild(lab);
    return input;
  }
  function typed(type) { var i = el('input'); i.type = type; i.autocomplete = 'off'; return i; }
  function returnFields(form, b) {
    var r = { date: labelled(form, 'return_day', typed('date'), b.returnDate) };
    r.date.min = bangkokDay(Date.now());
    return r;
  }

  function drawExtend(b) {
    var form = $('formScreen');
    form.textContent = '';
    form.appendChild(link('st-back', '← ' + t('back'), '#booking/' + b.id));
    form.appendChild(el('h1', 'st-hed', t('extend')));
    form.appendChild(el('p', 'st-hint', b.name + ' · ' + (b.plate || b.vehicle)));
    var back = returnFields(form, b), submit = el('button', 'btn', t('save')), at = location.hash;
    back.date.addEventListener('input', function () { back.date.classList.remove('st-bad'); form.setAttribute('data-touched', '1'); });
    submit.type = 'submit';
    form.appendChild(submit);
    form.onsubmit = function (e) {
      e.preventDefault();
      if (saving) return;
      back.date.classList.toggle('st-bad', !back.date.value);
      if (!back.date.value) { note(t('err_missing'), true); return; }
      if (back.date.value === b.returnDate) { location.hash = '#booking/' + b.id; return; }
      var job = change(b, { returnDate: back.date.value });
      lock(form, true);
      submit.textContent = t('saving');
      job.then(function () {
        if (location.hash === at && session) goBack('booking/' + b.id, t('saved'));
      }, function (err) {
        if (location.hash !== at && err.code !== 'session') return;
        lock(form, false);
        submit.textContent = t('save');
        if (err.code === 'changed') goBack('booking/' + b.id, errorText(err), true);
        else failed(err);
      });
    };
  }

  /* ---------- What was recorded at the handover ---------- */
  function fuelText(f) { return f === 'Full' ? t('fuel_full') : f === 'Empty' ? t('fuel_empty') : f; }
  function thousands(n) { return Number(n).toLocaleString('en'); }

  function moment(ms) { return ms ? day(bangkokDay(ms), true) + ', ' + clock(ms) : ''; }
  function factList(box, rows) {
    var facts = el('dl', 'st-facts');
    facts.style.marginTop = '8px';
    rows.forEach(function (f) {
      if (!f[1]) return;
      var row = el('div', f[0] === 'total' ? 'st-total' : '');
      row.appendChild(el('dt', '', t(f[0])));
      row.appendChild(el('dd', '', f[1]));
      facts.appendChild(row);
    });
    box.appendChild(facts);
  }

  function drawRental(box, b) {
    var r = b.rental;
    if (r.backAt) {
      box.appendChild(el('h2', 'st-sub', t('returned')));
      factList(box, [['back_at_label', moment(r.backAt)], ['km_out', r.kmIn ? thousands(r.kmIn) + ' (+' + thousands(Number(r.kmIn) - Number(r.kmOut)) + ')' : ''], ['fuel', fuelText(r.fuelIn)], ['damage', r.damage],
        ['deposit_label', r.depositReturned ? t(r.depositReturned === 'Yes' ? 'dep_given_back' : 'dep_kept') : ''],
        ['days_label', r.days ? r.days + (r.daysReason ? ' (' + r.daysReason + ')' : '') : ''],
        ['extra_short', Number(r.extra) ? baht(r.extra) + (r.extraReason ? ' (' + r.extraReason + ')' : '') : ''], ['total', r.total ? baht(r.total) : ''], ['by', r.inBy]]);
      if (r.photosIn.length) album(box, b.id, r.photosIn, 'show_photos');
    }
    box.appendChild(el('h2', 'st-sub', t('handover')));
    factList(box, [['out_at', moment(r.outAt)], ['km_out', r.kmOut ? thousands(r.kmOut) : ''], ['fuel', fuelText(r.fuelOut)],
      ['helmets', r.helmets === '0' || r.helmets === '' ? '' : r.helmets],
      ['deposit', r.depositType ? t('dep_' + slug(r.depositType)) + (r.depositAmount ? ', ' + baht(r.depositAmount) : '') : ''], ['by', r.outBy]]);
    if (r.photosOut.length) album(box, b.id, r.photosOut, 'show_photos');
  }

  // Photos load one after the other, and only when asked for, to save mobile data.
  function album(box, id, files, text) {
    var holder = el('div', 'st-album');
    var show = button('st-act st-edit st-wide', t(text, { n: files.length }), function () {
      show.disabled = true;
      var next = function (i) {
        if (!holder.isConnected) return;
        if (i === files.length) { show.hidden = true; return; }
        show.textContent = t('loading') + ' ' + (i + 1) + '/' + files.length;
        api('photo', { id: id, file: files[i] }, 60000).then(function (r) {
          var img = el('img');
          img.alt = t('photo_n', { n: i + 1 });
          img.src = 'data:image/jpeg;base64,' + r.data;
          holder.appendChild(img);
          next(i + 1);
        }, function (err) {
          if (!holder.isConnected) return;
          holder.textContent = '';
          show.disabled = false;
          show.textContent = t(text, { n: files.length });
          failed(err);
        });
      };
      next(0);
    });
    box.appendChild(show);
    box.appendChild(holder);
  }

  /* ---------- Check-out ---------- */
  var MAX_PHOTOS = 6, check = null;   // the check-out or check-in being filled in: { id, stage ('out' or 'in'), request, v, photos }

  // Opening the camera can make a phone throw the page away, so what is filled in is also kept as a draft.
  function keepDraft() {
    if (!check) return;
    save('kr-staff-draft', JSON.stringify({ id: check.id, stage: check.stage, request: check.request, v: check.v,
      photos: check.photos.filter(function (p) { return p.file; }).map(function (p) { return { key: p.key, file: p.file }; }) }));
  }

  // Makes a photo small before sending: about 200 KB instead of 5 MB. This also removes its GPS position.
  function shrink(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var k = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * k));
        c.height = Math.max(1, Math.round(img.naturalHeight * k));
        var g = c.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', 0.7));
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject({ code: 'photo_read' }); };
      img.src = url;
    });
  }

  // Sends waiting photos one at a time. Resolves when every photo is up; rejects if one fails.
  function sendPhotos(mine, changed) {
    if (mine.sending) return mine.sending;
    var next = function () {
      if (check !== mine) return Promise.reject({ code: 'left' });
      var p = mine.photos.filter(function (x) { return !x.file; })[0];
      if (!p) return Promise.resolve();
      p.state = 'busy';
      changed();
      return api('uploadPhoto', { id: mine.id, stage: mine.stage, photo: p.key, data: p.url.split(',')[1] }, 90000).then(function (r) {
        p.file = r.file;
        p.state = 'ok';
        keepDraft();
        changed();
        return next();
      });
    };
    var end = function () { mine.sending = null; };
    mine.sending = next();
    mine.sending.then(end, function () {
      end();
      mine.photos.forEach(function (p) { if (!p.file) p.state = 'bad'; });
      changed();
    });
    return mine.sending;
  }

  function startCheck() {
    check.at = location.hash;
    check.photos.forEach(function (p) { p.state = 'ok'; });
  }
  function isLive(mine) { return check === mine && location.hash === mine.at && session; }
  function photoList(mine) { return JSON.stringify(mine.photos.map(function (p) { return p.file; })); }

  // The photo squares. They upload in the background while the rest is filled in.
  function photoPicker(form, mine, hint) {
    var head = el('h2', 'st-sub'), shots = el('div', 'st-shots');
    form.appendChild(head);
    form.appendChild(el('p', 'st-hint st-small', t(hint)));
    shots.style.marginTop = '10px';
    form.appendChild(shots);
    var picker = { progress: null };

    picker.draw = function () {
      if (!isLive(mine)) return;
      head.textContent = t('photos', { n: mine.photos.length, max: MAX_PHOTOS });
      shots.textContent = '';
      mine.photos.forEach(function (p, i) {
        var box = el('div', 'st-shot' + (p.state === 'bad' ? ' bad' : ''));
        if (p.url) { var img = el('img'); img.src = p.url; img.alt = t('photo_n', { n: i + 1 }); box.appendChild(img); }
        box.appendChild(el('span', '', t(p.state === 'ok' ? 'photo_ok' : p.state === 'busy' ? 'loading' : p.state === 'bad' ? 'photo_bad' : 'photo_wait')));
        var x = button('', '', function () {
          if (saving) return;
          mine.photos.splice(mine.photos.indexOf(p), 1);
          keepDraft();
          picker.draw();
        });
        x.setAttribute('aria-label', t('remove_photo', { n: i + 1 }));
        x.appendChild(el('i', '', '×'));
        x.disabled = saving || p.state === 'busy';
        box.appendChild(x);
        shots.appendChild(box);
      });
      if (mine.photos.length < MAX_PHOTOS) {
        var add = el('label', 'st-add', t('add_photo')), file = el('input');
        file.type = 'file';
        file.accept = 'image/*';
        file.multiple = true;
        file.disabled = saving;
        file.addEventListener('change', function () { addFiles(Array.prototype.slice.call(file.files)); });
        add.appendChild(file);
        shots.appendChild(add);
      }
      if (picker.progress) picker.progress(t('uploading', { n: mine.photos.filter(function (p) { return p.file; }).length, total: mine.photos.length }));
    };
    var addFiles = function (files) {
      note('');
      // One by one: phones have little memory. finish() waits for this, so no photo is left behind.
      mine.adding = files.slice(0, MAX_PHOTOS - mine.photos.length).reduce(function (before, f) {
        return before.then(function () {
          return shrink(f).then(function (url) {
            if (mine.photos.length < MAX_PHOTOS) mine.photos.push({ key: randomId(), url: url, state: 'wait' });
            picker.draw();
            if (isLive(mine)) sendPhotos(mine, picker.draw).catch(function () { /* shown on the photo; sent again when saving */ });
          }, function (err) { if (isLive(mine)) note(errorText(err), true); });
        });
      }, mine.adding || Promise.resolve());
    };
    picker.draw();
    return picker;
  }

  // Sends what is left of the photos, then the form itself. "send" makes the request.
  function finish(form, mine, b, submit, label, km, picker, send, doneText, onError) {
    note('');
    saving = true;
    lock(form, true);
    picker.progress = function (text) { submit.textContent = text; };
    picker.draw();
    (mine.adding || Promise.resolve()).then(function () { return mine.sending; }).catch(function () { /* tried again below */ }).then(function () {
      return sendPhotos(mine, picker.draw);
    }).catch(function (err) {
      throw err.code === 'network' ? { code: 'photo' } : err;
    }).then(function () {
      picker.progress = null;
      submit.textContent = t('saving');
      return send();
    }).then(function () {
      saving = false;
      save('kr-staff-draft', null);
      delete bookings[b.id];
      loadedAt = listAt = fleetAt = 0;
      if (!isLive(mine)) return;
      check = null;
      goBack('booking/' + b.id, t(doneText));
    }, function (err) {
      saving = false;
      picker.progress = null;
      if (!isLive(mine) && err.code !== 'session') return;
      lock(form, false);
      mine.kmOk = err.code === 'km_odd';
      picker.draw();
      label();
      if (err.code === 'km_odd') { km.classList.add('st-bad'); err.last = thousands(err.last); }
      if (err.code === 'already_out' || err.code === 'already_in') {
        save('kr-staff-draft', null);
        check = null;
        delete bookings[b.id];
        goBack('booking/' + b.id, errorText(err), true);
        return;
      }
      failed(err);
      onError(err);
    });
  }

  // A row of big buttons to choose one value from.
  function choice(form, label, options, value, changed) {
    var group = el('fieldset', 'st-group'), row = el('div', 'st-pick');
    group.appendChild(el('legend', '', t(label)));
    var draw = function () {
      Array.prototype.forEach.call(row.children, function (b, i) { b.setAttribute('aria-pressed', String(options[i][0] === value)); });
    };
    options.forEach(function (o) {
      row.appendChild(button('', o[1], function () { value = o[0]; group.classList.remove('st-bad'); draw(); changed(value); }));
    });
    draw();
    group.appendChild(row);
    form.appendChild(group);
    return group;
  }

  function showCheckOut(id) {
    show('checkScreen');
    check = null;
    var form = $('checkScreen');
    form.textContent = '';
    form.appendChild(el('p', 'st-hint', t('loading')));
    withBooking(id, 'checkout', function (b) {
      if (check && check.id === id) return;          // already filling it in
      if (b.status !== 'Confirmed') { goBack('booking/' + id, t(b.status === 'Picked up' || b.status === 'Returned' ? 'err_already_out' : 'err_not_confirmed'), true); return; }
      var old = null;
      try { old = JSON.parse(load('kr-staff-draft')); } catch (e) { /* ignore */ }
      check = old && old.id === id && old.stage === 'out' ? old : { id: id, stage: 'out', request: randomId(), v: { fleetId: b.fleetId, returnDate: b.returnDate }, photos: [] };
      startCheck();
      drawCheckOut(b, check);
    });
  }

  function drawCheckOut(b, mine) {
    var form = $('checkScreen'), v = mine.v, model = modelId(b.vehicle);
    form.textContent = '';
    form.appendChild(link('st-back', '← ' + t('back'), '#booking/' + b.id));
    form.appendChild(el('h1', 'st-hed', t('check_out_title')));
    form.appendChild(el('p', 'st-hint', b.name + ' · ' + b.vehicle));

    var unit = labelled(form, 'which_one', el('select'), '');
    var km = labelled(form, 'km_now', typed('text'), v.km);
    km.inputMode = 'numeric';
    km.maxLength = 9;
    var kmHint = el('p', 'st-hint st-small');
    form.appendChild(kmHint);
    var keep = function (k) { return function (value) { v[k] = value; keepDraft(); }; };
    var groups = {};
    groups.fuel = choice(form, 'fuel', [['Empty', t('fuel_empty')], ['1/4', '1/4'], ['1/2', '1/2'], ['3/4', '3/4'], ['Full', t('fuel_full')]], v.fuel, keep('fuel'));
    // The deposit was chosen with the booking. Older bookings without one ask for it here.
    var depositType = function () { return b.deposit || v.depositType; };
    if (!b.deposit) {
      groups.depositType = choice(form, 'deposit', [['Cash', t('dep_cash')], ['Passport held', t('dep_passport_held')], ['None', t('dep_none')]], v.depositType,
        function (x) { v.depositType = x; keepDraft(); drawDeposit(); });
    }
    var depositLine = el('p', 'st-hint');
    form.appendChild(depositLine);
    var amount = labelled(form, 'dep_amount', typed('text'), v.depositAmount);
    amount.inputMode = 'numeric';
    amount.maxLength = 9;
    var passport = el('p', 'st-hint', t('passport_hint'));
    form.appendChild(passport);
    // The cash deposit amount is set by an admin; only if none is set for this kind of vehicle is it typed here.
    var setAmount = function () { var two = isTwoWheels(b.vehicle); return two ? settings.depositScooter : settings.depositCar; };
    var drawDeposit = function () {
      var type = depositType(), fixed = type === 'Cash' && setAmount();
      depositLine.textContent = b.deposit ? t('deposit') + ': ' + depositText(type) + (fixed ? ', ' + baht(fixed) : '') : fixed ? baht(fixed) : '';
      depositLine.hidden = !depositLine.textContent;
      amount.parentNode.hidden = type !== 'Cash' || !!fixed;
      passport.hidden = type !== 'Passport held';
    };
    drawDeposit();

    form.appendChild(el('h2', 'st-sub', t('agreed_return')));
    var back = returnFields(form, { returnDate: v.returnDate });

    var picker = photoPicker(form, mine, 'photos_hint');
    var submit = el('button', 'btn', t('check_out'));
    submit.type = 'submit';
    form.appendChild(submit);

    var live = function () { return isLive(mine); };
    var label = function () { submit.textContent = mine.kmOk ? t('yes_km', { km: thousands(v.km) }) : t('check_out'); };

    var drawUnits = function () {
      if (!fleet || !live() || saving) return;
      keepSettings(fleet);
      drawDeposit();
      var now = nowText(), to = span(bangkokDay(Date.now()), clock(Date.now()), v.returnDate, '').to;
      unit.textContent = '';
      var add = function (value, text, off) { var o = el('option', '', text); o.value = value; o.disabled = off; unit.appendChild(o); };
      add('', t('choose'), false);
      fleet.vehicles.forEach(function (f) {
        if (model && f.vehicle !== model && f.id !== b.fleetId) return;
        var why = f.status !== 'Available' ? vehicleStatus(f.status) : v.returnDate && clash(f.id, now, to, b.id) ? t('booked_then') : '';
        add(f.id, f.plate + (why ? ' – ' + why : ''), !!why);
        if (f.id === v.fleetId && !why) unit.value = f.id;
      });
      var f = findVehicle(unit.value);
      kmHint.textContent = f && f.km ? t('last_km', { km: thousands(f.km) }) : '';
    };
    unit.addEventListener('change', function () { v.fleetId = unit.value; mine.kmOk = false; label(); unit.classList.remove('st-bad'); keepDraft(); drawUnits(); });
    km.addEventListener('input', function () { v.km = km.value.replace(/[ ,.]/g, ''); mine.kmOk = false; label(); km.classList.remove('st-bad'); keepDraft(); });
    amount.addEventListener('input', function () { v.depositAmount = amount.value.replace(/[ ,.]/g, ''); amount.classList.remove('st-bad'); keepDraft(); });
    back.date.addEventListener('input', function () { v.returnDate = back.date.value; back.date.classList.remove('st-bad'); keepDraft(); drawUnits(); });

    form.onsubmit = function (e) {
      e.preventDefault();
      if (saving) return;
      var bad = [];
      var mark = function (node, wrong) { node.classList.toggle('st-bad', wrong); if (wrong) bad.push(node); };
      mark(unit, !unit.value);
      mark(km, !/^\d{1,7}$/.test(v.km || ''));
      Object.keys(groups).forEach(function (k) { mark(groups[k], !v[k]); });
      mark(amount, !amount.parentNode.hidden && !/^[1-9]\d{0,6}$/.test(v.depositAmount || ''));
      mark(back.date, !v.returnDate);
      if (bad.length) {
        note(t('err_missing'), true);
        bad[0].scrollIntoView({ block: 'center' });
        return;
      }
      if (v.returnDate < bangkokDay(Date.now())) { back.date.classList.add('st-bad'); note(t('err_return_early'), true); window.scrollTo(0, 0); return; }
      v.fleetId = unit.value;
      finish(form, mine, b, submit, label, km, picker, function () {
        return api('checkOut', { id: b.id, request: mine.request, fleetId: v.fleetId, km: v.km, kmOk: mine.kmOk ? '1' : '', fuel: v.fuel,
          depositType: depositType(), depositAmount: amount.parentNode.hidden ? '' : v.depositAmount, returnDate: v.returnDate,
          photos: photoList(mine) });
      }, 'checked_out', function (err) {
        if (/^(taken|unit|is_out|not_ready|deposit_amount)$/.test(err.code)) { fleetAt = 0; loadFleet(drawUnits, function () {}); }
        if (err.code === 'deposit_amount') { settings.depositScooter = settings.depositCar = ''; drawDeposit(); }
      });
    };

    kmHint.textContent = t('loading');
    drawUnits();
    loadFleet(drawUnits, function (err) { if (live()) { kmHint.textContent = ''; failed(err); } });
  }

  /* ---------- Check-in ---------- */
  // The cheapest mix of months (30 days), weeks and days. Same as priceFor_() in the Google script.
  function priceFor(days, rates) {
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
  function baht(n) { return thousands(n) + ' THB'; }

  function showCheckIn(id) {
    show('checkScreen');
    check = null;
    var form = $('checkScreen'), at = location.hash;
    form.textContent = '';
    form.appendChild(link('st-back', '← ' + t('back'), '#booking/' + id));
    form.appendChild(el('p', 'st-hint', t('loading')));
    api('quote', { id: id }).then(function (r) {
      if (location.hash !== at || !session) return;
      var old = null;
      try { old = JSON.parse(load('kr-staff-draft')); } catch (e) { /* ignore */ }
      check = old && old.id === id && old.stage === 'in' ? old : { id: id, stage: 'in', request: randomId(), v: {}, photos: [] };
      startCheck();
      drawCheckIn(r.booking, r.rental, r.quote, check);
    }, function (err) {
      if (location.hash !== at && err.code !== 'session') return;
      if (err.code === 'already_in') { delete bookings[id]; goBack('booking/' + id, errorText(err), true); return; }
      form.lastChild.textContent = '';
      failed(err);
      if (err.code !== 'session') form.appendChild(button('btn', t('refresh'), route));
    });
  }

  function drawCheckIn(b, r, quote, mine) {
    var form = $('checkScreen'), v = mine.v, groups = {};
    form.textContent = '';
    form.appendChild(link('st-back', '← ' + t('back'), '#booking/' + b.id));
    form.appendChild(el('h1', 'st-hed', t('check_in')));
    form.appendChild(el('p', 'st-hint', b.name + ' · ' + b.vehicle + (b.plate ? ' · ' + b.plate.replace(/ /g, '\u00a0') : '')));
    if (r.photosOut.length) album(form, b.id, r.photosOut, 'show_before');

    var keep = function (k) { return function (value) { v[k] = value; keepDraft(); }; };
    var km = labelled(form, 'km_now', typed('text'), v.km);
    km.inputMode = 'numeric';
    km.maxLength = 9;
    form.appendChild(el('p', 'st-hint st-small', t('km_before', { km: thousands(r.kmOut) })));
    groups.fuel = choice(form, 'fuel', [['Empty', t('fuel_empty')], ['1/4', '1/4'], ['1/2', '1/2'], ['3/4', '3/4'], ['Full', t('fuel_full')]], v.fuel, keep('fuel'));
    form.appendChild(el('p', 'st-hint st-small', t('fuel_before', { fuel: fuelText(r.fuelOut) })));

    groups.hasDamage = choice(form, 'new_damage', [['No', t('ans_no')], ['Yes', t('ans_yes')]], v.hasDamage, function (x) { v.hasDamage = x; keepDraft(); drawDamage(); });
    var damage = labelled(form, 'damage_what', el('textarea'), v.damage);
    damage.rows = 2;
    damage.maxLength = 500;
    var drawDamage = function () { damage.parentNode.hidden = v.hasDamage !== 'Yes'; };
    drawDamage();
    var picker = photoPicker(form, mine, 'photos_in_hint');
    groups.after = choice(form, 'vehicle_after', [['Available', t('after_ready')], ['Maintenance', t('after_repair')]], v.after, keep('after'));

    if (r.depositType === 'Cash' || r.depositType === 'Passport held') {
      groups.depositReturned = choice(form, 'deposit_back', [['Yes', t('ans_yes')], ['No', t('ans_no')]], v.depositReturned, keep('depositReturned'));
      groups.depositReturned.firstChild.textContent = t(r.depositType === 'Cash' ? 'deposit_back_cash' : 'deposit_back_passport', { amount: baht(r.depositAmount || 0) });
    }

    form.appendChild(el('h2', 'st-sub', t('to_pay')));
    if (quote.lateMinutes) {
      form.appendChild(el('p', quote.late ? 'st-warn' : 'st-hint', t(quote.late ? 'late_charged' : 'late_free', { late: late(quote.lateMinutes * 60000), n: quote.late })));
    }
    var days = labelled(form, 'days_charged', typed('text'), v.days || String(quote.days));
    days.inputMode = 'numeric';
    days.maxLength = 3;
    var why = labelled(form, 'days_why', typed('text'), v.daysReason);
    why.maxLength = 200;
    var extra = labelled(form, 'extra_charges', typed('text'), v.extra);
    extra.inputMode = 'numeric';
    extra.maxLength = 9;
    var extraWhy = labelled(form, 'extra_why', typed('text'), v.extraReason);
    extraWhy.maxLength = 200;

    var sum = el('dl', 'st-facts'), total = null;
    sum.setAttribute('aria-live', 'polite');
    form.appendChild(sum);
    var submit = el('button', 'btn', t('check_in'));
    submit.type = 'submit';
    form.appendChild(submit);
    var label = function () { submit.textContent = mine.kmOk ? t('yes_km', { km: thousands(v.km) }) : t('check_in'); };

    var drawTotal = function () {
      var n = /^[1-9]\d{0,2}$/.test(days.value.trim()) ? Number(days.value.trim()) : 0;
      var more = extra.value.replace(/[ ,]/g, '') || '0';
      why.parentNode.hidden = !n || n === quote.days;
      extraWhy.parentNode.hidden = !(Number(more) > 0);
      sum.textContent = '';
      total = null;
      if (!n || !/^\d{1,7}$/.test(more)) return;
      var p = quote.rate ? { total: n * quote.rate, days: n } : priceFor(n, quote.rates), parts = [];
      if (quote.rate) parts.push(t('x_days', { n: n, price: thousands(quote.rate) }));
      else [['months', quote.rates.month], ['weeks', quote.rates.week], ['days', quote.rates.day]].forEach(function (x) {
        if (p[x[0]]) parts.push(t('x_' + x[0], { n: p[x[0]], price: thousands(x[1]) }));
      });
      total = p.total + Number(more);
      [[t('rental'), parts.join('\n') + '\n= ' + baht(p.total)], Number(more) ? [t('extra_short'), baht(more)] : null, [t('total'), baht(total)],
        quote.paid ? [t('paid'), baht(quote.paid)] : null, quote.paid ? [t(total < quote.paid ? 'to_refund' : 'still_to_pay'), baht(Math.abs(total - quote.paid))] : null].forEach(function (f, i) {
        if (!f) return;
        var row = el('div', i === (quote.paid ? 4 : 2) ? 'st-total' : '');
        row.appendChild(el('dt', '', f[0]));
        row.appendChild(el('dd', '', f[1]));
        sum.appendChild(row);
      });
    };
    drawTotal();

    km.addEventListener('input', function () { v.km = km.value.replace(/[ ,.]/g, ''); mine.kmOk = false; label(); });
    damage.addEventListener('input', function () { v.damage = damage.value; });
    days.addEventListener('input', function () { v.days = days.value.trim() === String(quote.days) ? '' : days.value.trim(); drawTotal(); });
    why.addEventListener('input', function () { v.daysReason = why.value; });
    extra.addEventListener('input', function () { v.extra = extra.value; drawTotal(); });
    extraWhy.addEventListener('input', function () { v.extraReason = extraWhy.value; });
    [km, damage, days, why, extra, extraWhy].forEach(function (i) {
      i.addEventListener('input', function () { i.classList.remove('st-bad'); keepDraft(); });
    });

    form.onsubmit = function (e) {
      e.preventDefault();
      if (saving) return;
      var bad = [], n = Number(days.value.trim()), more = extra.value.replace(/[ ,]/g, '') || '0';
      var mark = function (node, wrong) { node.classList.toggle('st-bad', !!wrong); if (wrong) bad.push(node); };
      mark(km, !/^\d{1,7}$/.test(v.km || ''));
      Object.keys(groups).forEach(function (k) { mark(groups[k], !v[k]); });
      mark(damage, v.hasDamage === 'Yes' && !damage.value.trim());
      mark(days, !/^[1-9]\d{0,2}$/.test(days.value.trim()));
      mark(why, n !== quote.days && !why.value.trim());
      mark(extra, !/^\d{1,7}$/.test(more));
      mark(extraWhy, Number(more) > 0 && !extraWhy.value.trim());
      if (bad.length) {
        note(t('err_missing'), true);
        bad.sort(function (x, y) { return x.getBoundingClientRect().top - y.getBoundingClientRect().top; })[0].scrollIntoView({ block: 'center' });
        return;
      }
      finish(form, mine, b, submit, label, km, picker, function () {
        return api('checkIn', { id: b.id, request: mine.request, km: v.km, kmOk: mine.kmOk ? '1' : '', fuel: v.fuel,
          damage: v.hasDamage === 'Yes' ? damage.value.trim() : '', after: v.after, depositReturned: groups.depositReturned ? v.depositReturned : '',
          days: n, suggested: quote.days, daysReason: n === quote.days ? '' : why.value.trim(), extra: more, extraReason: Number(more) ? extraWhy.value.trim() : '',
          total: total, photos: photoList(mine) });
      }, 'checked_in', function (err) {
        if (err.code !== 'total') return;
        // Another late day began while the form was open: show the new price. What was filled in is in the draft.
        v.days = '';
        keepDraft();
        flash = { text: errorText(err), bad: true };
        route();
      });
    };
  }

  /* ---------- Payments: the daily price, and one "Paid" button ---------- */
  function payRows(box, rows, withName) {
    var ul = el('ul', 'st-list');
    rows.forEach(function (p) {
      var out = p.direction === 'Out', li = el('li'), left = el('div'), kind = TEXT['pay_' + slug(p.purpose)] ? t('pay_' + slug(p.purpose)) : p.purpose;
      var method = TEXT['by_' + slug(p.method)] ? t('by_' + slug(p.method)) : p.method;
      left.appendChild(el('b', '', withName ? p.name || t('no_name') : kind));
      left.appendChild(el('span', '', (withName ? [kind, method, clock(p.when)] : [method, moment(p.when), p.by]).filter(Boolean).join(' · ')));
      if (p.note) left.appendChild(el('span', '', p.note === 'Check-out' ? t('check_out') : p.note === 'Check-in' ? t('check_in') : p.note));
      var to = li;
      if (withName && p.booking) { to = link('', undefined, '#booking/' + p.booking); li.appendChild(to); }
      to.appendChild(left);
      to.appendChild(el('div', 'when ' + (out ? 'st-out' : 'ok'), (out ? '− ' : '+ ') + thousands(p.amount)));
      ul.appendChild(li);
    });
    box.appendChild(ul);
  }

  function drawMoney(box, b) {
    var m = b.money, total = b.status === 'Cancelled' ? null : m.total, rest = total === null || total === undefined ? null : total - m.paid;
    if (b.status === 'Cancelled' && !m.paid && !(m.held > 0)) return;
    box.appendChild(el('h2', 'st-sub', t('payment')));
    if (rest === null) {
      box.appendChild(el('p', 'st-hint', m.paid ? t('paid_so_far', { amount: baht(m.paid) }) : t('no_rate_yet')));
      if (m.held > 0) factList(box, [['deposit_held', baht(m.held)]]);
    } else {
      var rate = Number(b.rate) || 0, n = rate && total % rate === 0 ? total / rate : 0;
      factList(box, [['rental', n ? t('days_x_rate', { n: n, rate: thousands(rate), total: baht(total) }) : baht(total)],
        ['paid', m.paid ? baht(m.paid) : ''], ['deposit_held', m.held > 0 ? baht(m.held) : '']]);
      if (rest > 0) {
        box.appendChild(el('p', 'st-warn', t('owes', { amount: baht(rest) })));
        var request = randomId(), at = location.hash;
        var btn = button('st-act st-act--main st-go', t('mark_paid', { amount: baht(rest) }), function () {
          if (saving) return;
          saving = true;
          note('');
          btn.disabled = true;
          btn.textContent = t('saving');
          api('markPaid', { id: b.id, request: request, amount: String(rest) }).then(function () {
            saving = false;
            delete bookings[b.id];
            loadedAt = 0;
            if (location.hash !== at || !session) return;
            note(t('saved'));
            showBooking(b.id);
          }, function (err) {
            saving = false;
            if (location.hash !== at && err.code !== 'session') return;
            if (err.code === 'owed_changed' || err.code === 'paid_already') { delete bookings[b.id]; showBooking(b.id); }
            if (err.code === 'owed_changed') err.last = baht(err.last);
            failed(err);
          });
        });
        box.appendChild(btn);
      } else if (rest < 0) {
        box.appendChild(el('p', 'st-warn', t('gets_back', { amount: baht(-rest) })));
      } else {
        box.appendChild(el('p', 'st-ok', t('all_paid')));
      }
    }
  }

  /* ---------- Cash of the day ---------- */
  function showCash(date) {
    var box = $('cashScreen'), at = location.hash, today = bangkokDay(Date.now());
    date = /^\d{4}-\d\d-\d\d$/.test(date || '') ? date : today;
    show('cashScreen');
    box.textContent = '';
    box.appendChild(link('st-back', '← ' + t('today'), '#today'));
    box.appendChild(el('h1', 'st-hed', t('cash_title')));
    var head = el('div', 'st-cal-head');
    var move = function (n, text, label, off) {
      var btn = button('', text, function () { history.replaceState(null, '', '#cash/' + addDays(date, n)); route(); });
      btn.setAttribute('aria-label', t(label));
      btn.disabled = off;
      head.appendChild(btn);
    };
    // Staff can go back one day, to close a shift after midnight. Admins can open any day.
    move(-1, '←', 'day_before', session.role !== 'admin' && date <= addDays(today, -1));
    head.appendChild(el('span', '', date === today ? t('today') + ', ' + day(date, true) : day(date, true)));
    move(1, '→', 'day_after', date >= today);
    box.appendChild(head);
    var body = el('div');
    body.appendChild(el('p', 'st-hint', t('loading')));
    box.appendChild(body);
    api('dayCash', { date: date }).then(function (d) {
      if (location.hash !== at || !session) return;
      body.textContent = '';
      var cash = d.totals.Cash, left = cash.In - cash.Out;
      factList(body, [['cash_in', baht(cash.In)], ['cash_out', baht(cash.Out)], ['total', (left < 0 ? '− ' : '') + baht(Math.abs(left))]]);
      body.firstChild.lastChild.firstChild.textContent = t('cash_left');
      body.appendChild(el('p', 'st-hint st-small', t('cash_hint')));
      var other = [];
      ['Transfer', 'Card'].forEach(function (m) {
        var x = d.totals[m];
        if (x.In || x.Out) other.push(['by_' + slug(m), '+ ' + baht(x.In) + (x.Out ? '\n− ' + baht(x.Out) : '')]);
      });
      if (other.length) { body.appendChild(el('h2', 'st-sub', t('not_cash'))); factList(body, other); }
      body.appendChild(el('h2', 'st-sub', t('payments') + ' (' + d.list.length + ')'));
      if (d.list.length) payRows(body, d.list, true);
      else body.appendChild(el('p', 'st-none', t('no_payments')));
      body.appendChild(button('st-act st-wide', t('refresh'), route));
    }, function (err) {
      if (location.hash !== at && err.code !== 'session') return;
      body.textContent = '';
      if (err.code !== 'session') body.appendChild(button('btn', t('refresh'), route));
      failed(err);
    });
  }

  /* ---------- Admin ---------- */
  // A PIN box: digits only, hidden while typing, never kept on the phone.
  function pinField(form, label) {
    var i = labelled(form, label, typed('password'), '');
    i.inputMode = 'numeric';
    i.maxLength = PIN_LENGTH;
    i.autocomplete = 'new-password';
    i.pattern = '[0-9]*';
    i.addEventListener('input', function () { i.value = i.value.replace(/\D/g, ''); i.classList.remove('st-bad'); form.setAttribute('data-touched', '1'); });
    return i;
  }
  // Same rule as pinProblem_() in the Google script.
  function weakPin(pin) {
    return !new RegExp('^[0-9]{' + PIN_LENGTH + '}$').test(pin) || /^(\d)\1+$/.test(pin) || '01234567890'.indexOf(pin) > -1 || '09876543210'.indexOf(pin) > -1;
  }
  function adminOnly(box) {
    if (session.role === 'admin') return true;
    box.textContent = '';
    note(t('err_role'), true);
    return false;
  }

  var staffList = null, meId = '';   // the staff list, and which one is me
  function showAdmin() {
    var box = $('adminScreen');
    show('adminScreen');
    if (!adminOnly(box)) return;
    box.textContent = '';
    box.appendChild(link('st-back', '← ' + t('today'), '#today'));
    box.appendChild(el('h1', 'st-hed', t('admin')));
    box.appendChild(link('st-act st-edit', t('activity'), '#activity'));
    box.appendChild(link('st-act st-edit', t('villas_deposit'), '#villas'));
    var top = el('div', 'st-top');
    top.appendChild(el('h2', 'st-sub', t('staff_people')));
    top.appendChild(link('st-refresh', t('add_staff'), '#staff-new'));
    top.style.marginTop = '20px';
    box.appendChild(top);
    var body = el('div');
    body.appendChild(el('p', 'st-hint', t('loading')));
    box.appendChild(body);
    box.appendChild(el('p', 'st-hint st-small', t('staff_hint')));
    api('listStaff').then(function (r) {
      staffList = r.staff;
      meId = r.me;
      if (location.hash !== '#admin') return;
      body.textContent = '';
      var ul = el('ul', 'st-list');
      r.staff.forEach(function (s) {
        var li = el('li'), a = link('', undefined, '#staff/' + s.id), left = el('div');
        left.appendChild(el('b', '', s.name));
        left.appendChild(el('span', '', t(s.role === 'admin' ? 'role_admin' : 'role_staff') + (s.id === myId() ? ' · ' + t('you') : '')));
        if (!s.active) left.appendChild(el('span', 'st-tag is-cancelled', t('switched_off')));
        a.appendChild(left);
        li.appendChild(a);
        ul.appendChild(li);
      });
      body.appendChild(ul);
    }, function (err) {
      if (location.hash !== '#admin' && err.code !== 'session') return;
      body.textContent = '';
      failed(err);
    });
  }
  function myId() { return meId; }

  /* ---------- Admin: villas and the cash deposit ---------- */
  function showVillas() {
    var form = $('formScreen'), at = location.hash;
    show('formScreen');
    if (!adminOnly(form)) return;
    form.textContent = '';
    form.removeAttribute('data-touched');
    form.appendChild(link('st-back', '← ' + t('admin'), '#admin'));
    form.appendChild(el('h1', 'st-hed', t('villas_deposit')));
    var wait = el('p', 'st-hint', t('loading'));
    form.appendChild(wait);
    fleetAt = 0;
    loadFleet(function () {
      if (location.hash !== at || form.getAttribute('data-touched')) return;
      keepSettings(fleet);
      wait.remove();
      drawVillas();
    }, function (err) { if (location.hash === at) { wait.textContent = ''; failed(err); } });

    function drawVillas() {
      var names = labelled(form, 'villa_names', el('textarea'), settings.villas.join('\n'));
      names.rows = 10;
      form.appendChild(el('p', 'st-hint st-small', t('villa_names_hint')));
      var scooter = labelled(form, 'deposit_scooter', typed('text'), settings.depositScooter);
      var car = labelled(form, 'deposit_car', typed('text'), settings.depositCar);
      [scooter, car].forEach(function (i) { i.inputMode = 'numeric'; i.maxLength = 9; });
      form.appendChild(el('p', 'st-hint st-small', t('deposit_set_hint')));
      [names, scooter, car].forEach(function (i) { i.addEventListener('input', function () { i.classList.remove('st-bad'); form.setAttribute('data-touched', '1'); }); });
      var submit = el('button', 'btn', t('save'));
      submit.type = 'submit';
      form.appendChild(submit);
      form.onsubmit = function (e) {
        e.preventDefault();
        if (saving) return;
        var list = names.value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
        var amounts = [scooter, car].map(function (i) { return i.value.replace(/[ ,.]/g, ''); });
        var bad = false;
        [scooter, car].forEach(function (i, n) { var w = !/^([1-9]\d{0,6})?$/.test(amounts[n]); i.classList.toggle('st-bad', w); bad = bad || w; });
        if (list.length > 30) { names.classList.add('st-bad'); bad = true; }
        if (bad) { note(t('err_invalid'), true); return; }
        saving = true;
        note('');
        lock(form, true);
        submit.textContent = t('saving');
        api('saveSettings', { villas: JSON.stringify(list), depositScooter: amounts[0], depositCar: amounts[1] }).then(function (r) {
          saving = false;
          keepSettings(r);
          fleetAt = 0;
          if (location.hash === at && session) goBack('admin', t('saved'));
        }, function (err) {
          saving = false;
          if (location.hash !== at && err.code !== 'session') return;
          lock(form, false);
          submit.textContent = t('save');
          failed(err);
        });
      };
    }
  }

  function showStaffForm(id) {
    var form = $('formScreen');
    show('formScreen');
    form.textContent = '';
    form.removeAttribute('data-touched');
    if (!adminOnly(form)) return;
    if (!id) { drawStaffForm(null); return; }
    var found = function () { return (staffList || []).filter(function (s) { return s.id === id; })[0]; };
    if (found()) { drawStaffForm(found()); return; }
    form.appendChild(el('p', 'st-hint', t('loading')));
    api('listStaff').then(function (r) {
      staffList = r.staff;
      meId = r.me;
      if (location.hash !== '#staff/' + id) return;
      if (found()) drawStaffForm(found());
      else { form.textContent = ''; note(t('err_gone_staff'), true); }
    }, failed);
  }

  function drawStaffForm(s) {
    var form = $('formScreen'), request = randomId(), mine = s && s.id === myId();
    var v = { role: s ? s.role : 'staff', active: !s || s.active ? 'Yes' : 'No' };
    form.textContent = '';
    form.appendChild(link('st-back', '← ' + t('back'), '#admin'));
    form.appendChild(el('h1', 'st-hed', s ? s.name : t('add_staff')));
    var touched = function () { form.setAttribute('data-touched', '1'); };
    var name = labelled(form, 'staff_name', typed('text'), s ? s.name : '');
    name.maxLength = 40;
    name.autocapitalize = 'words';
    name.addEventListener('input', function () { name.classList.remove('st-bad'); touched(); });
    form.appendChild(el('p', 'st-hint st-small', t('name_login_hint')));
    var role = choice(form, 'role', [['staff', t('role_staff')], ['admin', t('role_admin')]], v.role, function (x) { v.role = x; touched(); });
    form.appendChild(el('p', 'st-hint st-small', t('role_hint')));
    if (s) {
      choice(form, 'can_sign_in', [['Yes', t('ans_yes')], ['No', t('switch_off')]], v.active, function (x) { v.active = x; touched(); });
      if (mine) {
        Array.prototype.forEach.call(form.querySelectorAll('.st-pick button'), function (b) { b.disabled = true; });
        form.appendChild(el('p', 'st-hint st-small', t('self_hint')));
      }
    }
    form.appendChild(el('h2', 'st-sub', t(s ? 'new_pin_optional' : 'pin')));
    if (s) form.appendChild(el('p', 'st-hint st-small', t('reset_hint')));
    var pin = pinField(form, 'new_pin'), again = pinField(form, 'pin_again');
    form.appendChild(el('p', 'st-hint st-small', t('pin_rules')));
    var submit = el('button', 'btn', t('save'));
    submit.type = 'submit';
    form.appendChild(submit);

    form.onsubmit = function (e) {
      e.preventDefault();
      if (saving) return;
      var bad = [], mark = function (node, wrong) { node.classList.toggle('st-bad', !!wrong); if (wrong) bad.push(node); };
      mark(name, !name.value.trim());
      mark(pin, (!s || pin.value) && weakPin(pin.value));
      mark(again, (pin.value || again.value) && again.value !== pin.value);
      if (bad.length) {
        note(t(bad[0] === name ? 'err_missing' : bad[0] === pin ? 'err_pin_weak' : 'err_pin_match'), true);
        window.scrollTo(0, 0);
        return;
      }
      note('');
      touched();
      saving = true;
      lock(form, true);
      submit.textContent = t('saving');
      var newPin = !!pin.value;
      api('saveStaff', { id: s ? s.id : '', request: request, name: name.value.trim(), role: v.role, active: v.active, pin: pin.value }).then(function () {
        saving = false;
        staffList = null;
        pin.value = again.value = '';
        var page = s ? '#staff/' + s.id : '#staff-new';
        if (location.hash === page) goBack('admin', t(newPin ? 'staff_saved_pin' : 'saved'));
      }, function (err) {
        saving = false;
        lock(form, false);
        if (mine) Array.prototype.forEach.call(form.querySelectorAll('.st-pick button'), function (b) { b.disabled = true; });
        if (err.code === 'name_taken') name.classList.add('st-bad');
        if (err.code === 'pin_weak') pin.classList.add('st-bad');
        submit.textContent = t('save');
        failed(err);
      });
    };
  }

  var logFrom = 0;
  function showActivity() {
    var box = $('adminScreen');
    show('adminScreen');
    if (!adminOnly(box)) return;
    box.textContent = '';
    box.appendChild(link('st-back', '← ' + t('admin'), '#admin'));
    box.appendChild(el('h1', 'st-hed', t('activity')));
    var who = labelled(box, 'person', el('select'), '');
    var quiet = el('label', 'st-row'), box2 = el('input');
    box2.type = 'checkbox';
    box2.checked = true;
    box2.className = 'st-check';
    quiet.appendChild(box2);
    quiet.appendChild(el('span', '', t('hide_sign_ins')));
    box.appendChild(quiet);
    var body = el('div'), more = button('btn btn--ghost st-wide', t('show_more'), function () { load(false); });
    more.hidden = true;
    box.appendChild(body);
    box.appendChild(more);
    var fill = function () {
      who.textContent = '';
      [['', t('everyone')]].concat((staffList || []).map(function (s) { return [s.id, s.name]; })).forEach(function (x) {
        var o = el('option', '', x[1]);
        o.value = x[0];
        who.appendChild(o);
      });
    };
    fill();
    if (!staffList) api('listStaff').then(function (r) { staffList = r.staff; var keep = who.value; fill(); who.value = keep; }, function () { /* the list still works for everyone */ });
    var busy = false;
    var load = function (fresh) {
      if (busy) return;
      busy = true;
      if (fresh) { logFrom = 0; body.textContent = ''; body.appendChild(el('p', 'st-hint', t('loading'))); }
      more.disabled = true;
      var filter = who.value + '|' + box2.checked;
      api('activity', { who: who.value, quiet: box2.checked ? '1' : '', from: logFrom }).then(function (r) {
        busy = false;
        more.disabled = false;
        if (location.hash !== '#activity' || filter !== who.value + '|' + box2.checked) return;
        if (fresh) body.textContent = '';
        if (!r.list.length && fresh) body.appendChild(el('p', 'st-none', t('no_activity')));
        var ul = el('ul', 'st-list st-log');
        r.list.forEach(function (l) {
          var li = el('li'), left = el('div');
          left.appendChild(el('b', '', l.action + (l.item ? ': ' + l.item : '')));
          if (l.details) left.appendChild(el('span', '', l.details));
          left.appendChild(el('span', '', l.by + (l.when ? ' · ' + moment(l.when) : '')));
          li.appendChild(left);
          ul.appendChild(li);
        });
        body.appendChild(ul);
        logFrom += r.list.length;
        more.hidden = !r.more;
      }, function (err) {
        busy = false;
        more.disabled = false;
        if (fresh) body.textContent = '';
        if (location.hash === '#activity' || err.code === 'session') failed(err);
      });
    };
    who.addEventListener('change', function () { busy = false; load(true); });
    box2.addEventListener('change', function () { busy = false; load(true); });
    load(true);
  }

  function showMyPin() {
    var form = $('formScreen'), request = 0;
    show('formScreen');
    form.textContent = '';
    form.appendChild(link('st-back', '← ' + t('today'), '#today'));
    form.appendChild(el('h1', 'st-hed', t('change_my_pin')));
    form.appendChild(el('p', 'st-hint', session.name));
    var old = pinField(form, 'old_pin'), pin = pinField(form, 'new_pin'), again = pinField(form, 'pin_again');
    form.appendChild(el('p', 'st-hint st-small', t('pin_rules') + ' ' + t('pin_other_phones')));
    var submit = el('button', 'btn', t('save'));
    submit.type = 'submit';
    form.appendChild(submit);
    form.onsubmit = function (e) {
      e.preventDefault();
      if (saving) return;
      var bad = [], mark = function (node, wrong) { node.classList.toggle('st-bad', !!wrong); if (wrong) bad.push(node); };
      mark(old, old.value.length !== PIN_LENGTH);
      mark(pin, weakPin(pin.value) || pin.value === old.value);
      mark(again, again.value !== pin.value);
      if (bad.length) {
        note(t(bad[0] === old ? 'err_missing' : bad[0] === pin ? (pin.value === old.value ? 'err_pin_same' : 'err_pin_weak') : 'err_pin_match'), true);
        return;
      }
      note('');
      saving = true;
      lock(form, true);
      submit.textContent = t('saving');
      var mine = ++request;
      api('changePin', { old: old.value, pin: pin.value }).then(function () {
        saving = false;
        old.value = pin.value = again.value = '';
        if (location.hash === '#pin' && mine === request) goBack('today', t('pin_changed'));
      }, function (err) {
        saving = false;
        lock(form, false);
        submit.textContent = t('save');
        if (err.code === 'old_pin') { old.value = ''; old.classList.add('st-bad'); }
        if (err.code === 'locked' || err.code === 'session') old.value = pin.value = again.value = '';
        failed(err);
      });
    };
  }

  /* ---------- Fleet ---------- */
  var fleet = null, fleetAt = 0;   // { vehicles, busy }

  function loadFleet(then, failedThen) {
    if (fleet && Date.now() - fleetAt < 15000) { then(); return; }
    var token = session.token;
    api('fleet').then(function (r) {
      if (!session || session.token !== token) return;
      fleet = r;
      fleetAt = Date.now();
      then();
    }, function (err) {
      if (session && session.token === token) (failedThen || failed)(err);
    });
  }
  function modelId(name) {
    var names = window.KR_VEHICLES || {};
    return Object.keys(names).filter(function (k) { return names[k] === name; })[0] || '';
  }
  // Same rule as checkFree_() in the Google script.
  function clash(id, from, to, exceptBooking) {
    return fleet.busy.some(function (x) { return x.fleetId === id && x.bookingId !== exceptBooking && x.from < to && from < x.to; });
  }
  function nowText() { var n = Date.now(); return bangkokDay(n) + 'T' + clock(n); }
  function when(text) {            // '2027-01-12T10:00' → 'Tue 12 Jan, 10:00'
    var p = text.split('T');
    return day(p[0], true) + (/^(24|00|12):00$/.test(p[1]) ? '' : ', ' + p[1]);
  }
  function busyOf(id) {
    return fleet.busy.filter(function (x) { return x.fleetId === id; }).sort(function (a, b) { return a.from < b.from ? -1 : 1; });
  }
  function isLate(x, now) { return x.status === 'Picked up' && x.to === now.slice(0, 10) + 'T24:00'; }

  function showFleet() {
    show('fleetScreen');
    $('addVehicle').hidden = session.role !== 'admin';
    drawFleetList();
    if (!fleet) $('fleetInfo').textContent = t('loading');
    loadFleet(drawFleetList, function (err) { $('fleetInfo').textContent = ''; failed(err); });
  }

  function drawFleetList() {
    if (!fleet || $('fleetScreen').hidden) return;
    $('fleetInfo').textContent = fleet.vehicles.length ? '' : t('no_vehicles');
    $('fleetList').textContent = '';
    if (!fleet.vehicles.length) return;
    var ul = el('ul', 'st-list'), now = nowText();
    fleet.vehicles.forEach(function (f) {
      var li = el('li'), a = link('', undefined, '#vehicle/' + f.id), left = el('div');
      left.appendChild(el('b', '', f.plate || f.id));
      left.appendChild(el('span', '', vehicleName(f.vehicle) + (f.km ? ' · ' + thousands(f.km) + ' ' + t('km_unit') : '')));
      left.appendChild(el('span', 'st-tag is-' + slug(f.status).replace(/_/g, '-'), vehicleStatus(f.status)));
      if (f.service && f.service.state && f.status !== 'Out of service') left.appendChild(el('span', 'warn', serviceType(f.service.due[0].type) + ': ' + serviceWhen(f.service.due[0])));
      var coming = busyOf(f.id).filter(function (x) { return x.to > now; }), x = coming[0], text = '', cls = '';
      if (x && x.from <= now) { cls = isLate(x, now) ? ' warn' : ''; text = isLate(x, now) ? t('late_back') : t(x.status === 'Picked up' ? 'back_at' : 'booked_until', { date: when(x.to) }); }
      else if (f.status === 'Available') { cls = ' ok'; text = x ? t('free_until', { date: when(x.from) }) : t('free_now'); }
      a.appendChild(left);
      a.appendChild(el('div', 'when' + cls, text));
      li.appendChild(a);
      ul.appendChild(li);
    });
    $('fleetList').appendChild(ul);
  }
  function vehicleStatus(s) {
    var key = { Available: 'st_available', Rented: 'st_rented', Maintenance: 'st_maintenance', 'Out of service': 'st_out' }[s];
    return key ? t(key) : s || t('not_set');
  }

  function findVehicle(id) { return fleet && fleet.vehicles.filter(function (f) { return f.id === id; })[0]; }

  function showVehicle(id) {
    show('vehicleScreen');
    var draw = function () {
      if (!onPage('vehicle', id)) return;
      var f = findVehicle(id);
      if (f) drawVehicle(f);
      else { $('vehicleScreen').textContent = ''; $('vehicleScreen').appendChild(link('st-back', '← ' + t('fleet'), '#fleet')); note(t('gone_vehicle'), true); }
    };
    if (findVehicle(id)) draw();
    else { $('vehicleScreen').textContent = ''; $('vehicleScreen').appendChild(el('p', 'st-hint', t('loading'))); }
    loadFleet(draw);
  }

  function drawVehicle(f) {
    var box = $('vehicleScreen'), now = nowText(), list = busyOf(f.id);
    box.textContent = '';
    box.appendChild(link('st-back', '← ' + t('fleet'), '#fleet'));
    box.appendChild(el('h1', 'st-hed st-plate', f.plate || f.id));
    box.appendChild(el('p', 'st-hint', vehicleName(f.vehicle)));
    box.appendChild(el('span', 'st-tag is-' + slug(f.status).replace(/_/g, '-'), vehicleStatus(f.status)));
    var coming = list.filter(function (x) { return x.to > now; });
    if (f.status === 'Out of service' && coming.length) box.appendChild(el('p', 'st-warn', t('move_bookings')));

    box.appendChild(el('h2', 'st-sub', t('calendar')));
    var cal = el('div');
    box.appendChild(cal);
    drawCalendar(cal, list, now.slice(0, 7), now.slice(0, 10));

    box.appendChild(el('h2', 'st-sub', t('upcoming')));
    if (!coming.length) box.appendChild(el('p', 'st-none', t('no_upcoming')));
    else {
      var ul = el('ul', 'st-list');
      coming.forEach(function (x) {
        var li = el('li'), a = link('', undefined, '#booking/' + x.bookingId), left = el('div');
        left.appendChild(el('b', '', x.name || t('no_name')));
        left.appendChild(el('span', '', when(x.from) + ' – ' + when(x.to)));
        if (isLate(x, now)) left.appendChild(el('span', 'warn', t('late_back')));
        a.appendChild(left);
        li.appendChild(a);
        ul.appendChild(li);
      });
      box.appendChild(ul);
    }

    var facts = el('dl', 'st-facts');
    [['km', f.km ? Number(f.km).toLocaleString('en') : t('not_set')], ['notes', f.notes]].forEach(function (x) {
      if (!x[1]) return;
      var row = el('div');
      row.appendChild(el('dt', '', t(x[0])));
      row.appendChild(el('dd', '', x[1]));
      facts.appendChild(row);
    });
    box.appendChild(facts);
    if (session.role === 'admin') box.appendChild(link('st-act st-edit', t('edit_vehicle'), '#vehicle-edit/' + f.id));
    drawService(box, f);
  }

  /* ---------- Maintenance ---------- */
  function serviceType(type) { return TEXT['sv_' + slug(type)] ? t('sv_' + slug(type)) : type; }
  // "in 200 km", "300 km over", "due Fri 25 Dec", "was due Sun 3 Jan"
  function serviceWhen(d) {
    var parts = [], today = bangkokDay(Date.now());
    if (d.kmLeft !== null && d.kmLeft !== undefined) parts.push(t(d.kmLeft < 0 ? 'km_over' : 'km_left', { km: thousands(Math.abs(d.kmLeft)) }));
    else if (d.nextKm) parts.push(t('at_km', { km: thousands(d.nextKm) }));
    if (d.nextDate) parts.push(t(d.nextDate < today ? 'was_due' : 'due_on', { date: day(d.nextDate, true) }));
    return parts.join(t('or'));
  }

  function drawService(box, f) {
    var head = el('h2', 'st-sub', t('maintenance'));
    box.appendChild(head);
    var due = (f.service && f.service.due) || [];
    if (due.length) {
      var ul = el('ul', 'st-list');
      due.forEach(function (d) {
        var li = el('li'), left = el('div');
        left.appendChild(el('b', '', t('next_type', { type: serviceType(d.type) })));
        left.appendChild(el('span', d.state ? 'warn' : '', serviceWhen(d)));
        li.appendChild(left);
        if (d.state) li.appendChild(el('div', 'when warn', t(d.state === 'over' ? 'sv_overdue' : 'soon')));
        ul.appendChild(li);
      });
      box.appendChild(ul);
    }
    box.appendChild(link('st-act st-edit' + (f.status === 'Maintenance' || (f.service && f.service.state) ? ' st-act--main' : ''), t('add_service'), '#service/' + f.id));
    box.appendChild(el('h2', 'st-sub', t('history')));
    var past = el('div');
    past.appendChild(el('p', 'st-hint', t('loading')));
    box.appendChild(past);
    api('maintenance', { id: f.id }).then(function (r) {
      if (!onPage('vehicle', f.id)) return;
      past.textContent = '';
      if (!r.list.length) { past.appendChild(el('p', 'st-none', t('no_history'))); return; }
      var ul = el('ul', 'st-list');
      r.list.forEach(function (s) {
        var li = el('li'), left = el('div');
        left.appendChild(el('b', '', serviceType(s.type)));
        left.appendChild(el('span', '', [day(s.date, true), s.km && thousands(s.km) + ' ' + t('km_unit'), s.by].filter(Boolean).join(' · ')));
        if (s.notes) left.appendChild(el('span', '', s.notes));
        if (s.nextKm || s.nextDate) left.appendChild(el('span', '', t('sv_next') + ': ' + [s.nextKm && thousands(s.nextKm) + ' ' + t('km_unit'), s.nextDate && day(s.nextDate, true)].filter(Boolean).join(t('or'))));
        li.appendChild(left);
        li.appendChild(el('div', 'when', s.cost ? baht(s.cost) : ''));
        ul.appendChild(li);
      });
      past.appendChild(ul);
    }, function (err) {
      if (!onPage('vehicle', f.id) && err.code !== 'session') return;
      past.textContent = '';
      failed(err);
    });
  }

  function showService(id) {
    var form = $('formScreen');
    show('formScreen');
    form.textContent = '';
    form.removeAttribute('data-touched');
    form.appendChild(el('p', 'st-hint', t('loading')));
    var draw = function () {
      if (!onPage('service', id) || form.getAttribute('data-touched')) return; // never wipe what someone is typing
      if (findVehicle(id)) drawServiceForm(findVehicle(id));
      else { form.textContent = ''; form.appendChild(link('st-back', '← ' + t('fleet'), '#fleet')); note(t('gone_vehicle'), true); }
    };
    if (findVehicle(id)) draw();
    loadFleet(draw);
  }

  function drawServiceForm(f) {
    var form = $('formScreen'), request = randomId(), today = bangkokDay(Date.now()), v = { type: '', ready: '' }, groups = {}, kmOk = false;
    form.textContent = '';
    form.appendChild(link('st-back', '← ' + t('back'), '#vehicle/' + f.id));
    form.appendChild(el('h1', 'st-hed', t('add_service')));
    form.appendChild(el('p', 'st-hint', (f.plate || f.id) + ' · ' + vehicleName(f.vehicle)));
    var touched = function () { form.setAttribute('data-touched', '1'); };
    groups.type = choice(form, 'sv_what', [['Oil change', t('sv_oil_change')], ['Tyres', t('sv_tyres')], ['Repair', t('sv_repair')], ['Other', t('sv_other')]], '',
      function (x) { v.type = x; touched(); drawNotes(); });
    var two = el('div', 'st-two');
    var date = labelled(two, 'date', typed('date'), today);
    date.max = today;
    var km = labelled(two, 'km', typed('text'), f.km);
    km.inputMode = 'numeric';
    km.maxLength = 9;
    form.appendChild(two);
    var cost = labelled(form, 'cost', typed('text'), '');
    cost.inputMode = 'numeric';
    cost.maxLength = 9;
    var notes = labelled(form, 'notes', el('textarea'), '');
    notes.rows = 2;
    notes.maxLength = 500;
    var drawNotes = function () { notes.parentNode.firstChild.textContent = t(v.type === 'Repair' || v.type === 'Other' ? 'sv_notes_need' : 'notes'); };

    form.appendChild(el('h2', 'st-sub', t('next_service')));
    form.appendChild(el('p', 'st-hint st-small', t('next_hint')));
    var next = el('div', 'st-two');
    var nextKm = labelled(next, 'at_km_label', typed('text'), '');
    nextKm.inputMode = 'numeric';
    nextKm.maxLength = 9;
    var nextDate = labelled(next, 'or_by', typed('date'), '');
    nextDate.min = addDays(today, 1);
    form.appendChild(next);
    var quick = el('div', 'st-chips');
    [1000, 3000, 5000, 10000].forEach(function (n) {
      quick.appendChild(button('st-chip', '+' + thousands(n) + ' ' + t('km_unit'), function () {
        var now = Number(clean(km));
        if (!now) { km.classList.add('st-bad'); km.focus(); return; }
        nextKm.value = String(now + n);
        nextKm.classList.remove('st-bad');
        touched();
      }));
    });
    form.appendChild(quick);
    if (f.status === 'Maintenance') groups.ready = choice(form, 'ready_again', [['Yes', t('ans_yes')], ['No', t('ans_no')]], '', function (x) { v.ready = x; touched(); });

    var submit = el('button', 'btn', t('save'));
    submit.type = 'submit';
    form.appendChild(submit);
    var clean = function (i) { return i.value.replace(/[ ,.]/g, ''); };
    var label = function () { submit.textContent = kmOk ? t('yes_km', { km: thousands(clean(km)) }) : t('save'); };
    [date, km, cost, notes, nextKm, nextDate].forEach(function (i) {
      i.addEventListener('input', function () { i.classList.remove('st-bad'); touched(); if (i === km && kmOk) { kmOk = false; label(); } });
    });

    form.onsubmit = function (e) {
      e.preventDefault();
      if (saving) return;
      var bad = [], mark = function (node, wrong) { node.classList.toggle('st-bad', !!wrong); if (wrong) bad.push(node); };
      mark(groups.type, !v.type);
      mark(date, !date.value || date.value > today);
      mark(km, !/^\d{0,7}$/.test(clean(km)));
      mark(cost, !/^\d{0,7}$/.test(clean(cost)));
      mark(notes, (v.type === 'Repair' || v.type === 'Other') && !notes.value.trim());
      mark(nextKm, !/^\d{0,7}$/.test(clean(nextKm)) || (clean(nextKm) && Number(clean(nextKm)) <= Number(clean(km))));
      mark(nextDate, nextDate.value && nextDate.value <= date.value);
      if (groups.ready) mark(groups.ready, !v.ready);
      if (bad.length) {
        note(t('err_missing'), true);
        bad.sort(function (x, y) { return x.getBoundingClientRect().top - y.getBoundingClientRect().top; })[0].scrollIntoView({ block: 'center' });
        return;
      }
      note('');
      touched();
      saving = true;
      lock(form, true);
      submit.textContent = t('saving');
      api('addService', { id: f.id, request: request, type: v.type, date: date.value, km: clean(km), kmOk: kmOk ? '1' : '', cost: clean(cost), notes: notes.value.trim(),
        nextKm: clean(nextKm), nextDate: nextDate.value, ready: v.ready }).then(function () {
        saving = false;
        fleetAt = loadedAt = 0;
        fleet = null;
        if (onPage('service', f.id)) goBack('vehicle/' + f.id, t('saved'));
      }, function (err) {
        saving = false;
        if (!onPage('service', f.id) && err.code !== 'session') return;
        lock(form, false);
        kmOk = err.code === 'km_odd';
        label();
        if (err.code === 'km_odd') { km.classList.add('st-bad'); err.last = thousands(err.last); }
        if (err.code === 'next_km') nextKm.classList.add('st-bad');
        if (err.code === 'next_date') nextDate.classList.add('st-bad');
        failed(err);
      });
    };
  }

  // One month. A day is full, partly taken (pickup or return that day) or free.
  function drawCalendar(box, list, month, today) {
    box.textContent = '';
    var step = function (n) { var d = new Date(month + '-15T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
    var locale = lang === 'th' ? 'th-TH' : 'en-GB';
    var head = el('div', 'st-cal-head');
    var prev = button('', '‹', function () { drawCalendar(box, list, step(-1), today); });
    var next = button('', '›', function () { drawCalendar(box, list, step(1), today); });
    prev.setAttribute('aria-label', t('prev_month'));
    next.setAttribute('aria-label', t('next_month'));
    prev.disabled = month < today.slice(0, 7);   // bookings are loaded from about two months back
    head.appendChild(prev);
    head.appendChild(el('b', '', new Date(month + '-15T12:00:00Z').toLocaleDateString(locale, { timeZone: 'UTC', month: 'long', year: 'numeric' })));
    head.appendChild(next);
    box.appendChild(head);

    var table = el('table', 'st-cal'), tr = el('tr'), i;
    for (i = 0; i < 7; i++) tr.appendChild(el('th', '', new Date(Date.UTC(2024, 0, 1 + i)).toLocaleDateString(locale, { timeZone: 'UTC', weekday: 'short' }).slice(0, 3)));
    table.appendChild(tr);
    tr = el('tr');
    var first = new Date(month + '-01T12:00:00Z'), blanks = (first.getUTCDay() + 6) % 7;
    for (i = 0; i < blanks; i++) tr.appendChild(el('td', 'none'));
    for (var ymd = month + '-01'; ymd.slice(0, 7) === month; ymd = addDays(ymd, 1)) {
      if (tr.children.length === 7) { table.appendChild(tr); tr = el('tr'); }
      var state = dayState(list, ymd);
      var td = el('td', state + (ymd === today ? ' now' : '') + (ymd < today ? ' past' : ''), String(Number(ymd.slice(8))));
      td.setAttribute('aria-label', day(ymd) + ': ' + t('day_' + state));
      tr.appendChild(td);
    }
    table.appendChild(tr);
    box.appendChild(table);
    var key = el('div', 'st-key');
    ['free', 'part', 'full'].forEach(function (s) {
      var x = el('span');
      x.appendChild(el('i', s));
      x.appendChild(document.createTextNode(t('day_' + s)));
      key.appendChild(x);
    });
    box.appendChild(key);
  }
  function dayState(list, ymd) {
    var at = ymd + 'T00:00', end = ymd + 'T24:00', any = false;   // walk through the day's bookings in order
    list.forEach(function (x) {
      if (x.from >= end || x.to <= ymd + 'T00:00') return;
      any = true;
      if (x.from <= at && x.to > at) at = x.to;
    });
    return !any ? 'free' : at >= end ? 'full' : 'part';
  }

  function showVehicleForm(id) {
    show('vehicleScreen');
    var box = $('vehicleScreen'), page = id ? 'vehicle-edit/' + id : 'vehicle-new';
    box.textContent = '';
    if (session.role !== 'admin') { note(t('err_role'), true); return; }
    if (!id) { drawVehicleForm(null); return; }
    if (findVehicle(id)) { drawVehicleForm(findVehicle(id)); return; }
    box.appendChild(el('p', 'st-hint', t('loading')));
    loadFleet(function () {
      if (location.hash !== '#' + page) return;
      if (findVehicle(id)) drawVehicleForm(findVehicle(id));
      else { box.textContent = ''; note(t('gone_vehicle'), true); }
    });
  }

  function drawVehicleForm(f) {
    var box = $('vehicleScreen'), request = randomId(), back = f ? 'vehicle/' + f.id : 'fleet', inputs = {};
    box.textContent = '';
    box.appendChild(link('st-back', '← ' + t('back'), '#' + back));
    box.appendChild(el('h1', 'st-hed', t(f ? 'edit_vehicle' : 'add_title')));
    var form = el('form');
    form.noValidate = true;
    var add = function (key, label, input, value) {
      var lab = el('label', 'st-lab');
      input.className = 'st-input';
      lab.appendChild(el('span', '', t(label)));
      lab.appendChild(input);
      form.appendChild(lab);
      input.value = value || '';
      inputs[key] = input;
    };
    var options = function (list) {
      var s = el('select');
      list.forEach(function (o) { var x = el('option', '', o[1]); x.value = o[0]; s.appendChild(x); });
      return s;
    };
    var names = window.KR_VEHICLES || {};
    if (!f) add('vehicle', 'model', options(Object.keys(names).map(function (k) { return [k, names[k]]; })), Object.keys(names)[0]);
    var plate = el('input');
    plate.maxLength = 20;
    plate.autocomplete = 'off';
    add('plate', 'plate', plate, f && f.plate);
    var states = ['Available', 'Maintenance', 'Out of service'];
    if (f && states.indexOf(f.status) < 0) states.unshift(f.status);
    add('status', 'status', options(states.map(function (s) { return [s, vehicleStatus(s)]; })), f ? f.status : 'Available');
    var km = el('input');
    km.inputMode = 'numeric';
    km.maxLength = 7;
    km.autocomplete = 'off';
    add('km', 'km_now', km, f && f.km);
    var notes = el('textarea');
    notes.rows = 3;
    notes.maxLength = 500;
    add('notes', 'notes', notes, f && f.notes);
    var submit = el('button', 'btn', t(f ? 'save' : 'add_vehicle'));
    submit.type = 'submit';
    form.appendChild(submit);
    box.appendChild(form);

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (saving) return;
      var v = {};
      Object.keys(inputs).forEach(function (k) { v[k] = inputs[k].value.trim(); });
      v.km = v.km.replace(/[ ,.]/g, '');
      var bad = !v.plate ? 'plate' : /\D/.test(v.km) ? 'km' : '';
      Object.keys(inputs).forEach(function (k) { inputs[k].classList.toggle('st-bad', k === bad); });
      if (bad) { note(t(bad === 'plate' ? 'err_missing' : 'err_invalid'), true); inputs[bad].focus(); return; }
      var job, at = location.hash;
      if (f) {
        var changes = {}, was = {};
        Object.keys(v).forEach(function (k) { if (v[k] !== f[k]) { changes[k] = v[k]; was[k] = f[k]; } });
        if (!Object.keys(changes).length) { goBack(back); return; }
        job = api('updateVehicle', { id: f.id, changes: JSON.stringify(changes), was: JSON.stringify(was) });
      } else {
        v.request = request;
        job = api('addVehicle', v);
      }
      saving = true;
      note('');
      lock(form, true);
      submit.textContent = t('saving');
      job.then(function (r) {
        saving = false;
        fleetAt = loadedAt = 0;
        if (r.vehicle && fleet) fleet.vehicles = fleet.vehicles.map(function (x) { return x.id === r.vehicle.id ? r.vehicle : x; });
        if (location.hash === at && session) goBack(back, t('saved'));
      }, function (err) {
        saving = false;
        if (err.vehicle && fleet) fleet.vehicles = fleet.vehicles.map(function (x) { return x.id === err.vehicle.id ? err.vehicle : x; });
        if (location.hash !== at && err.code !== 'session') return;
        lock(form, false);
        submit.textContent = t(f ? 'save' : 'add_vehicle');
        if (err.code === 'changed') goBack(back, errorText(err), true);
        else failed(err);
      });
    });
  }

  /* ---------- Name ---------- */
  $('nameScreen').addEventListener('submit', function (e) {
    e.preventDefault();
    var name = $('nameInput').value.trim();
    $('nameInput').closest('.field').classList.toggle('err', !name);
    if (!name) { $('nameInput').focus(); return; }
    $('nameInput').blur();
    save('kr-staff-name', name);
    note('');
    showSignIn();
  });
  $('notYou').addEventListener('click', function () {
    if (busy) return;
    $('nameInput').value = load('kr-staff-name') || '';
    save('kr-staff-name', null);
    note('');
    showSignIn();
  });

  /* ---------- PIN pad ---------- */
  var pin = '', busy = false;
  var BACK = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"><path d="M9 5h11a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H9l-6-7zM12 9.5l5 5M17 9.5l-5 5"/></svg>';
  var TICK = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M5 12.5l5 5 9-11"/></svg>';

  for (var d = 0; d < PIN_LENGTH; d++) $('dots').appendChild(document.createElement('i'));
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'back', '0', 'ok'].forEach(function (key) {
    var b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('data-key', key);
    if (key === 'back') { b.innerHTML = BACK; b.setAttribute('aria-label', t('delete')); b.setAttribute('data-i18n-aria', 'delete'); }
    else if (key === 'ok') { b.innerHTML = TICK; b.className = 'ok'; b.setAttribute('aria-label', t('confirm')); b.setAttribute('data-i18n-aria', 'confirm'); }
    else b.textContent = key;
    $('pad').appendChild(b);
  });
  var okButton = $('pad').querySelector('.ok');

  function setPin(value) {
    pin = value;
    Array.prototype.forEach.call($('dots').children, function (dot, i) { dot.classList.toggle('on', i < pin.length); });
    $('dots').setAttribute('aria-label', t('pin_progress', { n: pin.length, total: PIN_LENGTH }));
    drawPad();
  }
  function drawPad() {
    $('pad').classList.toggle('busy', busy);
    Array.prototype.forEach.call($('pad').children, function (b) { b.disabled = busy; });
    if (!busy) okButton.disabled = pin.length !== PIN_LENGTH;
    $('notYou').disabled = busy;
  }
  function setBusy(yes) {
    busy = yes;
    okButton.innerHTML = yes ? '<span class="st-spin"></span>' : TICK;
    okButton.setAttribute('aria-label', t(yes ? 'checking' : 'confirm'));
    drawPad();
  }

  function press(key) {
    if (busy) return;
    if (key === 'ok') { signIn(); return; }
    if (key === 'back') { setPin(pin.slice(0, -1)); return; }
    if (pin.length < PIN_LENGTH) { note(''); setPin(pin + key); }
  }
  $('pad').addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (b) press(b.getAttribute('data-key'));
  });
  document.addEventListener('keydown', function (e) {
    if ($('pinScreen').hidden || e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^[0-9]$/.test(e.key)) press(e.key);
    else if (e.key === 'Backspace') press('back');
    else if (e.key === 'Enter' && !e.target.closest('button')) press('ok');
  });

  function signIn() {
    if (busy || pin.length !== PIN_LENGTH) return;
    note('');
    setBusy(true);
    api('login', { name: load('kr-staff-name') || '', pin: pin }).then(function (reply) {
      setBusy(false);
      setPin('');
      keepSession(reply);
      save('kr-staff-name', reply.name);
      route();
    }, function (err) {
      setBusy(false);
      if (err.code !== 'network' && err.code !== 'busy') setPin(''); // keep the PIN if only the signal failed
      note(errorText(err), true);
    });
  }

  /* ---------- Signing out ---------- */
  // Switches between Thai and English and draws the screen again. Waits if that would lose typing.
  $('langBtn').addEventListener('click', function () {
    if (saving) return;
    var notes = $('bookingScreen').querySelector('textarea');
    if ((!$('formScreen').hidden && $('formScreen').getAttribute('data-touched')) || (!$('bookingScreen').hidden && notes && notes.value !== notes.defaultValue)) {
      note(t('lang_wait'), true);
      window.scrollTo(0, 0);
      return;
    }
    lang = lang === 'th' ? 'en' : 'th';
    save('kr-staff-lang', lang);
    applyText();
    note('');
    if (!session) { showSignIn(); return; }
    loadedAt = 0;
    route();
  });

  $('signOut').addEventListener('click', function () {
    if (saving) return;
    history.replaceState(null, '', location.pathname);
    api('logout').catch(function () { /* the session ends by itself on the server */ });
    dropSession();
    showSignIn();
    note(t('signed_out'));
  });
  function autoSignOut() {
    if (session && Date.now() >= session.until) failed({ code: 'session' });
  }
  setInterval(autoSignOut, 30000);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) return;
    autoSignOut();
    if (!session || !API) return;                 // fresh numbers when the phone is picked up again
    if (!$('homeScreen').hidden && Date.now() - loadedAt > 60000) loadToday();
    if (!$('listScreen').hidden && Date.now() - listAt > 60000) loadList();
    if (!$('fleetScreen').hidden && Date.now() - fleetAt > 60000) loadFleet(drawFleetList);
  });
  window.addEventListener('storage', function (e) { // signed in or out in another tab
    if (e.key !== 'kr-staff-session') return;
    session = loadSession();
    note('');
    if (session) route(); else { wipe(); showSignIn(); }
  });

  /* ---------- Start ---------- */
  session = loadSession();
  if (!API) { showSignIn(); note(errorText({ code: 'setup' }), true); }
  else if (session && session.token && session.until > Date.now()) route();
  else { dropSession(); showSignIn(); }
})();
