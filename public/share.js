// Album teilen: Ansicht für Mit-Gastgeber (/album/:id?key=…). Nur lesen.
(() => {
  const $ = id => document.getElementById(id);
  const eventId = decodeURIComponent(location.pathname.split('/')[2] || '');
  const key = new URLSearchParams(location.search).get('key') || '';
  const el = (tag, text, cls) => { const n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; };
  const date = ms => new Date(ms).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
  let photos = [], current = -1;
  const show = i => {
    if (!photos.length) return;
    current = (i + photos.length) % photos.length;
    $('share-lightbox-img').src = photos[current].url;
    $('share-lightbox-download').href = photos[current].downloadUrl;
    $('share-lightbox').classList.add('open');
  };
  const close = () => { $('share-lightbox').classList.remove('open'); $('share-lightbox-img').src = ''; current = -1; };
  $('share-close').addEventListener('click', close);
  $('share-prev').addEventListener('click', () => show(current - 1));
  $('share-next').addEventListener('click', () => show(current + 1));
  document.addEventListener('keydown', e => {
    if (current < 0) return;
    if (e.key === 'Escape') close();
    if (e.key === 'ArrowLeft') show(current - 1);
    if (e.key === 'ArrowRight') show(current + 1);
  });
  let touchX = null;
  $('share-lightbox').addEventListener('touchstart', e => { touchX = e.touches[0].clientX; }, { passive: true });
  $('share-lightbox').addEventListener('touchend', e => {
    if (touchX === null) return;
    const dx = e.changedTouches[0].clientX - touchX; touchX = null;
    if (Math.abs(dx) > 50) show(current + (dx < 0 ? 1 : -1));
  });

  const albumUrl = `/api/album/${encodeURIComponent(eventId)}?key=${encodeURIComponent(key)}`;
  // Passwortschutz: Ohne Passwort-Cookie antwortet der Server mit 401, dann fragen wir das Passwort ab
  const askPassword = () => new Promise(resolve => {
    $('share-title').textContent = 'Passwort eingeben';
    $('share-count').textContent = '';
    $('share-lock').hidden = false;
    $('share-password').focus();
    $('share-lock').addEventListener('submit', async event => {
      event.preventDefault();
      const button = $('share-unlock'); button.disabled = true; $('share-lock-error').textContent = '';
      try {
        const res = await fetch(`/api/album/${encodeURIComponent(eventId)}/unlock?key=${encodeURIComponent(key)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: $('share-password').value }) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Das Passwort stimmt nicht.');
        $('share-lock').hidden = true; $('share-title').textContent = 'Album wird geladen …';
        resolve();
      } catch (error) { $('share-lock-error').textContent = error.message; $('share-password').select(); }
      finally { button.disabled = false; }
    });
  });
  const load = async () => {
    let res = await fetch(albumUrl);
    if (res.status === 401) { await askPassword(); res = await fetch(albumUrl); }
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Album konnte nicht geladen werden.');
    return data;
  };

  load()
    .then(data => {
      photos = data.photos;
      const title = String(data.design?.title || data.title || 'Euer Album').replace(/\n/g, ' – ');
      $('share-title').textContent = title;
      document.title = `${title} · FinalSnap`;
      const parts = [`${photos.length} ${photos.length === 1 ? 'Foto' : 'Fotos'}`];
      if (data.videos.length) parts.push(`${data.videos.length} ${data.videos.length === 1 ? 'Videogruß' : 'Videogrüße'}`);
      if (data.guestbook.length) parts.push(`${data.guestbook.length} ${data.guestbook.length === 1 ? 'Gästebucheintrag' : 'Gästebucheinträge'}`);
      $('share-count').textContent = parts.join(' · ');
      $('share-retention').textContent = `Das Album ist bis ${date(data.retentionUntil)} online. Ladet es am besten jetzt herunter. Bitte gebt diesen Link nicht weiter: Er zeigt alle Fotos der Feier.`;
      const empty = !photos.length && !data.videos.length && !data.guestbook.length;
      document.body.classList.add(`fs-frame-${['polaroid', 'gallery', 'none'].includes(data.design?.frame) ? data.design.frame : 'polaroid'}`);
      if (empty) { $('share-empty').hidden = false; $('share-empty').style.display = 'block'; }
      if (!empty) { $('share-download').href = data.downloadUrl; $('share-download').hidden = false; }

      if (photos.length) {
        $('share-photos').hidden = false;
        photos.forEach((p, i) => {
          const img = el('img'); img.src = p.thumbUrl; img.alt = `Foto ${i + 1}`; img.loading = 'lazy';
          img.tabIndex = 0; img.setAttribute('role', 'button');
          img.addEventListener('click', () => show(i));
          img.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(i); } });
          const frame = el('figure', '', 'fs-photo'); frame.style.setProperty('--tilt', `${((i * 37) % 7) - 3}deg`);
          frame.append(img); $('share-grid').append(frame);
        });
      }
      if (data.videos.length) {
        $('share-videos').hidden = false;
        data.videos.forEach((v, i) => {
          const box = el('div', '', 'fs-share__video');
          const player = el('video'); player.controls = true; player.playsInline = true; player.preload = 'metadata'; player.src = v.url;
          const save = el('a', 'Speichern', 'fs-btn fs-btn--secondary fs-btn--small'); save.href = v.downloadUrl;
          box.append(player, el('p', `Videogruß ${i + 1} · ${Math.ceil(v.duration)} Sek.`, 'fs-small'), save);
          $('share-video-list').append(box);
        });
      }
      if (data.guestbook.length) {
        $('share-guestbook').hidden = false;
        for (const entry of data.guestbook) {
          const box = el('div', '', 'fs-share__entry');
          box.append(el('strong', entry.name || 'Gast'), el('p', entry.message));
          $('share-entries').append(box);
        }
      }
    })
    .catch(error => { $('share-title').textContent = 'Album nicht verfügbar'; $('share-count').textContent = error.message; });
})();
