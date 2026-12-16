/**
 * FinalSnap Station „Extras für eure Gäste“ (Paket B, Claude, 15.12.2026)
 * Gästebuch, Fotoaufgaben und Videogrüße mit echten Schaltern an einem Ort.
 * Jede Änderung wird sofort gespeichert.
 */
(() => {
  const $ = s => document.querySelector(s);
  const eventId = decodeURIComponent(location.pathname.split('/')[2] || '');
  const endpoint = `/api/event/${encodeURIComponent(eventId)}/extras`;
  const back = `/dashboard?event=${encodeURIComponent(eventId)}`;
  const status = $('#saveStatus');
  let csrf = '';

  async function api(method, body) {
    const headers = {};
    if (method !== 'GET') {
      if (!csrf) { const me = await fetch('/api/auth/me'); if (me.ok) csrf = (await me.json()).csrf || ''; }
      if (csrf) headers['X-CSRF-Token'] = csrf;
      headers['Content-Type'] = 'application/json';
    }
    const response = await fetch(endpoint, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
    const data = response.headers.get('content-type')?.includes('application/json') ? await response.json() : null;
    if (!response.ok) throw new Error(data?.error || 'Speichern fehlgeschlagen.');
    return data;
  }

  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const bgUrl = () => `/api/event/${encodeURIComponent(eventId)}/design-background?v=${Date.now()}`;
  let csrfForm = '';
  async function upload(file) {
    if (!csrfForm) { const me = await fetch('/api/auth/me'); if (me.ok) csrfForm = (await me.json()).csrf || ''; }
    const form = new FormData(); form.append('background', file);
    const response = await fetch(`/api/event/${encodeURIComponent(eventId)}/design-background`, { method: 'POST', headers: csrfForm ? { 'X-CSRF-Token': csrfForm } : {}, body: form });
    const data = response.headers.get('content-type')?.includes('application/json') ? await response.json() : null;
    if (!response.ok) throw new Error(data?.error || 'Das Foto konnte nicht hochgeladen werden.');
    return data;
  }
  async function removeBackground() {
    if (!csrfForm) { const me = await fetch('/api/auth/me'); if (me.ok) csrfForm = (await me.json()).csrf || ''; }
    const response = await fetch(`/api/event/${encodeURIComponent(eventId)}/design-background`, { method: 'DELETE', headers: csrfForm ? { 'X-CSRF-Token': csrfForm } : {} });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Das Foto konnte nicht entfernt werden.');
    return data;
  }
  let shownBackground = null;
  function renderPage(page) {
    if (document.activeElement !== $('#albumName')) $('#albumName').value = page.title || '';
    for (const radio of document.querySelectorAll('input[name=frame]')) radio.checked = radio.value === page.frame;
    $('#sharedGallery').checked = !!page.sharedGallery;
    if (shownBackground !== page.hasBackground) {
      shownBackground = page.hasBackground;
      $('#bgImage').hidden = !page.hasBackground; $('#bgEmpty').hidden = page.hasBackground;
      if (page.hasBackground) $('#bgImage').src = bgUrl(); else $('#bgImage').removeAttribute('src');
      $('#bgRemove').hidden = !page.hasBackground;
      $('#bgChoose').textContent = page.hasBackground ? 'Anderes Foto' : 'Foto auswählen';
    }
  }

  function render(state) {
    if (state.page) renderPage(state.page);
    $('#eventName').textContent = String(state.event.title || 'eure Feier').replace(/\s*\n\s*/g, ' – ');
    $('#guestPreview').href = state.event.guestUrl;

    $('#guestbookOn').checked = state.guestbook.enabled;
    $('#guestbookModeration').checked = state.guestbook.moderation;
    $('#guestbookCard').classList.toggle('is-off', !state.guestbook.enabled);
    $('#guestbookMeta').textContent = state.guestbook.entries ? `Bisher ${plural(state.guestbook.entries, 'Eintrag', 'Einträge')}.` : '';

    $('#tasksOn').checked = state.photoTasks.enabled;
    $('#tasksCard').classList.toggle('is-off', !state.photoTasks.enabled);
    $('#tasksMeta').textContent = state.photoTasks.custom
      ? `${plural(state.photoTasks.count, 'Aufgabe', 'Aufgaben')} ausgewählt.`
      : `${plural(state.photoTasks.count, 'passende Aufgabe ist', 'passende Aufgaben sind')} schon für euren Anlass ausgewählt.`;

    $('#videoCard').hidden = !state.video.available;
    $('#videoOn').checked = state.video.enabled;
    $('#videoCard').classList.toggle('is-off', !state.video.enabled);
    $('#videoMeta').textContent = state.video.count ? `Bisher ${plural(state.video.count, 'Videogruß', 'Videogrüße')}.` : '';
    $('#videoBody').hidden = !state.video.count;

    for (const input of document.querySelectorAll('input[type=checkbox]')) input.disabled = state.readOnly;
    if (state.readOnly) status.textContent = 'Die Feier ist vorbei. Die Extras lassen sich nicht mehr ändern.';
  }

  async function save(change, input) {
    input.disabled = true;
    status.textContent = 'Wird gespeichert …';
    try {
      render(await api('PATCH', change));
      status.textContent = 'Gespeichert.';
    } catch (error) {
      if (input.type === 'checkbox') input.checked = !input.checked;
      status.textContent = error.message;
    } finally { input.disabled = false; }
  }

  $('#guestbookOn').addEventListener('change', e => save({ guestbook: e.target.checked }, e.target));
  $('#guestbookModeration').addEventListener('change', e => save({ guestbookModeration: e.target.checked }, e.target));
  $('#sharedGallery').addEventListener('change', e => save({ sharedGallery: e.target.checked }, e.target));
  $('#tasksOn').addEventListener('change', e => save({ photoTasks: e.target.checked }, e.target));
  $('#videoOn').addEventListener('change', e => save({ videoGreetings: e.target.checked }, e.target));
  // Name: speichert kurz nach dem Tippen
  let nameTimer = null;
  $('#albumName').addEventListener('input', () => {
    clearTimeout(nameTimer);
    nameTimer = setTimeout(async () => {
      if (!$('#albumName').value.trim()) { status.textContent = 'Bitte gebt einen Namen ein.'; return; }
      status.textContent = 'Wird gespeichert …';
      try { render(await api('PATCH', { title: $('#albumName').value })); status.textContent = 'Gespeichert.'; }
      catch (error) { status.textContent = error.message; }
    }, 600);
  });
  for (const radio of document.querySelectorAll('input[name=frame]')) radio.addEventListener('change', () => { if (radio.checked) save({ frame: radio.value }, radio); });
  $('#bgInput').addEventListener('change', async () => {
    const file = $('#bgInput').files[0]; if (!file) return;
    status.textContent = 'Foto wird hochgeladen …';
    try { shownBackground = null; render(await upload(file)); status.textContent = 'Hintergrundfoto gespeichert.'; }
    catch (error) { status.textContent = error.message; }
    finally { $('#bgInput').value = ''; }
  });
  $('#bgRemove').addEventListener('click', async () => {
    try { shownBackground = null; render(await removeBackground()); status.textContent = 'Hintergrundfoto entfernt.'; }
    catch (error) { status.textContent = error.message; }
  });
  $('#tasksEdit').href = `/event/${encodeURIComponent(eventId)}/fotoaufgaben`;
  for (const link of [$('#backTop'), $('#done')]) link.href = back;
  // „Fertig“ zählt als erledigte Station, auch wenn nichts umgeschaltet wurde
  $('#done').addEventListener('click', async e => {
    e.preventDefault();
    try { await api('PATCH', {}); } catch { /* Weiterleitung trotzdem */ }
    location.href = back;
  });

  api('GET').then(state => { render(state); requestAnimationFrame(() => document.body.classList.add('is-ready')); }).catch(error => { status.textContent = error.message; });
})();
