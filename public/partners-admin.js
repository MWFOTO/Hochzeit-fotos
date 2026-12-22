(() => {
  let csrf, filter = 'pending', partners = [], info = {};
  const status = document.getElementById('status'), root = document.getElementById('partners'), summary = document.getElementById('summary');
  const el = (tag, text, cls) => { const n = document.createElement(tag); if (text !== undefined) n.textContent = text; if (cls) n.className = cls; return n; };
  const euro = cents => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(cents / 100);
  async function api(url, method = 'GET', body) {
    if (method !== 'GET' && !csrf) { const me = await fetch('/api/auth/me'); if (me.ok) csrf = (await me.json()).csrf; }
    const res = await fetch(url, { method, headers: { ...(csrf ? { 'X-CSRF-Token': csrf } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const data = await res.json().catch(() => ({})); if (!res.ok) throw new Error(data.error || 'Anfrage fehlgeschlagen.'); return data;
  }
  const statusLabel = { pending: 'Wartet auf Prüfung', approved: 'Freigeschaltet', rejected: 'Abgelehnt' };
  function render(p) {
    const card = el('article', undefined, 'event-card partner-admin-card');
    if (p.logoUrl) { const img = el('img', undefined, 'partner-logo'); img.src = p.logoUrl; img.alt = ''; card.append(img); } else card.append(el('div', p.company.slice(0, 1), 'partner-logo is-empty'));
    const body = el('div');
    const meta = el('div', undefined, 'partner-meta');
    meta.append(el('span', statusLabel[p.status] || p.status, 'partner-chip' + (p.status === 'approved' ? '' : ` is-${p.status}`)), el('span', p.categoryLabel, 'partner-chip'));
    if (p.premium) meta.append(el('span', 'Premium', 'partner-chip is-premium'));
    body.append(meta, el('h2', p.company));
    const dl = el('dl');
    const row = (k, v) => { if (!v && v !== 0) return; dl.append(el('dt', k)); const dd = el('dd'); if (v instanceof Node) dd.append(v); else dd.textContent = v; dl.append(dd); };
    row('Ort', `${p.postcode} ${p.city}`.trim()); row('Einsatzgebiete', p.regions.map(r => r + 'xxx').join(', '));
    row('Kontakt', `${p.contactName} · ${p.email}${p.phone ? ' · ' + p.phone : ''}`);
    if (p.website) { const a = el('a', p.website); a.href = p.website; a.target = '_blank'; a.rel = 'noopener nofollow'; row('Webseite', a); }
    row('Angemeldet', new Date(p.createdAt).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }));
    if (p.referralCode) row('Empfehlungs-Code', p.referralCode);
    row('Vermittelt', `${p.referred} Alben angelegt · ${p.paid} bezahlt`);
    if (p.successful || p.balanceCents || p.vouchers?.length || p.adjustCents) row('Guthaben', `${euro(Math.max(0, p.balanceCents))} verfügbar · ${p.successful} Empfehlung(en) = ${euro(p.earnedCents)} verdient${p.adjustCents ? ` · Korrekturen ${euro(p.adjustCents)}` : ''} · ${euro(p.spentCents)} in Gutscheinen`);
    body.append(dl);
    if (p.bookings?.length || p.rewards?.length || p.vouchers?.length || p.adjustments?.length) {
      const list = el('details'); list.append(el('summary', `Buchungen mit Code (${p.bookings.length})`));
      const ul = el('ul', undefined, 'partner-bookings');
      for (const b of p.bookings) ul.append(el('li', `${b.eventId} · bezahlt ${b.paidAt ? new Date(b.paidAt).toLocaleDateString('de-DE') : '–'}${b.eventDate ? ` · Feier ${new Date(b.eventDate).toLocaleDateString('de-DE')}` : ''}${b.own ? ' · eigenes Album (zählt nicht)' : b.status !== 'paid' ? ' · erstattet (zählt nicht)' : ''}`));
      list.append(ul);
      if (p.vouchers?.length) { list.append(el('strong', 'Gutscheine')); const vl = el('ul', undefined, 'partner-bookings'); const vs = { open: 'offen', redeemed: 'eingelöst', cancelled: 'zurückgezogen' }; for (const v of p.vouchers) vl.append(el('li', `${new Date(v.createdAt).toLocaleDateString('de-DE')} · ${v.code} · ${euro(v.amountCents)} · ${vs[v.status] || v.status}${v.eventId ? ` · Album ${v.eventId}` : ''}${v.consumedCents != null && v.consumedCents !== v.amountCents ? ` · genutzt ${euro(v.consumedCents)}` : ''}`)); list.append(vl); }
      if (p.adjustments?.length) { list.append(el('strong', 'Korrekturen')); const al = el('ul', undefined, 'partner-bookings'); for (const a of p.adjustments) al.append(el('li', `${new Date(a.createdAt).toLocaleDateString('de-DE')} · ${euro(a.amountCents)} · ${a.note}`)); list.append(al); }
      if (p.rewards?.length) { list.append(el('strong', 'Gratis-Alben (altes Modell, je 30 € angerechnet)')); const pl = el('ul', undefined, 'partner-bookings'); for (const x of p.rewards) pl.append(el('li', `${new Date(x.createdAt).toLocaleDateString('de-DE')} · ${x.eventId}`)); list.append(pl); }
      body.append(list);
    }
    const edit = el('details'); edit.append(el('summary', 'Bearbeiten'));
    const form = el('form', undefined, 'partner-admin-edit');
    const field = (label, value, name) => { const l = el('label', label); const i = el('input'); i.name = name; i.value = value || ''; l.append(i); form.append(l); return i; };
    const code = field('Empfehlungs-Code', p.referralCode, 'code'); const email = field('E-Mail (zum Anmelden im Partnerbereich)', p.email, 'email'); const regions = field('Einsatzgebiete (PLZ-Bereiche)', p.regions.join(', '), 'regions');
    const desc = el('textarea'); desc.value = p.description || ''; desc.maxLength = 600; form.append(desc);
    const save = el('button', 'Speichern', 'primary'); save.type = 'submit'; form.append(save);
    form.addEventListener('submit', e => { e.preventDefault(); change(p.id, { ...(code.value.trim() ? { referralCode: code.value } : {}), ...(email.value.trim() && email.value.trim() !== p.email ? { email: email.value.trim() } : {}), regions: regions.value, description: desc.value }); });
    edit.append(form); body.append(edit);
    const actions = el('div', undefined, 'actions');
    const button = (text, cls, fn) => { const b = el('button', text, cls); b.type = 'button'; b.addEventListener('click', fn); actions.append(b); };
    if (p.status !== 'approved') button('Freigeben', 'primary', () => change(p.id, { status: 'approved' }));
    if (p.status !== 'rejected') button(p.status === 'approved' ? 'Aus Verzeichnis nehmen' : 'Ablehnen', 'secondary', () => change(p.id, { status: 'rejected' }));
    if (p.status !== 'pending') button('Guthaben korrigieren', 'secondary', () => credit(p));
    button(p.premium ? 'Premium entfernen' : 'Als Premium markieren', 'secondary', () => change(p.id, { premium: !p.premium }));
    button('Löschen', 'danger', () => erase(p));
    body.append(actions); card.append(body); return card;
  }
  function draw() {
    root.replaceChildren();
    document.querySelectorAll('[data-filter]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.filter === filter)));
    const shown = partners.filter(p => filter === 'all' || p.status === filter);
    status.textContent = shown.length ? '' : 'Keine Einträge in dieser Ansicht.';
    for (const p of shown) root.append(render(p));
  }
  async function change(id, body) { try { await api(`/api/admin/partners/${encodeURIComponent(id)}`, 'PATCH', body); await load(); status.textContent = 'Gespeichert.'; } catch (error) { status.textContent = error.message; } }
  async function credit(p) {
    const raw = prompt(`Guthaben für „${p.company}“ ändern (jetzt ${euro(Math.max(0, p.balanceCents))}).\nBetrag in Euro, z. B. 10 zum Gutschreiben oder -10 zum Abziehen:`, '');
    if (!raw || !raw.trim()) return;
    const cents = Math.round(Number(raw.replace(',', '.')) * 100);
    if (!Number.isFinite(cents) || !cents) { status.textContent = 'Bitte einen Betrag wie 10 oder -10 eingeben.'; return; }
    const note = prompt('Kurze Notiz (z. B. „Kulanz Messe Januar“):', ''); if (!note) return;
    try { await api(`/api/admin/partners/${encodeURIComponent(p.id)}/credit`, 'POST', { amountCents: cents, note }); await load(); status.textContent = 'Guthaben geändert.'; } catch (error) { status.textContent = error.message; }
  }
  async function erase(p) { if (!confirm(`„${p.company}“ endgültig löschen? Kontaktdaten, Logo und Beschreibung werden entfernt.`)) return; try { await api(`/api/admin/partners/${encodeURIComponent(p.id)}`, 'DELETE'); await load(); } catch (error) { status.textContent = error.message; } }
  async function load() {
    try {
      info = await api('/api/admin/partners'); partners = info.partners;
      const count = s => partners.filter(p => p.status === s).length; const open = partners.reduce((sum, p) => sum + Math.max(0, p.balanceCents || 0), 0);
      summary.textContent = `${count('approved')} freigeschaltet · ${count('pending')} warten auf Prüfung · Rabatt aufs erste Album ${euro(info.discountCents)} · je Buchung ${euro(info.creditPerBookingCents || 1000)} Guthaben · ${euro(open)} Guthaben offen`;
      document.querySelector('[data-filter="pending"]').textContent = `Warten auf Prüfung (${count('pending')})`;
      draw();
    } catch (error) { status.textContent = error.message; }
  }
  document.querySelectorAll('[data-filter]').forEach(b => b.addEventListener('click', () => { filter = b.dataset.filter; draw(); }));
  document.getElementById('refresh').addEventListener('click', load); load();
})();
