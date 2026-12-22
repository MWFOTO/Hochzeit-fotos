// Partnerbereich: Code teilen, Guthaben sehen, Gutscheine erstellen, Eintrag pflegen.
// Installierbar wie eine App (Manifest + Service Worker nur unter /partner/), Push-Mitteilungen freiwillig.
(() => {
  const root = document.getElementById('pa-root');
  const qrDialog = document.getElementById('pa-qr');
  let csrf = null, view = null, lastCreated = null, installEvent = null;
  const el = (tag, text, cls) => { const n = document.createElement(tag); if (text !== undefined && text !== null) n.textContent = text; if (cls) n.className = cls; return n; };
  const euro = cents => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format((cents || 0) / 100);
  const date = ms => new Date(ms).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const standalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isPhone = () => window.matchMedia('(max-width: 900px)').matches && ('ontouchstart' in window || navigator.maxTouchPoints > 0);

  async function api(url, method = 'GET', body, isForm) {
    if (method !== 'GET' && !csrf) { const me = await fetch('/api/auth/me'); if (me.ok) csrf = (await me.json()).csrf; }
    const headers = { ...(csrf ? { 'X-CSRF-Token': csrf } : {}) };
    if (body && !isForm) headers['Content-Type'] = 'application/json';
    const res = await fetch(url, { method, headers, ...(body ? { body: isForm ? body : JSON.stringify(body) } : {}) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const error = new Error(data.error || 'Das hat nicht geklappt. Bitte versuche es noch einmal.'); error.status = res.status; error.data = data; throw error; }
    return data;
  }
  function button(text, cls, fn, type = 'button') { const b = el('button', text, cls); b.type = type; if (fn) b.addEventListener('click', fn); return b; }
  function toast(text) {
    const t = el('p', text, 'pa-toast'); t.setAttribute('role', 'status'); document.body.append(t);
    setTimeout(() => t.classList.add('is-gone'), 2200); setTimeout(() => t.remove(), 2800);
  }
  async function copy(text, done = 'Kopiert') {
    try { await navigator.clipboard.writeText(text); toast(done); }
    catch { window.prompt('Zum Kopieren:', text); }
  }
  async function share(text, url, title) {
    if (navigator.share) { try { await navigator.share({ title, text, url }); return; } catch (error) { if (error?.name === 'AbortError') return; } }
    copy(`${text} ${url}`, 'Text mit Link kopiert');
  }
  function showQr(src, title, text, filename) {
    document.getElementById('pa-qr-title').textContent = title;
    document.getElementById('pa-qr-img').src = src;
    document.getElementById('pa-qr-text').textContent = text;
    const dl = document.getElementById('pa-qr-download'); dl.href = src; dl.download = filename;
    if (qrDialog.showModal) qrDialog.showModal(); else window.open(src, '_blank');
  }
  qrDialog.addEventListener('click', e => { if (e.target === qrDialog || e.target.closest('[data-close]')) qrDialog.close(); });

  const shareTexts = p => {
    const off = euro(view.rules.discountCents);
    return {
      couple: `Tipp für eure Gästefotos: Mit FinalSnap laden eure Gäste ihre Handyfotos per QR-Code in ein gemeinsames Album, ohne App und ohne Anmeldung. Mit meinem Code ${p.referralCode} spart ihr ${off} auf euer erstes Album:`,
      story: `Alle Fotos eurer Gäste in einem Album 📸 Ohne App, einfach per QR-Code. Mit meinem Code ${p.referralCode} spart ihr ${off}:`,
      contract: `Unsere Empfehlung für eure Gästefotos: FinalSnap (finalsnap.de). Mit dem Code ${p.referralCode} spart ihr ${off} auf euer erstes Album.`
    };
  };
  const voucherText = v => `Ein kleines Geschenk für euch: Mit diesem Gutschein bekommt ihr ${euro(v.amountCents)} auf euer FinalSnap-Album. Eure Gäste laden ihre Fotos per QR-Code hoch, ohne App. Gutschein-Code: ${v.code}`;

  // ---------- Karten ----------
  function installCard() {
    if (standalone() || !isPhone()) return null;
    try { if (localStorage.getItem('fs-partner-install-hidden') === '1') return null; } catch {}
    const card = el('section', undefined, 'pa-card pa-install');
    card.append(el('h2', 'FinalSnap auf den Home-Bildschirm'), el('p', 'Dann hast du Code, QR-Code und Guthaben mit einem Tipp griffbereit, zum Beispiel im Vorgespräch oder auf der Messe.'));
    const actions = el('div', undefined, 'actions');
    if (installEvent) actions.append(button('Jetzt hinzufügen', 'primary', async () => { installEvent.prompt(); await installEvent.userChoice.catch(() => null); installEvent = null; render(); }));
    else if (isIos()) {
      const steps = el('ol', undefined, 'pa-steps');
      steps.append(el('li', 'Unten in Safari auf „Teilen“ tippen (Quadrat mit Pfeil).'), el('li', '„Zum Home-Bildschirm“ wählen.'), el('li', 'Oben rechts auf „Hinzufügen“ tippen.'));
      card.append(steps);
    } else card.append(el('p', 'Im Browser-Menü (⋮) auf „App installieren“ oder „Zum Startbildschirm hinzufügen“ tippen.', 'small'));
    actions.append(button('Nicht jetzt', 'secondary', () => { try { localStorage.setItem('fs-partner-install-hidden', '1'); } catch {} card.remove(); }));
    card.append(actions);
    return card;
  }

  function codeCard(p) {
    const card = el('section', undefined, 'pa-card pa-code');
    card.append(el('span', 'DEIN CODE', 'eyebrow'));
    const code = el('p', p.referralCode, 'pa-code-value'); card.append(code);
    card.append(el('p', `Deine Kund:innen sparen damit ${euro(view.rules.discountCents)} auf ihr erstes Album. Für jede Buchung bekommst du ${euro(view.rules.creditPerBookingCents)} Guthaben.`, 'pa-muted'));
    const actions = el('div', undefined, 'pa-actions-grid');
    const t = shareTexts(p);
    actions.append(
      button('Teilen', 'primary', () => share(t.couple, p.refUrl, 'FinalSnap')),
      button('QR-Code zeigen', 'secondary', () => showQr('/api/partner/me/qr.svg', `Code ${p.referralCode}`, `Scannen und ${euro(view.rules.discountCents)} sparen: ${p.refUrl}`, `finalsnap-${p.referralCode}.svg`)),
      button('Link kopieren', 'secondary', () => copy(p.refUrl, 'Link kopiert'))
    );
    card.append(actions);
    const tpl = document.createElement('details'); tpl.className = 'pa-templates';
    tpl.append(el('summary', 'Fertige Texte zum Kopieren'));
    for (const [label, text] of [['Nachricht ans Paar (WhatsApp, Mail)', `${t.couple} ${p.refUrl}`], ['Instagram-Story', `${t.story} ${p.refUrl}`], ['Satz für Angebot oder Vertrag', t.contract]]) {
      const box = el('div', undefined, 'pa-template'); box.append(el('strong', label), el('p', text), button('Kopieren', 'secondary', () => copy(text)));
      tpl.append(box);
    }
    card.append(tpl);
    return card;
  }

  function creditCard() {
    const c = view.credit, r = view.rules;
    const card = el('section', undefined, 'pa-card pa-credit');
    card.append(el('span', 'DEIN GUTHABEN', 'eyebrow'));
    card.append(el('p', euro(c.balanceCents), 'pa-balance'));
    const albums = Math.floor(c.balanceCents / r.basePriceCents);
    const toAlbum = r.basePriceCents - (c.balanceCents % r.basePriceCents);
    const progress = el('div', undefined, 'pa-progress'); const bar = el('span'); bar.style.width = `${Math.min(100, Math.round((c.balanceCents % r.basePriceCents) / r.basePriceCents * 100))}%`; progress.append(bar);
    card.append(progress);
    card.append(el('p', albums >= 1
      ? `Das reicht für ${albums === 1 ? 'ein ganzes Album' : `${albums} ganze Alben`}. Noch ${euro(toAlbum)} bis zum nächsten.`
      : `Noch ${euro(toAlbum)} bis zu einem ganzen Album (${euro(r.basePriceCents)}).`, 'pa-muted'));
    const stats = [`${c.successful} ${c.successful === 1 ? 'Buchung' : 'Buchungen'} mit deinem Code (${euro(c.earnedCents)})`];
    if (c.adjustCents) stats.push(`${euro(c.adjustCents)} von FinalSnap ${c.adjustCents > 0 ? 'gutgeschrieben' : 'abgezogen'}`);
    if (c.spentCents) stats.push(`${euro(c.spentCents)} in Gutscheinen`);
    card.append(el('p', stats.join(' · '), 'small'));

    // Gutschein erstellen
    const make = el('div', undefined, 'pa-make');
    make.append(el('h3', 'Gutschein erstellen'));
    make.append(el('p', 'Schenk deinen Kund:innen einen Teil ihres Albums oder ein ganzes. Oder nutz den Gutschein für ein eigenes Album.', 'pa-muted'));
    const max = Math.min(r.voucherMaxCents, Math.floor(c.balanceCents / 100) * 100);
    if (max < r.voucherMinCents) {
      make.append(el('p', `Ab ${euro(r.voucherMinCents)} Guthaben kannst du Gutscheine erstellen.`, 'small'));
    } else {
      const chips = el('div', undefined, 'pa-chips');
      let amount = Math.min(max, 1000);
      const field = el('input'); field.type = 'number'; field.min = String(r.voucherMinCents / 100); field.max = String(max / 100); field.step = '1'; field.inputMode = 'numeric'; field.value = String(amount / 100); field.setAttribute('aria-label', 'Betrag in Euro');
      const choices = [...new Set([1000, 2000, 3000, r.voucherMaxCents, max].filter(v => v >= r.voucherMinCents && v <= max))].sort((a, b) => a - b);
      const mark = () => chips.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.cents) === amount)));
      for (const v of choices) { const b = button(v === r.voucherMaxCents ? `${euro(v)} (ganzes Album)` : euro(v), 'pa-chip', () => { amount = v; field.value = String(v / 100); mark(); }); b.dataset.cents = String(v); chips.append(b); }
      field.addEventListener('input', () => { amount = Math.round(Number(field.value) || 0) * 100; mark(); });
      const label = el('label', 'Anderer Betrag in €', 'pa-amount'); label.append(field);
      const note = el('p', '', 'small'); note.setAttribute('role', 'status');
      const go = button('Gutschein erstellen', 'primary', async () => {
        go.disabled = true;
        try { const data = await api('/api/partner/me/vouchers', 'POST', { amountCents: amount }); view = data; lastCreated = data.createdVoucherId; render(); toast('Gutschein erstellt'); }
        catch (error) { note.textContent = error.message; go.disabled = false; }
      });
      mark(); make.append(chips, label, go, note);
    }
    card.append(make);
    return card;
  }

  function vouchersCard() {
    const list = view.credit.vouchers.filter(v => v.status !== 'cancelled');
    if (!list.length) return null;
    const card = el('section', undefined, 'pa-card pa-vouchers');
    card.append(el('h2', 'Deine Gutscheine'));
    const label = { open: 'Noch nicht eingelöst', redeemed: 'Eingelöst, Album noch nicht bezahlt', used: 'Eingelöst' };
    for (const v of list) {
      const item = el('article', undefined, `pa-voucher is-${v.status}${v.id === lastCreated ? ' is-new' : ''}`);
      const head = el('div', undefined, 'pa-voucher-head');
      head.append(el('strong', euro(v.amountCents), 'pa-voucher-amount'), el('span', label[v.status] || v.status, 'partner-chip' + (v.status === 'open' ? '' : ' is-done')));
      item.append(head, el('p', v.code, 'pa-voucher-code'));
      const meta = v.status === 'open' ? `Erstellt am ${date(v.createdAt)}` : `Eingelöst am ${date(v.redeemedAt)}${v.consumedCents != null && v.consumedCents < v.amountCents ? ` · ${euro(v.amountCents - v.consumedCents)} gingen zurück an dein Guthaben` : ''}`;
      item.append(el('p', meta, 'small'));
      if (v.status === 'open') {
        const actions = el('div', undefined, 'pa-actions-grid');
        actions.append(
          button('Teilen', 'primary', () => share(voucherText(v), v.url, 'FinalSnap-Gutschein')),
          button('QR-Code', 'secondary', () => showQr(`/api/partner/me/qr.svg?voucher=${encodeURIComponent(v.id)}`, `Gutschein ${v.code}`, `Gutschein über ${euro(v.amountCents)}: einfach scannen und das Album anlegen.`, `finalsnap-gutschein-${v.code}.svg`)),
          button('Code kopieren', 'secondary', () => copy(v.code, 'Gutschein-Code kopiert')),
          button('Zurückziehen', 'pa-link', async () => {
            if (!confirm(`Gutschein ${v.code} zurückziehen? Die ${euro(v.amountCents)} gehen zurück an dein Guthaben. Wer den Code schon hat, kann ihn dann nicht mehr einlösen.`)) return;
            try { view = await api(`/api/partner/me/vouchers/${encodeURIComponent(v.id)}`, 'DELETE'); render(); toast('Zurückgezogen, Guthaben ist wieder da'); } catch (error) { toast(error.message); }
          })
        );
        item.append(actions);
      }
      card.append(item);
    }
    return card;
  }

  function pushCard() {
    const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && window.isSecureContext && !!view.pushPublicKey;
    const card = el('section', undefined, 'pa-card pa-push');
    card.append(el('h2', 'Mitteilungen aufs Handy'));
    card.append(el('p', 'Wir sagen dir sofort Bescheid, wenn jemand mit deinem Code bucht oder einen Gutschein einlöst.', 'pa-muted'));
    const status = el('p', '', 'small'); status.setAttribute('role', 'status');
    const actions = el('div', undefined, 'actions');
    card.append(actions, status);
    if (isIos() && !standalone()) { status.textContent = 'Auf dem iPhone gehen Mitteilungen, sobald du den Partnerbereich auf den Home-Bildschirm gelegt hast und ihn von dort öffnest.'; return card; }
    if (!supported) { status.textContent = 'Dieser Browser unterstützt keine Mitteilungen. Du bekommst weiterhin eine E-Mail.'; return card; }
    const draw = async () => {
      actions.replaceChildren();
      const reg = await navigator.serviceWorker.getRegistration('/partner/');
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub && Notification.permission === 'granted') {
        status.textContent = 'Mitteilungen sind auf diesem Gerät an.';
        actions.append(button('Ausschalten', 'secondary', async () => { try { await api('/api/partner/me/push', 'DELETE', { endpoint: sub.endpoint }); await sub.unsubscribe(); } catch {} draw(); }));
      } else if (Notification.permission === 'denied') {
        status.textContent = 'Mitteilungen sind in den Einstellungen des Handys für FinalSnap blockiert.';
      } else {
        status.textContent = '';
        actions.append(button('Mitteilungen einschalten', 'primary', enable));
      }
    };
    async function enable() {
      try {
        if (await Notification.requestPermission() !== 'granted') { draw(); return; }
        const reg = await navigator.serviceWorker.register('/partner/sw.js', { scope: '/partner/' });
        await navigator.serviceWorker.ready;
        const key = Uint8Array.from(atob(view.pushPublicKey.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(view.pushPublicKey.length / 4) * 4, '=')), ch => ch.charCodeAt(0));
        const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
        await api('/api/partner/me/push', 'POST', { subscription: sub.toJSON() });
        toast('Mitteilungen sind an');
      } catch (error) { status.textContent = 'Das hat nicht geklappt. Du bekommst weiterhin eine E-Mail.'; }
      draw();
    }
    draw();
    return card;
  }

  function entryCard(p) {
    const card = el('section', undefined, 'pa-card pa-entry');
    card.append(el('h2', 'Dein Eintrag im Verzeichnis'));
    card.append(el('p', 'So sehen dich Paare aus deiner Region. Änderungen sind sofort sichtbar.', 'pa-muted'));
    if (window.finalsnapPartnerCard) { const preview = el('div', undefined, 'pa-preview'); preview.append(window.finalsnapPartnerCard({ ...p, logoUrl: p.logoUrl }, 'h3')); card.append(preview); }
    const link = el('a', 'Im Verzeichnis ansehen →'); link.href = p.directoryUrl; link.target = '_blank'; link.rel = 'noopener'; card.append(el('p')); card.lastChild.append(link);

    const form = el('form', undefined, 'pa-form');
    const field = (label, value, attrs = {}) => { const l = el('label', label); const i = el(attrs.multiline ? 'textarea' : 'input'); i.value = value || ''; for (const [k, v] of Object.entries(attrs)) if (k !== 'multiline') i.setAttribute(k, v); l.append(i); form.append(l); return i; };
    const desc = field('Vorstellungstext', p.description, { multiline: true, maxlength: '600', rows: '5' });
    const website = field('Webseite', p.website, { inputmode: 'url', autocomplete: 'url', maxlength: '200' });
    const phone = field('Telefon (nur für Rückfragen von uns)', p.phone, { inputmode: 'tel', autocomplete: 'tel', maxlength: '40' });
    const contact = field('Ansprechperson', p.contactName, { autocomplete: 'name', maxlength: '80' });
    const regions = field('Weitere Einsatzgebiete (erste zwei Ziffern der PLZ, z. B. 32, 59)', p.regions.filter(r => r !== p.postcode.slice(0, 2)).join(', '), { inputmode: 'numeric', maxlength: '80' });
    const note = el('p', '', 'small'); note.setAttribute('role', 'status');
    form.append(button('Speichern', 'primary', null, 'submit'), note);
    form.addEventListener('submit', async e => {
      e.preventDefault(); note.textContent = 'Wird gespeichert …';
      try { view = { ...view, ...(await api('/api/partner/me', 'PATCH', { description: desc.value, website: website.value, phone: phone.value, contactName: contact.value, regions: regions.value })) }; render(); toast('Gespeichert'); }
      catch (error) { note.textContent = error.message; }
    });

    const logo = el('div', undefined, 'pa-logo');
    logo.append(el('strong', 'Logo'));
    const file = el('input'); file.type = 'file'; file.accept = 'image/jpeg,image/png,image/webp'; file.hidden = true;
    const logoNote = el('p', '', 'small'); logoNote.setAttribute('role', 'status');
    file.addEventListener('change', async () => {
      const chosen = file.files?.[0]; if (!chosen) return;
      logoNote.textContent = 'Logo wird hochgeladen …';
      try {
        // Safari schickt Dateien aus der Fotoauswahl teils leer; deshalb vorher in den Arbeitsspeicher kopieren.
        const blob = new Blob([await chosen.arrayBuffer()], { type: chosen.type || 'image/jpeg' });
        const body = new FormData(); body.append('logo', blob, chosen.name || 'logo.jpg');
        view = { ...view, ...(await api('/api/partner/me/logo', 'POST', body, true)) }; render(); toast('Logo gespeichert');
      } catch (error) { logoNote.textContent = error.message; }
    });
    const row = el('div', undefined, 'actions');
    row.append(button(p.logoUrl ? 'Neues Logo wählen' : 'Logo hochladen', 'secondary', () => file.click()));
    if (p.logoUrl) row.append(button('Logo entfernen', 'pa-link', async () => { try { view = { ...view, ...(await api('/api/partner/me/logo', 'DELETE')) }; render(); } catch (error) { logoNote.textContent = error.message; } }));
    logo.append(row, file, logoNote);

    card.append(form, logo);
    card.append(el('p', `Firmenname, Kategorie oder E-Mail ändern? Schreib uns an info@finalsnap.de.`, 'small'));
    return card;
  }

  function render() {
    const p = view.partner;
    root.replaceChildren();
    const hero = el('section', undefined, 'pa-hero');
    hero.append(el('span', 'PARTNERBEREICH', 'eyebrow'), el('h1', `Hallo ${p.contactName.split(' ')[0] || p.company}!`), el('p', p.company, 'pa-muted'));
    root.append(hero);
    if (p.status !== 'approved') {
      const wait = el('section', undefined, 'pa-card');
      wait.append(el('h2', 'Wir prüfen gerade deinen Eintrag'), el('p', 'Sobald er freigeschaltet ist, findest du hier deinen Code, deinen QR-Code und dein Guthaben. Wir melden uns per E-Mail, meist innerhalb von zwei Werktagen.'));
      root.append(wait, entryCard(p));
      return;
    }
    const install = installCard();
    const cards = [codeCard(p), install, creditCard(), vouchersCard(), pushCard(), entryCard(p)].filter(Boolean);
    const grid = el('div', undefined, 'pa-grid'); grid.append(...cards); root.append(grid);
    root.append(el('p', `Guthaben gibt es nicht in Geld, sondern nur als Gutschein für FinalSnap-Alben. Eigene Alben zählen nicht als Empfehlung.`, 'small pa-footnote'));
    if (lastCreated) { const fresh = root.querySelector('.pa-voucher.is-new'); if (fresh) fresh.scrollIntoView({ behavior: 'smooth', block: 'center' }); lastCreated = null; }
  }

  function renderNoPartner(email) {
    root.replaceChildren();
    const card = el('section', undefined, 'pa-card pa-empty');
    card.append(el('span', 'PARTNERBEREICH', 'eyebrow'), el('h1', 'Kein Partnereintrag zu diesem Konto'),
      el('p', `Du bist mit ${email || 'diesem Konto'} angemeldet. Der Partnerbereich öffnet sich, wenn du dich mit der E-Mail-Adresse anmeldest, die du bei der Partner-Anmeldung angegeben hast.`));
    const actions = el('div', undefined, 'actions');
    const signup = el('a', 'Jetzt Partner werden', 'button primary'); signup.href = '/partner/anmelden';
    const out = button('Mit anderer E-Mail anmelden', 'secondary', async () => { try { await api('/api/auth/logout', 'POST'); } catch {} location.href = '/login?next=%2Fpartner%2Fkonto'; });
    actions.append(signup, out); card.append(actions);
    root.append(card);
  }

  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; if (view?.partner?.status === 'approved') render(); });
  window.addEventListener('appinstalled', () => { installEvent = null; if (view) render(); });

  const start = async () => {
    try { view = await api('/api/partner/me'); render(); }
    catch (error) {
      if (error.status === 401 || error.status === 403) { location.href = '/login?next=%2Fpartner%2Fkonto'; return; }
      if (error.data?.noPartner) { renderNoPartner(error.data.email); return; }
      root.replaceChildren(el('p', error.message));
    }
  };
  start();
  // Bei Rückkehr in die App (z. B. nach einer Mitteilung) den Stand neu laden, aber nur wenn sich am Guthaben etwas getan hat.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !view) return;
    api('/api/partner/me').then(data => { if (JSON.stringify(data.credit) !== JSON.stringify(view.credit)) { view = data; render(); } }).catch(() => {});
  });
})();
