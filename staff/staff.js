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
  function dropSession() { session = null; save('kr-staff-session', null); }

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
    $('retry').hidden = true;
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
    $('homeHello').textContent = t('hello', { name: session.name });
    $('homeRole').textContent = t(session.role === 'admin' ? 'role_admin' : 'role_staff');
    show('homeScreen');
  }

  // Asks the script if the session is still good. The page is already visible meanwhile.
  function checkSession() {
    $('retry').hidden = true;
    var token = session.token;
    api('session').then(function () {
      if (session && session.token === token) { note(''); showHome(); }
    }, function (err) {
      if (session && session.token === token) failed(err);
    });
  }

  // For every request made while signed in.
  function failed(err) {
    if (err.code === 'session') { dropSession(); showSignIn(); note(errorText(err)); return; }
    note(errorText(err), true);
    $('retry').hidden = false;
  }
  $('retry').addEventListener('click', checkSession);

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
  document.addEventListener('visibilitychange', function () { if (!document.hidden) autoSignOut(); });
  window.addEventListener('storage', function (e) { // signed in or out in another tab
    if (e.key !== 'kr-staff-session') return;
    session = loadSession();
    note('');
    if (session) showHome(); else showSignIn();
  });

  /* ---------- Start ---------- */
  session = loadSession();
  if (!API) { showSignIn(); note(errorText({ code: 'setup' }), true); }
  else if (session && session.token && session.until > Date.now()) { showHome(); checkSession(); }
  else { dropSession(); showSignIn(); }
})();
