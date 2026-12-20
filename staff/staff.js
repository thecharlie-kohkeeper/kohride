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
        if (!reply.ok) throw { code: reply.error, minutes: reply.minutes };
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
  function dropSession() { session = null; save('kr-staff-session', null); save('kr-staff-today', null); }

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
    ['nameScreen', 'pinScreen', 'homeScreen'].forEach(function (s) { $(s).hidden = s !== id; });
    $('signOut').hidden = id !== 'homeScreen';
    window.scrollTo(0, 0);
  }

  function showSignIn() {
    var name = load('kr-staff-name');
    setPin('');
    if (!name) { show('nameScreen'); $('nameInput').focus(); return; }
    $('pinHello').textContent = t('hello', { name: name });
    show('pinScreen');
  }

  function showHome() {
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
  // rows: [name, second line, right side, third line in red (optional)]
  function list(parent, rows, empty) {
    if (!rows.length) { parent.appendChild(el('p', 'st-none', empty)); return; }
    var ul = el('ul', 'st-list');
    rows.forEach(function (r) {
      var li = el('li'), left = el('div');
      left.appendChild(el('b', '', r[0] || t('no_name')));
      left.appendChild(el('span', '', r[1]));
      if (r[3]) left.appendChild(el('span', 'warn', r[3]));
      li.appendChild(left);
      li.appendChild(el('div', 'when', r[2]));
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
      return [x.name, x.vehicle, x.time, x.date < d.date ? t('missed', { date: day(x.date, true) }) : ''];
    }), t('no_pickups'));
    list(section(t('returns'), d.returns.length), d.returns.map(function (x) {
      return [x.name, car(x), x.due === null ? t('no_date') : clock(x.due)];
    }), t('no_returns'));

    var req = section(t('requests'), d.requestCount);
    list(req, d.requests.map(function (x) {
      var past = x.date && x.date < d.date;
      return [x.name, x.vehicle, past ? x.time : (x.date === d.date ? t('today') : day(x.date, true)) + (x.time ? ', ' + x.time : ''),
        past ? t('date_passed', { date: day(x.date, true) }) : ''];
    }), t('no_requests'));
    if (d.requestCount > d.requests.length) req.appendChild(el('p', 'st-hint', t('more', { n: d.requestCount - d.requests.length })));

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
      showHome();
    }, function (err) {
      setBusy(false);
      if (err.code !== 'network' && err.code !== 'busy') setPin(''); // keep the PIN if only the signal failed
      note(errorText(err), true);
    });
  }

  /* ---------- Signing out ---------- */
  $('signOut').addEventListener('click', function () {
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
    if (session && API && Date.now() - loadedAt > 60000) loadToday(); // fresh numbers when the phone is picked up again
  });
  window.addEventListener('storage', function (e) { // signed in or out in another tab
    if (e.key !== 'kr-staff-session') return;
    session = loadSession();
    note('');
    if (session) showHome(); else showSignIn();
  });

  /* ---------- Start ---------- */
  session = loadSession();
  if (!API) { showSignIn(); note(errorText({ code: 'setup' }), true); }
  else if (session && session.token && session.until > Date.now()) showHome();
  else { dropSession(); showSignIn(); }
})();
