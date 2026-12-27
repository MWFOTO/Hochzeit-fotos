const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {createApp}=require('../server');

test('partner info request sends one info mail and keeps updates opt-in separate',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'finalsnap-partner-info-'));
  const mails=[];
  const app=createApp({DB_PATH:path.join(root,'events.db'),UPLOAD_DIR:path.join(root,'uploads'),BASE_URL:'http://localhost:3000',STRIPE_WEBHOOK_SECRET:'whsec_test',PAYMENT_ADMIN_EMAILS:'admin@example.test',mailer:async message=>{mails.push(message);}});
  const db=app.locals.db;
  const server=app.listen(0);await new Promise(resolve=>server.once('listening',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  const post=(url,body)=>fetch(base+url,{method:'POST',redirect:'manual',headers:{Origin:'http://localhost:3000',...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
  try {
    const page=await (await fetch(base+'/partner/anmelden')).text();
    assert.match(page,/id="partner-info-form"/);
    assert.match(page,/Partnerinfos per E-Mail anfordern/);
    assert.doesNotMatch(page,/id="info-updates"[^>]*checked/);

    assert.equal((await post('/api/partners/info-request',{company:'',email:'a@example.test'})).status,400);
    assert.equal((await post('/api/partners/info-request',{company:'Location Hof',email:'kein-mail'})).status,400);
    // Honeypot: accepted silently, nothing stored or sent.
    assert.equal((await post('/api/partners/info-request',{company:'Spam',email:'spam@example.test',website_confirm:'x'})).status,201);
    assert.equal(mails.length,0);

    // Without the checkbox: exactly the requested info mail plus the admin notice, no confirmation link.
    assert.equal((await post('/api/partners/info-request',{company:'Location Hof',contactName:'Lena',email:'Lena@Example.test'})).status,201);
    const info=mails.filter(m=>m.to==='lena@example.test');
    assert.equal(info.length,1);
    assert.equal(info[0].subject,'Deine FinalSnap-Partnerinfos');
    assert.match(info[0].text,/Hallo Lena/);
    assert.match(info[0].text,/10,00 € Guthaben/);
    assert.match(info[0].text,/partner\/anmelden#partner-form/);
    assert.doesNotMatch(info[0].text,/drei[^\n]{0,40}Buchungen/i);
    assert.ok(mails.some(m=>m.to==='admin@example.test'&&/Location Hof/.test(m.subject)&&/Weitere Neuigkeiten gewünscht: nein/.test(m.text)));
    let row=db.prepare('SELECT * FROM partner_info_requests WHERE email=?').get('lena@example.test');
    assert.equal(row.updates_requested_at,null);

    // A repeat within 24 hours sends nothing (protects foreign addresses against mail floods).
    const before=mails.length;
    assert.equal((await post('/api/partners/info-request',{company:'Location Hof',email:'lena@example.test',updates:true})).status,201);
    assert.equal(mails.length,before);

    // With the checkbox: info mail plus a separate double-opt-in link; nothing confirmed yet.
    assert.equal((await post('/api/partners/info-request',{company:'DJ Nord',email:'dj@example.test',updates:true})).status,201);
    const djMails=mails.filter(m=>m.to==='dj@example.test');
    assert.equal(djMails.length,2);
    const confirmMail=djMails.find(m=>/Bitte bestätigen/.test(m.subject));
    const link=confirmMail.text.match(/http:\/\/localhost:3000(\/partner\/infos\/bestaetigen\?t=[A-Za-z0-9_-]+)/)[1];
    row=db.prepare('SELECT * FROM partner_info_requests WHERE email=?').get('dj@example.test');
    assert.match(row.updates_consent_text,/Partnerangebote informiert/);
    assert.ok(row.updates_requested_at);
    assert.equal(row.updates_confirmed_at,null);

    // GET only shows the button, so mail link scanners confirm nothing.
    const shown=await fetch(base+link);
    assert.equal(shown.status,200);
    assert.match(await shown.text(),/method="post"/);
    assert.equal(db.prepare('SELECT updates_confirmed_at FROM partner_info_requests WHERE email=?').get('dj@example.test').updates_confirmed_at,null);
    assert.equal((await post(link)).status,200);
    assert.ok(db.prepare('SELECT updates_confirmed_at FROM partner_info_requests WHERE email=?').get('dj@example.test').updates_confirmed_at);

    const unsubscribe=link.replace('bestaetigen','abmelden');
    assert.equal((await fetch(base+unsubscribe)).status,200);
    assert.equal((await post(unsubscribe)).status,200);
    assert.ok(db.prepare('SELECT unsubscribed_at FROM partner_info_requests WHERE email=?').get('dj@example.test').unsubscribed_at);

    assert.equal((await fetch(base+'/partner/infos/bestaetigen?t=falsch')).status,404);
    assert.equal((await post('/partner/infos/abmelden?t=AAAAAAAAAAAAAAAAAAAAAAAA')).status,404);
    // Lena never asked for updates, so her token cannot be confirmed.
    assert.equal((await post(`/partner/infos/bestaetigen?t=${db.prepare('SELECT token FROM partner_info_requests WHERE email=?').get('lena@example.test').token}`)).status,404);
  } finally { server.close(); app.locals.db?.close?.(); fs.rmSync(root,{recursive:true,force:true}); }
});
