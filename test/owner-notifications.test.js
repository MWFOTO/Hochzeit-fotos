// Betreiber-Info: Mail an Matthias bei neuer Registrierung und eingegangener Zahlung.
const {test,after}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const Stripe=require('stripe');
const {createApp}=require('../server');
const {createOwnerNotifier}=require('../owner-notifications');

const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'finalsnap-owner-notify-'));
const signing='whsec_owner_notify';
const signer=new Stripe('sk_test_owner_notify');
const sessions=new Map(),mails=[];
let created=0;
const stripe={webhooks:signer.webhooks,checkout:{sessions:{
  create:async data=>{created++;const s={id:`cs_test_on_${created}`,livemode:false,status:'open',payment_status:'unpaid',mode:data.mode,metadata:data.metadata,currency:'eur',amount_total:data.line_items[0].price_data.unit_amount,payment_intent:`pi_on_${created}`,url:'https://checkout.stripe.com/test'};sessions.set(s.id,s);return s;},
  retrieve:async id=>sessions.get(id),expire:async id=>{const s=sessions.get(id);s.status='expired';return s;}
}}};
const app=createApp({DB_PATH:path.join(tmp,'events.db'),UPLOAD_DIR:path.join(tmp,'uploads'),BASE_URL:'http://localhost:3000',STRIPE_WEBHOOK_SECRET:signing,PAYMENT_ALERT_EMAIL:'chef@finalsnap.test',stripe,mailer:async m=>{mails.push(m);}});
const db=app.locals.db;
const server=app.listen(0),origin=`http://127.0.0.1:${server.address().port}`;
after(()=>{server.close();db.close();fs.rmSync(tmp,{recursive:true,force:true});});
const settle=()=>new Promise(resolve=>setTimeout(resolve,50));
const ownerMails=()=>mails.filter(m=>m.to==='chef@finalsnap.test');
async function webhook(type,object,id){
  const payload=JSON.stringify({id,type,livemode:false,data:{object}});
  const res=await fetch(origin+'/api/stripe/webhook',{method:'POST',headers:{'stripe-signature':signer.webhooks.generateTestHeaderString({payload,secret:signing}),'Content-Type':'application/json'},body:payload});
  return res.status;
}

test('Betreiber bekommt Mails bei Registrierung und Zahlung',async()=>{
  const res=await fetch(origin+'/api/auth/register',{method:'POST',headers:{Origin:'http://localhost:3000','Content-Type':'application/json'},body:JSON.stringify({email:'paar@example.test',password:'a-long-test-password'})});
  const data=await res.json();assert.equal(res.status,200);
  await settle();
  const welcome=ownerMails().find(m=>/Neue Registrierung/.test(m.subject));
  assert.ok(welcome,'Registrierungs-Mail an den Betreiber');
  assert.ok(welcome.text.includes('paar@example.test'));
  assert.match(welcome.text,/Heute: 1 · Dieser Monat: 1 · Gesamt: 1/);
  assert.ok(!/password|a-long-test-password/i.test(welcome.text),'kein Passwort in der Mail');

  const user={cookie:res.headers.get('set-cookie').split(';')[0],csrf:data.csrf};
  db.prepare('UPDATE users SET email_verified_at=? WHERE id=?').run(Date.now(),data.user.id);
  const headers={Cookie:user.cookie,'X-CSRF-Token':user.csrf,Origin:'http://localhost:3000','Content-Type':'application/json'};
  const eventDate=new Date(Date.now()+60*86400000).toISOString().slice(0,10);
  assert.equal((await fetch(origin+'/api/events',{method:'POST',headers,body:JSON.stringify({eventId:'anna-ben',title:'Hochzeit\nAnna & Ben',eventDate})})).status,201);
  assert.equal((await fetch(origin+'/api/checkout',{method:'POST',headers,body:JSON.stringify({termsAccepted:true,eventId:'anna-ben',customerType:'consumer'})})).status,200);
  assert.equal(ownerMails().filter(m=>/Zahlung eingegangen/.test(m.subject)).length,0,'noch keine Zahlungs-Mail beim Checkout-Start');
  const payment=db.prepare('SELECT * FROM payments WHERE event_id=?').get('anna-ben');
  const session=sessions.get(payment.stripe_session_id);
  Object.assign(session,{status:'complete',payment_status:'paid'});
  assert.equal(await webhook('checkout.session.completed',session,`evt_${session.id}`),200);
  await settle();
  const paid=ownerMails().filter(m=>/Zahlung eingegangen/.test(m.subject));
  assert.equal(paid.length,1);
  assert.match(paid[0].subject,/49,90 €/);
  assert.ok(paid[0].text.includes('Hochzeit – Anna & Ben')&&paid[0].text.includes('anna-ben')&&paid[0].text.includes('paar@example.test'));
  assert.match(paid[0].text,/Heute: 1 \(49,90 €\)/);
  // Doppelt zugestellter Webhook: keine zweite Mail
  assert.equal(await webhook('checkout.session.completed',session,`evt_dup_${session.id}`),200);
  await settle();
  assert.equal(ownerMails().filter(m=>/Zahlung eingegangen/.test(m.subject)).length,1);
});

test('Betreiber-Info lässt sich abschalten und Mailfehler stören nichts',async()=>{
  const off=createOwnerNotifier({cfg:{OWNER_NOTIFICATIONS:'0',PAYMENT_ALERT_EMAIL:'a@b.test'},db,mailer:async()=>{throw new Error('darf nicht senden');}});
  assert.equal(off.enabled,false);
  assert.equal(await off.registration({email:'x@y.test'}),false);
  const failing=createOwnerNotifier({cfg:{OWNER_NOTIFY_EMAIL:'info@x.test'},db,mailer:async()=>{throw new Error('Brevo offline');}});
  assert.equal(failing.recipient,'info@x.test');
  const original=console.error;console.error=()=>{};
  try{assert.equal(await failing.registration({email:'x@y.test'}),false);}finally{console.error=original;}
});
