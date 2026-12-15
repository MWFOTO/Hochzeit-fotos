/**
 * FinalSnap Fotoaufgaben auswählen (Paket 2, Claude, 15.12.2026)
 * Veranstalter wählen aus dem Aufgaben-Pool ihres Anlasses, mischen neue Vorschläge
 * oder schreiben eigene Aufgaben. Änderungen werden automatisch gespeichert.
 */
(() => {
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const eventId = decodeURIComponent(location.pathname.split('/')[2] || '');
  const endpoint = `/api/event/${encodeURIComponent(eventId)}/photo-tasks`;
  const SUGGESTIONS = 15;
  // Anlass-Auswahl bei den Vorschlägen; „Party & Sommerfest“ fasst beides zusammen
  const CATEGORIES = [['wedding', 'Hochzeit'], ['birthday', 'Geburtstag'], ['company', 'Firmenfeier'], ['party', 'Party & Sommerfest'], ['graduation', 'Abschlussfeier'], ['jubilee', 'Jubiläum'], ['all', 'Gehen immer']];
  const categoryOf = { wedding: 'wedding', birthday: 'birthday', company: 'company', party: 'party', summer: 'party', graduation: 'graduation', jubilee: 'jubilee', other: 'all' };
  const state = { pool: [], byId: new Map(), selected: [], custom: [], suggestions: [], limits: {}, occasion: 'other', category: 'all', showAll: false, undo: null };
  let csrf = '', saveTimer = null, lastAdded = '';

  async function api(url, method = 'GET', body) {
    const headers = {};
    if (method !== 'GET') {
      if (!csrf) { const me = await fetch('/api/auth/me'); if (me.ok) csrf = (await me.json()).csrf || ''; }
      if (csrf) headers['X-CSRF-Token'] = csrf;
      headers['Content-Type'] = 'application/json';
    }
    const response = await fetch(url, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
    const data = response.headers.get('content-type')?.includes('application/json') ? await response.json() : null;
    if (!response.ok) throw new Error(data?.error || 'Anfrage fehlgeschlagen.');
    return data;
  }
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };

  /* ---------- Vorschläge ---------- */
  function shuffled(list) { const out = list.slice(); for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; } return out; }
  const isGeneral = t => t.for.includes('all');
  const inCategory = (t, cat) => cat === 'all' ? isGeneral(t) : cat === 'party' ? (t.for.includes('party') || t.for.includes('summer')) : t.for.includes(cat);
  const categoryPool = () => state.pool.filter(t => inCategory(t, state.category) || (state.category !== 'all' && isGeneral(t)));
  // Etwa zwei Drittel passen genau zum Anlass, der Rest zu jeder Feier („Gehen immer“: nur allgemeine)
  function newSuggestions() {
    const free = categoryPool().filter(t => !state.selected.includes(t.id));
    const specific = shuffled(free.filter(t => !isGeneral(t))), general = shuffled(free.filter(isGeneral));
    const wantSpecific = Math.min(specific.length, Math.round(SUGGESTIONS * 2 / 3));
    const pick = [...specific.slice(0, wantSpecific), ...general.slice(0, SUGGESTIONS - wantSpecific)];
    if (pick.length < SUGGESTIONS) pick.push(...specific.slice(wantSpecific, wantSpecific + SUGGESTIONS - pick.length));
    state.suggestions = shuffled(pick).map(t => t.id);
  }

  /* ---------- Anzeige ---------- */
  function item(task, kind, action) {
    const li = el('li', 'pt-item');
    const copy = el('div'); const title = el('strong', '', task.title);
    if (kind === 'own') title.append(el('span', 'pt-tag pt-tag--own', 'Eigene'));
    else if (task.for && !isGeneral(task)) { const cat = CATEGORIES.find(([key]) => inCategory(task, key)); if (cat) title.append(el('span', 'pt-tag', cat[1])); }
    copy.append(title); if (task.text) copy.append(el('span', '', task.text));
    li.append(copy, action);
    if (lastAdded && (task.id === lastAdded || task === lastAdded)) li.classList.add('is-new');
    return li;
  }
  function button(cls, text, label, onClick) { const b = el('button', cls, text); b.type = 'button'; b.setAttribute('aria-label', label); b.addEventListener('click', onClick); return b; }
  function render() {
    const total = state.selected.length + state.custom.length;
    $('#selectedCount').textContent = `(${total})`;
    const list = $('#selectedList'); list.textContent = '';
    for (const id of state.selected) { const t = state.byId.get(id); if (t) list.append(item(t, 'pool', button('pt-remove', 'Entfernen', `${t.title} entfernen`, () => remove(id)))); }
    state.custom.forEach((c, i) => list.append(item(c, 'own', button('pt-remove', 'Entfernen', `${c.title} entfernen`, () => removeCustom(i)))));
    if (!total) list.append(el('li', 'pt-empty', 'Noch keine Aufgaben ausgewählt.'));

    const atLimit = state.selected.length >= (state.limits.selected || 40);
    const addButton = t => button('pt-add', '＋ Hinzufügen', `${t.title} hinzufügen`, () => add(t.id));
    const sug = $('#suggestList'); sug.textContent = '';
    const visible = state.suggestions.filter(id => !state.selected.includes(id));
    for (const id of visible) { const t = state.byId.get(id); const b = addButton(t); b.disabled = atLimit; sug.append(item(t, 'pool', b)); }
    if (!visible.length) sug.append(el('li', 'pt-empty', 'Alle Vorschläge sind ausgewählt. Holt euch neue Vorschläge.'));
    $('#adoptAll').textContent = `✓ Diese ${visible.length} übernehmen`; $('#adoptAll').hidden = !visible.length;
    $$('.pt-chip').forEach(c => c.setAttribute('aria-checked', String(c.dataset.category === state.category)));

    const rest = categoryPool().filter(t => !state.selected.includes(t.id));
    const catName = CATEGORIES.find(([key]) => key === state.category)?.[1] || '';
    $('#showAll').textContent = state.showAll ? 'Liste wieder ausblenden' : `Alle ${rest.length} Aufgaben für „${catName}“ anzeigen`;
    const all = $('#allList'); all.hidden = !state.showAll; all.textContent = '';
    if (state.showAll) for (const t of rest) { const b = addButton(t); b.disabled = atLimit; all.append(item(t, 'pool', b)); }
    lastAdded = '';
  }

  /* ---------- Ändern & speichern ---------- */
  function changed(message) { $('#defaultHint').hidden = true; render(); scheduleSave(message); }
  function add(id) { if (state.selected.includes(id)) return; state.selected.push(id); lastAdded = id; changed(`„${state.byId.get(id).title}“ hinzugefügt.`); }
  function remove(id) { state.selected = state.selected.filter(x => x !== id); if (!state.suggestions.includes(id)) state.suggestions.unshift(id); changed('Aufgabe entfernt.'); }
  function removeCustom(i) { state.custom.splice(i, 1); changed('Eigene Aufgabe entfernt.'); }
  function scheduleSave(message) {
    clearTimeout(saveTimer);
    if (!state.selected.length && !state.custom.length) { $('#saveStatus').textContent = 'Wählt mindestens eine Aufgabe aus – sonst sehen eure Gäste die Standardauswahl.'; return; }
    $('#saveStatus').textContent = 'Wird gespeichert …';
    saveTimer = setTimeout(async () => {
      try { await api(endpoint, 'PUT', { selected: state.selected, custom: state.custom }); $('#saveStatus').textContent = `✓ Gespeichert. ${message || ''}`.trim(); }
      catch (error) { $('#saveStatus').textContent = error.message; }
    }, 500);
  }

  $('#shuffle').addEventListener('click', () => { newSuggestions(); render(); });
  // Mit einem Klick: die angezeigten Vorschläge werden die Auswahl (eigene Aufgaben bleiben)
  $('#adoptAll').addEventListener('click', () => {
    const ids = state.suggestions.filter(id => !state.selected.includes(id));
    if (!ids.length) return;
    state.undo = state.selected.slice();
    state.selected = ids.slice(0, state.limits.selected || 40);
    newSuggestions(); changed(`${ids.length} Aufgaben übernommen.`);
    const status = $('#adoptStatus'); status.textContent = `✓ ${ids.length} Aufgaben stehen jetzt in eurer Auswahl.`;
    const undo = el('button', 'ed-link', 'Rückgängig'); undo.type = 'button';
    undo.addEventListener('click', () => { if (!state.undo) return; state.selected = state.undo; state.undo = null; status.textContent = 'Vorherige Auswahl wiederhergestellt.'; newSuggestions(); changed('Vorherige Auswahl wiederhergestellt.'); });
    status.append(undo);
  });
  function buildChips() {
    const box = $('#categoryChips'); box.textContent = '';
    for (const [key, label] of CATEGORIES) {
      const chip = el('button', 'pt-chip', label); chip.type = 'button'; chip.dataset.category = key; chip.setAttribute('role', 'radio');
      chip.addEventListener('click', () => { state.category = key; state.showAll = false; $('#adoptStatus').textContent = ''; newSuggestions(); render(); });
      box.append(chip);
    }
  }
  $('#showAll').addEventListener('click', () => { state.showAll = !state.showAll; render(); });
  $('#ownForm').addEventListener('submit', e => {
    e.preventDefault();
    const title = $('#ownTaskTitle').value.replace(/\s+/g, ' ').trim(), text = $('#ownTaskText').value.replace(/\s+/g, ' ').trim();
    if (!title) return;
    if (state.custom.length >= (state.limits.custom || 15)) { $('#ownStatus').textContent = `Maximal ${state.limits.custom || 15} eigene Aufgaben.`; return; }
    const task = { title, text }; state.custom.push(task); lastAdded = task;
    $('#ownTaskTitle').value = ''; $('#ownTaskText').value = ''; $('#ownStatus').textContent = 'Hinzugefügt – steht jetzt in eurer Auswahl.';
    changed(`„${title}“ hinzugefügt.`);
  });

  /* ---------- Laden ---------- */
  async function load() {
    const data = await api(`${endpoint}/manage`);
    Object.assign(state, { pool: data.catalog, selected: data.selected, custom: data.custom, limits: data.limits || {}, occasion: data.occasion, category: categoryOf[data.occasion] || 'all' });
    state.byId = new Map(data.catalog.map(t => [t.id, t]));
    state.selected = state.selected.filter(id => state.byId.has(id));
    $('#eventName').textContent = data.event.title || 'eure Feier';
    // Wer von den Extras kommt, geht dorthin zurück
    const fromExtras = /\/extras(?:[?#]|$)/.test(document.referrer.replace(location.origin, ''));
    $('#backToDashboard').href = fromExtras ? `/event/${encodeURIComponent(data.event.id)}/extras` : `/dashboard?event=${encodeURIComponent(data.event.id)}`;
    if (fromExtras) $('#backToDashboard').textContent = 'Zurück zu den Extras';
    $('#guestPreview').href = data.event.guestUrl;
    $('#defaultHint').hidden = data.saved;
    buildChips(); newSuggestions(); render();
  }
  load().catch(error => { $('#saveStatus').textContent = error.message; });
})();
