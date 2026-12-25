const {test,after}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const zlib=require('node:zlib');
const sharp=require('sharp');
const Stripe=require('stripe');
const {createApp}=require('../server');
const {openDatabase}=require('../db');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'event-platform-'));
const signing='whsec_local_test_only';
const signer=new Stripe('sk_test_local_test_only');
const eventDate=new Date(Date.now()+30*86400000).toISOString().slice(0,10);
let registrationIp=1;
let creations=0;
let simulatedUploadFreeBytes=10*1024**3;
const sessions=new Map();
const fake={webhooks:signer.webhooks,invoices:{retrieve:async id=>({id,status:'paid',amount_remaining:0,number:'TEST-001',invoice_pdf:'https://invoice.stripe.com/i/test-pdf'})},checkout:{sessions:{create:async(data,options)=>{
  creations++;const session={id:'cs_test_'+options.idempotencyKey,livemode:false,status:'open',payment_status:'unpaid',mode:data.mode,metadata:data.metadata,currency:'eur',amount_total:data.line_items[0].price_data.unit_amount,invoice:'in_test_'+creations,url:'https://checkout.stripe.com/test'};sessions.set(session.id,session);return session;
},retrieve:async id=>sessions.get(id),expire:async id=>{const session=sessions.get(id);session.status='expired';return session;}}}};
const sentMail=[];
let failNextContractConfirmation=false;
const app=createApp({invoicePdfFetcher:async()=>Buffer.from('%PDF-1.4 test invoice'),mailer:async message=>{if(message.subject.includes('Bestellbestätigung')&&failNextContractConfirmation){failNextContractConfirmation=false;throw new Error('temporary delivery failure');}sentMail.push(message);},DB_PATH:path.join(tmp,'events.db'),UPLOAD_DIR:path.join(tmp,'uploads'),BASE_URL:'http://localhost:3000',STRIPE_WEBHOOK_SECRET:signing,stripe:fake,MAX_EVENT_PHOTOS:2,TRUST_PROXY:'1',PAYMENT_ADMIN_EMAILS:'ops@example.com',uploadCapacityStatfs:()=>({bavail:simulatedUploadFreeBytes,bsize:1})});
const server=app.listen(0);
const origin=`http://127.0.0.1:${server.address().port}`;
after(()=>{server.close();app.locals.db.close();fs.rmSync(tmp,{recursive:true,force:true});});
async function request(url,{user,guest,body,method='GET',headers={},form}={}) {
  const res=await fetch(origin+url,{method,headers:{...(user?{Cookie:user.cookie,'X-CSRF-Token':user.csrf}:{}),...(guest?.cookie?{Cookie:guest.cookie}:{}),...(method!=='GET'?{Origin:'http://localhost:3000'}:{}),...(body?{'Content-Type':'application/json'}:{}),...headers},body:form || (body?JSON.stringify(body):undefined),redirect:'manual'});
  if(guest){const cookie=res.headers.get('set-cookie');if(cookie)guest.cookie=cookie.split(';')[0];}
  return {status:res.status,res,data:res.headers.get('content-type')?.includes('application/json')?await res.json():await res.arrayBuffer()};
}
function unzipEntries(buffer) {
  let end=buffer.length-22;while(end>=0&&buffer.readUInt32LE(end)!==0x06054b50)end--;
  assert.ok(end>=0,'ZIP end record exists');
  const entries=new Map();let central=buffer.readUInt32LE(end+16),count=buffer.readUInt16LE(end+10);
  for(let index=0;index<count;index++){
    assert.equal(buffer.readUInt32LE(central),0x02014b50);
    const method=buffer.readUInt16LE(central+10),compressedSize=buffer.readUInt32LE(central+20),nameLength=buffer.readUInt16LE(central+28),extraLength=buffer.readUInt16LE(central+30),commentLength=buffer.readUInt16LE(central+32),local=buffer.readUInt32LE(central+42);
    const name=buffer.subarray(central+46,central+46+nameLength).toString();
    const localNameLength=buffer.readUInt16LE(local+26),localExtraLength=buffer.readUInt16LE(local+28),start=local+30+localNameLength+localExtraLength;
    const compressed=buffer.subarray(start,start+compressedSize);
    entries.set(name,method===0?compressed:zlib.inflateRawSync(compressed));
    central+=46+nameLength+extraLength+commentLength;
  }
  return entries;
}
async function register(email,{verified=true}={}) {const r=await request('/api/auth/register',{method:'POST',headers:{'X-Forwarded-For':`192.0.2.${registrationIp++}`},body:{email,password:'a-good-long-password'}});assert.equal(r.status,200);if(verified)app.locals.db.prepare('UPDATE users SET email_verified_at=? WHERE id=?').run(Date.now(),r.data.user.id);return {cookie:r.res.headers.get('set-cookie').split(';')[0],csrf:r.data.csrf,id:r.data.user.id};}
async function webhook(session,{type='checkout.session.completed',id='evt_'+Math.random(),signature=true}={}) {
  const payload=JSON.stringify({id,type,livemode:false,data:{object:session}});
  const header=signature?signer.webhooks.generateTestHeaderString({payload,secret:signing}):'invalid';
  const res=await fetch(origin+'/api/stripe/webhook',{method:'POST',headers:{'Content-Type':'application/json','stripe-signature':header},body:payload});return res.status;
}
let user,other,paidSession,token,photo;
const guestA={},guestB={};
test('Registration, login, session, CSRF and protected dashboard',async()=>{
  const landing=await request('/');assert.equal(landing.status,200);
  const policy=landing.res.headers.get('content-security-policy');assert.match(policy,/script-src 'self'/);assert.doesNotMatch(policy,/script-src[^;]*unsafe-inline/);
  assert.match(Buffer.from(landing.data).toString(),/src="\/landing\.js"/);
  const landingHtml=Buffer.from(landing.data).toString();assert.match(landingHtml,/id="landing-menu-toggle"/);assert.match(landingHtml,/id="demo-add-photo"/);assert.match(landingHtml,/id="landing-hero-cta"/);assert.equal((landingHtml.match(/Stripe befindet sich aktuell im Testmodus/g)||[]).length,1);assert.match(landingHtml,/finalsnap-erklaervideo-web\.mp4/);assert.equal((await request("/animations/finalsnap-erklaervideo-web.mp4")).status,200);assert.doesNotMatch(landingHtml,/youtube/i);assert.match(landingHtml,/landing\.css/);assert.match(landingHtml,/id="plan-grid"/);assert.doesNotMatch(landingHtml,/id="experience-form"/);assert.match(landingHtml,/trustpilot\.com\/review\/finalsnap\.de/);assert.match(landingHtml,/instagram\.com\/finalsnap\.de/);assert.match(landingHtml,/tiktok\.com\/@finalsnap\.de/);assert.doesNotMatch(landingHtml,/widget\.trustpilot\.com/);assert.equal((await request('/reviews.js')).status,200);const rate=await fetch(origin+'/bewerten',{redirect:'manual'});assert.equal(rate.status,302);assert.equal(rate.headers.get('location'),'https://de.trustpilot.com/evaluate/finalsnap.de');assert.equal((await request('/landing.css')).status,200);assert.equal((await request('/landing-img/hero-handy.webp')).status,200);
  assert.match(landingHtml,/src="\/faq-videos\.js"/);assert.match(landingHtml,/href="\/fragen"/);assert.equal((await request('/faq-videos.js')).status,200);const faqPage=await request('/fragen');assert.equal(faqPage.status,200);const faqHtml=Buffer.from(faqPage.data).toString();assert.match(faqHtml,/"@type":"FAQPage"/);assert.equal((faqHtml.match(/class="lp-q-card"/g)||[]).length,31);assert.equal((await request('/fragen/wer-steckt-dahinter.mp4')).status,200);assert.equal((await request('/fragen/q24-was-kostet-finalsnap.webp')).status,200);assert.equal((await request('/fragen/..%2Fserver.js')).status,404);assert.equal((await request('/fragen/unbekannt.mp4')).status,404);const partnerSignup=Buffer.from((await request('/partner/anmelden')).data).toString();assert.equal((partnerSignup.match(/class="partner-video js-faq-video"/g)||[]).length,6);assert.match(partnerSignup,/src="\/faq-videos\.js"/);assert.doesNotMatch(partnerSignup,/drei[^<]{0,40}Buchungen/i);assert.equal((await request('/fragen/partner-p01-wer-kann-partner-werden.mp4')).status,200);
  const loginPage=Buffer.from((await request('/login')).data).toString();assert.match(loginPage,/finalsnap-logo\.webp/);assert.match(loginPage,/Zur Startseite/);assert.doesNotMatch(loginPage,/Mein Konto/);
  for(const file of ['landing.js','gallery-experience.js','success.js','gallery-init.js','account.js','admin.js','event-journey.js','event-wizard.js','guest-experience.js'])assert.equal((await request(`/${file}`)).status,200);
  assert.match(Buffer.from((await request('/account.js')).data).toString(),/Spam.?Ordner/i);
  assert.equal((await request('/dashboard')).status,302);
  user=await register('owner@example.com',{verified:false});other=await register('other@example.com');
  assert.equal((await request('/api/auth/me',{user})).data.emailVerified,false);
  assert.equal((await request('/dashboard',{user})).res.headers.get('location'),'/verify-email?required=1');
  assert.equal((await request('/api/events',{user})).status,403);
  assert.equal((await request('/api/auth/request-verification',{method:'POST',user})).status,200);
  const firstVerificationToken=sentMail.at(-1).text.match(/#([a-f0-9]{64})/)[1];
  assert.equal((await request('/api/auth/verify-email',{method:'POST',body:{token:firstVerificationToken}})).status,200);
  assert.equal((await request('/api/auth/me',{user})).data.emailVerified,true);
  assert.equal((await request('/api/auth/login',{method:'POST',body:{email:'owner@example.com',password:'wrong-password'}})).status,401);
  assert.equal((await request('/api/auth/login',{method:'POST',body:{email:'owner@example.com',password:'a-good-long-password'}})).status,200);
  assert.equal((await request('/api/events',{method:'POST',user:{...user,csrf:''},body:{}})).status,403);
  assert.equal((await request('/api/events',{method:'POST',user,headers:{Origin:'https://evil.example'},body:{}})).status,403);
  const dashboard=await request('/dashboard',{user});assert.equal(dashboard.status,200);const dashboardHtml=Buffer.from(dashboard.data).toString();assert.match(dashboardHtml,/id="create-event"/);assert.match(dashboardHtml,/Neue Feier anlegen/g);assert.match(dashboardHtml,/name="occasion"/);assert.match(dashboardHtml,/id="event-occasion"/);assert.match(dashboardHtml,/Schritt 1 von 4 · Dein Name/);const journeyScript=Buffer.from((await request('/event-journey.js')).data).toString();assert.match(journeyScript,/Bereit für eure Feier/);assert.match(journeyScript,/fs-guest-preview/);const pixelScript=await request('/meta-pixel.js');assert.equal(pixelScript.status,200);assert.match(Buffer.from(pixelScript.data).toString(),/CompleteRegistration|finalsnapMeta/);
});
test('Multiple events, ownership and pending payment gate',async()=>{
  for(const eventId of ['birthday','company'])assert.equal((await request('/api/events',{method:'POST',user,body:{eventId,title:'Test Event',eventDate,plan:'event',trial:false,...(eventId==='birthday'?{moderation:true,sharedGallery:false,occasion:'birthday',theme:'garden',accent:'#aabbcc'}:{occasion:'<script>',theme:'not-a-theme',accent:'url(javascript:alert(1))'})}})).status,201);
  const ownerEvents=(await request('/api/events',{user})).data.events;assert.equal(ownerEvents.length,2);assert.ok(ownerEvents.every(event=>event.guestbook_moderation===1));
  // New albums are shared galleries with video greetings on unless the organiser opts out.
  assert.equal(ownerEvents.find(event=>event.id==='company').guests_see_all,1);assert.equal(ownerEvents.find(event=>event.id==='company').video_greetings_enabled,1);assert.equal(ownerEvents.find(event=>event.id==='birthday').guests_see_all,0);
  assert.deepEqual(JSON.parse(ownerEvents.find(event=>event.id==='birthday').design_json),{occasion:'birthday',theme:'garden',accent:'#aabbcc',title:'Test Event',occasionLabel:'Geburtstag'});
  assert.deepEqual(JSON.parse(ownerEvents.find(event=>event.id==='company').design_json),{occasion:'other',theme:'afterglow',accent:'#efb85d',title:'Test Event',occasionLabel:'Feier'});
  assert.equal((await request('/api/events',{method:'POST',user:other,body:{eventId:'birthday',title:'Collision',eventDate,plan:'event'}})).status,409);
  assert.equal((await request('/event/birthday')).status,402);
  assert.equal((await request('/api/event/birthday/qr',{user})).status,402);
  assert.equal((await request('/api/checkout',{method:'POST',user:other,body:{termsAccepted:true,eventId:'birthday'}})).status,404);
});
test('Event preparation checklist flags are persisted when design is saved and QR is downloaded',async()=>{
  const account=await register('event-checklist@example.com');
  assert.equal((await request('/api/events',{method:'POST',user:account,body:{eventId:'checklist-event',title:'Mara & Jonas',eventDate,occasion:'wedding',theme:'garden',accent:'#aabbcc'}})).status,201);
  let event=(await request('/api/events',{user:account})).data.events[0];assert.equal(event.design_saved,0);assert.equal(event.qr_downloaded,0);
  assert.equal((await request('/api/event/checklist-event/design',{method:'PATCH',user:account,body:{design:{title:'Mara & Jonas',occasion:'wedding',theme:'garden',accent:'#aabbcc',font:'classic',customArtwork:true}}})).status,200);
  event=(await request('/api/events',{user:account})).data.events[0];assert.equal(event.design_saved,1);const design=(await request('/api/event/checklist-event/design',{user:account})).data.design;assert.equal(design.customArtwork,true);
  // Kartentexte und QR-Position werden gespeichert und bereinigt
  assert.equal((await request('/api/event/checklist-event/design',{method:'PATCH',user:account,body:{design:{title:'Mara & Jonas',occasion:'wedding',theme:'garden',accent:'#aabbcc',font:'classic',qrPosition:'lowerRight',cardText:{kicker:'UNSERE HOCHZEIT',invite:'Scannt den Code\nund teilt eure Fotos.',backInvite:'x'.repeat(500),evil:'nein'}}}})).status,200);
  const saved=(await request('/api/event/checklist-event/design',{user:account})).data.design;assert.equal(saved.qrPosition,'lowerRight');assert.equal(saved.cardText.kicker,'UNSERE HOCHZEIT');assert.equal(saved.cardText.invite,'Scannt den Code und teilt eure Fotos.');assert.equal(saved.cardText.backInvite.length,120);assert.equal(saved.cardText.evil,undefined);
  // Es gibt keine KI-Schnittstelle
  assert.equal((await request('/api/event/checklist-event/card-assistant',{method:'POST',user:account,body:{answers:{hosts:'x'}}})).status,404);
  assert.equal((await request('/card-studio.js')).status,200);
  const editor=Buffer.from((await request('/event/checklist-event/design',{user:account})).data).toString();assert.match(editor,/Wählt eure Vorlage/);assert.match(editor,/Album freischalten/);assert.match(editor,/finalsnap-logo\.webp/);assert.doesNotMatch(editor,/ϟ/);assert.match(editor,/card-studio\.js/);assert.match(editor,/card-templates\.js/);assert.match(editor,/qrOnlySvg/);assert.match(editor,/Eigenes Design hochladen/);assert.match(editor,/Prompt kopieren/);assert.match(editor,/Design entfernen/);assert.match(editor,/qrPlacement/);const templateScript=Buffer.from((await request('/card-templates.js')).data).toString();for(const name of ['Klassisch','Botanisch','Winterzauber','Mit eurem Foto'])assert.match(templateScript,new RegExp(name));const editorScript=Buffer.from((await request('/design-editor.js')).data).toString();assert.match(editorScript,/buchen=1/);
  assert.equal((await request('/api/event/checklist-event/design',{method:'PATCH',user:account,body:{design:{title:'Mara & Jonas',occasion:'wedding',theme:'midnight',accent:'#d3ad63',font:'palatino',cardTemplate:'nacht'}}})).status,200);
  let designInfo=(await request('/api/event/checklist-event/design',{user:account})).data;assert.equal(designInfo.design.cardTemplate,'nacht');assert.equal(typeof designInfo.event.status,'string');assert.equal(designInfo.event.priceCents,4990);
  assert.equal((await request('/api/event/checklist-event/design',{method:'PATCH',user:account,body:{design:{title:'Mara & Jonas',occasion:'wedding',theme:'midnight',accent:'#d3ad63',font:'palatino',cardTemplate:'<script>'}}})).status,200);
  designInfo=(await request('/api/event/checklist-event/design',{user:account})).data;assert.equal(designInfo.design.cardTemplate,'nacht');
  assert.equal((await request('/api/event/checklist-event/design',{method:'PATCH',user:account,body:{design:{title:'',occasion:'wedding',theme:'midnight',accent:'#d3ad63',font:'palatino',cardTemplate:'nacht'}}})).status,200);
  designInfo=(await request('/api/event/checklist-event/design',{user:account})).data;assert.equal(designInfo.design.title,'');assert.equal(designInfo.event.designSaved,true);
  assert.equal((await request('/api/event/checklist-event/design',{method:'PATCH',user:account,body:{design:{title:'Marcel & Hans\r\n  wir werden   endlich erwachsen \n\n\nZeile 3\nZeile 4',occasion:'birthday',theme:'midnight',accent:'#d3ad63',font:'palatino',customArtwork:true,qrPosition:'none'}}})).status,200);
  designInfo=(await request('/api/event/checklist-event/design',{user:account})).data;assert.equal(designInfo.design.title,'Marcel & Hans\nwir werden endlich erwachsen\nZeile 3');assert.equal(designInfo.design.qrPosition,'none');assert.equal(designInfo.design.customArtwork,true);
  assert.equal((await request('/api/event/checklist-event/design',{method:'PATCH',user:account,body:{design:{title:'x'.repeat(101),occasion:'birthday',theme:'midnight',accent:'#d3ad63',font:'palatino'}}})).status,400);
  const loggedOut=await request('/event/checklist-event/design',{headers:{Accept:'text/html'}});assert.equal(loggedOut.status,302);assert.equal(loggedOut.res.headers.get('location'),'/login?next=%2Fevent%2Fchecklist-event%2Fdesign');
  assert.equal((await request('/api/events',{headers:{Accept:'text/html'}})).status,401);
  const qr=await request('/api/event/checklist-event/qr',{user:account});assert.equal(qr.status,200);assert.match(qr.res.headers.get('content-type'),/image\/png/);
  event=(await request('/api/events',{user:account})).data.events[0];assert.equal(event.qr_downloaded,1);
});
test('Upcoming event operations list is visible only to verified administrators',async()=>{
  assert.equal((await request('/api/admin/upcoming-events')).status,401);
  assert.equal((await request('/api/admin/upcoming-events',{user})).status,403);
  const admin=await register('ops@example.com');app.locals.db.prepare('UPDATE users SET email_verified_at=? WHERE id=?').run(Date.now(),admin.id);
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(part=>[part.type,part.value]));
  const today=`${parts.year}-${parts.month}-${parts.day}`;
  app.locals.db.prepare("INSERT INTO events (id,title,event_date,status,created_at) VALUES ('ops-today','Feier heute',?,'paid',?)").run(today,Date.now());
  const page=await request('/ops/events',{user:admin});assert.equal(page.status,200);assert.match(Buffer.from(page.data).toString(),/Anstehende Feiern/);
  const list=await request('/api/admin/upcoming-events',{user:admin});assert.equal(list.status,200);assert.ok(list.data.events.some(event=>event.id==='ops-today'));assert.doesNotMatch(JSON.stringify(list.data),/email|guest_token|password_hash/);
});
test('Checkout idempotency, signature, unpaid/amount/live rejection and delayed payment',async()=>{
  for(let i=0;i<2;i++)assert.equal((await request('/api/checkout',{method:'POST',user,body:{termsAccepted:true,eventId:'birthday'}})).status,200);
  assert.equal(creations,1);paidSession=[...sessions.values()][0];
  assert.equal(await webhook(paidSession,{signature:false}),400);
  assert.equal(await webhook(paidSession),200);assert.equal(app.locals.db.prepare('SELECT status FROM events WHERE id=?').get('birthday').status,'pending');
  const paid={...paidSession,payment_status:'paid'};
  assert.equal(await webhook({...paid,amount_total:1}),500);
  assert.equal(await webhook({...paid,livemode:true}),500);
  failNextContractConfirmation=true;
  assert.equal(await webhook(paid,{type:'checkout.session.async_payment_succeeded',id:'evt_paid'}),200);
  const confirmation=app.locals.db.prepare('SELECT * FROM contract_confirmations WHERE payment_id=(SELECT id FROM payments WHERE event_id=?)').get('birthday');
  assert.equal(confirmation.status,'pending');assert.equal(confirmation.attempts,1);assert.ok(confirmation.recipient);
  await app.locals.flushContractConfirmations();
  const deliveredConfirmation=app.locals.db.prepare('SELECT * FROM contract_confirmations WHERE payment_id=?').get(confirmation.payment_id);
  assert.equal(deliveredConfirmation.status,'sent');assert.equal(deliveredConfirmation.attempts,2);assert.equal(deliveredConfirmation.recipient,'');
  const contractMail=sentMail.find(message=>message.subject.includes('Bestellbestätigung'));
  assert.ok(contractMail);assert.match(contractMail.text,/49,90 €/);assert.match(contractMail.text,/WIDERRUFSBELEHRUNG/i);assert.match(contractMail.text,/Muster-Widerrufsformular/);assert.match(contractMail.html,/Bestellung bestätigt/);assert.match(contractMail.text,/PDF-Rechnung und eine separate Zahlungsbestätigung sind als Dateien angehängt/);assert.equal(contractMail.attachments[0].name,'FinalSnap-Rechnung-TEST-001.pdf');assert.equal(Buffer.from(contractMail.attachments[0].content,'base64').toString(),'%PDF-1.4 test invoice');
  assert.equal(contractMail.attachments.length, 3);
  assert.equal(contractMail.attachments[2].name, 'FinalSnap-Checkliste.pdf');
  assert.deepEqual(Buffer.from(contractMail.attachments[2].content, 'base64'),
    fs.readFileSync(path.join(__dirname, '../assets/FinalSnap-Checkliste.pdf')));
  // The event starts in 30 days. The confirmation must show the purchased allowance.
  for (const body of [contractMail.text, contractMail.html]) {
    assert.match(body, /Matthias von FinalSnap/);
    assert.match(body, /FinalSnap-Checkliste im Anhang/);
    assert.ok(body.indexOf('Matthias von FinalSnap') < body.indexOf('Fotospeicher'));
    assert.match(body, /bis zu 25 GB/);
    assert.match(body, /in voller Auflösung/);
    assert.doesNotMatch(body, /250 MB|Originaldateien und Videos sind nicht enthalten/);
  }
  const expiry=app.locals.db.prepare('SELECT expires_at FROM events WHERE id=?').get('birthday').expires_at;
  assert.equal(await webhook(paid,{id:'evt_paid'}),200);assert.equal(await webhook(paid,{id:'evt_second'}),200);
  assert.equal(app.locals.db.prepare('SELECT expires_at FROM events WHERE id=?').get('birthday').expires_at,expiry);
  assert.equal((await request(`/api/checkout/${paid.id}`,{user:other})).status,404);
  token=app.locals.db.prepare('SELECT guest_token FROM events WHERE id=?').get('birthday').guest_token;
  assert.equal((await request('/event/birthday')).status,403);
  const guestLanding=await request(`/event/birthday?token=${token}`,{guest:guestA});
  assert.equal(guestLanding.status,200);
  assert.match(Buffer.from(guestLanding.data).toString(),/id="upload-trigger"/);
  const uploadPage=await request(`/event/birthday/upload?token=${token}`,{guest:guestA});
  assert.equal(uploadPage.status,200);
  assert.match(Buffer.from(uploadPage.data).toString(),/id="file-input"/);
  assert.equal((await request('/photographer.webp')).status,200);
  assert.equal((await request('/public/server.js')).status,404);assert.equal((await request('/server.js')).status,404);
  assert.equal((await request('/upload.html')).status,404);
});
async function upload(buffer,name='photo.jpg',guest=guestA) {const form=new FormData();form.append('photos',new Blob([buffer],{type:'image/jpeg'}),name);return request(`/api/event/birthday/upload?token=${token}`,{method:'POST',form,guest});}
test('Content validation, guest upload, moderation, protected files, QR, quota and ZIP',async()=>{
  const image=await sharp({create:{width:20,height:20,channels:3,background:'red'}}).jpeg().toBuffer();
  simulatedUploadFreeBytes=1024**3;
  const paused=await upload(image);assert.equal(paused.status,503);assert.match(paused.data.error,/temporäre Uploadspeicher/);
  assert.equal(fs.readdirSync(path.join(tmp,'uploads','.tmp')).length,0);
  simulatedUploadFreeBytes=10*1024**3;
  assert.equal((await upload(Buffer.from('<script>evil</script>'))).status,400);
  assert.equal((await upload(image)).status,200);
  assert.equal((await request(`/api/event/birthday/photos?token=${token}`,{guest:guestA})).data.photos.length,0);
  const stats=(await request('/api/events',{user})).data.events.find(e=>e.id==='birthday');
  assert.equal(stats.photoCount,1);assert.ok(stats.storageBytes>0);assert.equal(stats.storageLimitBytes,250*1024**2);
  assert.equal((await request('/api/events',{user:other})).data.events.length,0);
  photo=(await request('/api/event/birthday/photos?manage=1',{user})).data.photos[0];
  assert.equal((await request(photo.url)).status,403);
  assert.equal((await request(photo.url+`?token=${token}`,{guest:guestB})).status,404);
  assert.equal((await request(`/api/event/birthday/photos/${photo.id}`,{method:'PATCH',user:other,body:{approved:true}})).status,404);
  assert.equal((await request(`/api/event/birthday/photos/${photo.id}`,{method:'PATCH',user,body:{approved:true}})).status,200);
  assert.equal((await request(photo.url+`?token=${token}`,{guest:guestA})).status,200);
  const meta=await sharp(Buffer.from((await request(photo.url,{user})).data)).metadata();assert.equal(meta.exif,undefined);
  assert.equal((await request(`/api/event/birthday/download?token=${token}`,{guest:guestA})).status,200);
  assert.equal((await request(`/api/event/birthday/download?token=${token}`,{guest:guestB})).status,404);
  assert.equal((await request(`/api/event/birthday/photos?token=${token}`,{guest:guestA})).data.photos.length,1);
  assert.equal((await request(`/api/event/birthday/photos?token=${token}`,{guest:guestB})).data.photos.length,0);
  assert.equal((await request(`/api/event/birthday/info?token=${token}`,{guest:guestA})).data.photoCount,1);
  assert.equal((await request(`/api/event/birthday/info?token=${token}`,{guest:guestB})).data.photoCount,0);
  const qr=await request('/api/event/birthday/qr',{user});assert.equal(qr.status,200);assert.equal((await sharp(Buffer.from(qr.data)).metadata()).width,2000);assert.match(qr.res.headers.get('content-disposition'),/birthday-qr\.png/);
  const guestQr=await request(`/api/event/birthday/guest-qr.png?token=${token}`,{guest:guestA});assert.equal(guestQr.status,200);assert.equal((await sharp(Buffer.from(guestQr.data)).metadata()).width,520);
  assert.equal((await request('/api/event/birthday/guest-qr.png')).status,403);
  const svgQr=await request('/api/event/birthday/qr.svg',{user});assert.equal(svgQr.status,200);assert.match(Buffer.from(svgQr.data).toString(),/<svg[\s>]/);assert.match(svgQr.res.headers.get('content-disposition'),/birthday-qr\.svg/);
  const pdfQr=await request('/api/event/birthday/qr.pdf',{user});assert.equal(pdfQr.status,200);assert.equal(Buffer.from(pdfQr.data).subarray(0,5).toString(),'%PDF-');assert.match(pdfQr.res.headers.get('content-disposition'),/birthday-qr-10cm\.pdf/);
  assert.equal((await request('/api/event/birthday/qr.svg',{user:other})).status,404);
  const artwork=await sharp({create:{width:1600,height:1141,channels:4,background:'#d98258'}}).png().toBuffer(),printForm=new FormData();printForm.append('design',new Blob([artwork],{type:'image/png'}),'tent.png');
  const tentPdf=await request('/api/event/birthday/design-print.pdf?format=tent',{method:'POST',user,form:printForm});assert.equal(tentPdf.status,200);assert.equal(Buffer.from(tentPdf.data).subarray(0,5).toString(),'%PDF-');assert.match(tentPdf.res.headers.get('content-disposition'),/finalsnap-tent-birthday\.pdf/);
  const invalidForm=new FormData();invalidForm.append('design',new Blob([artwork],{type:'image/png'}),'tent.png');assert.equal((await request('/api/event/birthday/design-print.pdf?format=card',{method:'POST',user,form:invalidForm})).status,400);
  const unauthorizedForm=new FormData();unauthorizedForm.append('design',new Blob([artwork],{type:'image/png'}),'tent.png');assert.equal((await request('/api/event/birthday/design-print.pdf?format=tent',{method:'POST',user:other,form:unauthorizedForm})).status,404);
  const coverForm=new FormData();coverForm.append('cover',new Blob([artwork],{type:'image/png'}),'karte.png');assert.equal((await request('/api/event/birthday/design-cover',{method:'POST',user,form:coverForm})).status,200);
  assert.equal((await request('/api/event/birthday/design',{user})).data.design.hasCover,true);assert.equal((await request('/api/event/birthday/design-cover',{user})).status,200);
  assert.equal((await request('/api/event/birthday/design-cover',{method:'DELETE',user:other})).status,404);
  const removed=await request('/api/event/birthday/design-cover',{method:'DELETE',user});assert.equal(removed.status,200);assert.equal(removed.data.design.hasCover,false);assert.equal(removed.data.design.customArtwork,false);
  assert.equal((await request('/api/event/birthday/design-cover',{user})).status,404);
  assert.equal(app.locals.db.prepare('SELECT moderation FROM events WHERE id=?').get('company').moderation,0);
  assert.equal((await request('/api/event/birthday',{method:'PATCH',user,body:{moderation:false}})).status,200);
  assert.equal((await upload(image)).status,200);
  assert.equal((await request(`/api/event/birthday/photos?token=${token}`,{guest:guestA})).data.photos.length,2);
  assert.equal((await request(`/api/event/birthday/photos?token=${token}`,{guest:guestB})).data.photos.length,0);
  assert.equal((await upload(image)).status,200);
  assert.equal(fs.readdirSync(path.join(tmp,'uploads','.tmp')).length,0);
  assert.equal((await request(`/api/event/birthday/photos/${photo.id}`,{method:'DELETE',user})).status,200);
  assert.equal((await request(photo.url,{user})).status,404);
  assert.equal(fs.existsSync(path.join(tmp,'uploads','birthday',`${photo.id}.jpg`)),false);
  assert.equal(fs.existsSync(path.join(tmp,'uploads','birthday','original',`${photo.id}.jpg`)),false);
  assert.equal(fs.existsSync(path.join(tmp,'uploads','birthday','thumb',`${photo.id}.jpg`)),false);
});
test('Photo tasks: occasion defaults, organizer selection, own tasks and access',async()=>{
  const pool=require('../photo-tasks');
  assert.ok(pool.TASKS.length>=100);assert.equal(new Set(pool.TASKS.map(t=>t.id)).size,pool.TASKS.length);
  for(const occasion of pool.OCCASIONS)assert.ok(pool.poolFor(occasion).length>=30,occasion);
  const first=await request(`/api/event/birthday/photo-tasks?token=${token}`,{guest:guestA});assert.equal(first.status,200);assert.equal(first.data.tasks.length,12);
  assert.ok(first.data.tasks.some(t=>t.id.startsWith('b')));assert.ok(!first.data.tasks.some(t=>t.id.startsWith('w')));
  assert.deepEqual((await request(`/api/event/birthday/photo-tasks?token=${token}`,{guest:guestA})).data.tasks,first.data.tasks);
  assert.equal((await request('/api/event/birthday/photo-tasks')).status,403);
  assert.equal((await request('/api/event/birthday/photo-tasks/manage',{user:other})).status,404);
  assert.equal((await request('/api/event/birthday/photo-tasks',{method:'PUT',user:other,body:{selected:['a01']}})).status,404);
  assert.equal((await request('/event/birthday/fotoaufgaben',{user:other})).status,404);
  assert.equal((await request('/event/birthday/fotoaufgaben',{user})).status,200);
  assert.equal((await request('/photo-tasks-admin.js')).status,200);assert.equal((await request('/photo-tasks.css')).status,200);
  const manage=(await request('/api/event/birthday/photo-tasks/manage',{user})).data;
  assert.equal(manage.occasion,'birthday');assert.equal(manage.saved,false);assert.deepEqual(manage.selected,first.data.tasks.map(t=>t.id));
  assert.ok(manage.pool.some(t=>t.id==='b01'&&t.specific));assert.equal(manage.catalog.length,pool.TASKS.length);assert.deepEqual(manage.catalog.find(t=>t.id==='w01').for,['wedding']);assert.deepEqual(manage.catalog.find(t=>t.id==='a01').for,['all']);assert.ok(!manage.pool.some(t=>t.id==='w01'));
  assert.equal((await request('/api/event/birthday/photo-tasks',{method:'PUT',user,body:{selected:[],custom:[{title:'   '}]}})).status,400);
  const custom=Array.from({length:20},(_,i)=>({title:`Aufgabe ${i} `+'x'.repeat(80),text:'Erklärung\nmit Umbruch'}));
  const saved=await request('/api/event/birthday/photo-tasks',{method:'PUT',user,body:{selected:['b01','b01','zz99',42,'a05'],custom}});assert.equal(saved.status,200);
  assert.deepEqual(saved.data.selected,['b01','a05']);assert.equal(saved.data.custom.length,15);assert.equal(saved.data.custom[0].title.length,60);assert.equal(saved.data.custom[0].text,'Erklärung mit Umbruch');
  const guestView=(await request(`/api/event/birthday/photo-tasks?token=${token}`,{guest:guestA})).data.tasks;
  assert.equal(guestView.length,17);assert.equal(guestView[0].title,'Liegestütze!');assert.equal(guestView[2].id,'c1');
  assert.equal((await request('/api/event/birthday/photo-tasks/manage',{user})).data.saved,true);
});
test('Extras station: switches for guestbook, photo tasks and video greetings',async()=>{
  assert.equal((await request('/event/birthday/extras',{user:other})).status,404);
  assert.equal((await request('/event/birthday/extras',{user})).status,200);
  assert.equal((await request('/extras.js')).status,200);assert.equal((await request('/extras.css')).status,200);
  assert.equal((await request('/api/event/birthday/extras',{user:other})).status,404);
  assert.equal((await request('/api/event/birthday/extras',{method:'PATCH',user:other,body:{guestbook:false}})).status,404);
  const before=(await request('/api/event/birthday/extras',{user})).data;
  assert.equal(before.saved,false);assert.equal(before.guestbook.enabled,true);assert.equal(before.photoTasks.enabled,true);assert.ok(before.photoTasks.count>0);
  const off=await request('/api/event/birthday/extras',{method:'PATCH',user,body:{guestbook:false,photoTasks:false,guestbookModeration:false,videoGreetings:true}});
  assert.equal(off.status,200);assert.equal(off.data.saved,true);assert.equal(off.data.guestbook.enabled,false);assert.equal(off.data.guestbook.moderation,false);assert.equal(off.data.photoTasks.enabled,false);
  const info=(await request(`/api/event/birthday/info?token=${token}`,{guest:guestA})).data;assert.equal(info.guestbook,false);assert.equal(info.photoTasks,false);
  assert.equal((await request(`/api/event/birthday/photo-tasks?token=${token}`,{guest:guestA})).status,404);
  assert.equal((await request(`/api/event/birthday/guestbook?token=${token}`,{guest:guestA})).status,404);
  // POST-Sperre nicht hier prüfen: das Gästebuch-Limit (5 pro 15 Min.) braucht der folgende Test
  assert.equal((await request('/api/event/birthday/photo-tasks',{user})).status,200);
  const events=(await request('/api/events',{user})).data.events;assert.equal(events.find(e=>e.id==='birthday').extras_saved,1);
  const on=await request('/api/event/birthday/extras',{method:'PATCH',user,body:{guestbook:true,photoTasks:true,guestbookModeration:true}});
  assert.equal(on.data.guestbook.enabled,true);assert.equal(on.data.photoTasks.enabled,true);assert.equal(on.data.guestbook.moderation,true);
});
test('Guest page: album name, gallery frame and background photo',async()=>{
  const sharp=require('sharp');
  const bad=await request('/api/event/birthday/extras',{method:'PATCH',user,body:{title:'   '}});assert.equal(bad.status,400);
  assert.equal((await request('/api/event/birthday/extras',{method:'PATCH',user,body:{frame:'gold'}})).status,400);
  assert.equal((await request('/api/event/birthday/extras',{method:'PATCH',user:other,body:{title:'Fremd'}})).status,404);
  const named=await request('/api/event/birthday/extras',{method:'PATCH',user,body:{title:'Marcel & Hans\nwir werden endlich erwachsen',frame:'gallery'}});
  assert.equal(named.status,200);assert.equal(named.data.page.title,'Marcel & Hans\nwir werden endlich erwachsen');assert.equal(named.data.page.frame,'gallery');assert.equal(named.data.page.hasBackground,false);
  const events=(await request('/api/events',{user})).data.events;assert.equal(events.find(e=>e.id==='birthday').title,'Marcel & Hans – wir werden endlich erwachsen');
  const info=(await request(`/api/event/birthday/info?token=${token}`,{guest:guestA})).data;assert.equal(info.design.frame,'gallery');assert.equal(info.design.hasBackground,false);
  assert.equal((await request(`/api/event/birthday/design-background?token=${token}`,{guest:guestA})).status,404);
  const image=await sharp({create:{width:40,height:30,channels:3,background:'#336699'}}).jpeg().toBuffer();
  const form=new FormData();form.append('background',new Blob([image],{type:'image/jpeg'}),'bg.jpg');
  assert.equal((await request('/api/event/birthday/design-background',{method:'POST',user:other,form})).status,404);
  const form2=new FormData();form2.append('background',new Blob([image],{type:'image/jpeg'}),'bg.jpg');
  const uploaded=await request('/api/event/birthday/design-background',{method:'POST',user,form:form2});assert.equal(uploaded.status,200);assert.equal(uploaded.data.page.hasBackground,true);
  assert.equal((await request(`/api/event/birthday/design-background?token=${token}`,{guest:guestA})).status,200);
  const removed=await request('/api/event/birthday/design-background',{method:'DELETE',user});assert.equal(removed.status,200);assert.equal(removed.data.page.hasBackground,false);
  assert.equal((await request(`/api/event/birthday/design-background?token=${token}`,{guest:guestA})).status,404);
  await request('/api/event/birthday/extras',{method:'PATCH',user,body:{frame:'polaroid'}});
});
test('Shared gallery switch and friendly album pages',async()=>{
  const approved=(await request('/api/event/birthday/photos',{user})).data.photos.length;
  const mine=(await request(`/api/event/birthday/photos?token=${token}`,{guest:guestB})).data.photos.length;
  assert.ok(mine<=approved);
  assert.equal((await request('/api/event/birthday/extras',{method:'PATCH',user:other,body:{sharedGallery:true}})).status,404);
  const on=await request('/api/event/birthday/extras',{method:'PATCH',user,body:{sharedGallery:true}});assert.equal(on.status,200);assert.equal(on.data.page.sharedGallery,true);
  assert.equal((await request(`/api/event/birthday/info?token=${token}`,{guest:guestB})).data.sharedGallery,true);
  const shared=(await request(`/api/event/birthday/photos?token=${token}`,{guest:guestB})).data.photos;assert.equal(shared.length,approved);
  if(shared.length)assert.equal((await request(new URL(shared[0].thumbUrl,origin).pathname+new URL(shared[0].thumbUrl,origin).search+(shared[0].thumbUrl.includes('token=')?'':`${shared[0].thumbUrl.includes('?')?'&':'?'}token=${token}`),{guest:guestB})).status,200);
  if(shared.length)assert.equal((await request(`/api/event/birthday/download?token=${token}`,{guest:guestB})).status,404,'Gäste bekommen auch bei gemeinsamer Galerie keinen Komplett-Download');
  const off=await request('/api/event/birthday/extras',{method:'PATCH',user,body:{sharedGallery:false}});assert.equal(off.data.page.sharedGallery,false);
  assert.equal((await request(`/api/event/birthday/photos?token=${token}`,{guest:guestB})).data.photos.length,mine);
  const html={Accept:'text/html'};
  const noToken=await request('/event/birthday',{headers:html});assert.equal(noToken.status,403);assert.match(Buffer.from(noToken.data).toString(),/QR-Code/);
  const missing=await request('/event/gibt-es-nicht-xyz',{headers:html});assert.equal(missing.status,404);assert.match(Buffer.from(missing.data).toString(),/gibt es nicht/);
  assert.equal((await request('/api/event/gibt-es-nicht-xyz/info')).status,404);
});
test('Guestbook moderation, shared approved notes, ownership and feature pages',async()=>{
  assert.equal((await request(`/event/birthday/games?token=${token}`,{guest:guestA})).status,200);
  assert.equal((await request(`/event/birthday/guestbook?token=${token}`,{guest:guestA})).status,200);
  assert.equal((await request('/games.js')).status,200);
  assert.equal((await request('/guestbook.js')).status,200);
  let info=await request(`/api/event/birthday/info?token=${token}`,{guest:guestA});assert.equal(info.data.guestbookModeration,true);
  const created=await request(`/api/event/birthday/guestbook?token=${token}`,{method:'POST',guest:guestA,body:{name:'Alex',message:'Ein schöner Tag!'}});
  assert.equal(created.status,201);assert.equal(created.data.pending,true);
  assert.equal((await request(`/api/event/birthday/guestbook?token=${token}`,{guest:guestB})).data.entries.length,0);
  const ownerEntries=(await request('/api/event/birthday/guestbook',{user})).data.entries;assert.equal(ownerEntries.length,1);assert.equal(ownerEntries[0].approved,0);
  assert.equal((await request(`/api/event/birthday/guestbook/${ownerEntries[0].id}`,{method:'PATCH',user:other,body:{approved:true}})).status,404);
  assert.equal((await request(`/api/event/birthday/guestbook/${ownerEntries[0].id}`,{method:'PATCH',user,body:{approved:true}})).status,200);
  assert.equal((await request(`/api/event/birthday/guestbook?token=${token}`,{guest:guestB})).data.entries[0].message,'Ein schöner Tag!');
  assert.equal((await request('/api/event/birthday',{method:'PATCH',user,body:{guestbookModeration:false}})).status,200);
  const instant=await request(`/api/event/birthday/guestbook?token=${token}`,{method:'POST',guest:guestB,body:{name:'',message:'Danke an alle!'}});assert.equal(instant.data.pending,false);
  assert.equal((await request(`/api/event/birthday/guestbook?token=${token}`,{guest:guestA})).data.entries.length,2);
  assert.equal((await request(`/api/event/birthday/guestbook/${ownerEntries[0].id}`,{method:'PATCH',user,body:{approved:false}})).status,200);
  assert.equal((await request(`/api/event/birthday/guestbook?token=${token}`,{guest:guestA})).data.entries.length,1);
  assert.equal((await request(`/api/event/birthday/guestbook?token=${token}`,{method:'POST',guest:guestA,body:{name:'X'.repeat(41),message:'Zu lang'}})).status,400);
  assert.equal((await request(`/api/event/birthday/guestbook?token=${token}`,{method:'POST',guest:guestA,body:{name:'Alex',message:'x'.repeat(501)}})).status,400);
  assert.equal((await request(`/api/event/birthday/guestbook/${ownerEntries[0].id}`,{method:'DELETE',user})).status,200);
  assert.equal((await request(`/api/event/birthday/guestbook?token=${token}`,{method:'POST',guest:guestA,body:{name:'Alex',message:'Wird nach der Feier entfernt.'}})).status,201);
});
test('Rotating guest links, expiry and automatic deletion',async()=>{
  assert.equal((await request('/api/event/birthday/rotate-token',{method:'POST',user})).status,200);
  assert.equal((await request(`/event/birthday?token=${token}`)).status,403);
  const rotatedToken=app.locals.db.prepare('SELECT guest_token FROM events WHERE id=?').get('birthday').guest_token;
  app.locals.db.prepare('UPDATE events SET expires_at=? WHERE id=?').run(Date.now()-1,'birthday');
  const retained=await request(`/api/event/birthday/info?token=${rotatedToken}`,{guest:guestA});
  assert.equal(retained.status,402);
  const form=new FormData();form.append('photos',new Blob([await sharp({create:{width:10,height:10,channels:3,background:'green'}}).jpeg().toBuffer()],{type:'image/jpeg'}),'retention.jpg');
  assert.equal((await request(`/api/event/birthday/upload?token=${rotatedToken}`,{method:'POST',form,guest:guestA})).status,402);
  assert.equal((await request('/api/event/birthday/qr',{user})).status,402);
  app.locals.db.prepare('UPDATE events SET expires_at=? WHERE id=?').run(Date.now()-91*86400000,'birthday');
  app.locals.cleanup();assert.equal(fs.existsSync(path.join(tmp,'uploads','birthday')),false);
  assert.equal(app.locals.db.prepare('SELECT COUNT(*) n FROM photos').get().n,0);
  assert.equal(app.locals.db.prepare('SELECT COUNT(*) n FROM guestbook_entries WHERE event_id=?').get('birthday').n,0);
  assert.equal((await request(`/api/event/birthday/info?token=${rotatedToken}`,{guest:guestA})).status,402);
});
test('Live key blocked and old SQLite schema migrated without overwriting rows',()=>{
  assert.throws(()=>createApp({STRIPE_SECRET_KEY:'sk_live_forbidden'}),/Testschlüssel/);
  const Database=require('better-sqlite3');const filename=path.join(tmp,'legacy.db');const old=new Database(filename);
  old.exec("CREATE TABLE events (id TEXT PRIMARY KEY,email TEXT,plan TEXT,amount_cents INTEGER,stripe_session_id TEXT,status TEXT NOT NULL,created_at INTEGER NOT NULL,expires_at INTEGER); INSERT INTO events VALUES ('legacy','old@example.com','1m',1900,'cs_old','paid',1,9999999999999)");old.close();
  const migrated=openDatabase(filename);const e=migrated.prepare('SELECT * FROM events').get();assert.equal(e.status,'paid');assert.equal(e.stripe_session_id,'cs_old');assert.equal(e.owner_id,null);migrated.close();
});
test('Legacy import dry-run, backup, ownership, no overwrite and repeatability',async()=>{
  const {importLegacy}=require('../scripts/import-legacy');
  const dbPath=path.join(tmp,'import.db'),uploadRoot=path.join(tmp,'import-uploads');
  const db=openDatabase(dbPath);db.prepare('INSERT INTO users (id,email,password_hash,created_at) VALUES (?,?,?,?)').run('legacy-owner','legacy@example.com','unused',1);db.close();
  fs.mkdirSync(path.join(uploadRoot,'legacy-photo'),{recursive:true});
  const original=await sharp({create:{width:10,height:10,channels:3,background:'blue'}}).png().toBuffer();
  const file=path.join(uploadRoot,'legacy-photo','original.png');fs.writeFileSync(file,original);
  const args={dbPath,uploadRoot,eventId:'legacy-photo',ownerEmail:'legacy@example.com'};
  assert.equal((await importLegacy(args)).newPhotos,1);
  let check=openDatabase(dbPath);assert.equal(check.prepare('SELECT COUNT(*) n FROM events').get().n,0);check.close();
  await importLegacy({...args,apply:true});
  check=openDatabase(dbPath);assert.equal(check.prepare('SELECT status FROM events').get().status,'pending');assert.equal(check.prepare('SELECT approved FROM photos').get().approved,0);check.close();
  assert.deepEqual(fs.readFileSync(file),original);
  assert.equal((await importLegacy({...args,apply:true})).newPhotos,0);
  assert.ok(fs.readdirSync(tmp).some(name=>name.startsWith('import.db.before-import-')));
});
test('Sessions persist across application restart and logout invalidates them',async()=>{
  const second=createApp({DB_PATH:path.join(tmp,'events.db'),UPLOAD_DIR:path.join(tmp,'uploads'),BASE_URL:'http://localhost:3000'});
  const restarted=second.listen(0);
  try{
    const response=await fetch(`http://127.0.0.1:${restarted.address().port}/api/auth/me`,{headers:{Cookie:other.cookie}});
    assert.equal(response.status,200);
  }finally{restarted.close();second.locals.db.close();}
  assert.equal((await request('/api/auth/logout',{method:'POST',user:other})).status,200);
  assert.equal((await request('/api/auth/me',{user:other})).status,401);
});

test('Account deletion verifies password, removes albums and separates retained payment records',async()=>{
  const account=await register('delete-account@example.com');
  for(const eventId of ['delete-free','delete-open','delete-paid']) assert.equal((await request('/api/events',{method:'POST',user:account,body:{eventId,title:'Private Event',eventDate,plan:'event',trial:false}})).status,201);
  const openCheckout=await request('/api/checkout',{method:'POST',user:account,body:{termsAccepted:true,eventId:'delete-open'}});assert.equal(openCheckout.status,200);
  const openPaymentId=app.locals.db.prepare('SELECT id FROM payments WHERE event_id=?').get('delete-open').id;
  const openSessionId=app.locals.db.prepare('SELECT stripe_session_id FROM payments WHERE id=?').get(openPaymentId).stripe_session_id;
  app.locals.db.prepare("INSERT INTO payments (id,event_id,amount_cents,months,status) VALUES (?,?,?,?,?)").run('paid-record','delete-paid',4990,3,'paid');
  const photoFile=path.join(tmp,'uploads','delete-free','guest.jpg');fs.mkdirSync(path.dirname(photoFile),{recursive:true});fs.writeFileSync(photoFile,'guest photo');
  app.locals.db.prepare('INSERT INTO photos (id,event_id,filename,bytes,approved,created_at) VALUES (?,?,?,?,?,?)').run('delete-photo','delete-free','guest.jpg',11,1,Date.now());
  app.locals.db.prepare('INSERT INTO guestbook_entries (id,event_id,guest_name,message,approved,created_at) VALUES (?,?,?,?,?,?)').run('delete-entry','delete-free','Guest','A private message',1,Date.now());
  assert.equal((await request('/api/auth/account',{method:'DELETE',user:account,body:{password:'wrong-password',confirm:'KONTO LÖSCHEN'}})).status,401);
  assert.equal((await request('/api/auth/account',{method:'DELETE',user:account,body:{password:'a-good-long-password',confirm:'DELETE'}})).status,400);
  const deleted=await request('/api/auth/account',{method:'DELETE',user:account,body:{password:'a-good-long-password',confirm:'KONTO LÖSCHEN'}});assert.equal(deleted.status,200);assert.equal(deleted.data.deletedEvents,3);assert.equal(deleted.data.retainedPayments,1);
  assert.equal(sessions.get(openSessionId).status,'expired');
  assert.equal(app.locals.db.prepare('SELECT COUNT(*) n FROM users WHERE id=?').get(account.id).n,0);
  assert.equal(app.locals.db.prepare('SELECT COUNT(*) n FROM sessions WHERE user_id=?').get(account.id).n,0);
  assert.equal(app.locals.db.prepare('SELECT COUNT(*) n FROM photos WHERE event_id=?').get('delete-free').n,0);
  assert.equal(app.locals.db.prepare('SELECT COUNT(*) n FROM guestbook_entries WHERE event_id=?').get('delete-free').n,0);
  assert.equal(fs.existsSync(path.dirname(photoFile)),false);
  assert.equal(app.locals.db.prepare('SELECT COUNT(*) n FROM events WHERE owner_id=?').get(account.id).n,0);
  assert.equal(app.locals.db.prepare('SELECT COUNT(*) n FROM events WHERE id=?').get('delete-open').n,0);
  const retained=app.locals.db.prepare('SELECT * FROM events WHERE id=?').get('delete-paid');assert.equal(retained.owner_id,null);assert.equal(retained.email,null);assert.equal(retained.title,'Gelöschtes Album');assert.equal(retained.guest_token,null);
  assert.equal(app.locals.db.prepare('SELECT COUNT(*) n FROM payments WHERE event_id=?').get('delete-paid').n,1);
  assert.equal(app.locals.db.prepare('SELECT COUNT(*) n FROM payments WHERE event_id=?').get('delete-open').n,0);
  assert.equal((await request('/api/auth/me',{user:account})).status,401);
});

test('Free trial quota, compression, counters and upgrade preserve photos and guest link',async()=>{
  const trialUser=await register('trial@example.com');
  const created=await request('/api/events',{method:'POST',user:trialUser,body:{eventId:'trial-event',title:'Trial',eventDate,plan:'event'}});assert.equal(created.data.trial,true);
  let event=(await request('/api/events',{user:trialUser})).data.events[0];assert.equal(event.status,'trial');assert.equal(event.photoLimit,25);assert.ok(event.guestUrl);
  const trialToken=new URL(event.guestUrl).searchParams.get('token');
  const small=await sharp({create:{width:30,height:20,channels:3,background:'blue'}}).jpeg().toBuffer();
  const large=await sharp({create:{width:4000,height:3000,channels:3,background:'red'}}).jpeg().toBuffer();
  const send=async(n,buffer=small)=>{const form=new FormData();for(let i=0;i<n;i++)form.append('photos',new Blob([buffer],{type:'image/jpeg'}),'test.jpg');return request(`/api/event/trial-event/upload?token=${trialToken}`,{method:'POST',form});};
  assert.equal((await send(1,large)).status,200);
  const photoList=(await request('/api/event/trial-event/photos',{user:trialUser})).data.photos;
  const resized=await sharp(Buffer.from((await request(photoList[0].url,{user:trialUser})).data)).metadata();assert.equal(resized.width,2560);assert.equal(resized.height,1920);
  const thumb=await sharp(Buffer.from((await request(photoList[0].thumbUrl,{user:trialUser})).data)).metadata();assert.equal(thumb.width,480);assert.equal(thumb.height,360);
  const original=await request(photoList[0].downloadUrl,{user:trialUser});assert.equal(original.status,200);assert.deepEqual(Buffer.from(original.data),large);assert.match(original.res.headers.get('content-disposition'),/attachment/);
  const stored=app.locals.db.prepare('SELECT filename,bytes,original_bytes,display_filename,thumb_filename,original_filename FROM photos WHERE event_id=?').get('trial-event');assert.equal(stored.original_bytes,large.length);assert.equal(stored.filename,stored.display_filename);assert.match(stored.thumb_filename,/^thumb\//);assert.equal(stored.original_filename,'test.jpg');assert.ok(stored.bytes>stored.original_bytes);
  const zip=await request('/api/event/trial-event/download',{user:trialUser});assert.equal(zip.status,200);assert.equal(Buffer.from(zip.data).readUInt16LE(8),0,'JPEG ZIP entries use STORE to avoid wasting CPU on recompression');assert.deepEqual(unzipEntries(Buffer.from(zip.data)).get('test.jpg'),large);
  assert.equal((await send(10)).status,200);assert.equal((await send(10)).status,200);assert.equal((await send(4)).status,200);assert.equal((await send(1)).status,400);
  event=(await request('/api/events',{user:trialUser})).data.events[0];assert.equal(event.photoCount,25);assert.equal(event.upload_successes,4);assert.equal(event.upload_failures,1);
  assert.equal((await request('/api/event/trial-event/qr',{user:trialUser})).status,200);
  const second=await request('/api/events',{method:'POST',user:trialUser,body:{eventId:'second-trial',title:'Second',eventDate,plan:'event'}});assert.equal(second.data.trial,true);
  assert.equal((await request('/api/checkout',{method:'POST',user:trialUser,body:{termsAccepted:true,eventId:'trial-event'}})).status,200);
  const row=app.locals.db.prepare('SELECT stripe_session_id FROM payments WHERE event_id=?').get('trial-event');const session=sessions.get(row.stripe_session_id);session.payment_status='paid';
  assert.equal(await webhook(session),200);
  event=(await request('/api/events',{user:trialUser})).data.events.find(e=>e.id==='trial-event');assert.equal(event.status,'paid');assert.equal(event.photoCount,25);assert.equal(event.guest_token,trialToken);
  const storageStatus=await request('/api/storage',{user:trialUser});assert.equal(storageStatus.status,200);assert.equal(storageStatus.data.location,'server-disk');assert.equal(storageStatus.data.uploadDisk.minimumFreeBytes,2*1024**3);assert.equal(typeof storageStatus.data.uploadDisk.freeBytes,'number');assert.equal((await request('/api/storage')).status,401);
});

test('Email verification uses expiring single-use tokens without plaintext storage',async()=>{
 const u=await register('verify@example.com',{verified:false});
 assert.equal((await request('/api/auth/request-verification',{method:'POST',user:u})).status,200);
 const token=sentMail.at(-1).text.match(/#([a-f0-9]{64})/)[1];
 assert.equal(app.locals.db.prepare('SELECT 1 FROM email_verifications WHERE token_hash=?').get(token),undefined);
 assert.equal((await request('/api/auth/verify-email',{method:'POST',body:{token}})).status,200);
 assert.equal((await request('/api/auth/me',{user:u})).data.emailVerified,true);
 assert.equal((await request('/api/auth/verify-email',{method:'POST',body:{token}})).status,400);
 assert.equal((await request('/api/auth/request-verification',{method:'POST',user:u})).status,200);
 const expired=sentMail.at(-1).text.match(/#([a-f0-9]{64})/)[1];app.locals.db.prepare('UPDATE email_verifications SET expires_at=0 WHERE user_id=?').run(u.id);
 assert.equal((await request('/api/auth/verify-email',{method:'POST',body:{token:expired}})).status,400);
});

test('Login page retrieves CSRF for an existing browser session before signing in',async()=>{
 const vm=require('node:vm');const nodes=new Map();const get=id=>{if(!nodes.has(id))nodes.set(id,{value:id==='password'?'a-good-long-password':id==='email'?'test@example.com':'',hidden:true});return nodes.get(id);};
 const calls=[];const location={pathname:'/login',search:''};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../public/account.js'),'utf8'),{document:{getElementById:get,body:{classList:{toggle(){}}}},location,URLSearchParams,fetch:async(url,options)=>{calls.push({url,options});return {ok:true,json:async()=>url==='/api/auth/me'?{csrf:'existing-session-token'}:{}};}});
 await get('login-form').onsubmit({preventDefault(){}});
 assert.equal(calls[0].url,'/api/auth/me');assert.equal(calls[1].options.headers['X-CSRF-Token'],'existing-session-token');assert.equal(location.href,'/dashboard');
});
test('Password reset invalidates sessions, expires and cannot be reused',async()=>{
 const u=await register('reset@example.com');
 assert.equal((await request('/api/auth/forgot-password',{method:'POST',body:{email:'reset@example.com'}})).status,200);
 const token=sentMail.at(-1).text.match(/#([a-f0-9]{64})/)[1];
 assert.equal((await request('/api/auth/reset-password',{method:'POST',body:{token,password:'a-new-long-password'}})).status,200);
 assert.equal((await request('/api/auth/me',{user:u})).status,401);
 assert.equal((await request('/api/auth/reset-password',{method:'POST',body:{token,password:'a-new-long-password'}})).status,400);
 assert.equal((await request('/api/auth/login',{method:'POST',body:{email:'reset@example.com',password:'a-new-long-password'}})).status,200);
 await request('/api/auth/forgot-password',{method:'POST',body:{email:'reset@example.com'}});
 const expired=sentMail.at(-1).text.match(/#([a-f0-9]{64})/)[1];app.locals.db.prepare('UPDATE password_resets SET expires_at=0 WHERE user_id=?').run(u.id);
 assert.equal((await request('/api/auth/reset-password',{method:'POST',body:{token:expired,password:'another-long-password'}})).status,400);
});

test('Verification and password recovery pages serve their executable scripts',async()=>{
 for(const route of ['/verify-email','/forgot-password','/reset-password','/verify-email.js','/password-recovery.js'])assert.equal((await request(route)).status,200);
 for(const script of ['/verify-email.js','/password-recovery.js'])assert.match((await request(script)).res.headers.get('content-type'),/javascript/);
 assert.equal((await request('/server.js')).status,404);
});

test('Checkout rejects client-side plan and price changes and charges the stored quote',async()=>{
 const stranger=await register('packages-other@example.com');const u=await register('packages@example.com');assert.equal((await request('/register?plan=6m',{user:u})).res.headers.get('location'),'/dashboard?plan=6m');assert.equal((await request('/register?plan=invalid',{user:u})).res.headers.get('location'),'/dashboard');await request('/api/events',{method:'POST',user:u,body:{eventId:'package-test',title:'Packages',eventDate,plan:'event'}});
 assert.equal((await request('/api/checkout',{method:'POST',user:stranger,body:{termsAccepted:true,eventId:'package-test',plan:'6m'}})).status,404);
 assert.equal((await request('/api/checkout',{method:'POST',user:u,body:{termsAccepted:true,eventId:'package-test',plan:'wrong'}})).status,400);
 assert.equal((await request('/api/checkout',{method:'POST',user:u,body:{termsAccepted:true,eventId:'package-test',plan:'6m',amount_cents:1}})).status,409);
 assert.equal(app.locals.db.prepare('SELECT COUNT(*) n FROM payments WHERE event_id=?').get('package-test').n,0);
 assert.equal((await request('/api/checkout',{method:'POST',user:u,body:{termsAccepted:true,eventId:'package-test',plan:'event',amount_cents:1}})).status,200);
 const payment=app.locals.db.prepare('SELECT * FROM payments WHERE event_id=?').get('package-test');assert.equal(payment.amount_cents,4990);assert.equal(payment.months,3);
 assert.equal(sessions.get(payment.stripe_session_id).amount_total,4990);
 assert.equal((await request('/api/checkout',{method:'POST',user:u,body:{termsAccepted:true,eventId:'package-test',plan:'1m'}})).status,409);
 assert.equal((await request('/api/checkout',{method:'POST',user:u,body:{termsAccepted:true,eventId:'package-test',plan:'event'}})).status,200);
 const session=sessions.get(payment.stripe_session_id);session.payment_status='paid';assert.equal(await webhook(session),200);
 const event=(await request('/api/events',{user:u})).data.events[0];assert.equal(event.plan,'event');assert.equal(event.status,'paid');assert.equal(event.amount_cents,4990);assert.ok(event.expires_at>Date.now()+110*86400000);assert.ok(event.expires_at<Date.now()+130*86400000);
});
