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
  var lang = load('kr-lang') || 'en';
  function t(key, values) {
    var entry = TEXT[key] || {};
    return String(entry[lang] || entry.en || key).replace(/\{(\w+)\}/g, function (all, k) {
      return values && values[k] !== undefined ? values[k] : all;
    });
  }
  document.querySelectorAll('[data-i18n]').forEach(function (el) { el.textContent = t(el.getAttribute('data-i18n')); });
  document.querySelectorAll('[data-i18n-ph]').forEach(function (el) { el.placeholder = t(el.getAttribute('data-i18n-ph')); });
  document.querySelectorAll('[data-i18n-aria]').forEach(function (el) { el.setAttribute('aria-label', t(el.getAttribute('data-i18n-aria'))); });

  /* ---------- Talking to the Google script ---------- */
  var session = null;      // { token, name, role, until }

  // Resolves with the reply, or rejects with { code, minutes }.
  function api(action, data) {
    if (!API) return Promise.reject({ code: 'setup' });
    var token = session && session.token;
    var body = new URLSearchParams(data || {});
    body.set('action', action);
    if (token) body.set('token', token);
    var stop = new AbortController();
    var timer = setTimeout(function () { stop.abort(); }, TIMEOUT_MS);
    return fetch(API, { method: 'POST', body: body, signal: stop.signal, credentials: 'omit' })
      .then(function (r) { return r.json(); })
      .catch(function () { throw { code: 'network' }; })
      .then(function (reply) {
        clearTimeout(timer);
        if (!reply.ok) throw { code: reply.error, minutes: reply.minutes, booking: reply.booking };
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
  function dropSession() { session = null; save('kr-staff-session', null); save('kr-staff-today', null); wipe(); }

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
    ['nameScreen', 'pinScreen', 'homeScreen', 'listScreen', 'bookingScreen', 'formScreen'].forEach(function (s) { $(s).hidden = s !== id; });
    var inside = id !== 'nameScreen' && id !== 'pinScreen';
    $('signOut').hidden = $('nav').hidden = !inside;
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

  // Which screen: #today, #bookings, #booking/ID, #edit/ID, #confirm/ID, #new.
  // Using the address means the phone's own Back button works.
  function route() {
    if (!session) return;
    var parts = location.hash.slice(1).split('/'), page = parts[0];
    note(flash && flash.text, flash && flash.bad);
    flash = null;
    if (page === 'bookings') showList();
    else if (page === 'booking' && parts[1]) showBooking(parts[1]);
    else if ((page === 'edit' || page === 'confirm') && parts[1]) showForm(parts[1], page === 'confirm');
    else if (page === 'new') showForm(null);
    else showToday();
    var tab = page === 'new' || page === 'bookings' ? page : /^(booking|edit|confirm)$/.test(page) ? 'bookings' : 'today';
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
    ['today', 'list', 'bookingScreen', 'formScreen'].forEach(function (id) { $(id).textContent = ''; });
    $('q').value = '';
    bookings = {}; listAt = 0; listError = null; older = false; listY = 0;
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
    $('who').textContent = session.name + ' · ' + t(session.role === 'admin' ? 'role_admin' : 'role_staff');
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
  // rows: [name, second line, right side, third line in red (optional), booking ID to open (optional)]
  function list(parent, rows, empty) {
    if (!rows.length) { parent.appendChild(el('p', 'st-none', empty)); return; }
    var ul = el('ul', 'st-list');
    rows.forEach(function (r) {
      var li = el('li'), left = el('div');
      left.appendChild(el('b', '', r[0] || t('no_name')));
      left.appendChild(el('span', '', r[1]));
      if (r[3]) left.appendChild(el('span', 'warn', r[3]));
      var box = li;
      if (r[4]) { box = el('a'); box.href = '#booking/' + r[4]; li.appendChild(box); }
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
        return [x.name, car(x), late(d.now - x.due)];
      }));
    }
    list(section(t('pickups'), d.pickups.length), d.pickups.map(function (x) {
      return [x.name, x.vehicle, x.time, x.date < d.date ? t('missed', { date: day(x.date, true) }) : '', x.id];
    }), t('no_pickups'));
    list(section(t('returns'), d.returns.length), d.returns.map(function (x) {
      return [x.name, car(x), x.due === null ? t('no_date') : clock(x.due)];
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

    drawFleet(d.fleet);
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
  var FILTERS = [['open_ones', OPEN], ['bk_new', ['New']], ['bk_contacted', ['Contacted']], ['bk_confirmed', ['Confirmed']],
    ['bk_picked_up', ['Picked up']], ['bk_returned', ['Returned']], ['bk_cancelled', ['Cancelled']], ['all', []]];
  var filter = 0;

  function slug(s) { return s.toLowerCase().replace(/[^a-z]+/g, '_'); }
  function statusText(s) { var k = 'bk_' + slug(s); return TEXT[k] ? t(k) : s; }
  function sourceText(s) { var k = 'src_' + slug(s); return TEXT[k] ? t(k) : s; }
  function tag(status) { return el('span', 'st-tag is-' + slug(status).replace(/_/g, '-'), statusText(status)); }
  function addDays(ymd, n) { return new Date(Date.parse(ymd + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10); }

  FILTERS.forEach(function (f, i) {
    var b = el('button', 'st-chip', t(f[0]));
    b.type = 'button';
    b.addEventListener('click', function () { filter = i; filtered(); });
    $('statusChips').appendChild(b);
  });
  [['any_date', ''], ['today', '0'], ['tomorrow', '1'], ['next_7', '7'], ['choose_dates', 'x']].forEach(function (o) {
    var opt = el('option', '', t(o[0]));
    opt.value = o[1];
    $('when').appendChild(opt);
  });
  $('when').addEventListener('change', function () { $('range').hidden = $('when').value !== 'x'; filtered(); });
  ['q', 'from', 'to'].forEach(function (id) { $(id).addEventListener('input', filtered); });
  $('q').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('q').blur(); });
  function filtered() { limit = 50; older = false; drawList(); }

  function conditions() {
    var c = { q: $('q').value.trim(), status: FILTERS[filter][1].join(','), from: '', to: '' };
    var w = $('when').value, now = bangkokDay(Date.now());
    if (w === 'x') { c.from = $('from').value; c.to = $('to').value; }
    else if (w === '7') { c.from = now; c.to = addDays(now, 6); }
    else if (w) c.from = c.to = addDays(now, Number(w));
    return c;
  }
  // Same rules as matches_() in the Google script.
  function matches(b, c) {
    if (c.status && c.status.split(',').indexOf(b.status) < 0) return false;
    if (c.from && !(b.date >= c.from)) return false;
    if (c.to && !(b.date && b.date <= c.to)) return false;
    var q = c.q.toLowerCase();
    if (!q) return true;
    var digits = q.replace(/\D/g, '').replace(/^0+/, '');
    return [b.name, b.phone, b.vehicle, b.notes, b.staffNotes, b.id].join('\n').toLowerCase().indexOf(q) > -1 ||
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
    var c = conditions(), now = bangkokDay(Date.now());
    Array.prototype.forEach.call($('statusChips').children, function (b, i) { b.setAttribute('aria-pressed', String(i === filter)); });
    var found = Object.keys(bookings).map(function (id) { return bookings[id]; }).filter(function (b) { return matches(b, c); });
    var soonestFirst = filter < 4;   // open ones by pickup date, finished ones newest first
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
      left.appendChild(el('span', '', b.vehicle));
      left.appendChild(tag(b.status));
      a.appendChild(left);
      a.appendChild(el('div', 'when' + (b.date && b.date < now && filter < 4 && b.status !== 'Picked up' ? ' warn' : ''),
        (b.date === now ? t('today') : day(b.date, true)) + (b.time ? ', ' + b.time : '')));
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

  /* ---------- Bookings: one booking ---------- */
  function onPage(page, id) { return session && location.hash === '#' + page + '/' + id; }

  // Shows what this phone already knows at once, then asks for the latest.
  function withBooking(id, page, draw) {
    var known = bookings[id];
    if (known) draw(known);
    api('getBooking', { id: id }).then(function (r) {
      bookings[id] = r.booking;
      if (onPage(page, id) && !saving && (!known || JSON.stringify(known) !== JSON.stringify(r.booking))) draw(r.booking);
    }, function (err) {
      if (err.code === 'gone') delete bookings[id];
      if (onPage(page, id) || err.code === 'session') failed(err);
    });
  }

  // Sends only the changed fields, with the old values, so nobody's work is overwritten.
  function change(b, changes) {
    var was = {};
    Object.keys(changes).forEach(function (k) { was[k] = b[k]; });
    saving = true;
    note('');
    return api('updateBooking', { id: b.id, changes: JSON.stringify(changes), was: JSON.stringify(was) }).then(function (r) {
      saving = false;
      bookings[b.id] = r.booking;
      loadedAt = 0;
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
  function dayTime(date, time) { return date ? day(date, true) + (time ? ', ' + time : '') : t('not_set'); }

  function showBooking(id) {
    show('bookingScreen');
    $('bookingScreen').textContent = '';
    $('bookingScreen').appendChild(el('p', 'st-hint', t('loading')));
    withBooking(id, 'booking', drawBooking);
  }

  function drawBooking(b) {
    var box = $('bookingScreen');
    // keep notes that are typed but not saved yet
    var old = box.querySelector('textarea'), draft = old && old.value !== old.defaultValue ? old.value : null;
    // a colleague changed the notes meanwhile: show theirs above mine, so saving keeps both
    if (draft !== null && b.staffNotes && b.staffNotes !== old.defaultValue && b.staffNotes !== draft.trim()) draft = b.staffNotes + '\n' + draft;
    box.textContent = '';
    var closed = b.status === 'Picked up' || b.status === 'Returned';

    box.appendChild(link('st-back', '← ' + t('bookings'), '#bookings'));
    box.appendChild(el('h1', 'st-hed', b.name || t('no_name')));
    box.appendChild(tag(b.status));

    var reach = el('div', 'st-acts');
    if (b.wa) {
      var wa = link('st-act st-act--main', t('whatsapp'), 'https://wa.me/' + b.wa);
      wa.target = '_blank';
      wa.rel = 'noopener';
      reach.appendChild(wa);
    }
    if (b.phone) reach.appendChild(link('st-act', t('call'), 'tel:' + b.phone.replace(/[^\d+]/g, '')));
    box.appendChild(reach);
    if (!b.wa) box.appendChild(el('p', 'st-hint st-small', t('no_whatsapp')));

    var facts = el('dl', 'st-facts');
    [['phone', b.phone], ['vehicle', b.vehicle || t('not_set')], ['pickup', dayTime(b.date, b.time)], ['return', dayTime(b.returnDate, b.returnTime)],
      ['customer_notes', b.notes], ['language', b.language], ['came_from', sourceText(b.source)],
      ['received', b.received ? day(bangkokDay(b.received), true) + ', ' + clock(b.received) : '']].forEach(function (f) {
      if (!f[1]) return;
      var row = el('div');
      row.appendChild(el('dt', '', t(f[0])));
      row.appendChild(el('dd', '', f[1]));
      facts.appendChild(row);
    });
    box.appendChild(facts);

    var area = el('textarea', 'st-input');
    var save = function (changes, btn) {
      if (saving) return;
      if (area.value.trim() !== b.staffNotes) changes.staffNotes = area.value.trim();
      if (!Object.keys(changes).length) { note(t('saved')); window.scrollTo(0, 0); return; }
      if (btn) btn.textContent = t('saving');
      lock(box, true);
      change(b, changes).then(function (fresh) {
        if (!onPage('booking', b.id)) return;
        area.defaultValue = area.value;
        drawBooking(fresh);
        note(t('saved'));
        window.scrollTo(0, 0);
      }, function (err) {
        if (!onPage('booking', b.id)) { if (err.code === 'session') failed(err); return; }
        lock(box, false);
        drawBooking(bookings[b.id] || b);
        failed(err);
      });
    };

    if (!closed) {
      box.appendChild(link('st-act st-edit', t('edit'), '#edit/' + b.id));
      box.appendChild(el('h2', 'st-sub', t('change_status')));
      var acts = el('div', 'st-acts');
      ['New', 'Contacted', 'Confirmed', 'Cancelled'].forEach(function (s) {
        var btn = button('st-act is-' + slug(s), statusText(s), function () {
          if (saving || s === b.status) return;
          if (s === 'Confirmed' && !(b.vehicle && b.date && b.returnDate)) { location.hash = '#confirm/' + b.id; return; }
          save({ status: s }, btn);
        });
        btn.setAttribute('aria-pressed', String(s === b.status));
        acts.appendChild(btn);
      });
      box.appendChild(acts);
    }

    var head = el('h2', 'st-sub', t('staff_notes'));
    head.id = 'notesHead';
    box.appendChild(head);
    area.rows = 3;
    area.maxLength = 1000;
    area.defaultValue = b.staffNotes;
    area.setAttribute('aria-labelledby', 'notesHead');
    if (draft !== null) area.value = draft;
    box.appendChild(area);
    var saveBtn = button('btn', t('save_notes'), function () { save({}, saveBtn); });
    box.appendChild(saveBtn);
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
    var start = Math.ceil(Date.now() / 900000) * 900000;   // the next quarter of an hour
    var now = { name: '', phone: '', vehicle: '', date: bangkokDay(start), time: clock(start), returnDate: '', returnTime: clock(start) };
    drawForm(now, false);
  }

  function drawForm(b, confirming) {
    var form = $('formScreen'), isNew = !b.id, request = isNew ? randomId() : '';
    form.textContent = '';
    if (!isNew) form.appendChild(link('st-back', '← ' + t('back'), '#booking/' + b.id));
    form.appendChild(el('h1', 'st-hed', t(isNew ? 'new_booking' : confirming ? 'confirm_title' : 'edit_title')));
    if (confirming) form.appendChild(el('p', 'st-hint', t('err_return_date')));

    var inputs = {};
    var field = function (parent, key, label, input, value) {
      var lab = el('label', parent === form ? 'st-lab' : '');
      input.className = 'st-input';
      input.value = value || '';
      lab.appendChild(el('span', '', t(label)));
      lab.appendChild(input);
      parent.appendChild(lab);
      inputs[key] = input;
      input.addEventListener('input', function () { input.classList.remove('st-bad'); form.setAttribute('data-touched', '1'); });
      return input;
    };
    var input = function (type, max) { var i = el('input'); i.type = type; if (max) i.maxLength = max; i.autocomplete = 'off'; return i; };
    var select = function (options) {
      var s = el('select');
      options.forEach(function (o) { var x = el('option', '', o[1]); x.value = o[0]; s.appendChild(x); });
      return s;
    };

    if (isNew) field(form, 'source', 'how_booked', select([['Walk-in', t('src_walk_in')], ['Phone', t('src_phone')], ['WhatsApp', t('src_whatsapp')]]), 'Walk-in');
    field(form, 'name', 'name', input('text', 80), b.name);
    field(form, 'phone', 'phone', input('tel', 40), b.phone);
    var cars = Object.keys(window.KR_VEHICLES || {}).map(function (k) { return window.KR_VEHICLES[k]; });
    if (b.vehicle && cars.indexOf(b.vehicle) < 0) cars.push(b.vehicle);
    field(form, 'vehicle', 'vehicle', select([['', t('choose')]].concat(cars.map(function (c) { return [c, c]; }))), b.vehicle);
    var two = function () { var d = el('div', 'st-two st-lab-row'); form.appendChild(d); return d; };
    var out = two(), back = two();
    field(out, 'date', 'pickup_date', input('date'), b.date);
    field(out, 'time', 'time', input('time'), b.time);
    field(back, 'returnDate', 'return_day', input('date'), b.returnDate);
    field(back, 'returnTime', 'time', input('time'), b.returnTime || (confirming ? b.time : ''));
    inputs.returnDate.min = inputs.date.value;
    inputs.date.addEventListener('input', function () { inputs.returnDate.min = inputs.date.value; });
    if (isNew) {
      field(form, 'status', 'status', select([['Confirmed', t('bk_confirmed')], ['Contacted', t('bk_contacted')]]), 'Confirmed');
      var notes = el('textarea');
      notes.rows = 2;
      notes.maxLength = 1000;
      field(form, 'staffNotes', 'staff_notes', notes, '');
    }
    var label = t(isNew ? 'add_booking' : confirming ? 'save_confirm' : 'save');
    var submit = el('button', 'btn', label);
    submit.type = 'submit';
    form.appendChild(submit);

    form.onsubmit = function (e) {
      e.preventDefault();
      if (saving) return;
      var v = {};
      Object.keys(inputs).forEach(function (k) { v[k] = inputs[k].value.trim(); });
      if (confirming) v.status = 'Confirmed';
      var status = v.status || b.status, bad = [];
      ['name', 'phone'].concat(isNew || status === 'Confirmed' ? ['vehicle', 'date'] : [], isNew ? ['time'] : [], status === 'Confirmed' ? ['returnDate'] : [])
        .forEach(function (k) { if (!v[k]) bad.push(k); });
      var early = !bad.length && v.returnDate && v.date && v.returnDate + (v.returnTime || '24') <= v.date + v.time;
      if (early) bad.push('returnDate');
      Object.keys(inputs).forEach(function (k) { inputs[k].classList.toggle('st-bad', bad.indexOf(k) > -1); });
      if (bad.length) {
        note(t(early ? 'err_return_early' : 'err_missing'), true);
        inputs[bad[0]].focus();
        return;
      }
      var changes = {}, job;
      if (!isNew) {
        Object.keys(v).forEach(function (k) { if (v[k] !== b[k]) changes[k] = v[k]; });
        if (!Object.keys(changes).length) { location.hash = '#booking/' + b.id; return; }
        job = change(b, changes);
      } else {
        saving = true;
        note('');
        v.request = request;   // the same for every retry, so a booking is never added twice
        job = api('createBooking', v).then(function (r) { saving = false; loadedAt = 0; listAt = 0; return r; }, function (err) { saving = false; throw err; });
      }
      var at = location.hash;
      lock(form, true);
      submit.textContent = t('saving');
      job.then(function (r) {
        if (location.hash !== at || !session) return;
        goBack('booking/' + r.id, t('saved'));
      }, function (err) {
        if (location.hash !== at && err.code !== 'session') return;
        lock(form, false);
        submit.textContent = label;
        if (err.code === 'changed') goBack('booking/' + b.id, errorText(err), true);
        else failed(err);
      });
    };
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
    if (key === 'back') { b.innerHTML = BACK; b.setAttribute('aria-label', t('delete')); }
    else if (key === 'ok') { b.innerHTML = TICK; b.className = 'ok'; b.setAttribute('aria-label', t('confirm')); }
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
