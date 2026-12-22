// Kompletter Partner-Ablauf wie im echten Betrieb: Anmeldung -> Freigabe -> Paar kommt über ?ref-Link
// -> 10 € Rabatt aufs erste Album -> Stripe-Webhook "bezahlt" -> 10 € Guthaben je Buchung -> Partnerbereich mit Gutscheinen.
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
const sessions=new Map(),mails=[],pushes=[];
let created=0;
const stripe={webhooks:signer.webhooks,checkout:{sessions:{
  create:async data=>{created++;const s={id:`cs_test_pj_${created}`,livemode:false,status:'open',payment_status:'unpaid',mode:data.mode,metadata:data.metadata,currency:'eur',amount_total:data.line_items[0].price_data.unit_amount,payment_intent:`pi_pj_${created}`,url:'https://checkout.stripe.com/test'};sessions.set(s.id,s);return s;},
  retrieve:async id=>sessions.get(id),expire:async id=>{const s=sessions.get(id);s.status='expired';return s;}
}}};
const app=createApp({DB_PATH:path.join(tmp,'events.db'),UPLOAD_DIR:path.join(tmp,'uploads'),BASE_URL:'http://localhost:3000',STRIPE_WEBHOOK_SECRET:signing,PAYMENT_ADMIN_EMAILS:'admin@finalsnap.test',stripe,mailer:async m=>{mails.push(m);},pushSender:async(sub,payload)=>{pushes.push({endpoint:sub.endpoint,...JSON.parse(payload)});},disableReminderTimer:true});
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

test('Partner-Ablauf von der Anmeldung bis zu Guthaben und Gutscheinen',async()=>{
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
  assert.ok(welcome.text.includes('SONNE10')&&welcome.text.includes('/?ref=SONNE10')&&welcome.text.includes('10,00 € Guthaben')&&welcome.text.includes('/partner/konto'));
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
  assert.ok(thanks&&/Dein Guthaben jetzt: 10,00 €/.test(thanks.text),thanks?.text);
  assert.ok(!thanks.text.includes('paar@example.test'),'keine Daten des Paares');
  // Webhook doppelt zugestellt: keine zweite Mail
  assert.equal(await webhook('checkout.session.completed',sessions.get(payment.stripe_session_id),`evt_dup_${payment.id}`),200);
  assert.equal(mails.filter(m=>/gebucht/.test(m.subject||'')).length,1);
  // Rabatt nur aufs erste Album: zweites Album desselben Paares kostet voll
  const second=await request('/api/events',{user:couple,method:'POST',body:{eventId:'paar-zweites',title:'Geburtstag',eventDate,referralCode:'SONNE10'}});assert.equal(second.status,201);assert.equal(second.data.referralApplied,false);
  assert.equal((await request('/api/events',{user:couple})).data.events.find(e=>e.id==='paar-zweites').priceCents,4990);
  assert.equal((await request('/api/event/paar-zweites/referral',{user:couple,method:'POST',body:{code:'SONNE10'}})).status,409);
  // 6. Zwei weitere Paare -> 30 € Guthaben
  await bookAlbum(await register('paar2@example.test'),'hochzeit-zwei','SONNE10');
  await bookAlbum(await register('paar3@example.test'),'hochzeit-drei','SONNE10');
  let stats=(await request('/api/admin/partners',{user:admin})).data.partners[0];
  assert.equal(stats.successful,3);assert.equal(stats.balanceCents,3000);
  assert.ok(stats.bookings.find(b=>b.eventId==='lea-eigen').own);

  // 7. Partnerbereich: nur mit der Partner-E-Mail
  assert.equal((await request('/api/partner/me')).status,401);
  const other=await register('fremd@example.test');
  const none=await request('/api/partner/me',{user:other});
  assert.equal(none.status,404);assert.equal(none.data.noPartner,true);
  let me=(await request('/api/partner/me',{user:lea})).data;
  assert.equal(me.partner.referralCode,'SONNE10');assert.equal(me.credit.balanceCents,3000);assert.equal(me.credit.successful,3);
  assert.ok(me.partner.refUrl.endsWith('/?ref=SONNE10'));
  assert.equal(JSON.stringify(me).includes('paar@example.test'),false,'keine Daten der Paare');
  const page=await request('/partner/konto',{user:lea});assert.equal(page.status,200);assert.match(page.data,/partner-account\.js/);
  assert.equal((await request('/partner/konto')).status,302);
  assert.equal((await request('/partner/manifest.webmanifest')).data.scope,'/partner/');
  assert.equal((await request('/partner/sw.js')).status,200);
  const qr=await request('/api/partner/me/qr.svg',{user:lea});assert.equal(qr.status,200);assert.match(qr.data,/<svg/);

  // Eintrag selbst ändern, ohne Freigabe; Firmenname bleibt
  const patched=await request('/api/partner/me',{user:lea,method:'PATCH',body:{description:'Hochzeitsfotos mit Herz.',website:'studio-sonne.test',regions:'32, 59',company:'Anderer Name'}});
  assert.equal(patched.status,200,JSON.stringify(patched.data));
  const listed=(await request('/api/partners?plz=59000')).data.partners[0];
  assert.equal(listed.description,'Hochzeitsfotos mit Herz.');assert.equal(listed.company,'Studio Sonnenschein');assert.equal(listed.website,'https://studio-sonne.test/');
  assert.equal((await request('/api/partner/me',{user:lea,method:'PATCH',body:{website:'kein url'}})).status,400);

  // Push freiwillig einschalten
  const subscription={endpoint:'https://fcm.googleapis.com/fcm/send/lea-1',keys:{p256dh:'B'+'a'.repeat(86),auth:'c'.repeat(22)}};
  assert.equal((await request('/api/partner/me/push',{user:lea,method:'POST',body:{subscription:{endpoint:'https://evil.example/x',keys:{}}}})).status,400);
  assert.equal((await request('/api/partner/me/push',{user:lea,method:'POST',body:{subscription}})).status,200);

  // 8. Gutschein erstellen
  assert.equal((await request('/api/partner/me/vouchers',{user:lea,method:'POST',body:{amountCents:250}})).status,400);
  assert.equal((await request('/api/partner/me/vouchers',{user:lea,method:'POST',body:{amountCents:1050}})).status,400,'nur ganze Euro');
  const made=await request('/api/partner/me/vouchers',{user:lea,method:'POST',body:{amountCents:2000}});
  assert.equal(made.status,201,JSON.stringify(made.data));assert.equal(made.data.credit.balanceCents,1000);
  const voucher=made.data.credit.vouchers.find(v=>v.id===made.data.createdVoucherId);
  assert.match(voucher.code,/^GS-[A-Z0-9]{4}-[A-Z0-9]{4}$/);assert.equal(voucher.status,'open');
  assert.equal((await request('/api/partner/me/vouchers',{user:lea,method:'POST',body:{amountCents:2000}})).status,409,'Guthaben reicht nicht');
  assert.equal((await request(`/api/partner/me/qr.svg?voucher=${voucher.id}`,{user:lea})).status,200);
  const voucherLookup=(await request(`/api/partners/code/${voucher.code}`)).data;
  assert.equal(voucherLookup.type,'voucher');assert.equal(voucherLookup.company,'Studio Sonnenschein');assert.equal(voucherLookup.priceCents,1990);

  // 9. Paar löst den Gutschein ein (klein geschrieben, ohne Bindestriche); gilt auch als Empfehlung
  const gift=await register('geschenk@example.test');
  assert.equal((await request('/api/events',{user:gift,method:'POST',body:{eventId:'geschenk-album',title:'Hochzeit',eventDate}})).status,201);
  const redeemed=await request('/api/event/geschenk-album/referral',{user:gift,method:'POST',body:{code:voucher.code.replace(/-/g,'').toLowerCase()}});
  assert.equal(redeemed.status,200,JSON.stringify(redeemed.data));
  assert.equal(redeemed.data.priceCents,1990);assert.equal(redeemed.data.voucher.amountCents,2000);assert.equal(redeemed.data.referral.code,'SONNE10');assert.equal(redeemed.data.unlocked,false);
  assert.ok(mails.some(m=>m.to==='lea@studio.test'&&/Gutschein wurde eingelöst/.test(m.subject)&&!m.text.includes('geschenk@example.test')));
  assert.ok(pushes.some(x=>/Gutschein eingelöst/.test(x.title)));
  assert.equal((await request('/api/event/paar-zweites/referral',{user:couple,method:'POST',body:{code:voucher.code}})).status,409,'nur einmal einlösbar');
  assert.equal((await request(`/api/partner/me/vouchers/${voucher.id}`,{user:lea,method:'DELETE'})).status,409,'eingelöst kann nicht zurückgezogen werden');
  // Entfernen gibt den Gutschein frei, erneut einlösen geht
  const removed=await request('/api/event/geschenk-album/voucher',{user:gift,method:'DELETE'});
  assert.equal(removed.status,200);assert.equal(removed.data.priceCents,3990);assert.equal(removed.data.voucher,null);
  assert.equal((await request('/api/event/geschenk-album/referral',{user:gift,method:'POST',body:{code:voucher.code}})).data.priceCents,1990);
  // Bezahlen: 19,90 € über Stripe, Partner bekommt wieder 10 €
  const checkout=await request('/api/checkout',{user:gift,method:'POST',body:{termsAccepted:true,eventId:'geschenk-album',customerType:'consumer'}});
  assert.equal(checkout.status,200);
  const giftPayment=db.prepare('SELECT * FROM payments WHERE event_id=?').get('geschenk-album');assert.equal(giftPayment.amount_cents,1990);
  const giftSession=sessions.get(giftPayment.stripe_session_id);Object.assign(giftSession,{status:'complete',payment_status:'paid'});
  assert.equal(await webhook('checkout.session.completed',giftSession,`evt_${giftSession.id}`),200);
  me=(await request('/api/partner/me',{user:lea})).data;
  assert.equal(me.credit.balanceCents,2000);assert.equal(me.credit.vouchers.find(v=>v.id===voucher.id).status,'used');
  assert.ok(pushes.some(x=>/Neue Buchung/.test(x.title)&&x.url==='/partner/konto'));

  // 10. Angespart bis zum ganzen Album: Gutschein deckt alles -> sofort freigeschaltet, Rest bleibt im Guthaben
  assert.equal((await request(`/api/admin/partners/${partner.id}/credit`,{user:lea,method:'POST',body:{amountCents:3000,note:'Test'}})).status,403);
  assert.equal((await request(`/api/admin/partners/${partner.id}/credit`,{user:admin,method:'POST',body:{amountCents:3000,note:'Kulanz Messe'}})).status,201);
  const full=await request('/api/partner/me/vouchers',{user:lea,method:'POST',body:{amountCents:5000}});
  assert.equal(full.status,201,JSON.stringify(full.data));assert.equal(full.data.credit.balanceCents,0);
  const fullVoucher=full.data.credit.vouchers.find(v=>v.id===full.data.createdVoucherId);
  const lucky=await register('glueck@example.test');
  const createdFree=await request('/api/events',{user:lucky,method:'POST',body:{eventId:'gratis-hochzeit',title:'Hochzeit',eventDate,referralCode:fullVoucher.code}});
  assert.equal(createdFree.status,201);assert.equal(createdFree.data.unlocked,true);
  const freeEvent=db.prepare('SELECT status,amount_cents,referral_partner_id FROM events WHERE id=?').get('gratis-hochzeit');
  assert.equal(freeEvent.status,'paid');assert.equal(freeEvent.amount_cents,0);assert.equal(freeEvent.referral_partner_id,partner.id);
  me=(await request('/api/partner/me',{user:lea})).data;
  // 49,90 - 10 Rabatt = 39,90 genutzt, 10,10 € zurück; freies Album bringt kein neues Guthaben
  assert.equal(me.credit.vouchers.find(v=>v.id===fullVoucher.id).consumedCents,3990);assert.equal(me.credit.balanceCents,1010);
  assert.equal((await request('/api/checkout',{user:lucky,method:'POST',body:{termsAccepted:true,eventId:'gratis-hochzeit',customerType:'consumer'}})).status,409);

  // 11. Offenen Gutschein zurückziehen -> Guthaben zurück
  const spare=(await request('/api/partner/me/vouchers',{user:lea,method:'POST',body:{amountCents:1000}})).data;
  assert.equal(spare.credit.balanceCents,10);
  const cancelled=await request(`/api/partner/me/vouchers/${spare.createdVoucherId}`,{user:lea,method:'DELETE'});
  assert.equal(cancelled.status,200);assert.equal(cancelled.data.credit.balanceCents,1010);
  const cancelledCode=cancelled.data.credit.vouchers.find(v=>v.id===spare.createdVoucherId).code;
  assert.equal((await request('/api/event/paar-zweites/referral',{user:couple,method:'POST',body:{code:cancelledCode}})).status,409);

  // Gutschein auf gelöschtem, unbezahltem Album geht zurück ans Guthaben
  const back=(await request('/api/partner/me/vouchers',{user:lea,method:'POST',body:{amountCents:1000}})).data;
  const backCode=back.credit.vouchers.find(v=>v.id===back.createdVoucherId).code;
  assert.equal((await request('/api/event/paar-zweites/referral',{user:couple,method:'POST',body:{code:backCode}})).status,200);
  db.prepare('UPDATE events SET deleted_at=? WHERE id=?').run(Date.now(),'paar-zweites');
  me=(await request('/api/partner/me',{user:lea})).data;
  assert.equal(me.credit.vouchers.find(v=>v.id===back.createdVoucherId).status,'open');assert.equal(me.credit.balanceCents,10);

  stats=(await request('/api/admin/partners',{user:admin})).data.partners[0];
  assert.equal(stats.adjustCents,3000);assert.ok(stats.vouchers.length>=4);
});
