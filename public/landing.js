// Empfehlungs-Code aus Partner-Links (?ref=CODE) für die spätere Albumanlage merken.
(() => { const ref = new URLSearchParams(location.search).get('ref'); if (ref && /^[A-Za-z0-9-]{4,20}$/.test(ref)) try { localStorage.setItem('finalsnap_ref', ref.toUpperCase()); } catch {} })();
fetch('/api/plans').then(response => response.json()).then(plans => {
      for (const [key, plan] of Object.entries(plans)) {
        if (plan.legacy) continue;
        const card = document.createElement('article');
        card.className = 'plan-card';
        const title = document.createElement('h3');
        title.textContent = plan.label;
        const price = document.createElement('p');
        price.className = 'plan-price';
        price.textContent = new Intl.NumberFormat('de-DE', {style:'currency', currency:'EUR'}).format(plan.priceCents / 100);
        const tax = document.createElement('p');
        tax.className = 'plan-tax';
        tax.textContent = 'inkl. 19 % USt. · Endpreis für Privat- und Geschäftskunden';
        const billing = document.createElement('p');
        billing.className = 'plan-billing';
        billing.textContent = 'einmalig pro Veranstaltung';
        const details = document.createElement('p');
        details.className = 'plan-details';
        details.textContent = `Keine feste Fotoanzahl · bis zu ${plan.storageLimitGB.toLocaleString('de-DE', {maximumFractionDigits:1})} GB Fotospeicher`;
        const features = document.createElement('ul');
        features.className = 'plan-features';
        for (const feature of ['QR-Code, Gästebuch und über 100 Fotoaufgaben zur Auswahl', 'Videogrüße eurer Gäste – bis 30 Sekunden, ohne App', 'Gemeinsames Album oder private Gästegalerien – ihr entscheidet', 'Live-Diashow und Downloads']) {
          const item = document.createElement('li');
          item.textContent = feature;
          features.append(item);
        }
        const period = document.createElement('p');
        period.className = 'plan-period';
        period.textContent = '90 Tage ab Veranstaltungsdatum · danach automatische Löschung';
        const choose = document.createElement('a');
        choose.className = 'button primary';
        choose.href = '/register?plan=' + encodeURIComponent(key);
        choose.textContent = 'Erst 25 Fotos kostenlos testen';
        const note = document.createElement('p');
        note.className = 'lp-cta-note';
        note.textContent = '✓ Keine Zahlungsdaten nötig – bezahlt wird erst beim Buchen';
        card.append(title, price, tax, billing, details, features, period, choose, note);
        document.getElementById('plan-grid').append(card);
      }
    }).catch(() => {});

const consentCookieName = 'finalsnap_cookie_consent';
const consentBanner = document.getElementById('cookie-consent-banner');
const consentContext = document.getElementById('cookie-consent-context');
const trustpilotWidget = document.querySelector('.trustpilot-widget');
const trustpilotConsentHint = document.getElementById('trustpilot-consent-hint');

function readConsent() {
  const escapedName = consentCookieName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return document.cookie.match(new RegExp(`(?:^|;\\s*)${escapedName}=([^;]*)`))?.[1] || '';
}

function showConsentBanner(message = '') {
  if (!consentBanner) return;
  consentBanner.hidden = false;
  if (consentContext) {
    consentContext.textContent = message;
    consentContext.hidden = !message;
  }
}

function loadTrustpilot() {
  if (!trustpilotWidget || trustpilotWidget.dataset.loaded === 'true') return;
  trustpilotWidget.dataset.loaded = 'true';
  if (trustpilotConsentHint) trustpilotConsentHint.hidden = true;
  const script = document.createElement('script');
  script.src = 'https://widget.trustpilot.com/bootstrap/v5/tp.widget.bootstrap.min.js';
  script.async = true;
  script.onload = () => window.Trustpilot?.loadFromElement?.(trustpilotWidget, true);
  document.head.append(script);
}

function saveConsent(value) {
  const previousConsent = readConsent();
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${consentCookieName}=${value}; Max-Age=15552000; Path=/; SameSite=Lax${secure}`;
  if (value === 'necessary' && previousConsent === 'all') {
    location.reload();
    return;
  }
  if (consentBanner) consentBanner.hidden = true;
  if (consentContext) {
    consentContext.textContent = '';
    consentContext.hidden = true;
  }
  if (value === 'all') loadTrustpilot();
  else if (trustpilotConsentHint) trustpilotConsentHint.hidden = false;
}

consentBanner?.querySelectorAll('[data-cookie-choice]').forEach(button => {
  button.addEventListener('click', () => saveConsent(button.dataset.cookieChoice));
});

const savedConsent = readConsent();
if (savedConsent === 'all') loadTrustpilot();
else if (trustpilotConsentHint) trustpilotConsentHint.hidden = false;
const openCookieSettings = new URLSearchParams(location.search).get('cookies') === '1';
if (!savedConsent || openCookieSettings) showConsentBanner();
if (openCookieSettings) history.replaceState(null, '', `${location.pathname}${location.hash}`);

const landingNav = document.getElementById('landing-nav');
const landingMenuToggle = document.getElementById('landing-menu-toggle');
const navBreakpoint = window.matchMedia('(max-width: 760px)');
function setLandingMenuMode() {
  if (!landingNav || !landingMenuToggle) return;
  landingNav.hidden = navBreakpoint.matches;
  landingMenuToggle.hidden = !navBreakpoint.matches;
  landingMenuToggle.setAttribute('aria-expanded', 'false');
}
setLandingMenuMode();
navBreakpoint.addEventListener?.('change', setLandingMenuMode);
landingMenuToggle?.addEventListener('click', () => {
  const open = landingMenuToggle.getAttribute('aria-expanded') !== 'true';
  landingNav.hidden = !open;
  landingMenuToggle.setAttribute('aria-expanded', String(open));
  landingMenuToggle.setAttribute('aria-label', open ? 'Menü schließen' : 'Menü öffnen');
});
landingNav?.querySelectorAll('a').forEach(link => link.addEventListener('click', () => {
  if (navBreakpoint.matches) { landingNav.hidden = true; landingMenuToggle?.setAttribute('aria-expanded', 'false'); }
}));

fetch('/api/auth/me').then(response => response.ok ? response.json() : null).then(account => {
  if (!account?.user) return;
  const destinations = [
    [document.getElementById('landing-header-cta'), 'Zu meinen Veranstaltungen'],
    [document.getElementById('landing-nav-login'), 'Meine Veranstaltungen'],
    [document.getElementById('landing-hero-cta'), 'Zu meinen Veranstaltungen'],
  ];
  for (const [link, label] of destinations) if (link) { link.href = '/dashboard'; link.textContent = label; }
}).catch(() => {});

const demoGrid = document.querySelector('.phone-photo-grid');
const demoCount = document.getElementById('demo-photo-count');
const demoAdd = document.getElementById('demo-add-photo');
const demoSlideshow = document.getElementById('demo-slideshow');
const demoNext = document.getElementById('hero-demo-next');
let demoSlideTimer = null;
demoAdd?.addEventListener('click', () => {
  if (!demoGrid || demoGrid.children.length >= 8) return;
  const source = demoGrid.children[(demoGrid.children.length - 4) % 4] || demoGrid.firstElementChild;
  const copy = source.cloneNode(true);
  copy.classList.add('demo-photo-added');
  const caption = copy.querySelector('span');
  if (caption) caption.textContent = 'Neu hinzugefügt';
  demoGrid.append(copy);
  demoGrid.classList.add('demo-expanded');
  demoCount.textContent = `${demoGrid.children.length} Fotos im Album`;
  demoNext.hidden = false;
});
demoSlideshow?.addEventListener('click', () => {
  if (demoSlideTimer) {
    clearInterval(demoSlideTimer); demoSlideTimer = null;
    demoGrid?.classList.remove('is-slideshow');
    demoGrid?.querySelectorAll('.demo-slide-active').forEach(photo => photo.classList.remove('demo-slide-active'));
    demoSlideshow.textContent = '▶ Diashow starten';
    return;
  }
  let index = 0;
  demoGrid?.classList.add('is-slideshow');
  const show = () => {
    const photos = [...(demoGrid?.children || [])];
    photos.forEach(photo => photo.classList.toggle('demo-slide-active', photos.indexOf(photo) === index));
    index = (index + 1) % Math.max(photos.length, 1);
  };
  show(); demoSlideTimer = setInterval(show, 1200);
  demoSlideshow.textContent = '■ Diashow beenden';
});

document.querySelectorAll('.why-video-frame[data-youtube-id]').forEach(frame => {
  const button = frame.querySelector('.why-video-launch');
  button?.addEventListener('click', () => {
    if (readConsent() !== 'all') {
      showConsentBanner('Zum Abspielen des Erklärvideos musst du externe Medien erlauben. Du kannst auch ohne Video weiternutzen.');
      return;
    }
    const player = document.createElement('iframe');
    player.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(frame.dataset.youtubeId)}?autoplay=1&rel=0`;
    player.title = 'FinalSnap: Warum FinalSnap?';
    player.loading = 'lazy';
    player.referrerPolicy = 'strict-origin-when-cross-origin';
    player.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
    player.allowFullscreen = true;
    frame.replaceChildren(player);
    frame.classList.add('is-playing');
  }, { once: true });
});

const supportingVideos = document.querySelectorAll('.mascot-motion-video');
const activateVideo = video => {
  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  video.autoplay = true;
  video.play().catch(() => {
    const playButton = video.closest('.mascot-motion-stage')?.querySelector('.mascot-motion-play');
    if (playButton) playButton.hidden = false;
  });
};

supportingVideos.forEach(video => {
  const playButton = video.closest('.mascot-motion-stage')?.querySelector('.mascot-motion-play');
  video.addEventListener('playing', () => { if (playButton) playButton.hidden = true; });
  video.addEventListener('error', () => { if (playButton) playButton.hidden = false; });
  playButton?.addEventListener('click', () => activateVideo(video));
});

if ('IntersectionObserver' in window) {
  const motionObserver = new IntersectionObserver(entries => entries.forEach(entry => {
    if (entry.isIntersecting) activateVideo(entry.target);
    else entry.target.pause();
  }), { rootMargin: '80px' });
  supportingVideos.forEach(video => motionObserver.observe(video));
} else {
  supportingVideos.forEach(activateVideo);
}

// Independent of legacy external media consent. Only the public home page.
(() => {
  const box = document.getElementById('marketing-choice');
  if (!box || location.pathname !== '/' || !['www.finalsnap.de','finalsnap.de'].includes(location.hostname) || location.protocol !== 'https:') return;
  const key = 'fs_meta_v1';
  const read = () => document.cookie.match(/(?:^|;\s*)fs_meta_v1=(yes|no)(?:;|$)/)?.[1];
  const settings = document.getElementById('marketing-settings');
  const open = () => { box.hidden = false; document.getElementById('marketing-no').focus({preventScroll:true}); };
  settings.addEventListener('click', e => { e.preventDefault(); open(); });
  function track() {
    if (read() !== 'yes' || window.fbq || location.hash || [...new URLSearchParams(location.search).keys()].some(k => !/^(fbclid|utm_(source|medium|campaign|content|term))$/.test(k))) return;
    if (document.referrer && (new URL(document.referrer).pathname !== '/' || new URL(document.referrer).search || new URL(document.referrer).hash)) return;
    const q = window.fbq = window._fbq = function() {
      if (q.callMethod) q.callMethod.apply(q, arguments);
      else q.queue.push(arguments);
    };
    q.push = q; q.loaded = true; q.version = '2.0'; q.queue = [];
    const pixel = '2296479947257793';
    q('set', 'autoConfig', false, pixel);
    q('init', pixel);
    q('trackSingle', pixel, 'PageView');
    const script = document.createElement('script');
    script.src = 'https://connect.facebook.net/en_US/fbevents.js';
    script.async = true;
    document.head.appendChild(script);
  }
  function choose(value) {
    document.cookie = key + '=' + value + '; Max-Age=15552000; Path=/; Secure; SameSite=Lax';
    box.hidden = true;
    if (value === 'yes') return track();
    if (window.fbq) window.fbq('consent','revoke');
    for (const name of ['_fbp','_fbc']) {
      for (const scope of ['', '; Domain=finalsnap.de','; Domain=' + location.hostname]) {
        document.cookie = name + '=; Max-Age=0; Path=/; Secure' + scope;
      }
    }
    if (window.fbq && read() !== 'yes') location.reload();
  }
  document.getElementById('marketing-no').onclick = () => choose('no');
  document.getElementById('marketing-yes').onclick = () => choose('yes');
  if (!read() || openCookieSettings) box.hidden = false;
  else track();
})();

// 2026-12-19: Einstiegsvideo und Bewegung auf der Startseite
(() => {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Einstiegsvideo: das ganze Erklärvideo läuft stumm automatisch, der Button startet es von vorn mit Ton
  const heroVideo = document.getElementById('hero-video');
  const fullButton = document.getElementById('hero-video-full');
  if (heroVideo) {
    if (reduceMotion) { heroVideo.removeAttribute('autoplay'); heroVideo.pause(); }
    else heroVideo.play().catch(() => {});
    fullButton?.addEventListener('click', () => {
      heroVideo.closest('.lp-hero-video')?.classList.add('is-full');
      heroVideo.loop = false; heroVideo.muted = false; heroVideo.controls = true;
      heroVideo.currentTime = 0;
      heroVideo.play().catch(() => {});
    });
  }

  // Abschnitte blenden beim Scrollen ein, Karten nacheinander
  const groups = [
    ['.lp-section-head, .lp-videogruss-copy, .lp-videogruss-visual, .lp-founder-copy, .lp-founder-photos, .lp-mascot-copy, .lp-mascot-stage, .lp-intro-stage, .lp-phone, .lp-table-wrap, .lp-partner-teaser, .lp-closing > div', 0],
    ['.lp-feature-grid article', .08], ['.lp-step-list li', .1], ['.lp-mosaic img', .08], ['.lp-faq details', .05], ['.lp-trust li', .06], ['.lp-checks li', .08]
  ];
  if (!reduceMotion && 'IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('is-visible');
      observer.unobserve(entry.target);
    }), { rootMargin: '0px 0px -8% 0px', threshold: .12 });
    for (const [selector, step] of groups) {
      document.querySelectorAll(selector).forEach((node, index) => {
        node.classList.add('lp-reveal');
        if (step) node.style.setProperty('--lp-delay', `${(index % 6) * step}s`);
        observer.observe(node);
      });
    }
  }

  // Sanftes Mitlaufen: Bilder und Überschriften bewegen sich beim Scrollen leicht gegeneinander
  if (reduceMotion) return;
  const layers = [
    ['.lp-mosaic img:nth-child(odd)', -0.03], ['.lp-mosaic img:nth-child(even)', 0.03],
    ['.lp-founder-photos img:first-child', -0.05], ['.lp-founder-photos img:last-child', 0.06],
    ['.lp-videogruss-visual img', -0.04], ['.lp-section-head h2', 0.03]
  ].flatMap(([selector, speed]) => [...document.querySelectorAll(selector)].map(node => { node.dataset.lpParallax = ''; return { node, speed }; }));
  let ticking = false;
  const update = () => {
    ticking = false;
    const middle = window.innerHeight / 2;
    for (const { node, speed } of layers) {
      const rect = node.getBoundingClientRect();
      if (rect.bottom < -200 || rect.top > window.innerHeight + 200) continue;
      const offset = (rect.top + rect.height / 2 - middle) * speed;
      node.style.transform = `translate3d(0, ${offset.toFixed(1)}px, 0)`;
    }
  };
  window.addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
  update();
})();

// Zuletzt besuchte Feier (21.12.2026): guest-access.js merkt sich auf dem Gerät, welche Feier ein Gast
// über den QR-Code geöffnet hat. Wer am nächsten Tag finalsnap.de aufruft, kommt mit einem Tipp zurück.
(() => {
  let list = [];
  try { list = JSON.parse(localStorage.getItem('finalsnap_recent_events') || '[]'); } catch { return; }
  list = (Array.isArray(list) ? list : []).filter(item => item && typeof item.id === 'string' && typeof item.url === 'string'
    && item.url.startsWith(`${location.origin}/event/`) && Number(item.until) > Date.now()).slice(0, 3);
  const main = document.querySelector('main');
  if (!list.length || !main) return;
  const box = document.createElement('section');
  box.className = 'lp-recent';
  box.setAttribute('aria-label', 'Zuletzt besuchte Feier');
  const inner = document.createElement('div');
  inner.className = 'lp-recent-inner';
  const label = document.createElement('span');
  label.className = 'lp-eyebrow';
  label.textContent = list.length === 1 ? 'Zuletzt besuchte Feier' : 'Zuletzt besuchte Feiern';
  inner.append(label);
  for (const item of list) {
    const row = document.createElement('div');
    row.className = 'lp-recent-row';
    const text = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = String(item.title || 'Eure Feier').slice(0, 120);
    const hint = document.createElement('span');
    hint.textContent = 'Du hast noch Fotos auf dem Handy? Lade sie direkt ins Album.';
    text.append(title, hint);
    const link = document.createElement('a');
    link.className = 'button primary';
    link.href = item.url;
    link.textContent = 'Weitere Fotos hochladen';
    row.append(text, link);
    inner.append(row);
  }
  box.append(inner);
  main.prepend(box);
})();
