/**
 * FinalSnap Design-Editor (neu 05.12.2026, Claude)
 * Vier Schritte: Vorlage → Texte & Farben → Drucken → Album freischalten.
 * Karten werden mit card-templates.js im Browser gezeichnet, Texte kommen aus card-studio.js.
 */
(() => {
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const eventId = decodeURIComponent(location.pathname.split('/')[2] || '');
  const endpoint = `/api/event/${encodeURIComponent(eventId)}`;
  const tpl = window.fsCardTemplates, texts = window.fsTexts;

  const fonts = {
    classic: 'Georgia, serif', palatino: '"Palatino Linotype", Palatino, "Book Antiqua", serif', modern: 'Arial, Helvetica, sans-serif',
    verdana: 'Verdana, sans-serif', relaxed: '"Trebuchet MS", sans-serif', typewriter: '"Courier New", monospace'
  };
  const occasionLabels = { wedding: 'UNSERE HOCHZEIT', birthday: 'GEBURTSTAG', party: 'UNSERE PARTY', summer: 'SOMMERFEST', company: 'FIRMENFEIER', jubilee: 'JUBILÄUM', graduation: 'ABSCHLUSSFEIER', other: 'UNSERE FEIER' };
  const SAMPLE_TITLE = 'Musterveranstaltung';
  const formatNames = { tent: 'Tischaufsteller', card: 'QR-Karte', poster: 'Willkommensposter' };
  const swatchColors = ['#b8975a', '#d3ad63', '#7f9a6c', '#c9714c', '#e3a3b4', '#8fb3d9', '#1f3b5c', '#111111', '#ff5d8f', '#49d5e8'];
  const textFields = { kicker: '#cardKicker', invite: '#cardInvite', backKicker: '#cardBackKicker', backInvite: '#cardBackInvite' };

  const state = { template: 'klassik', accent: '#b8975a', font: 'palatino', format: 'tent', variant: 0, event: null, downloaded: false, loaded: false };
  const assets = { qr: null, image: null };
  let csrf = '', saveTimer = null, previewTimer = null, thumbTimer = null, previewUrl = '';

  /* ---------- Server ---------- */
  async function api(url, method = 'GET', body) {
    const headers = {};
    if (method !== 'GET') {
      if (!csrf) { const me = await fetch('/api/auth/me'); if (me.ok) csrf = (await me.json()).csrf || ''; }
      if (csrf) headers['X-CSRF-Token'] = csrf;
      if (body && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
    }
    const response = await fetch(url, { method, headers, ...(body ? { body: body instanceof FormData ? body : JSON.stringify(body) } : {}) });
    const data = response.headers.get('content-type')?.includes('application/json') ? await response.json() : null;
    if (!response.ok) throw new Error(data?.error || 'Anfrage fehlgeschlagen.');
    return data || response;
  }
  const loadImage = src => new Promise((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = reject; img.src = src; });
  async function blobImage(url) { const r = await fetch(url); if (!r.ok) throw new Error('Bild nicht gefunden'); return loadImage(URL.createObjectURL(await r.blob())); }

  /* ---------- Daten der Karte ---------- */
  const isOwn = () => document.querySelector('input[name="designMode"]:checked')?.value === 'own';
  const qrPosition = () => isOwn() && $('#ownHasQr').checked ? 'none' : ($('#qrPlacement').value || 'center');
  const address = () => document.querySelector('input[name="address"]:checked')?.value === 'du' ? 'du' : 'ihr';
  // Bis zu drei Zeilen, leere Zeilen fallen weg
  const titleText = () => $('#eventTitle').value.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 3).join('\n');
  function cardTexts() { const out = {}; for (const [key, sel] of Object.entries(textFields)) { const v = $(sel).value.replace(/\s+/g, ' ').trim(); if (v) out[key] = v; } return out; }
  // Für Vorschau und Druck: leere Felder bekommen die grauen Beispieltexte
  function cardTextsWithSamples() { const out = {}; for (const [key, sel] of Object.entries(textFields)) { const v = $(sel).value.replace(/\s+/g, ' ').trim(); out[key] = v || $(sel).placeholder; } return out; }
  function printData(format = state.format, template = state.template, accent = state.accent) {
    const date = state.event?.eventDate ? new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${state.event.eventDate}T12:00:00`)) : '';
    return {
      template, accent, format, date,
      title: titleText() || SAMPLE_TITLE,
      occasionLabel: occasionLabels[$('#occasion').value] || occasionLabels.other,
      fontFamily: fonts[state.font] || fonts.classic,
      customArtwork: isOwn() && !!assets.image,
      qrPosition: qrPosition(),
      ...cardTextsWithSamples()
    };
  }
  // Vorschläge stehen grau als Platzhalter in den Feldern; „Anderer Textvorschlag“ trägt sie ein
  function suggestTexts(fill) {
    const s = texts.suggest({ occasion: $('#occasion').value, mood: tpl.get(state.template).mood, address: address(), variant: state.variant });
    for (const [key, sel] of Object.entries(textFields)) { $(sel).placeholder = s[key] || ''; if (fill) $(sel).value = s[key] || ''; }
  }

  /* ---------- Vorschau ---------- */
  function renderPreview() {
    if (!state.loaded) return;
    const canvas = tpl.render(printData(), assets, state.format === 'tent' ? 1100 : 760);
    canvas.toBlob(blob => { if (!blob) return; if (previewUrl) URL.revokeObjectURL(previewUrl); previewUrl = URL.createObjectURL(blob); $('#cardPreview').src = previewUrl; });
    $('#previewFormat').textContent = formatNames[state.format];
  }
  const schedulePreview = () => { clearTimeout(previewTimer); previewTimer = setTimeout(renderPreview, 120); };

  function buildTemplateGrid() {
    const grid = $('#templateGrid'); grid.textContent = '';
    for (const id of tpl.order) {
      const t = tpl.get(id), card = document.createElement('button');
      card.type = 'button'; card.className = 'tpl-card'; card.dataset.template = id; card.setAttribute('role', 'radio');
      const img = document.createElement('img'); img.alt = ''; img.className = 'tpl-ph';
      const name = document.createElement('strong'); name.textContent = t.name;
      const sub = document.createElement('small'); sub.textContent = t.sub;
      card.append(img, name, sub);
      card.addEventListener('click', () => chooseTemplate(id, true));
      grid.append(card);
    }
    markTemplate();
  }
  function renderThumbs() {
    if (!state.loaded) return;
    $$('.tpl-card').forEach(card => {
      const id = card.dataset.template, accent = id === state.template ? state.accent : tpl.get(id).accent;
      // Vorlagen zeigen einen neutralen Musternamen, damit die Auswahl wie ein Katalog wirkt
      const data = { ...printData('card', id, accent), title: 'Musterveranstaltung', customArtwork: false, fontFamily: fonts[tpl.get(id).font] };
      if (id === state.template) data.fontFamily = fonts[state.font];
      tpl.render(data, assets, 300).toBlob(blob => { if (blob) { const img = card.querySelector('img'); if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src); img.src = URL.createObjectURL(blob); } });
    });
  }
  const scheduleThumbs = () => { clearTimeout(thumbTimer); thumbTimer = setTimeout(renderThumbs, 500); };
  function markTemplate() {
    $$('.tpl-card').forEach(card => {
      const on = card.dataset.template === state.template;
      card.classList.toggle('is-selected', on); card.setAttribute('aria-checked', String(on));
      card.querySelector('.tpl-check')?.remove();
      if (on) { const tag = document.createElement('span'); tag.className = 'tpl-check'; tag.textContent = 'Ausgewählt'; card.append(tag); }
    });
  }

  function buildSwatches() {
    const box = $('#swatches'); box.textContent = '';
    for (const color of swatchColors) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'ed-swatch'; b.dataset.color = color; b.style.background = color;
      b.setAttribute('role', 'radio'); b.setAttribute('aria-label', `Farbe ${color}`);
      b.addEventListener('click', () => setAccent(color, true));
      box.append(b);
    }
    const custom = document.createElement('label'); custom.className = 'ed-swatch-custom';
    const input = document.createElement('input'); input.type = 'color'; input.id = 'accentColor'; input.setAttribute('aria-label', 'Eigene Farbe wählen');
    input.addEventListener('input', () => setAccent(input.value, true));
    custom.append(input, document.createTextNode('Eigene Farbe'));
    box.append(custom);
  }
  function setAccent(color, user) {
    state.accent = color.toLowerCase();
    $$('.ed-swatch').forEach(b => { const on = b.dataset.color === state.accent; b.classList.toggle('is-selected', on); b.setAttribute('aria-checked', String(on)); });
    const input = $('#accentColor'); if (input) input.value = state.accent;
    schedulePreview(); if (user) { scheduleSave(); scheduleThumbs(); }
  }

  function chooseTemplate(id, user) {
    if (!tpl.has(id)) id = 'verlauf';
    state.template = id;
    const t = tpl.get(id);
    if (user) { setAccent(t.accent, false); state.font = t.font; $('#fontStyle').value = t.font; }
    markTemplate(); schedulePreview();
    if (user) {
      scheduleSave(); scheduleThumbs();
      if (t.needsPhoto && !assets.image) { $('#uploadBox').open = true; setStatus('Tipp: Ladet in Schritt 2 unter „Eigenes Foto für die Vorlage“ ein Bild hoch.'); }
    }
  }

  /* ---------- Speichern ---------- */
  function setStatus(text) { $('#saveStatus').textContent = text; }
  function scheduleSave() { if (!state.loaded) return; clearTimeout(saveTimer); setStatus('Wird gespeichert …'); saveTimer = setTimeout(save, 700); }
  async function save() {
    try {
      await api(`${endpoint}/design`, 'PATCH', { design: {
        title: titleText(), occasion: $('#occasion').value,
        theme: tpl.get(state.template).theme, cardTemplate: state.template, accent: state.accent, font: state.font,
        customArtwork: isOwn(), qrPosition: qrPosition(), cardText: cardTexts()
      } });
      setStatus('✓ Gespeichert');
    } catch (error) { setStatus(error.message); }
  }

  /* ---------- Schritte ---------- */
  function go(step) {
    step = Math.min(4, Math.max(1, Number(step) || 1));
    if (step === 2 && isOwn()) step = 1;
    $$('.ed-panel').forEach(p => { p.hidden = Number(p.dataset.panel) !== step; });
    document.body.dataset.step = String(step);
    $$('.ed-step').forEach(b => { const n = Number(b.dataset.goto); b.classList.toggle('is-active', n === step); b.classList.toggle('is-done', n < step); if (n === step) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); });
    if (step === 1) renderThumbs();
    if (step === 4) { clearTimeout(saveTimer); if (state.loaded) save(); updateFinish(); }
    history.replaceState(null, '', `#schritt-${step}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function updateFinish() {
    const status = state.event?.status, paid = status === 'paid' || status === 'pilot';
    $('#doneDownload').classList.toggle('is-done', state.downloaded);
    $('#doneDownload').querySelector('button').hidden = state.downloaded;
    $('#doneBooking').classList.toggle('is-done', paid);
    $('#bookingBox').hidden = paid; $('#paidBox').hidden = !paid;
    $('#finishTitle').textContent = paid ? 'Alles bereit!' : 'Fast geschafft!';
  }

  /* ---------- Downloads ---------- */
  const fullCanvas = () => tpl.render(printData(), assets);
  function needsName() {
    if (isOwn() ? !!assets.image : !!$('#eventTitle').value.trim()) return false;
    $('#downloadStatus').textContent = '';
    const msg = document.createTextNode(isOwn() ? 'Bitte ladet zuerst in Schritt 1 euer Design hoch. ' : 'Bitte tragt zuerst in Schritt 2 den Namen für die Karte ein. ');
    const link = document.createElement('button'); link.type = 'button'; link.className = 'ed-link'; link.dataset.goto = isOwn() ? '1' : '2'; link.textContent = isOwn() ? 'Zu Schritt 1' : 'Zu Schritt 2';
    $('#downloadStatus').append(msg, link); return true;
  }
  const toBlob = canvas => new Promise((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('Die Datei konnte nicht erstellt werden.')), 'image/png'));
  function download(blob, name) { const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
  $('#pngButton').addEventListener('click', async () => {
    if (needsName()) return;
    try { download(await toBlob(fullCanvas()), `finalsnap-${state.format}.png`); state.downloaded = true; $('#downloadStatus').textContent = 'PNG heruntergeladen.'; }
    catch (error) { $('#downloadStatus').textContent = error.message; }
  });
  $('#pdfButton').addEventListener('click', async () => {
    if (needsName()) return;
    const button = $('#pdfButton'); button.disabled = true; $('#downloadStatus').textContent = 'Druckfertige PDF wird erstellt …';
    try {
      const form = new FormData(); form.append('design', await toBlob(fullCanvas()), `finalsnap-${state.format}.png`);
      const response = await api(`${endpoint}/design-print.pdf?format=${encodeURIComponent(state.format)}`, 'POST', form);
      download(await response.blob(), `finalsnap-${state.format}.pdf`);
      state.downloaded = true;
      $('#downloadStatus').textContent = state.format === 'tent' ? 'PDF heruntergeladen. In Originalgröße drucken und an der Mittellinie falten.' : 'PDF heruntergeladen. Bitte in Originalgröße drucken.';
    } catch (error) { $('#downloadStatus').textContent = error.message; }
    finally { button.disabled = false; }
  });

  /* ---------- Eigenes Bild / eigenes Design ---------- */
  function showCover(name) {
    $$('.js-cover-name').forEach(n => { n.textContent = name ? `✓ ${name}` : (n.closest('#ownMode') ? 'Noch kein Design hochgeladen.' : 'Noch kein eigenes Foto ausgewählt.'); });
    $$('.js-cover-remove').forEach(b => { b.hidden = !name; });
  }
  $$('.js-cover-input').forEach(input => input.addEventListener('change', async event => {
    const file = event.target.files?.[0]; if (!file) return;
    const names = $$('.js-cover-name');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) { names.forEach(n => { n.textContent = 'Bitte eine JPG-, PNG- oder WEBP-Datei bis 8 MB wählen.'; }); event.target.value = ''; return; }
    names.forEach(n => { n.textContent = 'Wird gespeichert …'; });
    try {
      const form = new FormData(); form.append('cover', file, file.name);
      await api(`${endpoint}/design-cover`, 'POST', form);
      assets.image = await blobImage(`${endpoint}/design-cover`);
      showCover(file.name);
      if (!isOwn() && state.template !== 'foto') chooseTemplate('foto', true);
      schedulePreview(); scheduleThumbs(); scheduleSave();
    } catch (error) { names.forEach(n => { n.textContent = error.message; }); }
    finally { event.target.value = ''; }
  }));
  $$('.js-cover-remove').forEach(button => button.addEventListener('click', async () => {
    if (!confirm(isOwn() ? 'Euer hochgeladenes Design wirklich entfernen?' : 'Euer Foto wirklich entfernen?')) return;
    button.disabled = true;
    try {
      await api(`${endpoint}/design-cover`, 'DELETE');
      assets.image = null; showCover('');
      if (state.template === 'foto') chooseTemplate('verlauf', false);
      schedulePreview(); scheduleThumbs(); scheduleSave();
    } catch (error) { $$('.js-cover-name').forEach(n => { n.textContent = error.message; }); }
    finally { button.disabled = false; }
  }));

  /* ---------- Zwei Wege: Vorlage oder eigenes Design ---------- */
  function applyMode() {
    const own = isOwn();
    $('#templateMode').hidden = own; $('#ownMode').hidden = !own;
    document.body.classList.toggle('is-own', own);
    $('#backFromPrint').dataset.goto = own ? '1' : '2';
    $('#backFromPrint').textContent = own ? '← Eigenes Design' : '← Texte & Farben';
    const hasQr = $('#ownHasQr').checked; $('#qrPlacement').hidden = $('#qrPlacementLabel').hidden = hasQr;
    updatePrompt();
  }
  $$('input[name="designMode"]').forEach(r => r.addEventListener('change', () => { applyMode(); schedulePreview(); scheduleSave(); }));
  $('#ownHasQr').addEventListener('change', () => { applyMode(); schedulePreview(); scheduleSave(); });

  /* ---------- Prompt-Vorlage für KI-Bildprogramme ---------- */
  const promptOccasions = { wedding: 'eine Hochzeit', birthday: 'einen Geburtstag', party: 'eine Party', summer: 'ein Sommerfest', company: 'eine Firmenfeier', jubilee: 'ein Jubiläum', graduation: 'eine Abschlussfeier', other: 'eine Feier' };
  const promptFormats = { tent: 'eine Tischkarte im Hochformat, Seitenverhältnis wie DIN A5 (1 : 1,41)', card: 'eine kleine Karte im Hochformat, Seitenverhältnis wie DIN A6 (1 : 1,41)', poster: 'ein Willkommensposter im Hochformat, Seitenverhältnis wie DIN A4 (1 : 1,41)' };
  const promptStyles = { elegant: 'elegant und zeitlos, ruhige Farben, feine Linien, edle Schrift', romantic: 'romantisch mit zarten Blumen und Aquarell-Elementen, sanfte Farben', playful: 'bunt, fröhlich und verspielt, mit Konfetti und lockerer Schrift', modern: 'modern und minimalistisch, viel Weißraum, klare Schrift', natural: 'natürlich im Boho-Stil, Pampasgras, Erdtöne, Naturmaterialien', party: 'Partystimmung mit Glitzer, Lichtern und kräftigen Farben' };
  const promptPositions = { center: 'in der Mitte der Karte, leicht unterhalb der Mitte', lowerCenter: 'unten mittig', lowerRight: 'unten rechts' };
  function updatePrompt() {
    const names = $('#promptNames').value.trim() || '[EURE NAMEN]';
    const extra = $('#promptExtra').value.trim();
    const pos = qrPosition();
    const lines = [
      `Erstelle ein druckfertiges Kartendesign für ${promptOccasions[$('#promptOccasion').value] || promptOccasions.other}: ${promptFormats[$('#promptFormat').value] || promptFormats.tent}.`,
      `Stil: ${promptStyles[$('#promptStyle').value] || promptStyles.elegant}.`,
      `Schreibe gut lesbar und exakt so geschrieben groß auf die Karte: „${names}“.`,
      extra ? `Darunter etwas kleiner: „${extra}“.` : '',
      'Dazu eine kurze Zeile: „Scannt den Code und teilt eure Fotos mit uns“.',
      pos === 'none' ? '' : `Wichtig: Lass ${promptPositions[pos] || promptPositions.center} eine freie, einfarbig helle, quadratische Fläche von etwa einem Drittel der Kartenbreite frei. Dort wird später ein QR-Code eingesetzt. Zeichne selbst keinen QR-Code, keinen Barcode und kein Muster in diese Fläche.`,
      'Keine Wasserzeichen, kein Rahmen ganz am Rand und wichtige Inhalte mit etwas Abstand zum Rand, damit beim Druck nichts abgeschnitten wird.'
    ];
    $('#promptText').value = lines.filter(Boolean).join('\n');
  }
  ['#promptNames', '#promptExtra'].forEach(sel => $(sel).addEventListener('input', updatePrompt));
  ['#promptOccasion', '#promptFormat', '#promptStyle'].forEach(sel => $(sel).addEventListener('change', updatePrompt));
  $('#copyPrompt').addEventListener('click', async () => {
    updatePrompt();
    try { await navigator.clipboard.writeText($('#promptText').value); $('#copyStatus').textContent = '✓ Kopiert – jetzt in euer KI-Programm einfügen.'; }
    catch { $('#promptText').select(); $('#copyStatus').textContent = 'Bitte den markierten Text mit Strg/Cmd + C kopieren.'; }
  });

  /* ---------- Eingaben ---------- */
  ['#eventTitle', ...Object.values(textFields)].forEach(sel => $(sel).addEventListener('input', () => { schedulePreview(); scheduleSave(); }));
  $('#ownTitle').addEventListener('input', () => { $('#eventTitle').value = $('#ownTitle').value; $('#eventTitle').dispatchEvent(new Event('input')); });
  $('#eventTitle').addEventListener('input', () => { if (document.activeElement !== $('#ownTitle')) $('#ownTitle').value = $('#eventTitle').value; });
  $('#fontStyle').addEventListener('change', () => { state.font = $('#fontStyle').value; schedulePreview(); scheduleSave(); });
  $('#qrPlacement').addEventListener('change', () => { updatePrompt(); schedulePreview(); scheduleSave(); });
  $('#occasion').addEventListener('change', () => { state.variant = 0; suggestTexts(); schedulePreview(); scheduleSave(); });
  $$('input[name="address"]').forEach(r => r.addEventListener('change', () => { suggestTexts(); schedulePreview(); scheduleSave(); }));
  $('#suggestText').addEventListener('click', () => { state.variant++; suggestTexts(true); schedulePreview(); scheduleSave(); });
  $$('.fmt-card').forEach(b => b.addEventListener('click', () => {
    state.format = b.dataset.format;
    $$('.fmt-card').forEach(c => { const on = c === b; c.classList.toggle('is-selected', on); c.setAttribute('aria-pressed', String(on)); });
    schedulePreview();
  }));
  document.addEventListener('click', e => { const target = e.target.closest('[data-goto]'); if (target) { e.preventDefault(); go(target.dataset.goto); } });

  /* ---------- Laden ---------- */
  async function load() {
    buildTemplateGrid(); buildSwatches();
    const { event, design } = await api(`${endpoint}/design`);
    state.event = event;
    $('#eventName').textContent = event.title || 'eure Feier';
    const dash = `/dashboard?event=${encodeURIComponent(event.id)}`;
    $('#backToDashboard').href = dash; $('#laterLink').href = dash; $('#overviewLink').href = dash;
    $('#bookingLink').href = `${dash}&buchen=1`;
    if (event.priceCents) $('#priceLabel').textContent = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(event.priceCents / 100);
    // Der Name, den ihr beim Anlegen eingetragen habt, steht gleich auf der Karte (sonst druckt niemand „Musterveranstaltung“)
    const createdTitle = event.title && event.title !== 'Veranstaltung' ? event.title : '';
    $('#eventTitle').value = event.designSaved || design.titleCustom ? (design.title || '') : (design.title || createdTitle);
    // Eigenes Design: eigenes Namensfeld, das in denselben Titel schreibt
    $('#ownTitle').value = $('#eventTitle').value || (design.title || event.title || '');
    $('#occasion').value = design.occasion || 'other';
    state.font = fonts[design.font] ? design.font : 'palatino'; $('#fontStyle').value = state.font;
    $(`input[name="designMode"][value="${design.customArtwork ? 'own' : 'template'}"]`).checked = true;
    $('#ownHasQr').checked = design.qrPosition === 'none';
    $('#qrPlacement').value = design.qrPosition && design.qrPosition !== 'none' ? design.qrPosition : 'center';
    $('#promptOccasion').value = design.occasion || 'other';
    if (event.designSaved && design.title) { const [first, ...rest] = design.title.split('\n'); $('#promptNames').value = first; $('#promptExtra').value = rest.join(' '); }
    applyMode();
    const savedTexts = design.cardText || {};
    if (/^(DU|DEIN|TEILE DEINE)/.test(savedTexts.backKicker || '') || /\b(du|dein|deine|teile)\b/i.test(savedTexts.invite || '')) $('input[name="address"][value="du"]').checked = true;
    chooseTemplate(design.cardTemplate || 'verlauf', false);
    setAccent(design.accent || tpl.get(state.template).accent, false);
    suggestTexts();
    if (event.designSaved) for (const [key, sel] of Object.entries(textFields)) $(sel).value = savedTexts[key] || '';
    for (const [cls, p] of [['.js-qr-png', '/qr'], ['.js-qr-svg', '/qr.svg'], ['.js-qr-pdf', '/qr.pdf']]) $$(cls).forEach(a => { a.href = `${endpoint}${p}`; });
    assets.qr = await blobImage(`${endpoint}/qr`);
    if (design.hasCover) { try { assets.image = await blobImage(`${endpoint}/design-cover`); showCover('Bild gespeichert'); } catch {} }
    state.loaded = true;
    renderPreview(); renderThumbs();
    const fromHash = /#schritt-([1-4])/.exec(location.hash)?.[1];
    go(fromHash || 1);
  }
  load().catch(error => { setStatus(error.message); $('#pdfButton').disabled = true; $('#pngButton').disabled = true; });
})();
