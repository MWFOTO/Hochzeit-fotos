(() => {
  const eventId = location.pathname.split('/')[2];
  const guestUrl = window.guestUrl || (url => url);
  // Aufgaben kommen vom Server (Auswahl des Veranstalters oder Standardauswahl je Anlass)
  let ideas = [];
  // Häkchen nach Aufgaben-ID, damit sie auch nach Änderungen des Veranstalters passen
  const key = `finalsnap-tasks-${eventId}`;
  let completed = new Set();
  try { completed = new Set(JSON.parse(localStorage.getItem(key) || '[]').filter(i => typeof i === 'string')); } catch {}
  const guestLink = url => guestUrl(url);
  document.getElementById('album-back').href = guestLink(`/event/${encodeURIComponent(eventId)}`);
  document.getElementById('upload-link').href = guestLink(`/event/${encodeURIComponent(eventId)}/upload`);
  document.getElementById('guestbook-link').href = guestLink(`/event/${encodeURIComponent(eventId)}/guestbook`);
  const tasks = document.getElementById('game-tasks');
  const render = () => {
    tasks.replaceChildren();
    for (const { id: index, title, text: description } of ideas) {
      const card = document.createElement('article'); card.className = `game-task${completed.has(index) ? ' is-complete' : ''}`;
      const label = document.createElement('label'); label.className = 'game-task-check';
      const checkbox = document.createElement('input'); checkbox.type = 'checkbox'; checkbox.checked = completed.has(index); checkbox.setAttribute('aria-label', `${title} erledigt`);
      checkbox.addEventListener('change', () => { checkbox.checked ? completed.add(index) : completed.delete(index); localStorage.setItem(key, JSON.stringify([...completed])); render(); });
      const copy = document.createElement('span'); copy.append(Object.assign(document.createElement('strong'), {textContent:title})); if (description) copy.append(Object.assign(document.createElement('span'), {textContent:description}));
      label.append(checkbox, copy); card.append(label);
      const upload = document.createElement('a'); upload.className='button secondary'; upload.textContent='Foto dazu hochladen'; upload.href=guestLink(`/event/${encodeURIComponent(eventId)}/upload`); card.append(upload);
      tasks.append(card);
    }
    const done = ideas.filter(t => completed.has(t.id)).length;
    document.getElementById('game-progress').textContent = `${done} von ${ideas.length} erledigt`;
  };
  document.getElementById('shuffle-task').addEventListener('click', () => {
    if (!ideas.length) return;
    const remaining = ideas.map((_, i) => i).filter(i => !completed.has(ideas[i].id));
    const chosen = remaining.length ? remaining[Math.floor(Math.random() * remaining.length)] : Math.floor(Math.random() * ideas.length);
    tasks.children[chosen]?.scrollIntoView({behavior:'smooth',block:'center'});
    tasks.children[chosen]?.classList.add('is-highlighted');
    setTimeout(() => tasks.children[chosen]?.classList.remove('is-highlighted'), 1400);
  });
  fetch(guestLink(`/api/event/${encodeURIComponent(eventId)}/photo-tasks`))
    .then(r => r.ok ? r.json() : Promise.reject(new Error(r.status === 404 ? 'off' : '')))
    .then(data => { ideas = Array.isArray(data.tasks) ? data.tasks : []; render(); })
    .catch(error => { document.getElementById('game-progress').textContent = error.message === 'off' ? 'Für diese Feier gibt es keine Fotoaufgaben.' : 'Die Aufgaben konnten gerade nicht geladen werden. Bitte die Seite neu laden.'; });
})();
