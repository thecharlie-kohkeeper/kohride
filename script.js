/* KohRide — header, language switch, gallery, motion and the appointment card */
(function () {
  'use strict';

  var root = document.documentElement;
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  var calm = reduced.matches;
  var head = document.getElementById('siteHead');
  var masthead = document.getElementById('masthead');

  /* ---------- Small details ---------- */
  var year = String(new Date().getFullYear());
  document.querySelectorAll('.js-year').forEach(function (el) { el.textContent = year; });

  /* =========================================================
     Languages: English, Thai, Russian, German, Hebrew
     The English text is the page itself; the others live in i18n.js.
     ========================================================= */
  var DICT = window.KR_I18N || {};
  var LANGS = [
    { code: 'en', label: 'EN', name: 'English' },
    { code: 'th', label: 'TH', name: 'ไทย' },
    { code: 'ru', label: 'RU', name: 'Русский' },
    { code: 'de', label: 'DE', name: 'Deutsch' },
    { code: 'he', label: 'HE', name: 'עברית', rtl: true }
  ];
  var FLAGS = {
    en: '<svg viewBox="0 0 60 40" aria-hidden="true"><clipPath id="fgb"><path d="M0 0h60v40H0z"/></clipPath><g clip-path="url(#fgb)"><path fill="#012169" d="M0 0h60v40H0z"/><path stroke="#fff" stroke-width="8" d="M0 0l60 40M60 0L0 40"/><path stroke="#C8102E" stroke-width="3" d="M0 0l60 40M60 0L0 40"/><path stroke="#fff" stroke-width="12" d="M30 0v40M0 20h60"/><path stroke="#C8102E" stroke-width="7" d="M30 0v40M0 20h60"/></g></svg>',
    th: '<svg viewBox="0 0 60 40" aria-hidden="true"><path fill="#A51931" d="M0 0h60v40H0z"/><path fill="#F4F5F8" d="M0 6.67h60v26.66H0z"/><path fill="#2D2A4A" d="M0 13.33h60v13.34H0z"/></svg>',
    ru: '<svg viewBox="0 0 60 40" aria-hidden="true"><path fill="#fff" d="M0 0h60v13.33H0z"/><path fill="#0039A6" d="M0 13.33h60v13.34H0z"/><path fill="#D52B1E" d="M0 26.67h60V40H0z"/></svg>',
    he: '<svg viewBox="0 0 60 40" aria-hidden="true"><path fill="#fff" d="M0 0h60v40H0z"/><path fill="#0038B8" d="M0 4h60v5H0zM0 31h60v5H0z"/><g fill="none" stroke="#0038B8" stroke-width="1.8"><path d="M30 12.2l6.8 11.8H23.2z"/><path d="M30 27.8l-6.8-11.8h13.6z"/></g></svg>',
    de: '<svg viewBox="0 0 60 40" aria-hidden="true"><path fill="#000" d="M0 0h60v13.33H0z"/><path fill="#DD0000" d="M0 13.33h60v13.34H0z"/><path fill="#FFCE00" d="M0 26.67h60V40H0z"/></svg>'
  };
  var CHEV = '<svg class="chev" viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 3.5L5 7l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>';

  var english = new Map();   // element -> { html, ph, aria }
  document.querySelectorAll('[data-i18n],[data-i18n-ph],[data-i18n-aria]').forEach(function (el) {
    english.set(el, {
      html: el.hasAttribute('data-i18n') ? el.innerHTML : null,
      ph: el.getAttribute('placeholder'),
      aria: el.getAttribute('aria-label')
    });
  });

  function t(lang, key, fallback) {
    var d = DICT[lang];
    return d && Object.prototype.hasOwnProperty.call(d, key) ? d[key] : fallback;
  }

  var current = 'en';
  function store(lang) { try { localStorage.setItem('kr-lang', lang); } catch (e) { /* private mode */ } }
  function stored() { try { return localStorage.getItem('kr-lang'); } catch (e) { return null; } }

  function applyLang(lang) {
    var info = LANGS.filter(function (l) { return l.code === lang; })[0] || LANGS[0];
    lang = info.code;
    current = lang;
    root.lang = lang;
    root.dir = info.rtl ? 'rtl' : 'ltr';
    english.forEach(function (en, el) {
      if (en.html !== null) {
        var key = el.getAttribute('data-i18n');
        el.innerHTML = lang === 'en' ? en.html : t(lang, key, en.html);
      }
      if (el.hasAttribute('data-i18n-ph')) el.setAttribute('placeholder', lang === 'en' ? en.ph : t(lang, el.getAttribute('data-i18n-ph'), en.ph));
      if (el.hasAttribute('data-i18n-aria')) el.setAttribute('aria-label', lang === 'en' ? en.aria : t(lang, el.getAttribute('data-i18n-aria'), en.aria));
    });
    // carry the language to the other pages, even where the browser keeps no storage
    document.querySelectorAll('a[href]').forEach(function (a) {
      var href = a.getAttribute('href');
      if (!/^(index|vehicles|book|qa)\.html/.test(href)) return;
      var parts = href.split('#'), base = parts[0].replace(/([?&])lang=[a-z]{2}&?/, '$1').replace(/[?&]$/, '');
      if (lang !== 'en') base += (base.indexOf('?') > -1 ? '&' : '?') + 'lang=' + lang;
      a.setAttribute('href', base + (parts[1] !== undefined ? '#' + parts[1] : ''));
    });
    drawLangButton();
    if (masthead) fitMasthead();
  }

  /* ---------- The language toggle ---------- */
  var langBox = document.getElementById('lang');
  var langBtn, langMenu;
  function drawLangButton() {
    if (!langBtn) return;
    var info = LANGS.filter(function (l) { return l.code === current; })[0];
    langBtn.innerHTML = '<span class="flag">' + FLAGS[info.code] + '</span><span>' + info.label + '</span>' + CHEV;
    langBtn.setAttribute('aria-label', 'Language: ' + info.name);
    langMenu.querySelectorAll('.lang-opt').forEach(function (b) {
      b.setAttribute('aria-selected', String(b.getAttribute('data-lang') === current));
    });
  }
  if (langBox) {
    langBtn = document.createElement('button');
    langBtn.type = 'button';
    langBtn.className = 'lang-btn';
    langBtn.setAttribute('aria-haspopup', 'listbox');
    langBtn.setAttribute('aria-expanded', 'false');
    langMenu = document.createElement('ul');
    langMenu.className = 'lang-menu';
    langMenu.setAttribute('role', 'listbox');
    langMenu.hidden = true;
    LANGS.forEach(function (l) {
      var li = document.createElement('li');
      li.innerHTML = '<button type="button" class="lang-opt" role="option" data-lang="' + l.code + '" lang="' + l.code + '"' +
        (l.rtl ? ' dir="rtl"' : '') + '><span class="flag">' + FLAGS[l.code] + '</span><b>' + l.label + '</b><span>' + l.name + '</span></button>';
      langMenu.appendChild(li);
    });
    langBox.appendChild(langBtn);
    langBox.appendChild(langMenu);

    var open = function (yes) {
      langMenu.hidden = !yes;
      langBtn.setAttribute('aria-expanded', String(yes));
      if (yes) { var sel = langMenu.querySelector('[aria-selected="true"]'); if (sel) sel.focus(); }
    };
    langBtn.addEventListener('click', function () { open(langMenu.hidden); });
    langMenu.addEventListener('click', function (e) {
      var b = e.target.closest('.lang-opt');
      if (!b) return;
      var lang = b.getAttribute('data-lang');
      store(lang);
      applyLang(lang);
      open(false);
      langBtn.focus();
    });
    langMenu.addEventListener('keydown', function (e) {
      var opts = Array.prototype.slice.call(langMenu.querySelectorAll('.lang-opt'));
      var i = opts.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); opts[(i + 1) % opts.length].focus(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); opts[(i - 1 + opts.length) % opts.length].focus(); }
      if (e.key === 'Escape') { open(false); langBtn.focus(); }
    });
    document.addEventListener('click', function (e) { if (!langBox.contains(e.target)) open(false); });
  }

  /* ---------- Fit the big KohRide name on the home cover ---------- */
  function textWidth(el) {
    var r = document.createRange();
    r.selectNodeContents(el);
    return r.getBoundingClientRect().width;
  }
  // Fill the width with the name, but never more than about a quarter of the screen's height.
  function fitMasthead() {
    var mhLine = masthead.querySelector('.mh-line');
    masthead.style.letterSpacing = '';
    var target = masthead.clientWidth;
    masthead.style.fontSize = '100px';
    var w = textWidth(mhLine);
    if (!w) return;
    var fs = 100 * target / w;
    var cap = window.innerWidth > 720 ? window.innerHeight * 0.22 / 0.86 : Infinity;
    if (fs > cap) {
      fs = cap;
      masthead.style.fontSize = fs.toFixed(2) + 'px';
      masthead.style.letterSpacing = '0px';
      var w2 = textWidth(mhLine);
      var gaps = Math.max(1, mhLine.children.length - 1);
      var extra = Math.max(0, Math.min((target - w2) / gaps * 0.98, 0.03 * fs));
      masthead.style.letterSpacing = extra.toFixed(2) + 'px';
    } else {
      masthead.style.fontSize = fs.toFixed(2) + 'px';
    }
  }

  /* ---------- Sliding rows (Home gallery, reviews): seamless loops ----------
     Each .marquee-track is filled until one set is wider than the screen, then the set is
     doubled so the slide can loop without a gap. data-speed = pixels per second. */
  function buildMarquees() {
    document.querySelectorAll('.marquee-track').forEach(function (track) {
      if (track.getAttribute('data-built')) return;
      track.setAttribute('data-built', '1');
      var originals = Array.prototype.slice.call(track.children);
      if (!originals.length) return;
      var hide = function (el) {
        el.setAttribute('aria-hidden', 'true');
        el.querySelectorAll('img').forEach(function (img) { img.alt = ''; });
        return el;
      };
      var view = track.parentElement, guard = 0;
      while (track.scrollWidth < view.clientWidth + 80 && guard++ < 12) {
        originals.forEach(function (c) { track.appendChild(hide(c.cloneNode(true))); });
      }
      Array.prototype.slice.call(track.children).forEach(function (c) { track.appendChild(hide(c.cloneNode(true))); });
    });
  }
  function sizeGallery() {
    document.querySelectorAll('.marquee-track').forEach(function (track) {
      var speed = Number(track.getAttribute('data-speed')) || 45;
      track.style.setProperty('--m-dur', Math.max(20, track.scrollWidth / 2 / speed).toFixed(1) + 's');
    });
  }
  buildMarquees();

  /* ---------- Header: frosted once scrolled, pale over dark parts ---------- */
  function update() {
    head.classList.toggle('scrolled', window.scrollY > 8);
    var probe = head.offsetHeight / 2, dark = false;
    var secs = document.querySelectorAll('[data-tone]');
    for (var i = 0; i < secs.length; i++) {
      var r = secs[i].getBoundingClientRect();
      if (r.top <= probe && r.bottom > probe) { dark = secs[i].getAttribute('data-tone') === 'dark'; break; }
    }
    head.classList.toggle('on-dark', dark);
  }
  var ticking = false;
  window.addEventListener('scroll', function () {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function () { ticking = false; update(); });
  }, { passive: true });
  var resizeTimer;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () { if (masthead) fitMasthead(); sizeGallery(); update(); }, 120);
  });

  /* ---------- Reveal on scroll ---------- */
  function reveals() {
    var els = document.querySelectorAll('.rise, .map, .vcard');
    if (calm || !('IntersectionObserver' in window)) {
      els.forEach(function (el) { el.classList.add('in'); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
    els.forEach(function (el) { io.observe(el); });
  }

  /* ---------- The appointment card (Book page) ----------
     Pressing the button opens WhatsApp with the request already written out.
     If a Google Sheet link is set in Pages CMS → Settings, a copy is also saved there. */
  (function form() {
    var form = document.getElementById('apptForm');
    if (!form) return;
    var msg = document.getElementById('formMsg');
    var sent = document.getElementById('sentPanel');
    var SHEET = form.getAttribute('data-sheet') || '';
    var PHONE = form.getAttribute('data-wa') || '66995798101';

    // "Request this …" on the Vehicles page opens this page with ?v=<vehicle>
    var q = new URLSearchParams(location.search).get('v');
    if (q) {
      var opt = form.querySelector('option[data-v="' + q.replace(/[^a-z0-9_-]/gi, '') + '"]');
      if (opt) form.service.value = opt.value;
    }

    var date = form.querySelector('[name=date]');
    var d0 = new Date();
    date.min = d0.getFullYear() + '-' + String(d0.getMonth() + 1).padStart(2, '0') + '-' + String(d0.getDate()).padStart(2, '0');
    var cardNo = String(Math.floor(Math.random() * 9000) + 1000);
    document.getElementById('cardNo').textContent = cardNo;

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var missing = [];
      form.querySelectorAll('[required]').forEach(function (el) {
        var field = el.closest('.field');
        var bad = !el.value.trim();
        field.classList.toggle('err', bad);
        if (bad) missing.push(field.querySelector('.caps').textContent.toLocaleLowerCase(current));
      });
      if (missing.length) {
        msg.textContent = t(current, 'book.missing', 'Please add your {list}.').replace('{list}', missing.join(', '));
        sent.hidden = true;
        return;
      }
      msg.textContent = '';
      if (form.website && form.website.value) return;   // a robot filled the hidden field

      // the message to us is always in English, so the whole team can read it
      var d = form.date.value ? new Date(form.date.value + 'T12:00:00') : null;
      var dateText = d ? d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }) : '';
      var text = 'Hello KohRide, I would like to request an appointment.\n' +
        'Name: ' + form.name.value.trim() + '\n' +
        'Phone: ' + form.phone.value.trim() + '\n' +
        'Vehicle: ' + form.service.value + '\n' +
        'Date: ' + dateText + ' at ' + form.time.value +
        (form.notes.value.trim() ? '\nNotes: ' + form.notes.value.trim() : '') +
        (current !== 'en' ? '\nLanguage: ' + current.toUpperCase() : '') +
        '\nCard no. ' + cardNo;
      var wa = 'https://wa.me/' + PHONE + '?text=' + encodeURIComponent(text);
      document.getElementById('waLink').href = wa;
      document.getElementById('smsLink').href = 'sms:+' + PHONE + '?&body=' + encodeURIComponent(text);

      // optional copy to the Google Sheet (doesn't wait, doesn't block WhatsApp)
      if (SHEET) {
        try {
          fetch(SHEET, { method: 'POST', keepalive: true, body: new URLSearchParams({
            name: form.name.value.trim(), phone: form.phone.value.trim(), vehicle: form.service.value,
            date: form.date.value, time: form.time.value, notes: form.notes.value.trim(),
            language: current.toUpperCase(), card: cardNo, page: location.href, website: ''
          }) }).catch(function () {});
        } catch (e) { /* older browsers: WhatsApp still opens */ }
      }

      // open WhatsApp straight away; the backup buttons stay in case it was blocked
      var w = window.open(wa, '_blank');
      if (!w) location.href = wa;
      sent.hidden = false;
      sent.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'nearest' });
    });
  })();

  /* ---------- Start ---------- */
  var fromUrl = new URLSearchParams(location.search).get('lang');
  var first = fromUrl || stored() || 'en';
  if (fromUrl) store(fromUrl);
  applyLang(first);

  function start() {
    if (masthead) fitMasthead();
    sizeGallery();
    update();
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
  window.addEventListener('load', function () { if (started) { if (masthead) fitMasthead(); sizeGallery(); } });
  if (reduced.addEventListener) reduced.addEventListener('change', function () { location.reload(); });
})();
