// Keep the guest capability on same-origin API requests and navigation.
(() => {
  const token = new URLSearchParams(location.search).get('token');
  const nativeFetch = window.fetch.bind(window);
  window.fetch = async (input, options = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.origin);
    const headers = new Headers(options.headers || (input instanceof Request ? input.headers : undefined));
    if (token && url.origin === location.origin && url.pathname.startsWith('/api/event/')) headers.set('X-Event-Token', token);
    if (['POST','PATCH','DELETE','PUT'].includes((options.method || 'GET').toUpperCase())) {
      if (!window.eventCsrf) {
        const me = await nativeFetch('/api/auth/me');
        if (me.ok) window.eventCsrf = (await me.json()).csrf;
      }
      if (window.eventCsrf) headers.set('X-CSRF-Token', window.eventCsrf);
    }
    return nativeFetch(input, {...options, headers});
  };
  const nativeOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function(method, url, ...args) {
    const parsed = new URL(url, location.origin);
    if (token && parsed.origin === location.origin && parsed.pathname.startsWith('/api/event/')) parsed.searchParams.set('token', token);
    nativeOpen.call(this, method, parsed.href, ...args);
  };
  const nativeSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function(body) {
    const xhr = this;
    nativeFetch('/api/auth/me').then(async res => {
      if (res.ok) xhr.setRequestHeader('X-CSRF-Token', (await res.json()).csrf);
      nativeSend.call(xhr, body);
    }).catch(() => nativeSend.call(xhr, body));
  };
  const eventId = location.pathname.split('/')[2];
  // ?ansicht=gast: Veranstalter sehen die Seite mit den Texten ihrer Gäste (Vorschau aus dem Dashboard)
  const guestPreview = new URLSearchParams(location.search).get('ansicht') === 'gast';
  async function refreshQuota(){
    if(!eventId)return;
    const res=await window.fetch(`/api/event/${encodeURIComponent(eventId)}/info`);if(!res.ok)return;
    const info=await res.json();
    let notice=document.getElementById('quota-notice');
    if(!notice){notice=document.createElement('div');notice.id='quota-notice';notice.className='quota-notice';notice.setAttribute('role','status');const parent=document.querySelector('.gallery-header')||document.querySelector('.upload-page');if(parent)parent.append(notice);}
    if(notice){notice.replaceChildren();notice.hidden=!info.testMode||!info.canManage||guestPreview;
      // Testkontingent ist Sache der Gastgeber – Gäste sehen den Hinweis nicht
      if(info.testMode&&info.canManage&&!guestPreview){const left=Math.max(0,info.photoLimit-info.photoCount);const text=document.createElement('p');text.textContent=left===0?(info.preEventTest?'Die 25 Testfotos sind genutzt. Das 25-GB-Paket startet am Veranstaltungsdatum.':'Die 25 kostenlosen Testfotos sind genutzt. Buche das Album im Veranstalterkonto.'):(info.preEventTest?`Vorabtest: noch ${left} ${left===1?'Foto':'Fotos'} bis zum Veranstaltungsdatum.`:`Noch ${left} kostenlose ${left===1?'Testfoto':'Testfotos'} verfügbar.`);notice.append(text);
        if(info.trial&&left<=5){notice.classList.add('quota-near');const a=document.createElement('a');a.className='button primary';a.textContent=info.canManage?'Album buchen':'Veranstalter? Album buchen';a.href=info.canManage?`/dashboard?event=${encodeURIComponent(eventId)}`:`/login?event=${encodeURIComponent(eventId)}`;notice.append(a);if(!info.canManage){const hint=document.createElement('p');hint.textContent='Gäste zahlen nichts. Das Album wird im Veranstalterkonto gebucht.';notice.append(hint);}}
      }
    }
    const back=document.getElementById('album-back');if(back)back.href=window.guestUrl(`/event/${encodeURIComponent(eventId)}/gallery`);
    const games=document.getElementById('games-link');if(games)games.href=window.guestUrl(`/event/${encodeURIComponent(eventId)}/games`);
    const guestbook=document.getElementById('guestbook-link');if(guestbook)guestbook.href=window.guestUrl(`/event/${encodeURIComponent(eventId)}/guestbook`);
    document.querySelectorAll('.game-task .button').forEach(item=>{item.hidden=info.readOnly;});
    const manage=document.getElementById('manage-back');if(manage){manage.hidden=!info.canManage;manage.href=`/dashboard?event=${encodeURIComponent(eventId)}`;}
    const ownerTasks=document.getElementById('owner-tasks');if(ownerTasks){ownerTasks.hidden=!info.canManage||guestPreview;document.getElementById('owner-tasks-link').href=`/event/${encodeURIComponent(eventId)}/fotoaufgaben`;}
  }
  window.refreshEventQuota=refreshQuota;
  document.addEventListener('DOMContentLoaded',()=>{refreshQuota().catch(()=>{});if(!location.pathname.endsWith('/slideshow'))setInterval(()=>refreshQuota().catch(()=>{}),10000);});
  const applyEventInfo = rawInfo => {
    // In der Gastvorschau verhalten sich alle Texte wie für einen Gast
    const info = guestPreview ? {...rawInfo, canManage:false} : rawInfo;
    const update = () => {
      if(guestPreview&&rawInfo.canManage&&!document.getElementById('guest-preview-bar')){
        const bar=document.createElement('p');bar.id='guest-preview-bar';bar.className='guest-preview-bar';bar.setAttribute('role','note');
        bar.textContent='Vorschau: So sehen eure Gäste diese Seite.';
        document.body.prepend(bar);
      }
      const design=info.design||{};
      const eventFonts={classic:'Georgia,serif',palatino:'Palatino Linotype,Palatino,serif',modern:'Arial,sans-serif',verdana:'Verdana,sans-serif',relaxed:'Trebuchet MS,sans-serif',typewriter:'Courier New,monospace'};
      if(design.accent)document.documentElement.style.setProperty('--color-accent',design.accent);
      if(design.theme)document.body.dataset.designTheme=design.theme;
      const title = document.querySelector('.event-title:not([data-keep-text])');
      if (title && (design.title||info.title)) {
        // Erste Zeile groß, weitere Zeilen (z. B. ein Motto) kleiner darunter
        const [first,...rest]=String(design.title||info.title).split('\n');
        title.replaceChildren(document.createTextNode(first));
        for(const line of rest){const sub=document.createElement('span');sub.className='fs-title__line';sub.textContent=line;title.append(sub);}
        title.style.fontFamily=eventFonts[design.font]||eventFonts.classic;
      }
      const galleryHeader=document.querySelector('.gallery-header');
      if(galleryHeader&&design.hasCover) {
        let cover=galleryHeader.querySelector('.event-design-cover');
        if(!cover){cover=document.createElement('img');cover.className='event-design-cover';cover.alt='Titelmotiv der Veranstaltung';const eyebrow=galleryHeader.querySelector('.eyebrow');galleryHeader.insertBefore(cover,eyebrow||galleryHeader.firstChild);}
        cover.src=window.guestUrl(`/api/event/${encodeURIComponent(eventId)}/design-cover`);
      }
      const subtitle = document.querySelector('.event-subtitle:not([data-keep-text])');
      if (subtitle) subtitle.textContent = info.readOnly
        ? `Der Albumzeitraum ist beendet. Fotos bleiben bis ${new Date(info.retentionUntil).toLocaleDateString('de-DE')} abrufbar.`
        : info.canManage
          ? (info.sharedGallery?'Verwalte alle Fotos eurer Feier. Eure Gäste sehen alle freigegebenen Fotos.':'Verwalte alle Fotos eurer Feier. Gäste sehen auf ihrem eigenen Gerät nur die Fotos, die sie selbst hochgeladen haben.')
          : info.sharedGallery
            ? (info.moderation?'Teile deine schönsten Momente. Nach der Freigabe sehen alle Gäste deine Fotos im Album.':'Teile deine schönsten Momente. Alle Gäste sehen deine Fotos im gemeinsamen Album.')
            : info.moderation
              ? 'Teile deine schönsten Momente. Deine Fotos erscheinen nach Freigabe in deiner Galerie.'
              : 'Teile deine schönsten Momente. Deine Fotos erscheinen in der Galerie auf diesem Gerät.';
      const galleryHeading=document.querySelector('.gallery-header .eyebrow');
      if(galleryHeading)galleryHeading.textContent=info.canManage||info.sharedGallery?'ALLE MOMENTE EURER FEIER':'DEINE FOTOS AUF DIESEM GERÄT';
      const galleryDescription=document.querySelector('.gallery-header > p');
      if(galleryDescription)galleryDescription.textContent=info.readOnly
        ? `Downloadphase: Fotos sind bis ${new Date(info.retentionUntil).toLocaleDateString('de-DE')} abrufbar. Neue Uploads sind geschlossen.`
        : info.canManage?(info.sharedGallery?'Verwalte alle Fotos eurer Feier. Eure Gäste sehen alle freigegebenen Fotos.':'Verwalte alle Fotos eurer Feier. Gäste sehen jeweils ihre eigenen Uploads.'):info.sharedGallery?'Alle Fotos der Feier an einem Ort.':'Hier siehst du die Fotos, die du mit diesem Browser hochgeladen hast.';
      const emptyMessage=document.getElementById('empty-msg');
      if(emptyMessage)emptyMessage.textContent=info.canManage||info.sharedGallery?'Noch keine Fotos vorhanden.':'Du hast mit diesem Browser noch keine Fotos hochgeladen.';
      const downloadButton=document.getElementById('download-all-btn');
      if(downloadButton)downloadButton.textContent=info.canManage&&!guestPreview?'Alle Fotos als ZIP herunterladen':'Meine Fotos als ZIP herunterladen';
      const videoGreetingsLink=document.getElementById('video-greetings-link');
      if(videoGreetingsLink){
        videoGreetingsLink.hidden=!info.videoGreetings||info.readOnly;
        videoGreetingsLink.href=window.guestUrl(`/event/${encodeURIComponent(eventId)}/video-grussbox`);
      }
      // Vom Veranstalter ausgeschaltete Extras verschwinden für Gäste
      const guestbookTile=document.getElementById('guestbook-link');if(guestbookTile&&info.guestbook===false&&!info.canManage)guestbookTile.hidden=true;
      const gamesTile=document.getElementById('games-link');if(gamesTile&&info.photoTasks===false&&!info.canManage)gamesTile.hidden=true;
      const uploadLink=document.getElementById('upload-link');if(uploadLink)uploadLink.hidden=info.readOnly;
      for(const id of ['upload-trigger','camera-trigger']){const button=document.getElementById(id);if(button)button.hidden=info.readOnly;}
      const hint = document.getElementById('retention-hint');
      if (hint && info.expiresAt) hint.textContent = info.eventDate ? `Fotos sind bis zum ${new Date(info.retentionUntil).toLocaleDateString('de-DE')} verfügbar: 90 Tage ab Veranstaltungsdatum. Bitte vorher herunterladen; am Ablaufdatum werden sie automatisch gelöscht.` : `Der Albumzeitraum endet am ${new Date(info.expiresAt).toLocaleDateString('de-DE')}. Du kannst Fotos noch bis zum ${new Date(info.retentionUntil).toLocaleDateString('de-DE')} ansehen und herunterladen. Danach werden sie gelöscht.`;
      const link = document.getElementById('gallery-link');
      if (link) link.href = window.guestUrl(`/event/${encodeURIComponent(eventId)}/gallery`);
    };
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',update,{once:true});else update();
  };
  // Feier auf diesem Gerät merken: finalsnap.de zeigt sie später als „Zuletzt besuchte Feier“ (nur im Browser gespeichert)
  const rememberEvent = info => {
    if (!token || !eventId || guestPreview) return;
    try {
      const list = JSON.parse(localStorage.getItem('finalsnap_recent_events') || '[]').filter(item => item && item.id !== eventId && item.until > Date.now());
      const title = String((info.design && info.design.title) || info.title || 'Eure Feier').split('\n')[0].slice(0, 120);
      list.unshift({id: eventId, title, url: `${location.origin}/event/${encodeURIComponent(eventId)}?token=${encodeURIComponent(token)}`, until: Number(info.retentionUntil || info.expiresAt) || Date.now() + 90 * 86400000, visited: Date.now()});
      localStorage.setItem('finalsnap_recent_events', JSON.stringify(list.slice(0, 5)));
    } catch { /* privater Modus: dann eben ohne */ }
  };
  if (eventId) window.fetch(`/api/event/${encodeURIComponent(eventId)}/info`).then(res => res.ok?res.json():null).then(info => {if(info){applyEventInfo(info);rememberEvent(info);}}).catch(() => {});
  window.guestUrl = url => {
    const parsed = new URL(url, location.origin);
    if (token) parsed.searchParams.set('token', token);
    if (guestPreview && parsed.origin === location.origin && parsed.pathname.startsWith('/event/')) parsed.searchParams.set('ansicht', 'gast');
    return parsed.href;
  };
  const updateGuestBrand = () => {
    const brand = document.querySelector('.site-header .brand');
    if (!brand || !eventId) return;
    brand.href = window.guestUrl(`/event/${encodeURIComponent(eventId)}/upload`);
    brand.setAttribute('aria-label', 'Zur Gäste-Startseite');
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', updateGuestBrand, {once:true});
  else updateGuestBrand();
})();
