// Kompletter Partner-Ablauf wie im echten Betrieb: Anmeldung -> Freigabe -> Paar kommt über ?ref-Link
// -> 10 € Rabatt aufs erste Album -> Stripe-Webhook "bezahlt" -> nach 3 Empfehlungen ein Gratis-Album für den Partner.
const {test,after}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const Stripe=require('stripe');
const {createApp}=require('../server');

const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'finalsnap-partner-journey-'));
const signing='whsec_partner_journey';
const signer=new Stripe('sk_test_partner_journey');
const sessions=new Map(),mails=[];
let created=0;
const stripe={webhooks:signer.webhooks,checkout:{sessions:{
  create:async data=>{created++;const s={id:`cs_test_pj_${created}`,livemode:false,status:'open',payment_status:'unpaid',mode:data.mode,metadata:data.metadata,currency:'eur',amount_total:data.line_items[0].price_data.unit_amount,payment_intent:`pi_pj_${created}`,url:'https://checkout.stripe.com/test'};sessions.set(s.id,s);return s;},
  retrieve:async id=>sessions.get(id),expire:async id=>{const s=sessions.get(id);s.status='expired';return s;}
}}};
const app=createApp({DB_PATH:path.join(tmp,'events.db'),UPLOAD_DIR:path.join(tmp,'uploads'),BASE_URL:'http://localhost:3000',STRIPE_WEBHOOK_SECRET:signing,PAYMENT_ADMIN_EMAILS:'admin@finalsnap.test',stripe,mailer:async m=>{mails.push(m);}});
const db=app.locals.db;
const server=app.listen(0),origin=`http://127.0.0.1:${server.address().port}`;
after(()=>{server.close();db.close();fs.rmSync(tmp,{recursive:true,force:true});});
async function request(url,{user,method='GET',body,form}={}){
  const res=await fetch(origin+url,{method,redirect:'manual',headers:{...(user?{Cookie:user.cookie,'X-CSRF-Token':user.csrf}:{}),...(method!=='GET'?{Origin:'http://localhost:3000'}:{}),...(body?{'Content-Type':'application/json'}:{})},body:form||(body?JSON.stringify(body):undefined)});
  return {status:res.status,data:res.headers.get('content-type')?.includes('json')?await res.json():await res.text()};
}
async function register(email){
  const res=await fetch(origin+'/api/auth/register',{method:'POST',headers:{Origin:'http://localhost:3000','Content-Type':'application/json'},body:JSON.stringify({email,password:'a-long-test-password'})});
  const data=await res.json();assert.equal(res.status,200);
  db.prepare('UPDATE users SET email_verified_at=? WHERE id=?').run(Date.now(),data.user.id);
  return {cookie:res.headers.get('set-cookie').split(';')[0],csrf:data.csrf};
}
async function webhook(type,object,id){
  const payload=JSON.stringify({id,type,livemode:false,data:{object}});
  const res=await fetch(origin+'/api/stripe/webhook',{method:'POST',headers:{'stripe-signature':signer.webhooks.generateTestHeaderString({payload,secret:signing}),'Content-Type':'application/json'},body:payload});
  return res.status;
}
const eventDate=new Date(Date.now()+60*86400000).toISOString().slice(0,10);
async function bookAlbum(user,eventId,referralCode){
  assert.equal((await request('/api/events',{user,method:'POST',body:{eventId,title:'Hochzeit',eventDate,referralCode}})).status,201);
  const checkout=await request('/api/checkout',{user,method:'POST',body:{termsAccepted:true,eventId,customerType:'consumer'}});
  assert.equal(checkout.status,200,JSON.stringify(checkout.data));
  const payment=db.prepare('SELECT * FROM payments WHERE event_id=?').get(eventId);
  const session=sessions.get(payment.stripe_session_id);
  Object.assign(session,{status:'complete',payment_status:'paid'});
  assert.equal(await webhook('checkout.session.completed',session,`evt_${session.id}`),200);
  return {payment:db.prepare('SELECT * FROM payments WHERE event_id=?').get(eventId),session};
}

test('Partner-Ablauf von der Anmeldung bis zum Gratis-Album',async()=>{
  const admin=await register('admin@finalsnap.test');
  // 1. Anmeldung
  const form=new FormData();
  for(const [k,v] of Object.entries({company:'Studio Sonnenschein',category:'photographer',contactName:'Lea Licht',email:'lea@studio.test',postcode:'33330',city:'Gütersloh',consent:'true'}))form.set(k,v);
  assert.equal((await request('/api/partners/signup',{method:'POST',form})).status,201);
  assert.ok(mails.some(m=>m.to==='admin@finalsnap.test'&&/Studio Sonnenschein/.test(m.subject)),'Admin wird informiert');
  assert.ok(mails.some(m=>m.to==='lea@studio.test'&&/Anmeldung/.test(m.subject)),'Partner bekommt eine Eingangsbestätigung');
  // 2. Freigabe mit Code
  const partner=(await request('/api/admin/partners',{user:admin})).data.partners[0];
  assert.equal((await request(`/api/admin/partners/${partner.id}`,{user:admin,method:'PATCH',body:{status:'approved',referralCode:'SONNE10'}})).status,200);
  const welcome=mails.find(m=>m.to==='lea@studio.test'&&/freigeschaltet/.test(m.subject));
  assert.ok(welcome.text.includes('SONNE10')&&welcome.text.includes('/?ref=SONNE10')&&welcome.text.includes('10,00 €')&&/je 3 Paare/.test(welcome.text));
  assert.ok(!/Provision|Auszahlung/.test(welcome.text));
  // 3. Startseite erkennt den Code
  const lookup=await request('/api/partners/code/sonne10');
  assert.equal(lookup.status,200);assert.equal(lookup.data.company,'Studio Sonnenschein');assert.equal(lookup.data.priceCents,3990);
  assert.equal(lookup.data.email,undefined);
  assert.equal((await request('/api/partners/code/GIBTSNICHT')).status,404);
  // 4. Der Partner selbst spart auf sein erstes eigenes Album; zählt nicht als Empfehlung
  const lea=await register('lea@studio.test');
  assert.equal((await bookAlbum(lea,'lea-eigen','SONNE10')).payment.amount_cents,3990);
  assert.ok(!mails.some(m=>m.to==='lea@studio.test'&&/gebucht/.test(m.subject)),'eigene Buchung löst keine Empfehlungs-Mail aus');
  // 5. Paar bucht mit Code: 39,90 €
  const couple=await register('paar@example.test');
  const {payment}=await bookAlbum(couple,'hochzeit-sonne','SONNE10');
  assert.equal(payment.amount_cents,3990);assert.equal(payment.status,'paid');
  const thanks=mails.find(m=>m.to==='lea@studio.test'&&/gebucht/.test(m.subject));
  assert.ok(thanks&&/Noch 2 Empfehlungen/.test(thanks.text));
  assert.ok(!thanks.text.includes('paar@example.test'),'keine Daten des Paares');
  // Webhook doppelt zugestellt: keine zweite Mail
  assert.equal(await webhook('checkout.session.completed',sessions.get(payment.stripe_session_id),`evt_dup_${payment.id}`),200);
  assert.equal(mails.filter(m=>/gebucht/.test(m.subject||'')).length,1);
  // Rabatt nur aufs erste Album: zweites Album desselben Paares kostet voll
  const second=await request('/api/events',{user:couple,method:'POST',body:{eventId:'paar-zweites',title:'Geburtstag',eventDate,referralCode:'SONNE10'}});assert.equal(second.status,201);assert.equal(second.data.referralApplied,false);
  assert.equal((await request('/api/events',{user:couple})).data.events.find(e=>e.id==='paar-zweites').priceCents,4990);
  assert.equal((await request('/api/event/paar-zweites/referral',{user:couple,method:'POST',body:{code:'SONNE10'}})).status,409);
  // 6. Zwei weitere Paare -> Gratis-Album verdient
  await bookAlbum(await register('paar2@example.test'),'hochzeit-zwei','SONNE10');
  await bookAlbum(await register('paar3@example.test'),'hochzeit-drei','SONNE10');
  assert.ok(mails.some(m=>m.to==='lea@studio.test'&&/ein Gratis-Album gut/.test(m.text)));
  let stats=(await request('/api/admin/partners',{user:admin})).data.partners[0];
  assert.equal(stats.successful,3);assert.equal(stats.freeAlbumsEarned,1);assert.equal(stats.freeAlbumsAvailable,1);
  assert.ok(stats.bookings.find(b=>b.eventId==='lea-eigen').own);
  // 7. Gratis-Album einlösen (z. B. für ein Paar, dem Lea es schenkt)
  const gift=await register('geschenk@example.test');
  assert.equal((await request('/api/events',{user:gift,method:'POST',body:{eventId:'geschenk-album',title:'Hochzeit',eventDate}})).status,201);
  assert.equal((await request(`/api/admin/partners/${partner.id}/rewards`,{user:gift,method:'POST',body:{eventId:'geschenk-album'}})).status,403);
  assert.equal((await request(`/api/admin/partners/${partner.id}/rewards`,{user:admin,method:'POST',body:{eventId:'gibt-es-nicht'}})).status,404);
  assert.equal((await request(`/api/admin/partners/${partner.id}/rewards`,{user:admin,method:'POST',body:{eventId:'hochzeit-drei'}})).status,409,'schon bezahlt');
  assert.equal((await request(`/api/admin/partners/${partner.id}/rewards`,{user:admin,method:'POST',body:{eventId:'geschenk-album'}})).status,201);
  const giftEvent=db.prepare('SELECT status,amount_cents,expires_at FROM events WHERE id=?').get('geschenk-album');
  assert.equal(giftEvent.status,'paid');assert.equal(giftEvent.amount_cents,0);assert.ok(giftEvent.expires_at>Date.now()+60*86400000);
  assert.ok(mails.some(m=>m.to==='lea@studio.test'&&/Gratis-Album ist freigeschaltet/.test(m.subject)));
  stats=(await request('/api/admin/partners',{user:admin})).data.partners[0];
  assert.equal(stats.freeAlbumsAvailable,0);assert.equal(stats.rewards.length,1);
  assert.equal((await request(`/api/admin/partners/${partner.id}/rewards`,{user:admin,method:'POST',body:{eventId:'paar-zweites'}})).status,409,'kein weiteres verfügbar');
  // Das Geschenk-Album ist im Konto aktiv
  assert.equal((await request('/api/events',{user:gift})).data.events[0].status,'paid');
});
