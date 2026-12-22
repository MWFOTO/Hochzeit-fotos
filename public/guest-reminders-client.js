/**
 * FinalSnap Foto-Erinnerungen & Album als App (guest-reminders-client.js)
 * Claude, 19.12.2026. Ohne Konto, ohne E-Mail, ohne Telefonnummer.
 *
 * 1. Karte im Album: „Erinnerungen erlauben“ (Web-Push) und „Album auf den Home-Bildschirm legen“
 *    – Android/Chrome: Push direkt, Installation über den Browser-Dialog
 *    – iPhone: erst zum Home-Bildschirm hinzufügen (Anleitung), dort sind dann auch Erinnerungen möglich
 * 2. Kleine Erinnerungen, solange das Album geöffnet ist (unregelmäßig, höchstens 6-mal)
 *
 * Voraussetzung: guest-access.js (window.fetch mit Gast-Token) ist vorher geladen.
 */
(function () {
  'use strict';

  var eventId = location.pathname.split('/').filter(Boolean)[1] || '';
  if (!eventId) return;
  var params = new URLSearchParams(location.search);
  var token = params.get('token') || '';
  var api = '/api/event/' + encodeURIComponent(eventId) + '/reminders';
  var scope = '/event/' + encodeURIComponent(eventId);
  var STORE_KEY = 'fs-remind-' + eventId;
  var DISMISS_KEY = 'fs-remind-dismissed-' + eventId;

  var ua = navigator.userAgent || '';
  var isIos = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var isAndroid = /Android/i.test(ua);
  var isStandalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  var pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && window.isSecureContext;

  var info = null, installPrompt = null, card = null, registration = null;

  function $(id) { return document.getElementById(id); }
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }
  function store(key, value) { try { if (value == null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch (e) { /* privater Modus */ } }
  function read(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function session(key, value) { try { if (value === undefined) return sessionStorage.getItem(key); sessionStorage.setItem(key, value); } catch (e) { return null; } }

  /* ---------- Album als App: Manifest mit Gast-Link ---------- */
  function addManifest() {
    if (!token || document.querySelector('link[rel="manifest"]')) return;
    var link = document.createElement('link');
    link.rel = 'manifest';
    link.href = scope + '/manifest.webmanifest?token=' + encodeURIComponent(token);
    document.head.appendChild(link);
  }

  function registerWorker() {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) return Promise.resolve(null);
    // iPhone im Safari-Tab: Push geht dort ohnehin nicht. Ein Service Worker kann in Safari 26.5 Foto-Uploads
    // leer abschicken (WebKit-Bug 319985), daher dort keinen registrieren und alte entfernen.
    if (isIos && !isStandalone) {
      return navigator.serviceWorker.getRegistrations()
        .then(function (list) { return Promise.all(list.map(function (reg) { return reg.unregister(); })); })
        .catch(function () {})
        .then(function () { return null; });
    }
    return navigator.serviceWorker.register('/sw.js', { scope: scope })
      .then(function (reg) { registration = reg; return reg; })
      .catch(function () { return null; });
  }

  window.addEventListener('beforeinstallprompt', function (event) {
    event.preventDefault();
    installPrompt = event;
    render();
  });
  window.addEventListener('appinstalled', function () { installPrompt = null; isStandalone = true; render(); });

  /* ---------- Push-Abo ---------- */
  function keyToBytes(base64) {
    var padded = (base64 + '===='.slice((base64.length % 4) || 4)).replace(/-/g, '+').replace(/_/g, '/');
    var raw = atob(padded), out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  function currentSubscription() {
    if (!pushSupported || !registration) return Promise.resolve(null);
    return registration.pushManager.getSubscription().catch(function () { return null; });
  }

  function subscribe() {
    var button = card && card.querySelector('[data-remind-on]');
    if (button) button.disabled = true;
    setNote('');
    var publicKey;
    return window.fetch(api).then(function (res) { return res.ok ? res.json() : null; })
      .then(function (data) {
        if (!data || !data.available || !data.publicKey) throw new Error('unavailable');
        publicKey = data.publicKey;
        return Notification.requestPermission();
      })
      .then(function (permission) {
        if (permission !== 'granted') throw new Error('denied');
        return registration || registerWorker();
      })
      .then(function (reg) {
        if (!reg) throw new Error('unavailable');
        return navigator.serviceWorker.ready.then(function () {
          var timeout = new Promise(function (resolve, reject) { setTimeout(function () { reject(new Error('timeout')); }, 20000); });
          return Promise.race([reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(publicKey) }), timeout]);
        });
      })
      .then(function (subscription) {
        return window.fetch(api, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ subscription: subscription.toJSON() })
        }).then(function (res) {
          if (!res.ok) throw new Error('server');
          store(STORE_KEY, subscription.endpoint);
        });
      })
      .then(function () { render(); })
      .catch(function (error) {
        if (button) button.disabled = false;
        if (error && error.message === 'denied') setNote('Benachrichtigungen sind blockiert. Du kannst sie in den Einstellungen deines Browsers für diese Seite erlauben.');
        else setNote('Das hat leider nicht geklappt. Bitte versuch es später noch einmal.');
      });
  }

  function unsubscribe() {
    return currentSubscription().then(function (subscription) {
      var endpoint = (subscription && subscription.endpoint) || read(STORE_KEY);
      store(STORE_KEY, null);
      var done = subscription ? subscription.unsubscribe().catch(function () {}) : Promise.resolve();
      return done.then(function () {
        if (!endpoint) return;
        return window.fetch(api, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: endpoint }) }).catch(function () {});
      });
    }).then(render);
  }

  /* ---------- Karte im Album ---------- */
  var BELL = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.7 21a2 2 0 0 1-3.4 0"></path></svg>';
  var SHARE = '<svg class="fs-remind__inline" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-label="Teilen-Symbol"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"></path><path d="M16 6l-4-4-4 4"></path><path d="M12 2v13"></path></svg>';

  function setNote(text) {
    var note = card && card.querySelector('.fs-remind__note');
    if (note) { note.textContent = text; note.hidden = !text; }
  }

  function ensureCard() {
    if (card) return card;
    card = el('section', 'fs-card fs-remind');
    card.id = 'fs-remind';
    card.setAttribute('aria-label', 'Erinnerungen und Album speichern');
    // Unter den Kacheln (Album, Gästebuch …), damit die Hauptnavigation oben bleibt
    var slot = document.querySelector('.fs-tiles') || $('fs-quota-slot');
    if (slot && slot.parentNode) slot.parentNode.insertBefore(card, slot.nextSibling);
    else (document.querySelector('.upload-page') || document.body).appendChild(card);
    return card;
  }

  function closeButton() {
    var close = el('button', 'fs-remind__close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Hinweis ausblenden');
    close.addEventListener('click', function () { session(DISMISS_KEY, '1'); card.hidden = true; });
    return close;
  }

  function render() {
    if (!info || info.readOnly) { if (card) card.hidden = true; return; }
    currentSubscription().then(function (subscription) {
      var subscribed = !!subscription && read(STORE_KEY) === subscription.endpoint && Notification.permission === 'granted';
      var canPush = pushSupported && Notification.permission !== 'denied';
      var needsHomeScreen = isIos && !isStandalone;
      var canInstall = !isStandalone && (installPrompt || isAndroid);
      var c = ensureCard();
      c.replaceChildren();
      c.classList.toggle('fs-remind--on', subscribed);

      if (subscribed) {
        var row = el('div', 'fs-remind__row');
        var text = el('p', 'fs-remind__status');
        text.innerHTML = BELL;
        text.appendChild(document.createTextNode(' Erinnerungen sind an. Wir melden uns ab und zu während der Feier und am nächsten Tag.'));
        var off = el('button', 'fs-btn fs-btn--ghost fs-btn--small', 'Ausschalten');
        off.type = 'button';
        off.addEventListener('click', unsubscribe);
        row.append(text, off);
        c.appendChild(row);
        c.hidden = false;
        return;
      }

      if (session(DISMISS_KEY) === '1') { c.hidden = true; return; }
      c.appendChild(closeButton());

      if (needsHomeScreen) {
        c.appendChild(el('h2', 'fs-remind__title', 'Album auf den Home-Bildschirm legen'));
        c.appendChild(el('p', 'fs-remind__text', 'So findest du es morgen sofort wieder und kannst weitere Fotos hochladen. Danach kannst du dir dort auch Foto-Erinnerungen schicken lassen.'));
        var steps = el('ol', 'fs-remind__steps');
        var one = el('li'); one.innerHTML = 'Tippe unten im Browser auf ' + SHARE + ' <strong>Teilen</strong>';
        var two = el('li'); two.innerHTML = 'Wähle <strong>„Zum Home-Bildschirm“</strong> (evtl. etwas nach unten wischen)';
        var three = el('li', null, 'Öffne das Album ab jetzt über das neue FinalSnap-Symbol');
        steps.append(one, two, three);
        c.appendChild(steps);
      } else {
        c.appendChild(el('h2', 'fs-remind__title', canPush ? 'Soll dich das Album erinnern?' : 'Album auf dem Handy behalten'));
        c.appendChild(el('p', 'fs-remind__text', canPush
          ? 'Wir schicken dir während der Feier ab und zu einen kleinen Anstoß für ein neues Foto und am nächsten Tag eine Erinnerung, falls noch Fotos auf deinem Handy sind. Ohne Anmeldung, jederzeit abschaltbar.'
          : 'Lege das Album auf deinen Startbildschirm. So findest du es morgen sofort wieder und kannst weitere Fotos hochladen.'));
        var actions = el('div', 'fs-remind__actions');
        if (canPush) {
          var on = el('button', 'fs-btn fs-btn--primary fs-btn--block');
          on.type = 'button';
          on.setAttribute('data-remind-on', '');
          on.innerHTML = BELL + ' Erinnerungen erlauben';
          on.addEventListener('click', subscribe);
          actions.appendChild(on);
        }
        if (installPrompt && !isStandalone) {
          var install = el('button', 'fs-btn fs-btn--secondary fs-btn--block', 'Album als App speichern');
          install.type = 'button';
          install.addEventListener('click', function () {
            var prompt = installPrompt;
            installPrompt = null;
            prompt.prompt();
            prompt.userChoice.finally(render);
          });
          actions.appendChild(install);
        } else if (canInstall) {
          actions.appendChild(el('p', 'fs-small fs-remind__hint', 'Tipp: Im Browser-Menü ⋮ „Zum Startbildschirm hinzufügen“ wählen. Dann findest du das Album morgen sofort wieder.'));
        }
        if (!actions.childNodes.length) { c.hidden = true; return; }
        c.appendChild(actions);
      }
      var note = el('p', 'fs-small fs-remind__note');
      note.hidden = true;
      note.setAttribute('role', 'status');
      c.appendChild(note);
      c.hidden = false;
    });
  }

  /* ---------- Erinnerungen, solange das Album offen ist ---------- */
  var NUDGES = [
    ['📸 Schon ein neues Foto gemacht?', 'Halte fest, was gerade passiert.'],
    ['Kleine Foto-Pause?', 'Ein schneller Schnappschuss vom Tisch oder von der Tanzfläche.'],
    ['Wer fehlt noch im Album?', 'Jeder Blickwinkel zählt.'],
    ['Noch ein Moment fürs Album?', 'Die schönsten Bilder entstehen oft ganz nebenbei.']
  ];
  var MAX_NUDGES = 6;
  var nudgeCount = 0, lastActivity = Date.now(), nextDelay = randomDelay(), hiddenSince = 0, nudge = null;
  function randomDelay() { return (15 + Math.random() * 12) * 60000; }

  function busy() {
    var progress = $('progress-wrap');
    return (progress && progress.classList.contains('active')) || document.querySelector('.fs-celebrate') || document.querySelector('.fs-nudge');
  }

  function showNudge(welcomeBack) {
    if (!info || info.readOnly || nudgeCount >= MAX_NUDGES || busy()) return;
    nudgeCount++;
    lastActivity = Date.now();
    nextDelay = randomDelay();
    var pick = welcomeBack ? ['Schön, dass du wieder da bist!', 'Neue Fotos seit vorhin? Teile sie gleich hier.'] : NUDGES[(nudgeCount - 1) % NUDGES.length];
    nudge = el('div', 'fs-nudge');
    nudge.setAttribute('role', 'status');
    var body = el('div', 'fs-nudge__body');
    body.append(el('strong', null, pick[0]), el('span', null, pick[1]));
    var actions = el('div', 'fs-nudge__actions');
    var camera = el('button', 'fs-btn fs-btn--primary fs-btn--small', 'Foto aufnehmen');
    camera.type = 'button';
    camera.addEventListener('click', function () { closeNudge(); var t = $('camera-trigger'); if (t) t.click(); });
    var later = el('button', 'fs-btn fs-btn--ghost fs-btn--small', 'Später');
    later.type = 'button';
    later.addEventListener('click', closeNudge);
    actions.append(camera, later);
    nudge.append(body, actions);
    document.body.appendChild(nudge);
    if (navigator.vibrate && !welcomeBack) { try { navigator.vibrate(60); } catch (e) { /* egal */ } }
    setTimeout(closeNudge, 25000);
  }
  function closeNudge() {
    if (!nudge) return;
    var node = nudge;
    nudge = null;
    node.classList.add('fs-nudge--out');
    setTimeout(function () { node.remove(); }, 250);
  }

  function startNudges() {
    setInterval(function () {
      if (document.visibilityState === 'visible' && Date.now() - lastActivity > nextDelay) showNudge(false);
    }, 30000);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') { hiddenSince = Date.now(); return; }
      if (hiddenSince && Date.now() - hiddenSince > 20 * 60000) setTimeout(function () { showNudge(true); }, 1200);
      hiddenSince = 0;
    });
    ['file-input', 'camera-input'].forEach(function (id) {
      var input = $(id);
      if (input) input.addEventListener('change', function () { lastActivity = Date.now(); closeNudge(); });
    });
    // Nach einem erfolgreichen Upload: Timer neu starten und Karte wieder zeigen, falls noch nicht eingerichtet
    var status = $('status');
    if (status && window.MutationObserver) {
      new MutationObserver(function () {
        if (!/(^|\s)success(\s|$)/.test(status.className)) return;
        lastActivity = Date.now();
        if (session(DISMISS_KEY) === '1') { session(DISMISS_KEY, '0'); render(); }
      }).observe(status, { attributes: true, attributeFilter: ['class'] });
    }
  }

  /* ---------- Aus einer Push-Nachricht geöffnet: Kamera-Button hervorheben ---------- */
  function highlightFromReminder() {
    if (params.get('erinnerung') !== '1') return;
    var trigger = $('camera-trigger') || $('upload-trigger');
    if (trigger) {
      trigger.classList.add('fs-pulse');
      setTimeout(function () { trigger.classList.remove('fs-pulse'); }, 6000);
    }
  }

  function init() {
    addManifest();
    var ready = registerWorker();
    window.fetch('/api/event/' + encodeURIComponent(eventId) + '/info')
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (data) {
        if (!data) return;
        info = data;
        return ready.then(render);
      })
      .catch(function () { /* Album funktioniert auch ohne Erinnerungen */ });
    startNudges();
    highlightFromReminder();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
