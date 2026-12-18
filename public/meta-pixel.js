// Meta-Pixel-Ereignisse für Registrierung und Checkout-Start.
// Lädt nur mit Einwilligung (Cookie fs_meta_v1=yes, gesetzt auf der Startseite) und nur auf finalsnap.de.
// Es werden keine E-Mail-Adressen, Albumnamen oder Fotos übertragen.
(() => {
  const pixel = '2296479947257793';
  const allowed = () => location.protocol === 'https:'
    && ['finalsnap.de', 'www.finalsnap.de'].includes(location.hostname)
    && /(?:^|;\s*)fs_meta_v1=yes(?:;|$)/.test(document.cookie);
  let ready = null;
  function load() {
    if (ready) return ready;
    ready = new Promise(resolve => {
      if (window.fbq && window.fbq.loaded && window.fbq.callMethod) { resolve(true); return; }
      if (!window.fbq) {
        const q = window.fbq = window._fbq = function() {
          if (q.callMethod) q.callMethod.apply(q, arguments);
          else q.queue.push(arguments);
        };
        q.push = q; q.loaded = true; q.version = '2.0'; q.queue = [];
        q('set', 'autoConfig', false, pixel);
        q('init', pixel);
      }
      const script = document.createElement('script');
      script.src = 'https://connect.facebook.net/en_US/fbevents.js';
      script.async = true;
      script.onload = () => resolve(true);
      script.onerror = () => resolve(false);
      document.head.appendChild(script);
    });
    return ready;
  }
  // Gibt ein Promise zurück, das spätestens nach 1,5 s erfüllt ist, damit eine Weiterleitung nie hängen bleibt.
  function track(name, params = {}) {
    if (!allowed()) return Promise.resolve(false);
    const loaded = load();
    window.fbq('trackSingle', pixel, name, params);
    const sent = loaded.then(ok => new Promise(resolve => setTimeout(() => resolve(ok), 400)));
    const timeout = new Promise(resolve => setTimeout(() => resolve(false), 1500));
    return Promise.race([sent, timeout]);
  }
  window.finalsnapMeta = { track };
})();
