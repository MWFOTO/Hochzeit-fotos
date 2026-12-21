/**
 * FinalSnap Gäste-Erlebnis (guest-experience.js)
 * Gestaltet von Claude, 25.11.2026.
 *
 * Reine Oberflächen-Ergänzung für upload.html. Ändert NICHTS an der Upload-Logik:
 * - liest die Event-Infos (/api/event/:id/info) für Titelbild, Anlass und Farbe
 * - verschiebt den Kontingent-Hinweis von guest-access.js an die richtige Stelle
 * - beobachtet #status (von upload.js gesetzt) und zeigt bei Erfolg den Danke-Moment
 *
 * Voraussetzung: guest-access.js (window.fetch mit Gast-Token, window.guestUrl)
 * und upload.js sind vorher geladen.
 */
(function () {
  'use strict';

  var eventId = location.pathname.split('/').filter(Boolean)[1] || '';
  var root = document.documentElement;
  var info = null;

  var OCCASION_EYEBROW = {
    wedding: 'Willkommen zur Hochzeit',
    birthday: 'Willkommen zum Geburtstag',
    summer: 'Willkommen zum Sommerfest',
    company: 'Willkommen zur Feier',
    jubilee: 'Willkommen zum Jubiläum',
    graduation: 'Willkommen zur Abschlussfeier',
    other: 'Willkommen'
  };
  var CONFETTI_COLORS = ['#49d5e8', '#dd75c9', '#ffd43b', '#ff883e', '#f4f5f7'];

  function $(id) { return document.getElementById(id); }
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }
  function reducedMotion() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  /* ---------- Farbe der Feier: lesbare Schriftfarbe auf dem Akzent ---------- */
  function parseHex(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return null;
    var n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function luminance(rgb) {
    var c = rgb.map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function contrast(a, b) {
    var la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }
  function toHex(rgb) {
    return '#' + rgb.map(function (v) { return ('0' + Math.round(v).toString(16)).slice(-2); }).join('');
  }
  function applyAccent(hex) {
    var rgb = parseHex(hex);
    if (!rgb) return;
    // Die Variablen werden auf <body class="fs-page"> gesetzt, weil dort auch die Standardwerte stehen.
    var target = document.body || root;
    // 1. Schrift auf Akzentflächen: dunkel oder weiß – je nachdem, was besser lesbar ist
    var onAccent = contrast(rgb, [21, 23, 27]) >= contrast(rgb, [255, 255, 255]) ? '#15171b' : '#ffffff';
    target.style.setProperty('--fs-on-accent', onAccent);
    // 2. Akzent als Schriftfarbe auf dunklem Grund: so lange aufhellen, bis er gut lesbar ist (≥ 4.5:1)
    var bg = [28, 30, 35];
    var text = rgb.slice();
    for (var i = 0; i < 20 && contrast(text, bg) < 4.5; i++) {
      text = text.map(function (v) { return v + (255 - v) * 0.15; });
    }
    target.style.setProperty('--fs-accent-text', toHex(text));
  }

  /* ---------- Event-Infos anwenden ---------- */
  function applyInfo(data) {
    info = data;
    var design = data.design || {};
    var title = design.title || data.title;
    if (title) document.title = String(title).replace(/\n+/g, ' – ') + (document.body.classList.contains('fs-gallery-page') ? ' · Fotoalbum' : document.body.classList.contains('fs-video-page') ? ' · Videogruß' : ' · Fotos teilen');

    var eyebrow = $('fs-eyebrow');
    if (eyebrow) {
      eyebrow.textContent = data.readOnly ? 'Downloadphase' : (OCCASION_EYEBROW[design.occasion] || OCCASION_EYEBROW.other);
    }
    if (design.accent) applyAccent(design.accent);

    // Gästeseite: Bilderrahmen der Galerie und optional ein zartes Hintergrundfoto
    var frame = ['polaroid', 'gallery', 'none'].indexOf(design.frame) > -1 ? design.frame : 'polaroid';
    document.body.classList.remove('fs-frame-polaroid', 'fs-frame-gallery', 'fs-frame-none');
    document.body.classList.add('fs-frame-' + frame);
    if (design.hasBackground && typeof window.guestUrl === 'function' && !$('fs-backdrop')) {
      var backdrop = document.createElement('div');
      backdrop.className = 'fs-backdrop'; backdrop.id = 'fs-backdrop'; backdrop.setAttribute('aria-hidden', 'true');
      var bgImg = document.createElement('img');
      bgImg.alt = '';
      bgImg.addEventListener('load', function () { document.body.classList.add('fs-has-backdrop'); }, { once: true });
      bgImg.src = window.guestUrl('/api/event/' + encodeURIComponent(eventId) + '/design-background');
      backdrop.append(bgImg);
      document.body.prepend(backdrop);
    }

    renderKeepCard();

    var hero = $('fs-hero-img');
    if (hero && design.hasCover && typeof window.guestUrl === 'function') {
      hero.addEventListener('load', function () { hero.hidden = false; }, { once: true });
      hero.addEventListener('error', function () { hero.hidden = true; }, { once: true });
      hero.src = window.guestUrl('/api/event/' + encodeURIComponent(eventId) + '/design-cover');
    }
  }

  function loadInfo() {
    if (!eventId) return;
    window.fetch('/api/event/' + encodeURIComponent(eventId) + '/info')
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (data) { if (data) applyInfo(data); })
      .catch(function () { /* Seite funktioniert auch ohne Zusatzinfos */ });
  }

  /* ---------- Kontingent-Hinweis an die richtige Stelle ---------- */
  function watchQuotaNotice() {
    var slot = $('fs-quota-slot');
    var welcome = $('fs-welcome');
    if (!slot || !welcome || !window.MutationObserver) return;
    var move = function () {
      var notice = $('quota-notice');
      if (notice && notice.parentNode !== slot) slot.appendChild(notice);
    };
    new MutationObserver(move).observe(welcome, { childList: true });
    move();
  }

  /* ---------- Link zur Feier sichern (21.12.2026) ----------
   * Gäste haben nach der Feier oft keinen QR-Code mehr. Der Gästelink bleibt gültig,
   * solange das Album offen ist: Hier können sie ihn sich selbst schicken oder kopieren. */
  var SHARE_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"></path><path d="M16 6l-4-4-4 4"></path><path d="M12 2v13"></path></svg>';
  var SAVED_KEY = 'fs-link-saved-' + eventId;
  var guestPreview = new URLSearchParams(location.search).get('ansicht') === 'gast';

  function guestLink() {
    var token = new URLSearchParams(location.search).get('token');
    if (!eventId || !token) return null;
    return location.origin + '/event/' + encodeURIComponent(eventId) + '?token=' + encodeURIComponent(token);
  }
  function eventName() {
    var design = (info && info.design) || {};
    return String(design.title || (info && info.title) || 'unserer Feier').split('\n')[0];
  }
  function linkSaved() { try { return localStorage.getItem(SAVED_KEY) === '1'; } catch (e) { return false; } }
  function markSaved() { try { localStorage.setItem(SAVED_KEY, '1'); } catch (e) { /* privater Modus */ } }
  function keepLinkWanted() {
    if (!info || info.readOnly || !guestLink()) return false;
    if (info.canManage && !guestPreview) return false; // Veranstalter verschicken den Link im Dashboard
    return !!($('upload-trigger') || $('upload-link'));
  }

  function copyLink(note, done) {
    var url = guestLink();
    var ok = function () {
      markSaved();
      if (note) { note.textContent = 'Link kopiert. Schick ihn dir z. B. per WhatsApp selbst oder speichere ihn in deinen Notizen.'; note.hidden = false; }
      if (done) done();
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(ok, function () { showField(); });
    } else showField();
    function showField() {
      if (!note) return;
      note.hidden = false;
      note.replaceChildren(el('span', null, 'Halte den Link gedrückt und kopiere ihn:'));
      var field = el('input', 'fs-keep__field');
      field.value = url; field.readOnly = true; field.setAttribute('aria-label', 'Link zur Feier');
      note.appendChild(field);
      field.focus(); field.select();
      markSaved();
    }
  }

  function saveLink(note, done) {
    var url = guestLink();
    if (!url) return;
    if (navigator.share) {
      navigator.share({
        title: eventName() + ' · FinalSnap',
        text: 'Mein Link zur Feier „' + eventName() + '“. Hier kann ich jederzeit weitere Fotos ins Album hochladen:',
        url: url
      }).then(function () {
        markSaved();
        if (note) { note.textContent = 'Gesichert. Über diesen Link kommst du jederzeit zurück zur Feier.'; note.hidden = false; }
        if (done) done();
      }).catch(function (error) {
        // Abbrechen im Teilen-Menü ist kein Fehler; sonst ersatzweise kopieren
        if (!error || error.name !== 'AbortError') copyLink(note, done);
      });
    } else copyLink(note, done);
  }

  var keepCard = null;
  function renderKeepCard() {
    if (!keepLinkWanted()) { if (keepCard) keepCard.hidden = true; return; }
    if (!keepCard) {
      keepCard = el('section', 'fs-card fs-remind fs-keep');
      keepCard.id = 'fs-keep-link';
      keepCard.setAttribute('aria-label', 'Link zur Feier sichern');
      var quota = $('fs-quota-slot');
      var galleryActions = document.querySelector('.fs-gallery__actions');
      if (quota && quota.parentNode) quota.parentNode.insertBefore(keepCard, quota.nextSibling);
      else if (galleryActions && galleryActions.parentNode) galleryActions.parentNode.insertBefore(keepCard, galleryActions.nextSibling);
      else return;
    }
    keepCard.replaceChildren();
    var note = el('p', 'fs-small fs-remind__note');
    note.hidden = true; note.setAttribute('role', 'status');
    if (linkSaved()) {
      keepCard.classList.add('fs-remind--on');
      var row = el('div', 'fs-remind__row');
      var text = el('p', 'fs-remind__status');
      text.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"></path></svg>';
      text.appendChild(document.createTextNode(' Link zur Feier gesichert. Damit kannst du auch morgen noch Fotos hochladen.'));
      var again = el('button', 'fs-btn fs-btn--ghost fs-btn--small', 'Nochmal teilen');
      again.type = 'button';
      again.addEventListener('click', function () { saveLink(note); });
      row.append(text, again);
      keepCard.append(row, note);
    } else {
      keepCard.classList.remove('fs-remind--on');
      keepCard.appendChild(el('h2', 'fs-remind__title', 'Morgen noch Fotos hochladen?'));
      keepCard.appendChild(el('p', 'fs-remind__text', 'Sichere dir den Link zur Feier, z. B. per WhatsApp an dich selbst. Damit kommst du jederzeit zurück und kannst weitere Fotos teilen. Ohne App und ohne Konto.'));
      var actions = el('div', 'fs-remind__actions');
      var save = el('button', 'fs-btn fs-btn--primary fs-btn--block');
      save.type = 'button';
      save.innerHTML = SHARE_ICON + ' Event-Link sichern';
      save.addEventListener('click', function () { saveLink(note, renderKeepCardSoon); });
      var copy = el('button', 'fs-btn fs-btn--secondary fs-btn--block', 'Link kopieren');
      copy.type = 'button';
      copy.addEventListener('click', function () { copyLink(note); });
      actions.append(save, copy);
      keepCard.append(actions, note);
    }
    keepCard.hidden = false;
  }
  function renderKeepCardSoon() { setTimeout(renderKeepCard, 4000); }

  /* ---------- Danke-Moment ---------- */
  var overlay = null;
  var lastFocus = null;

  function confetti(container) {
    if (reducedMotion()) return;
    var layer = el('div', 'fs-confetti');
    layer.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < 36; i++) {
      var piece = document.createElement('i');
      piece.style.left = ((i * 37) % 100) + '%';
      piece.style.background = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
      piece.style.animationDelay = ((i * 83) % 900) + 'ms';
      piece.style.transform = 'rotate(' + ((i * 47) % 360) + 'deg)';
      layer.appendChild(piece);
    }
    container.appendChild(layer);
  }

  function closeCelebration() {
    if (!overlay) return;
    overlay.remove();
    overlay = null;
    document.removeEventListener('keydown', onKey);
    if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
  }
  function onKey(event) {
    if (event.key === 'Escape') closeCelebration();
  }

  function celebrate(count) {
    closeCelebration();
    lastFocus = document.activeElement;

    overlay = el('div', 'fs-celebrate');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'fs-celebrate-title');
    confetti(overlay);

    var panel = el('div', 'fs-celebrate__panel');

    // Vorschau: das zuletzt hochgeladene Foto (upload.js legt es vorne in #thumbs ab)
    var latest = document.querySelector('#thumbs img');
    var photo = el('div', 'fs-celebrate__photo' + (latest ? '' : ' fs-celebrate__photo--empty'));
    if (latest) {
      var img = document.createElement('img');
      img.src = latest.src;
      img.alt = 'Dein geteiltes Foto';
      photo.appendChild(img);
    } else {
      photo.insertAdjacentHTML('beforeend', '<svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"></path></svg>');
    }
    panel.appendChild(photo);

    var heading = el('h2', null, 'Danke!');
    heading.id = 'fs-celebrate-title';
    heading.tabIndex = -1;
    panel.appendChild(heading);

    var plural = count === 1 ? 'Dein Foto ist' : 'Deine ' + count + ' Fotos sind';
    var message = info && info.moderation
      ? plural + ' im Album und ' + (count === 1 ? 'erscheint' : 'erscheinen') + ' für alle, sobald es freigegeben wurde.'
      : plural + ' jetzt im Album.';
    panel.appendChild(el('p', null, message));

    // Genau jetzt passt der Hinweis am besten: Link sichern für weitere Fotos
    if (keepLinkWanted() && !linkSaved()) {
      var keep = el('div', 'fs-celebrate__keep');
      keep.append(el('strong', null, 'Du hast morgen noch mehr Fotos?'), el('span', null, 'Sichere dir den Link zur Feier. Dann kannst du jederzeit weitere hochladen.'));
      var keepNote = el('p', 'fs-small fs-remind__note');
      keepNote.hidden = true; keepNote.setAttribute('role', 'status');
      var keepButton = el('button', 'fs-btn fs-btn--primary fs-btn--block');
      keepButton.type = 'button';
      keepButton.innerHTML = SHARE_ICON + ' Event-Link sichern';
      keepButton.addEventListener('click', function () {
        saveLink(keepNote, function () { keepButton.hidden = true; renderKeepCard(); });
      });
      keep.append(keepButton, keepNote);
      panel.appendChild(keep);
    }

    var actions = el('div', 'fs-actions');
    var again = el('button', panel.querySelector('.fs-celebrate__keep') ? 'fs-btn fs-btn--secondary fs-btn--block' : 'fs-btn fs-btn--primary fs-btn--xl fs-btn--block', 'Noch ein Foto teilen');
    again.type = 'button';
    again.addEventListener('click', function () {
      closeCelebration();
      var trigger = $('upload-trigger');
      if (trigger && !trigger.hidden) trigger.click();
    });
    actions.appendChild(again);

    var galleryLink = $('gallery-link');
    var album = el('a', 'fs-btn fs-btn--secondary fs-btn--block', 'Album ansehen');
    album.href = galleryLink && galleryLink.href ? galleryLink.href : '#';
    actions.appendChild(album);

    var close = el('button', 'fs-btn fs-btn--ghost', 'Schließen');
    close.type = 'button';
    close.addEventListener('click', closeCelebration);
    actions.appendChild(close);

    panel.appendChild(actions);
    overlay.appendChild(panel);
    document.body.appendChild(overlay);
    document.addEventListener('keydown', onKey);
    heading.focus({ preventScroll: true });
  }

  function watchStatus() {
    var status = $('status');
    if (!status || !window.MutationObserver) return;
    var lastSignature = '';
    new MutationObserver(function () {
      var isSuccess = /(^|\s)success(\s|$)/.test(status.className);
      var text = status.textContent || '';
      var signature = status.className + '|' + text;
      if (!isSuccess) { lastSignature = signature; return; }
      if (signature === lastSignature) return;
      lastSignature = signature;
      var match = /(\d+)/.exec(text);
      // Kurz warten, damit upload.js die Vorschau in #thumbs eingefügt hat
      setTimeout(function () { celebrate(match ? Math.max(1, parseInt(match[1], 10)) : 1); }, 150);
    }).observe(status, { attributes: true, attributeFilter: ['class'], childList: true, characterData: true, subtree: true });
  }

  function init() {
    loadInfo();
    watchQuotaNotice();
    watchStatus();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
