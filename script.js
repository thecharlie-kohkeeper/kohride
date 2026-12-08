/* KohRide — page motion and the appointment card */
(function () {
  'use strict';

  var root = document.documentElement;
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  var calm = reduced.matches;

  var cover = document.getElementById('cover');
  var masthead = document.getElementById('masthead');
  var mhLine = masthead.querySelector('.mh-line');
  var logo = document.getElementById('logo');
  var logoMain = document.getElementById('logoMain');
  var tabs = document.querySelectorAll('.tab');
  var parts = [document.getElementById('two-wheelers'), document.getElementById('four-wheelers')];
  var head = document.getElementById('siteHead');
  var wrap = document.getElementById('spreadWrap');
  var coverSlot = document.getElementById('coverSlot');
  var contentsSlot = document.getElementById('contentsSlot');
  var contents = document.getElementById('contents');
  var footName = document.getElementById('footName');

  /* ---------- Small details ---------- */
  var year = String(new Date().getFullYear());
  document.querySelectorAll('.js-year').forEach(function (el) { el.textContent = year; });

  /* ---------- Fit the masthead and footer name to full width ---------- */
  function textWidth(el) {
    var r = document.createRange();
    r.selectNodeContents(el);
    return r.getBoundingClientRect().width;
  }
  // Fill the width with the name, but never let it take more than about
  // a quarter of the screen's height. If it is capped, the letters are
  // spaced out a little and centred.
  function fitMasthead() {
    masthead.style.letterSpacing = '';
    var target = masthead.clientWidth;
    masthead.style.fontSize = '100px';
    var w = textWidth(mhLine);
    if (!w) return;
    var fs = 100 * target / w;
    var cap = window.innerWidth > 720 ? window.innerHeight * 0.26 / 0.86 : Infinity;
    if (fs > cap) {
      fs = cap;
      masthead.style.fontSize = fs.toFixed(2) + 'px';
      masthead.style.letterSpacing = '0px';
      var w2 = textWidth(mhLine);
      // spread the letters a little to fill the width, but not so far that the name falls apart
      var gaps = Math.max(1, mhLine.children.length - 1);
      var extra = Math.max(0, Math.min((target - w2) / gaps * 0.98, 0.03 * fs));
      masthead.style.letterSpacing = extra.toFixed(2) + 'px';
    } else {
      masthead.style.fontSize = fs.toFixed(2) + 'px';
    }
  }
  function fitFooter() {
    if (!footName || footName.classList.contains('foot-slogan')) return; // the slogan wraps on its own
    var target = footName.clientWidth;
    footName.style.fontSize = '100px';
    var w = textWidth(footName);
    if (w > 0) footName.style.fontSize = (100 * target / w * 0.995).toFixed(2) + 'px';
  }

  /* ---------- Scroll-linked motion ---------- */
  var flyEl = null, flyOn = false;
  var f = {};

  function lerp(a, b, t) { return a + (b - a) * t; }
  function clamp(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function ease(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function relRect(el) {
    var a = el.getBoundingClientRect(), b = wrap.getBoundingClientRect();
    return { x: a.left - b.left, y: a.top - b.top, w: a.width, h: a.height };
  }

  function setup() {
    calm = reduced.matches;
    fitFooter();

    masthead.style.visibility = '';
    fitMasthead();

    // Cover photo: flies onto the right-hand page of the contents spread
    flyOn = !calm && window.innerWidth > 720;
    root.classList.toggle('fly-on', flyOn);
    if (flyOn) {
      if (!flyEl) {
        flyEl = document.createElement('div');
        flyEl.className = 'fly';
        flyEl.setAttribute('aria-hidden', 'true');
        var img = coverSlot.querySelector('img').cloneNode();
        img.alt = '';
        img.removeAttribute('loading');
        flyEl.appendChild(img);
        wrap.appendChild(flyEl);
      }
      flyEl.style.display = '';
      f.a = relRect(coverSlot);
      f.b = relRect(contentsSlot);
      f.end = Math.max(1, contents.offsetTop - 0);
    } else if (flyEl) {
      flyEl.style.display = 'none';
    }
    update();
  }

  function update() {
    var y = window.scrollY;

    // The big name scrolls away under the header; the small logo takes over.
    var hh = head.offsetHeight;
    var gone = masthead.getBoundingClientRect().bottom < hh;
    logo.classList.toggle('show', gone);
    head.classList.toggle('scrolled', y > 8);

    if (flyOn && flyEl) {
      var q = ease(clamp(y / f.end));
      flyEl.style.left = lerp(f.a.x, f.b.x, q).toFixed(2) + 'px';
      flyEl.style.top = lerp(f.a.y, f.b.y, q).toFixed(2) + 'px';
      flyEl.style.width = lerp(f.a.w, f.b.w, q).toFixed(2) + 'px';
      flyEl.style.height = lerp(f.a.h, f.b.h, q).toFixed(2) + 'px';
    }

    // Header tone: pale over photos and black pages, dark over paper
    var probe = (head.offsetHeight / 2);
    var dark = false;
    var secs = document.querySelectorAll('[data-tone]');
    for (var i = 0; i < secs.length; i++) {
      var r = secs[i].getBoundingClientRect();
      if (r.top <= probe && r.bottom > probe) { dark = secs[i].getAttribute('data-tone') === 'dark'; break; }
    }
    head.classList.toggle('on-dark', dark);

    // Which half of the page are we in? Light up that tab.
    var hb = head.offsetHeight + 1, current = '';
    parts.forEach(function (p) {
      if (!p) return;
      var r = p.getBoundingClientRect();
      if (r.top <= hb && r.bottom > hb) current = p.id;
    });
    tabs.forEach(function (t) { t.classList.toggle('active', t.getAttribute('data-part') === current); });
  }

  var ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function () { ticking = false; update(); });
  }

  var resizeTimer;
  function onResize() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(setup, 120);
  }

  /* ---------- Reveal on scroll ---------- */
  function addStrips() {
    document.querySelectorAll('.strips-host').forEach(function (host) {
      if (host.querySelector('.strips')) return;
      var s = document.createElement('div');
      s.className = 'strips';
      s.setAttribute('aria-hidden', 'true');
      for (var i = 0; i < 6; i++) {
        var sp = document.createElement('span');
        sp.style.setProperty('--s', i);
        s.appendChild(sp);
      }
      host.appendChild(s);
    });
  }

  function reveals() {
    var els = document.querySelectorAll('.rise, .namecard, .map, .vcard');
    if (calm || !('IntersectionObserver' in window)) {
      els.forEach(function (el) { el.classList.add('in'); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
      });
    }, { rootMargin: '0px 0px -12% 0px', threshold: 0.15 });
    els.forEach(function (el) { io.observe(el); });
  }

  /* ---------- The appointment card ---------- */
  (function form() {
    var form = document.getElementById('apptForm');
    if (!form) return;
    var msg = document.getElementById('formMsg');
    var sent = document.getElementById('sentPanel');
    var PHONE = '66995798101';
    var date = form.querySelector('[name=date]');
    var t = new Date();
    date.min = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0');
    document.getElementById('cardNo').textContent = String(Math.floor(Math.random() * 9000) + 1000);

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var missing = [];
      form.querySelectorAll('[required]').forEach(function (el) {
        var field = el.closest('.field');
        var bad = !el.value.trim();
        field.classList.toggle('err', bad);
        if (bad) missing.push(field.querySelector('.caps').textContent.toLowerCase());
      });
      if (missing.length) {
        msg.textContent = 'Please add your ' + missing.join(', ') + '.';
        sent.hidden = true;
        return;
      }
      msg.textContent = '';
      var d = form.date.value ? new Date(form.date.value + 'T12:00:00') : null;
      var dateText = d ? d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }) : '';
      var text = 'Hello KohRide, I would like to request an appointment.\n' +
        'Name: ' + form.name.value.trim() + '\n' +
        'Phone: ' + form.phone.value.trim() + '\n' +
        'Service: ' + form.service.value + '\n' +
        'Date: ' + dateText + ' at ' + form.time.value +
        (form.notes.value.trim() ? '\nNotes: ' + form.notes.value.trim() : '');
      document.getElementById('waLink').href = 'https://wa.me/' + PHONE + '?text=' + encodeURIComponent(text);
      document.getElementById('smsLink').href = 'sms:+' + PHONE + '?&body=' + encodeURIComponent(text);
      sent.hidden = false;
      sent.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'nearest' });
    });
  })();

  /* ---------- Start ---------- */
  addStrips();

  function start() {
    setup();
    reveals();
    requestAnimationFrame(function () { root.classList.add('is-loaded'); });
  }

  var started = false;
  function go() { if (!started) { started = true; start(); } }
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(go);
    setTimeout(go, 1500); // don't wait forever for fonts
  } else {
    window.addEventListener('load', go);
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onResize);
  window.addEventListener('load', function () { if (started) setup(); });
  if (reduced.addEventListener) reduced.addEventListener('change', function () { location.reload(); });
})();

/* "Request this …" buttons pick the vehicle in the booking form */
(function(){
  var f = document.querySelector('form');
  document.querySelectorAll('.vcard-cta').forEach(function(a){
    a.addEventListener('click', function(){
      if (f && f.service) f.service.value = a.getAttribute('data-service');
    });
  });
})();
