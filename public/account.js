(() => {
  const TERMS_VERSION='2026-11-04-2';
  {const ref=new URLSearchParams(location.search).get('ref');if(ref&&/^[A-Za-z0-9-]{4,20}$/.test(ref))try{localStorage.setItem('finalsnap_ref',ref.toUpperCase());}catch{}}
  let csrf,reopenChooserFor=null;
  const message = document.getElementById('message');
  const navEvents=document.getElementById('account-nav-events');
  const navNew=document.getElementById('account-nav-new');
  const navAccount=document.getElementById('account-nav-account');
  const navPartners=document.getElementById('account-nav-partners');
  const sidebar=document.getElementById('account-sidebar');
  const menuToggle=document.getElementById('sidebar-toggle');
  const closeSidebar=()=>{sidebar?.classList.remove('is-open');menuToggle?.setAttribute('aria-expanded','false');};
  const setSection=(section)=>{document.getElementById('topbar-section').textContent=section;[navEvents,navNew,navAccount].forEach((link,index)=>{if(!link)return;if(['Übersicht','Neue Feier','Konto & Profil'][index]===section)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');});closeSidebar();};
  if(menuToggle?.addEventListener)menuToggle.addEventListener('click',()=>{const open=sidebar.classList.toggle('is-open');menuToggle.setAttribute('aria-expanded',String(open));});
  if(navEvents?.addEventListener)navEvents.addEventListener('click',async e=>{e.preventDefault();activeEvent=null;history.replaceState(null,'','/dashboard');document.getElementById('photo-manager').hidden=true;setSection('Übersicht');await load();document.getElementById('dashboard-overview').scrollIntoView({behavior:'smooth',block:'start'});});
  if(navNew?.addEventListener)navNew.addEventListener('click',async e=>{e.preventDefault();activeEvent=null;history.replaceState(null,'','/dashboard');setSection('Neue Feier');await load();const panel=document.querySelector('.create-panel');panel.open=true;panel.scrollIntoView({behavior:'smooth',block:'start'});});
  if(navAccount?.addEventListener)navAccount.addEventListener('click',e=>{e.preventDefault();setSection('Konto & Profil');const panel=document.getElementById('account-settings');panel.open=true;panel.scrollIntoView({behavior:'smooth',block:'start'});});
  for(const id of ['dashboard-new-event','list-new-event']){const action=document.getElementById(id);if(action?.addEventListener)action.addEventListener('click',()=>navNew?.click());}
  const report = error => {message.textContent = error.message;};
  async function api(url, method='GET', body) {
    if(method!=='GET'&&!csrf){const me=await fetch('/api/auth/me');if(me.ok)csrf=(await me.json()).csrf;}
    const res=await fetch(url,{method,headers:{'Content-Type':'application/json',...(csrf?{'X-CSRF-Token':csrf}:{})},...(body?{body:JSON.stringify(body)}:{})});
    const data=await res.json();
    if(!res.ok) throw new Error(data.error||'Anfrage fehlgeschlagen.');
    if(data.csrf) csrf=data.csrf;
    return data;
  }
  const login=document.getElementById('login-form');
  if(login) {
    const registering=location.pathname==='/register';
    document.body.classList.toggle('login-page', !registering);
    const selectedPlan=new URLSearchParams(location.search).get('plan');
    if(new URLSearchParams(location.search).get('deleted')==='1')message.textContent='Dein FinalSnap-Konto und deine Albumdaten wurden dauerhaft gelöscht. Die Bestätigung wird an deine hinterlegte E-Mail-Adresse gesendet. Sicherungskopien können gelöschte Daten noch bis zu 30 Tage enthalten; Foto-Versionen laufen spätestens nach sieben Tagen ab. Erforderliche Rechnungsdaten bleiben getrennt und gesetzlich vorgeschrieben aufbewahrt.';
    if(selectedPlan==='event'){document.getElementById('auth-description').textContent='Deine Paketauswahl wird übernommen. Jede neue Veranstaltung kannst du mit bis zu 25 Fotos kostenlos testen.';const switchLink=document.querySelector('#auth-switch a');if(switchLink)switchLink.href=`/${registering?'login':'register'}?plan=${encodeURIComponent(selectedPlan)}`;}
    const password=document.getElementById('password');
    const confirmation=document.getElementById('password-confirm');
    if(registering){
      document.getElementById('auth-eyebrow').textContent='DEIN ERSTES GEMEINSAMES ALBUM';
      document.getElementById('auth-title').textContent='Konto erstellen';
      document.getElementById('auth-description').textContent='Mit deinem Konto legst du Veranstaltungen an, erhältst den QR-Code und verwaltest alle Fotos.';
      document.getElementById('password-hint').hidden=false;
      document.getElementById('confirm-label').hidden=false;confirmation.required=true;
      password.autocomplete='new-password';password.placeholder='Mindestens 12 Zeichen';
      document.getElementById('auth-submit').textContent='Konto erstellen & Event anlegen';
      const switcher=document.getElementById('auth-switch');switcher.replaceChildren(document.createTextNode('Schon ein Konto? '));const a=document.createElement('a');a.href=selectedPlan==='event'?`/login?plan=${encodeURIComponent(selectedPlan)}`:'/login';a.textContent='Anmelden';switcher.append(a);
    }
    login.onsubmit=async e=>{
      e.preventDefault();
      if(registering && password.value!==confirmation.value){report(new Error('Die Passwörter stimmen nicht überein.'));confirmation.focus();return;}
      const button=document.getElementById('auth-submit');button.disabled=true;
      try{await api(`/api/auth/${registering?'register':'login'}`,'POST',{email:document.getElementById('email').value,password:password.value});if(registering)await window.finalsnapMeta?.track('CompleteRegistration',{content_name:'Veranstalterkonto',status:true});const event=new URLSearchParams(location.search).get('event');const next=new URLSearchParams(location.search).get('next');if(next&&/^\/(?:event\/[a-z0-9_-]+\/design|dashboard|ops\/(?:partners|payments|events|reviews|backups)|partner\/konto)(?:[?#]|$)/.test(next)){location.href=next;return;}location.href=event?`/dashboard?event=${encodeURIComponent(event)}`:selectedPlan==='event'?`/dashboard?plan=${encodeURIComponent(selectedPlan)}`:'/dashboard';}catch(err){report(err);button.disabled=false;}
    };return;
  }

  const element=(tag,text)=>{const el=document.createElement(tag);if(text)el.textContent=text;return el;};
  const button=(parent,label,action)=>{const el=element('button',label);el.className='secondary';el.onclick=()=>Promise.resolve(action()).catch(report);parent.append(el);return el;};
  const link=(parent,label,url)=>{const el=element('a',label);el.href=url;el.className='button secondary';parent.append(el);};
  const accountGreetingText=document.getElementById('account-greeting');
  let availablePlans={};
  let activeEvent=null;
  let displayName='';
  async function manage(event) {
    const section=document.getElementById('photo-manager');section.hidden=false;
    document.getElementById('manager-title').textContent=`Fotos: ${event.title}`;
    if(!section.dataset.opened){if(!section.closest('dialog'))section.scrollIntoView({behavior:'smooth',block:'start'});section.dataset.opened='1';}
    const {photos}=await api(`/api/event/${event.id}/photos?manage=1`);
    const list=document.getElementById('managed-photos');list.replaceChildren();
    if(!photos.length)list.textContent='Noch keine Fotos vorhanden.';
    const toolbar=element('div');toolbar.className='actions photo-toolbar';list.before(toolbar);document.querySelectorAll('.photo-toolbar').forEach(el=>{if(el!==toolbar)el.remove();});
    const selected=new Set();const counter=element('span','0 ausgewählt');counter.setAttribute('role','status');
    const all=button(toolbar,'Alle auswählen',()=>{const check=selected.size!==photos.length;list.querySelectorAll('input[type=checkbox]').forEach(box=>{box.checked=check;box.dispatchEvent(new Event('change'));});});
    toolbar.append(counter);
    const bulk=async(method,body)=>{if(!selected.size)return;if(method==='DELETE'&&!confirm(`${selected.size} ausgewählte Fotos endgültig löschen?`))return;toolbar.querySelectorAll('button').forEach(b=>b.disabled=true);try{for(const id of selected)await api(`/api/event/${event.id}/photos/${id}`,method,body);await load();}catch(err){await load();throw err;}};
    button(toolbar,'Auswahl freigeben',()=>bulk('PATCH',{approved:true}));button(toolbar,'Auswahl verbergen',()=>bulk('PATCH',{approved:false}));button(toolbar,'Auswahl löschen',()=>bulk('DELETE')).className='danger';
    for(const photo of photos) {
      const card=element('article'),img=element('img');img.src=photo.url;img.alt='Veranstaltungsfoto';img.loading='lazy';const choice=element('label','Auswählen');choice.className='check-label';const box=element('input');box.type='checkbox';box.setAttribute('aria-label','Foto auswählen');box.onchange=()=>{box.checked?selected.add(photo.id):selected.delete(photo.id);counter.textContent=`${selected.size} ausgewählt`;card.classList.toggle('selected',box.checked);};choice.prepend(box);card.append(choice,img,element('p',photo.approved?'Sichtbar für Gäste':'Wartet auf Freigabe'));card.lastChild.className='photo-state';
      button(card,photo.approved?'Freigabe zurücknehmen':'Freigeben',async()=>{await api(`/api/event/${event.id}/photos/${photo.id}`,'PATCH',{approved:!photo.approved});await manage(event);});
      button(card,'Foto löschen',async()=>{if(confirm('Dieses Foto endgültig löschen?')){await api(`/api/event/${event.id}/photos/${photo.id}`,'DELETE');await load();}});
      list.append(card);
    }
  }
  async function load() {
    const photoManager=document.getElementById('photo-manager');const photoSlot=document.getElementById('photo-manager-slot');if(photoManager&&photoSlot&&!photoSlot.contains(photoManager)){photoManager.hidden=true;photoSlot.append(photoManager);}
    const {events}=await api('/api/events');if(activeEvent&&!events.some(e=>e.id===activeEvent))activeEvent=null;document.querySelector('.create-panel').hidden=!!activeEvent;document.getElementById('dashboard-overview').hidden=!!activeEvent;document.getElementById('event-list-heading').hidden=!!activeEvent;document.querySelector('.event-list-section').classList.toggle('is-managing-event',!!activeEvent);if(activeEvent)setSection('Veranstaltung');else if(document.getElementById('topbar-section').textContent==='Veranstaltung')setSection('Übersicht');document.getElementById('metric-events').textContent=String(events.length);document.getElementById('metric-photos').textContent=String(events.reduce((sum,event)=>sum+(Number(event.photoCount)||0),0));const section=document.getElementById('events');section.replaceChildren();
    // Erster Besuch: nur Begrüßung und Assistent, keine leeren Zähler und doppelten Buttons
    const firstVisit=!events.length&&!activeEvent;
    document.querySelector('.dashboard-metrics').hidden=firstVisit;document.getElementById('dashboard-new-event').hidden=firstVisit;if(firstVisit)document.getElementById('event-list-heading').hidden=true;
    const welcomeTitle=document.querySelector('.dashboard-welcome h1');if(welcomeTitle?.firstChild?.nodeType===3)welcomeTitle.firstChild.textContent=firstVisit?'Willkommen':'Willkommen zurück';
    if(accountGreetingText)accountGreetingText.textContent=firstVisit?'Legt jetzt eure erste Feier an – in vier kurzen Schritten zu eurem Album.':'Hier findet ihr eure Feiern und verwaltet die gemeinsamen Fotoalben.';
    if(!events.length)document.querySelector('.create-panel').open=true;
    for(const event of events) {
      const card=element('article');card.className='event-card';const heading=element('div');heading.className='page-heading';const badge=element('span',event.paymentStatus==='disputed'?'Zahlungsstreitfall · Zugang vorerst aktiv':event.status==='refunded'&&event.paymentStatus==='disputed_lost'?'Streitfall verloren · Zugang beendet':event.status==='refunded'?'Erstattet · Zugang beendet':event.paymentStatus==='refunded'?'Erstattet · Zugang bis Ablaufdatum':event.readOnly?'Downloadphase':event.status==='trial'?'Kostenlos testen':event.status==='pilot'?'Geschlossener Praxistest':event.status==='paid'?(event.startsAt>Date.now()?'Start geplant':'Aktiv'):event.status==='pending'?'Zahlung offen':'Abgelaufen');badge.className='status-pill '+(event.status==='pending'||event.paymentStatus==='disputed'?'pending':'');heading.append(element('h2',event.title),badge);card.append(heading);if(activeEvent===event.id){const back=element('a','← Zur Veranstaltungsübersicht');back.href='/dashboard';back.className='button secondary event-back';back.onclick=e=>{e.preventDefault();activeEvent=null;history.replaceState(null,'','/dashboard');document.getElementById('photo-manager').hidden=true;load();};card.append(back);}card.append(element('p',`${event.event_date?`Feier am ${new Date(event.startsAt).toLocaleDateString('de-DE')}`:event.id}${event.expires_at?` · Online bis ${new Date(event.expires_at).toLocaleDateString('de-DE')}${event.retentionUntil&&event.retentionUntil!==event.expires_at?` · Downloads bis ${new Date(event.retentionUntil).toLocaleDateString('de-DE')}`:''}`:''}`));card.lastChild.className='event-meta';if(event.paymentStatus==='disputed')card.append(element('p','Der Zahlungsstreitfall wird geprüft. Der Albumzugang bleibt bis zur Entscheidung bestehen.'));if(event.status==='refunded')card.append(element('p',event.paymentStatus==='disputed_lost'?`Die Bank hat den Streitfall zu Gunsten des Karteninhabers entschieden; der Albumzugang wurde beendet. Fotos werden spätestens am ${new Date(event.retentionUntil||event.expires_at).toLocaleDateString('de-DE')} gemäß der Album-Aufbewahrungsfrist gelöscht.`:`Der Vollrefund ist bestätigt; der Gäste- und Veranstalterzugang wurde beendet. Die gespeicherten Fotos werden spätestens am ${new Date(event.retentionUntil||event.expires_at).toLocaleDateString('de-DE')} gemäß der Album-Aufbewahrungsfrist gelöscht.`));if(event.hasInvoice){const invoiceLink=element('a','Rechnung / Zahlungsbeleg öffnen');invoiceLink.href=`/api/event/${encodeURIComponent(event.id)}/invoice`;invoiceLink.target='_blank';invoiceLink.rel='noopener';invoiceLink.className='button secondary';card.append(invoiceLink);}
      const stats=element('p',event.photoLimit===null?`${(event.storageBytes/1024**3).toFixed(2)} GB von ${(event.storageLimitBytes/1024**3).toFixed(1)} GB Fotospeicher belegt · keine feste Fotoanzahl`:event.status==='pilot'?`${event.photoCount} von ${event.photoLimit} Fotos · ${(event.storageBytes/1024**2).toFixed(1)} MB belegt`:`${event.photoCount} von 25 Testfotos hochgeladen`);stats.id=`stats-${event.id}`;if(event.readOnly)card.append(element('p',`Die Uploadzeit ist beendet. Deine Fotos bleiben bis ${new Date(event.retentionUntil).toLocaleDateString('de-DE')} zum Ansehen und Herunterladen verfügbar; danach werden sie gelöscht.`));if(event.status==='pilot'&&!event.readOnly)card.append(element('p','Kostenloser Praxistest ohne Zahlung. Maßgeblich ist das angezeigte Ablaufdatum; bei Veranstaltungen mit Datum gibt es keine zusätzliche Downloadphase.'));if(event.status==='trial'&&!event.readOnly)card.append(element('p',`Bis zu 25 Fotos kostenlos testen – dafür ist keine Zahlung nötig. Das vollständige Paket startet am ${new Date(event.startsAt).toLocaleDateString('de-DE')}; ohne Buchung bleibt es beim Testkontingent.`));if(event.status==='paid'&&event.startsAt>Date.now())card.append(element('p',`Testmodus bis ${new Date(event.startsAt).toLocaleDateString('de-DE')}: bis zu 25 Fotos. Ab dem Veranstaltungsdatum gilt das vollständige Speicherpaket.`));card.append(stats);const meter=element('progress');meter.max=event.storageLimitBytes;meter.value=event.storageBytes;meter.setAttribute('aria-label','Belegter Fotospeicher');card.append(meter);
      const open=button(card,'Veranstaltung verwalten',()=>{activeEvent=event.id;history.replaceState(null,'',`/dashboard?event=${encodeURIComponent(event.id)}`);load();});open.className='primary event-open';
      if(event.customerType==='consumer'&&event.paymentConcludedAt){
        const withdrawal=element('details');withdrawal.className='event-delete-bar withdrawal-action';withdrawal.append(element('summary','Verbraucher-Widerruf'));
        if(event.withdrawalSubmittedAt){withdrawal.append(element('p',`Dein Widerruf ist am ${new Date(event.withdrawalSubmittedAt).toLocaleString('de-DE',{dateStyle:'long',timeStyle:'short'})} eingegangen.`));withdrawal.append(element('p',event.withdrawalConfirmationStatus==='sent'?'Die Eingangsbestätigung wurde an deine Konto-E-Mail gesandt.':'Die Eingangsbestätigung ist gespeichert; der E-Mail-Versand wird erneut versucht.'));}
        else {
          const prepare=button(withdrawal,'Vertrag widerrufen',()=>{prepare.hidden=true;form.hidden=false;name.focus();});prepare.className='primary withdrawal-start';
          const form=element('form');form.hidden=true;form.className='withdrawal-form';
          form.append(element('p',`Vertrag: FinalSnap Fotoalbum „${event.title}“ (${event.id}). Die Eingangsbestätigung geht an ${event.email}.`));
          const nameLabel=element('label','Vollständiger Name');const name=element('input');name.name='customerName';name.autocomplete='name';name.required=true;name.maxLength=160;nameLabel.append(name);form.append(nameLabel);
          const emailLabel=element('label');emailLabel.className='check-label';const emailConfirmed=element('input');emailConfirmed.type='checkbox';emailConfirmed.required=true;emailLabel.append(emailConfirmed,element('span',` Ich bestätige ${event.email} als E-Mail-Adresse für die Eingangsbestätigung.`));form.append(emailLabel);
          const submit=element('button','Widerruf bestätigen');submit.type='submit';submit.className='danger';form.append(submit);
          form.onsubmit=async e=>{e.preventDefault();submit.disabled=true;try{const result=await api(`/api/events/${encodeURIComponent(event.id)}/withdrawal`,'POST',{customerName:name.value,emailConfirmed:emailConfirmed.checked});message.textContent=result.message;await load();}catch(error){report(error);submit.disabled=false;}};
          withdrawal.append(form);
        }
        card.append(withdrawal);
      }
      const tabs=element('nav');tabs.className='event-tabs';tabs.setAttribute('aria-label','Veranstaltungsbereiche');card.append(tabs);
      const panels=[];
      const panelStore=element('div');panelStore.hidden=true;panelStore.className='event-panel-store';card.append(panelStore);
      // Paket C (15.12.2026): Bereiche erscheinen direkt unter den Reitern statt im Pop-up
      const AREAS=['uebersicht','fotos','qr','einstellungen'];
      const showPanel=async(index,scroll=true)=>{
        const photoManager=document.getElementById('photo-manager');const photoSlot=document.getElementById('photo-manager-slot');
        if(!panels[index])return;
        panels.forEach((panel,i)=>{if(i===index){if(i!==0)card.insertBefore(panel,panelStore);panel.hidden=false;}else{panel.hidden=true;if(i!==0)panelStore.append(panel);}});
        if(index===1){panels[1].after(photoManager);photoManager.hidden=false;photoManager.classList.add('is-inline');}else{photoManager.hidden=true;photoManager.classList.remove('is-inline');photoSlot.append(photoManager);}
        tabs.querySelectorAll('button').forEach((b,i)=>{b.setAttribute('aria-pressed',String(i===index));b.classList.toggle('is-active',i===index);});
        const url=new URL(location.href);if(index)url.searchParams.set('bereich',AREAS[index]);else url.searchParams.delete('bereich');history.replaceState(null,'',url.pathname+url.search);
        if(scroll)tabs.scrollIntoView({behavior:'smooth',block:'start'});
        if(index===1){await manage(event);panels[1].dispatchEvent(new CustomEvent('finalsnap:panel-open'));}
      };
      let chooser=null;
      if(['pending','trial'].includes(event.status)&&!event.readOnly){
        chooser=element('details');chooser.className='upgrade-panel';chooser.open=reopenChooserFor===event.id;if(chooser.open){reopenChooserFor=null;setTimeout(()=>chooser.scrollIntoView({behavior:'smooth',block:'start'}),120);}chooser.append(element('summary',`Paket & Buchung · Album buchen für ${new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}).format((event.priceCents||4990)/100)}`));
        chooser.append(element('p',`Kostenlos testen braucht keine Zahlung: Bis zu 25 Fotos könnt ihr schon jetzt hochladen. Der Endpreis beträgt ${new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}).format((event.priceCents||4990)/100)} inkl. 19 % USt. für Privat- und Geschäftskunden. ${event.stripeLive?'Du bezahlst einmalig über Stripe.':'„Testzahlung starten“ öffnet den Stripe-Testcheckout. Es wird kein echtes Geld eingezogen.'}`));
        const buyerLabel=element('label','Kauf als');const buyerType=element('select');for(const [value,label] of [['consumer','Privatkunde'],['business','Geschäftskunde']]){const option=element('option',label);option.value=value;buyerType.append(option);}buyerType.value=event.customerType||'consumer';buyerLabel.append(buyerType);chooser.append(buyerLabel);
        const termsLabel=element('label');termsLabel.className='check-label';const termsAcceptance=element('input');termsAcceptance.type='checkbox';termsAcceptance.checked=event.termsAccepted&&event.termsVersion===TERMS_VERSION;const termsText=document.createTextNode(' Ich habe die ');const termsLink=element('a','Leistungsbedingungen');termsLink.href='/bedingungen';termsLink.target='_blank';termsLink.rel='noopener';const termsCopy=element('span');termsCopy.append(termsText,termsLink,document.createTextNode(' gelesen und akzeptiere sie.'));termsLabel.append(termsAcceptance,termsCopy);
        const earlyStartRequired=!!event.startsAt&&event.startsAt<Date.now()+14*86400000;
        const earlyStartRequestLabel=element('label');earlyStartRequestLabel.className='check-label';const earlyStartRequest=element('input');earlyStartRequest.type='checkbox';earlyStartRequest.checked=event.earlyStartRequested;earlyStartRequestLabel.append(earlyStartRequest,element('span',' Ich verlange ausdrücklich, dass FinalSnap mit dem entgeltlichen Albumdienst vor Ablauf der 14-tägigen Widerrufsfrist beginnt, wenn mein Veranstaltungsdatum innerhalb dieser Frist liegt.'));
        const earlyStartAcknowledgementLabel=element('label');earlyStartAcknowledgementLabel.className='check-label';const earlyStartAcknowledgement=element('input');earlyStartAcknowledgement.type='checkbox';earlyStartAcknowledgement.checked=event.earlyStartAcknowledged;earlyStartAcknowledgementLabel.append(earlyStartAcknowledgement,element('span',' Ich bestätige, dass ich bei einem Widerruf angemessenen Wertersatz für bereits erbrachte Leistungen schulden kann und mein Widerrufsrecht erst mit vollständiger Erbringung des Dienstes erlischt.'));
        const withdrawalInfo=element('p');withdrawalInfo.className='small';withdrawalInfo.append(document.createTextNode('Widerrufsinformation: '));const withdrawalLink=element('a','Widerrufsrecht und Musterformular');withdrawalLink.href='/widerruf';withdrawalLink.target='_blank';withdrawalLink.rel='noopener';withdrawalInfo.append(withdrawalLink);
        const consentMessage=element('p');consentMessage.setAttribute('role','status');consentMessage.setAttribute('aria-live','polite');
        const updateEarlyStartVisibility=()=>{const visible=buyerType.value==='consumer'&&earlyStartRequired;earlyStartRequestLabel.hidden=!visible;earlyStartAcknowledgementLabel.hidden=!visible;withdrawalInfo.hidden=buyerType.value!=='consumer';};buyerType.addEventListener('change',updateEarlyStartVisibility);updateEarlyStartVisibility();
        chooser.append(termsLabel,earlyStartRequestLabel,earlyStartAcknowledgementLabel,withdrawalInfo,consentMessage);
        if(window.finalsnapReferral){const referralMount=element('div');chooser.append(referralMount);window.finalsnapReferral(referralMount,event,api,()=>{reopenChooserFor=event.id;load();});}
        const grid=element('div');grid.className='plan-grid';chooser.append(grid);
        for(const [key,plan] of Object.entries(availablePlans)){
          if(plan.legacy&&event.plan!==key)continue;
          const item=element('div');item.className='plan-card';const priceLabel=new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}).format((event.priceCents||plan.priceCents)/100);const priceLine=element('p',priceLabel);priceLine.className='plan-price';item.append(element('h3',plan.label),priceLine,element('p','inkl. 19 % USt. · Endpreis für Privat- und Geschäftskunden'),element('p',`Keine feste Fotoanzahl · bis zu ${plan.storageLimitGB.toLocaleString('de-DE',{maximumFractionDigits:1})} GB Fotospeicher. QR-Code, Gästebuch, Fotoaufgaben, Diashow und Downloads enthalten.`));
          const actionLabel=`${event.checkoutStarted&&event.plan===key?(event.stripeLive?'Zahlung fortsetzen':'Testzahlung fortsetzen'):(event.stripeLive?'Zur Zahlung':'Testzahlung starten')} · ${priceLabel} inkl. USt.`;const choose=button(item,actionLabel,async()=>{if(!termsAcceptance.checked){consentMessage.textContent='Bitte lies und akzeptiere vor der Bestellung die Leistungsbedingungen.';termsAcceptance.focus();return;}const needsConsent=buyerType.value==='consumer'&&earlyStartRequired;if(needsConsent&&(!earlyStartRequest.checked||!earlyStartAcknowledgement.checked)){consentMessage.textContent='Bitte bestätige beide Hinweise zum vorzeitigen Leistungsbeginn und Widerruf, bevor du fortfährst.';return;}choose.disabled=true;try{const data=await api('/api/checkout','POST',{eventId:event.id,plan:key,customerType:buyerType.value,termsAccepted:termsAcceptance.checked,earlyStartRequest:needsConsent&&earlyStartRequest.checked,earlyStartAcknowledged:needsConsent&&earlyStartAcknowledgement.checked});if(!data.url)throw new Error('Der Checkout hat keinen Link zurückgegeben. Bitte später erneut versuchen.');await window.finalsnapMeta?.track('InitiateCheckout',{value:(event.priceCents||plan.priceCents)/100,currency:'EUR',num_items:1,content_type:'product',content_ids:['album']});location.href=data.url;}finally{choose.disabled=false;}});choose.className='primary';choose.disabled=event.checkoutStarted&&event.plan!==key;grid.append(item);
        }
        if(event.checkoutStarted)chooser.append(element('p','Die begonnene Zahlung ist an dieses FinalSnap-Fotoalbum gebunden.'));
      }
      let summarySection=null;
      if(event.guestUrl) {
        summarySection=element('div');summarySection.className='event-section event-overview-panel';summarySection.append(element('h3','Euer Album auf einen Blick'));
        const summaryCopy=element('p',`${event.photoCount} ${event.photoCount===1?'Foto':'Fotos'} im Album · ${event.upload_successes} Uploads erfolgreich. Hier kannst du dein Album gestalten, den QR-Code teilen und die Freigabe verwalten.`);
        
        card.append(summarySection);
        // Dienstleister in der Nähe: vorerst ausgeblendet, kommt später als Premium-Option
        const photosSection=element('div');photosSection.className='event-section';photosSection.append(element('h3','Fotos & Live-Diashow'));card.append(photosSection);const photoActions=element('div');photoActions.className='actions';photosSection.append(photoActions);
        const accessSection=element('div');accessSection.className='event-section';accessSection.append(element('h3','QR-Code & Gästezugang'));card.append(accessSection);const accessActions=element('div');accessActions.className='actions';accessSection.append(accessActions);
        const settings=element('div');settings.className='event-section event-settings';settings.append(element('h3','Einstellungen'));card.append(settings);const settingsTop=element('div');settingsTop.className='setting-block';settings.append(settingsTop);const settingsStatus=element('p');settingsStatus.className='setting-status';settingsStatus.setAttribute('role','status');settingsTop.after(settingsStatus);if(event.readOnly)settingsTop.append(element('p','Die Uploadzeit ist beendet. Gäste können die vorhandenen Fotos noch bis zum Ende der Downloadphase ansehen.'));if(event.event_date&&event.startsAt>Date.now()){const dateBox=element('div');dateBox.className='setting-block';dateBox.append(element('h4','Datum der Feier'));settings.append(dateBox);const dateLabel=element('label','Neues Datum');const dateField=element('input');dateField.type='date';dateField.value=event.event_date;dateField.min=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Berlin'}).format(new Date());dateLabel.append(dateField);dateBox.append(dateLabel);button(dateBox,'Datum speichern',async()=>{await api(`/api/event/${event.id}`,'PATCH',{eventDate:dateField.value});message.textContent='Veranstaltungsdatum gespeichert. Der Albumzeitraum wurde angepasst.';await load();});}
        if(event.videoAvailable&&(event.video_greetings_enabled||Number(event.videoCount)>0)){
          const videoPanel=element('div');
          videoPanel.className='event-videos';
          videoPanel.append(element('h4','Videogrüße'));
          const videoList=element('div');
          const route=`/api/event/${encodeURIComponent(event.id)}/video-greetings`;
          const loadVideos=async()=>{
            const {videos}=await api(route);
            videoList.replaceChildren();
            if(!videos.length)videoList.append(element('p','Bisher sind keine Videogrüße angekommen.'));
            for(const item of videos){
              const card=element('div');
              const url=`${route}/${encodeURIComponent(item.id)}`;
              const player=element('video');
              player.className='event-video-player';
              player.controls=true;
              player.playsInline=true;
              player.preload='none';
              player.src=url;
              player.width=300;
              card.append(element('p',`Videogruß · ${Math.ceil(item.duration)} Sek. · ${new Date(item.created_at).toLocaleDateString('de-DE')}`),player);
              const actions=element('div');
              actions.className='actions';
              link(actions,'Herunterladen',url+'?download=1');
              button(actions,'Videogruß löschen',async()=>{
                if(!window.confirm('Diesen Videogruß löschen?'))return;
                await api(url,'DELETE');
                await loadVideos();
              });
              card.append(actions);
              videoList.append(card);
            }
          };
          videoPanel.append(videoList);
          photosSection.addEventListener('finalsnap:panel-open',()=>loadVideos().catch(report));
          photosSection.append(videoPanel);
        }
        panels.push(summarySection,photosSection,accessSection,settings);
        photosSection.hidden=true;accessSection.hidden=true;settings.hidden=true;panelStore.append(photosSection,accessSection,settings);
        ['Übersicht','Fotos','Gästezugang & QR','Einstellungen'].forEach((label,i)=>button(tabs,label,()=>showPanel(i)));
        link(photoActions,'Galerie öffnen',event.guestUrl.replace('?','/gallery?'));
        link(photoActions,'Live-Diashow',event.guestUrl.replace('?','/slideshow?'));
        if(Number(event.guestbook_enabled)!==0)link(photoActions,'Gästebuch lesen',`/event/${encodeURIComponent(event.id)}/guestbook`);
        link(accessActions,'Extras für eure Gäste',`/event/${encodeURIComponent(event.id)}/extras`);
        link(photoActions,'Alle Fotos herunterladen',`/api/event/${event.id}/download`);
        // Album teilen: Link für Mit-Gastgeber mit allen Fotos, Videogrüßen, Gästebuch und ZIP (widerrufbar)
        {
          const shareBox=element('div');shareBox.className='setting-block share-album';
          shareBox.append(element('h4','Album mit Gastgebern teilen'),element('p','Ihr habt die Feier für jemand anderen angelegt? Mit diesem Link sehen die Gastgeber alle freigegebenen Fotos, die Videogrüße und das Gästebuch und können alles als ZIP herunterladen. Nur für die Gastgeber gedacht, nicht für Gäste. Ihr könnt den Link jederzeit zurückziehen. Zum Schutz gehört zu jedem Link ein Passwort: Schickt Link und Passwort getrennt, z. B. den Link per WhatsApp und das Passwort per SMS oder Anruf.'));
          const shareBody=element('div');shareBox.append(shareBody);
          const shareRoute=`/api/event/${encodeURIComponent(event.id)}/share-link`;
          const renderShare=(url,password=event.sharePassword)=>{
            shareBody.replaceChildren();
            const actions=element('div');actions.className='actions';
            if(!url){
              button(actions,'Album-Link erstellen',async()=>{const data=await api(shareRoute,'POST');event.shareUrl=data.shareUrl;event.sharePassword=data.sharePassword;renderShare(data.shareUrl);});
              shareBody.append(actions);return;
            }
            const field=element('input');field.type='text';field.readOnly=true;field.value=url;field.setAttribute('aria-label','Album-Link für die Gastgeber');field.addEventListener('focus',()=>field.select());
            const status=element('p');status.className='setting-status';status.setAttribute('role','status');
            button(actions,'Link kopieren',async()=>{try{await navigator.clipboard.writeText(url);}catch{field.select();document.execCommand?.('copy');}status.textContent='Link kopiert. Schick ihn z. B. per WhatsApp an die Gastgeber.';});
            if(navigator.share)button(actions,'Teilen …',()=>navigator.share({title:event.title||'Euer Album',text:'Hier sind alle Fotos und Videogrüße eurer Feier:',url}).catch(()=>{}));
            link(actions,'Ansehen',url);
            const passwordBox=element('p');passwordBox.className='share-album__password';
            if(password){
              passwordBox.append(element('span','Passwort: '),element('strong',password));
              const copyPassword=button(actions,'Passwort kopieren',async()=>{try{await navigator.clipboard.writeText(password);}catch{}status.textContent='Passwort kopiert. Schickt es getrennt vom Link, z. B. per SMS oder sagt es am Telefon.';});
              actions.insertBefore(copyPassword,actions.children[1]||null);
            }else{
              passwordBox.textContent='Dieser Link hat noch kein Passwort. Erstellt einen neuen Link, dann bekommt er eines (der alte Link gilt danach nicht mehr).';
              button(actions,'Neuen Link mit Passwort',async()=>{if(!confirm('Neuen Link mit Passwort erstellen? Der bisherige Link gilt danach nicht mehr.'))return;const data=await api(shareRoute,'POST');event.shareUrl=data.shareUrl;event.sharePassword=data.sharePassword;renderShare(data.shareUrl);});
            }
            button(actions,'Link zurückziehen',async()=>{if(!confirm('Link zurückziehen? Wer den Link hat, kann das Album danach nicht mehr öffnen.'))return;await api(shareRoute,'DELETE');event.shareUrl=null;event.sharePassword=null;renderShare(null);}).className='danger';
            shareBody.append(field,passwordBox,actions,status);
          };
          renderShare(event.shareUrl);
          photoActions.after(shareBox);
        }
        if(!event.readOnly){
          const row=element('label');row.className='setting-switch';
          const text=element('span');text.append(element('strong','Fotos vorher prüfen'),element('small','Neue Fotos erscheinen erst im Album, wenn ihr sie freigegeben habt.'));
          const toggle=element('input');toggle.type='checkbox';toggle.checked=!!event.moderation;toggle.setAttribute('role','switch');
          const knob=element('span');knob.className='setting-switch__knob';knob.setAttribute('aria-hidden','true');
          row.append(text,toggle,knob);settingsTop.append(row);
          toggle.addEventListener('change',async()=>{toggle.disabled=true;try{await api(`/api/event/${event.id}`,'PATCH',{moderation:toggle.checked});event.moderation=toggle.checked?1:0;settingsStatus.textContent='Gespeichert.';document.dispatchEvent(new CustomEvent('finalsnap:event-changed',{detail:{event}}));}catch(error){toggle.checked=!toggle.checked;report(error);}finally{toggle.disabled=false;}});
        }
        const extrasHint=element('p');extrasHint.className='setting-note';extrasHint.append(document.createTextNode('Gästebuch, Fotoaufgaben und Videogrüße schaltet ihr unter '));const extrasLink=element('a','Extras für eure Gäste');extrasLink.href=`/event/${encodeURIComponent(event.id)}/extras`;extrasHint.append(extrasLink,document.createTextNode(' ein und aus.'));settingsTop.append(extrasHint);
        const linkBox=element('div');linkBox.className='setting-block';linkBox.append(element('h4','Gästelink erneuern'),element('p','Nur nötig, wenn der Link in falsche Hände geraten ist. Bisherige Links und gedruckte QR-Karten funktionieren danach nicht mehr.'));settings.append(linkBox);
        button(linkBox,'Neuen Gästelink erstellen',async()=>{if(confirm('Achtung: Alle bisherigen Gästelinks und bereits gedruckten QR-Karten funktionieren danach nicht mehr. Möchtest du trotzdem einen neuen Link erstellen?')){await api(`/api/event/${event.id}/rotate-token`,'POST');await load();}});
        // Noch nicht gebucht: Freischalten gut sichtbar ganz oben in der Übersicht, nicht nur unten bei „Paket & Buchung“
        if(chooser&&summarySection){
          const bookBar=element('div');bookBar.className='book-bar';
          const bookText=element('p');bookText.append(element('strong','Album freischalten'),element('span',event.priceCents?`${new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}).format(event.priceCents/100)} einmalig · kein Abo`:'Einmalig pro Feier · kein Abo'));
          const bookButton=element('button','Jetzt buchen');bookButton.type='button';bookButton.className='primary';
          bookButton.addEventListener('click',()=>{chooser.open=true;chooser.scrollIntoView({behavior:'smooth',block:'start'});});
          bookBar.append(bookText,bookButton);summarySection.prepend(bookBar);
        }
        document.dispatchEvent(new CustomEvent('finalsnap:event-rendered',{detail:{event,card,summarySection,accessSection,active:activeEvent===event.id}}));
      }
      const danger=element('details');danger.className='event-delete-bar';danger.append(element('summary','Veranstaltung entfernen'));card.append(danger);
      button(danger,'Event und Fotos endgültig löschen',async()=>{if(confirm('Event und alle Fotos endgültig löschen?')){await api(`/api/event/${event.id}`,'DELETE');document.getElementById('photo-manager').hidden=true;await load();}}).className='danger';
      if(chooser){chooser.classList.add('booking-panel');card.append(chooser);}
      section.append(card);
      if(activeEvent){card.hidden=event.id!==activeEvent;open.hidden=true;if(event.id===activeEvent){tabs.hidden=false;if(event.guestUrl&&summarySection){summarySection.hidden=false;photoManager.hidden=true;const area=AREAS.indexOf(new URLSearchParams(location.search).get('bereich')||'');showPanel(area>0?area:0,false).catch(report);}else photoManager.hidden=true;}}else{tabs.hidden=true;panels.forEach(panel=>panel.hidden=true);danger.hidden=true;}

    }
  }
  document.getElementById('close-manager').onclick=()=>{document.getElementById('photo-manager').hidden=true;};
  activeEvent=new URLSearchParams(location.search).get('event');
  // Aus dem Design-Editor: „Album freischalten“ öffnet direkt Paket & Buchung
  if(activeEvent&&new URLSearchParams(location.search).get('buchen')==='1')reopenChooserFor=activeEvent;
  document.getElementById('logout').onclick=()=>api('/api/auth/logout','POST').then(()=>location.href='/login').catch(report);
  const deleteAccountForm=document.getElementById('delete-account-form');
  deleteAccountForm.onsubmit=async e=>{
    e.preventDefault();
    if(document.getElementById('delete-account-confirm').value!=='KONTO LÖSCHEN'){report(new Error('Bitte „KONTO LÖSCHEN“ genau so eingeben.'));return;}
    const submit=deleteAccountForm.querySelector('button');submit.disabled=true;
    try{await api('/api/auth/account','DELETE',{password:document.getElementById('delete-account-password').value,confirm:'KONTO LÖSCHEN'});location.href='/login?deleted=1';}
    catch(err){report(err);submit.disabled=false;}
  };
  const eventIdInput=document.getElementById('event-id');
  const organizerNameInput=document.getElementById('organizer-name');
  const eventTitleInput=document.getElementById('title');
  const eventSteps=[...document.querySelectorAll('.event-step')];
  const eventStepLabel=document.getElementById('event-step-label');
  const eventStepProgress=document.getElementById('event-step-progress');
  const eventStepBack=document.getElementById('event-step-back');
  const eventStepNext=document.getElementById('event-step-next');
  const eventStepSubmit=document.getElementById('event-step-submit');
  const eventStepTitles=['Dein Name','Name der Veranstaltung','Veranstaltungsdatum','Freigabe und Paket'];
  let eventStepIndex=0, slugEdited=false;
  const renderEventStep=(reveal=false)=>{
    eventSteps.forEach((step,index)=>step.hidden=index!==eventStepIndex);
    // Nach „Weiter“/„Zurück“ die Überschrift des neuen Schritts ganz zeigen (nicht unter der Kopfleiste)
    if(reveal)requestAnimationFrame(()=>{const head=document.getElementById('event-step-label')||eventSteps[eventStepIndex];const top=head.getBoundingClientRect().top;if(top<90||top>window.innerHeight*0.6)window.scrollTo({top:Math.max(0,window.scrollY+top-90),behavior:'smooth'});});
    eventStepLabel.textContent=`Schritt ${eventStepIndex+1} von ${eventSteps.length} · ${eventStepTitles[eventStepIndex]}`;
    eventStepProgress.value=eventStepIndex+1;
    eventStepBack.hidden=eventStepIndex===0;
    eventStepNext.hidden=eventStepIndex===eventSteps.length-1;
    eventStepSubmit.hidden=eventStepIndex!==eventSteps.length-1;
  };
  const accountGreeting=document.getElementById('account-greeting');
  const showGreeting=()=>{document.getElementById('welcome-name').textContent=displayName?`, ${displayName}`:'';};
  eventStepBack.addEventListener('click',()=>{eventStepIndex=Math.max(0,eventStepIndex-1);renderEventStep(true);});
  eventStepNext.addEventListener('click',async()=>{
    const panel=eventSteps[eventStepIndex], invalid=[...panel.querySelectorAll('input,select')].find(input=>!input.checkValidity());
    if(invalid){invalid.reportValidity();return;}
    eventStepNext.disabled=true;
    const stepError=document.getElementById('event-step-error');
    if(stepError){stepError.hidden=true;stepError.textContent='';}
    try{
      if(eventStepIndex===0){try{const profile=await api('/api/auth/profile','PATCH',{displayName:organizerNameInput.value});displayName=profile.displayName;showGreeting();}catch(error){displayName=organizerNameInput.value.trim();showGreeting();report(error);if(stepError){stepError.textContent='Dein Name konnte gerade nicht gespeichert werden. Du kannst trotzdem mit der Einrichtung fortfahren.';stepError.hidden=false;}}}
      eventStepIndex=Math.min(eventSteps.length-1,eventStepIndex+1);renderEventStep(true);
    }catch(error){report(error);if(stepError){stepError.textContent=error.message||'Dein Name konnte gerade nicht gespeichert werden. Bitte versuche es erneut.';stepError.hidden=false;stepError.scrollIntoView({behavior:'smooth',block:'center'});}}
    finally{eventStepNext.disabled=false;}
  });
  eventTitleInput.addEventListener('input',()=>{if(!slugEdited)eventIdInput.value=normalizeEventId(eventTitleInput.value);});
  eventIdInput.addEventListener('input',()=>{slugEdited=true;});
  const normalizeEventId=value=>value.trim().toLowerCase().replace(/ä/g,'ae').replace(/ö/g,'oe').replace(/ü/g,'ue').replace(/ß/g,'ss').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9_-]+/g,'-').replace(/^[-_]+|[-_]+$/g,'');
  eventIdInput.addEventListener('blur',()=>{eventIdInput.value=normalizeEventId(eventIdInput.value);});
  renderEventStep();
  const eventDateInput=document.getElementById('event-date');
  const timelinePreview=document.getElementById('event-timeline-preview');
  const shiftDate=(value,months=0,days=0)=>{
    const [year,month,day]=value.split('-').map(Number);
    const monthStart=new Date(Date.UTC(year,month-1+months,1));
    const lastDay=new Date(Date.UTC(monthStart.getUTCFullYear(),monthStart.getUTCMonth()+1,0)).getUTCDate();
    const shifted=new Date(Date.UTC(monthStart.getUTCFullYear(),monthStart.getUTCMonth(),Math.min(day,lastDay)+days));
    return shifted.toISOString().slice(0,10);
  };
  const displayDate=value=>new Intl.DateTimeFormat('de-DE',{dateStyle:'long',timeZone:'UTC'}).format(new Date(`${value}T12:00:00Z`));
  const updateTimelinePreview=()=>{
    if(!timelinePreview)return;
    timelinePreview.replaceChildren(element('strong','So läuft euer Album'));
    if(!eventDateInput.value){timelinePreview.append(element('p','Wählt ein Datum, um den Ablauf zu sehen.'));return;}
    const start=eventDateInput.value,end=shiftDate(start,0,90),list=element('ul');
    list.append(element('li',`Vor der Feier: bis zu 25 kostenlose Testfotos.`));
    list.append(element('li',`Ab ${displayDate(start)}: Der Veranstaltungszeitraum beginnt; bei Buchung gilt das vollständige Speicherpaket.`));
    list.append(element('li',`Bis ${displayDate(end)}: Fotos hochladen, ansehen und herunterladen – 90 Tage ab Veranstaltungsdatum.`));
    list.append(element('li',`Am ${displayDate(end)} werden die Fotos automatisch gelöscht. Bitte vorher herunterladen.`));
    timelinePreview.append(list);
  };
  eventDateInput.addEventListener('input',updateTimelinePreview);
  eventDateInput.addEventListener('change',updateTimelinePreview);
  updateTimelinePreview();
  document.getElementById('event-form').onsubmit=async e=>{
    e.preventDefault();eventIdInput.value=normalizeEventId(eventIdInput.value);if(!/^[a-z0-9][a-z0-9_-]{2,63}$/.test(eventIdInput.value)){message.textContent='Bitte einen Kurznamen mit mindestens 3 Buchstaben oder Zahlen eingeben.';message.scrollIntoView({block:'center'});eventIdInput.focus();return;}try{const created=await api('/api/events','POST',{title:document.getElementById('title').value,eventId:document.getElementById('event-id').value,plan:'event',eventDate:document.getElementById('event-date').value,moderation:document.getElementById('moderation').checked,guestbookModeration:document.getElementById('guestbook-moderation').checked,occasion:document.getElementById('event-occasion')?.value||'',locationPostcode:document.getElementById('location-postcode')?.value.trim()||'',referralCode:window.finalsnapStoredReferral?.()||''});if(created.referralApplied)window.finalsnapClearReferral?.();activeEvent=created.eventId;history.replaceState(null,'',`/dashboard?event=${encodeURIComponent(activeEvent)}`);message.textContent='';e.target.reset();organizerNameInput.value=displayName;document.getElementById('guestbook-moderation').checked=true;slugEdited=false;eventStepIndex=displayName?1:0;renderEventStep();await load();message.scrollIntoView({block:'center',behavior:'smooth'});}catch(err){report(err);message.scrollIntoView({block:'center',behavior:'smooth'});}
  };
  (async()=>{
    try{const account=await api('/api/auth/me');displayName=account.user.displayName||'';if(navPartners)navPartners.hidden=!account.canManagePartners;if(displayName){organizerNameInput.value=displayName;eventStepIndex=1;renderEventStep();showGreeting();}if(account.emailDeliveryAvailable&&!account.emailVerified){const notice=element('div');notice.className='test-notice';notice.append(element('p','Bitte bestätige deine E-Mail-Adresse über den Link in deiner Mail.'));button(notice,'Bestätigungsmail erneut senden',async()=>{await api('/api/auth/request-verification','POST');message.textContent='Bestätigungsmail angefordert. Bitte auch im Spamordner nachsehen.';});document.getElementById('events').before(notice);}const storage=await api('/api/storage');if(storage.warning)message.textContent=storage.uploadsPaused?'Uploads sind wegen des knappen temporären Speichers vorübergehend pausiert. Bitte in einigen Minuten erneut versuchen.':'Der Speicher wird knapp. Bitte vor weiteren Uploads Speicherbelegung prüfen.';const plans=await api('/api/plans');availablePlans=plans;const dateInput=document.getElementById('event-date');const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Berlin'}).format(new Date());dateInput.min=today;const maxDate=new Date(`${today}T12:00:00Z`);maxDate.setUTCMonth(maxDate.getUTCMonth()+24);dateInput.max=maxDate.toISOString().slice(0,10);if(new URLSearchParams(location.search).get('plan')==='event')document.querySelector('.create-panel').open=true;await load();}catch(err){report(err);}
  })();
})();
