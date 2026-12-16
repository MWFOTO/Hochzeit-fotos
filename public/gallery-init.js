// Event-ID aus der URL lesen: /event/123/gallery -> "123"
    const pathParts = window.location.pathname.split('/').filter(Boolean);
    const eventId = pathParts[1] || 'default';

    document.getElementById('upload-link').href = guestUrl(`/event/${encodeURIComponent(eventId)}/upload`);
    document.getElementById('slideshow-link').href = guestUrl(`/event/${encodeURIComponent(eventId)}/slideshow`);
    document.getElementById('games-link').href = guestUrl(`/event/${encodeURIComponent(eventId)}/games`);
    document.getElementById('guestbook-link').href = guestUrl(`/event/${encodeURIComponent(eventId)}/guestbook`);
    const grid = document.getElementById('grid');
    const emptyMsg = document.getElementById('empty-msg');
    const downloadAllBtn = document.getElementById('download-all-btn');
    const lightbox = document.getElementById('lightbox');
    const lightboxImg = document.getElementById('lightbox-img');
    const lightboxDownload = document.getElementById('lightbox-download');
    const lightboxClose = document.getElementById('lightbox-close');
    let openPhotoId = null;

    async function loadPhotos() {
      try {
        const res = await fetch(`/api/event/${encodeURIComponent(eventId)}/photos`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Galerie konnte nicht geladen werden.');
        const photos = data.photos || [];
        if (lightbox.classList.contains('open') && !photos.some(p => p.id === openPhotoId)) {
          lightbox.classList.remove('open'); lightboxImg.src = ''; lightboxDownload.href = '';
          openPhotoId = null;
        }
        renderPhotos(photos);
      } catch (err) {
        emptyMsg.textContent = err.message; emptyMsg.style.display = 'block';
      }
    }

    function renderPhotos(photos) {
      document.getElementById('photo-count').textContent = `${photos.length} ${photos.length === 1 ? 'Foto' : 'Fotos'} · Wird automatisch aktualisiert`;
      grid.innerHTML = '';
      emptyMsg.style.display = photos.length === 0 ? 'block' : 'none';
      downloadAllBtn.style.display = photos.length === 0 ? 'none' : ''; // ZIP ohne Fotos wäre leer

      // neueste zuerst anzeigen
      [...photos].reverse().forEach((photo) => {
        // Jedes Foto im Rahmen; die leichte Neigung hängt am Foto, damit sie beim Aktualisieren gleich bleibt
        const frame = document.createElement('figure');
        frame.className = 'fs-photo';
        let hash = 0; for (const ch of String(photo.id)) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
        frame.style.setProperty('--tilt', `${((Math.abs(hash) % 7) - 3) * 0.6}deg`);
        const img = document.createElement('img');
        img.src = photo.thumbUrl || photo.url; img.alt = 'Geteiltes Veranstaltungsfoto'; img.tabIndex = 0; img.setAttribute('role','button'); img.setAttribute('aria-label','Foto groß ansehen'); img.onkeydown = e => {if(e.key==='Enter' || e.key===' '){e.preventDefault();openLightbox(photo);}};
        img.loading = 'lazy';
        img.addEventListener('click', () => openLightbox(photo));
        frame.appendChild(img);
        grid.appendChild(frame);
      });
    }

    function openLightbox(photo) {
      openPhotoId = photo.id;
      lightboxImg.src = photo.url;
      lightboxDownload.href = photo.downloadUrl || photo.url;
      lightboxDownload.download = '';
      lightbox.classList.add('open');
    }

    lightboxClose.addEventListener('click', () => lightbox.classList.remove('open'));
    lightbox.addEventListener('click', (e) => {
      if (e.target === lightbox) lightbox.classList.remove('open');
    });

    downloadAllBtn.addEventListener('click', () => {
      window.location.href = guestUrl(`/api/event/${encodeURIComponent(eventId)}/download`);
    });

    document.addEventListener('keydown', e => { if(e.key==='Escape') lightbox.classList.remove('open'); });
    loadPhotos();
    setInterval(loadPhotos, 5000); // Galerie hält sich ebenfalls automatisch aktuell
