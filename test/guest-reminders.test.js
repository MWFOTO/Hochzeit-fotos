const {test,after}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {createApp}=require('../server');
const {nextReminderAt,validSubscription,PARTY_START,PARTY_END,PARTY_MAX,FOLLOW_UPS}=require('../guest-reminders');

const HOUR=3600000,DAY=86400000;
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'finalsnap-reminders-'));
const sent=[];
let failNext=null;
const app=createApp({DB_PATH:path.join(tmp,'events.db'),UPLOAD_DIR:path.join(tmp,'uploads'),BASE_URL:'http://localhost:3000',disableReminderTimer:true,uploadCapacityStatfs:()=>({bavail:10*1024**3,bsize:1}),pushSender:async(subscription,payload)=>{if(failNext){const error=failNext;failNext=null;throw error;}sent.push({subscription,payload:JSON.parse(payload)});}});
const server=app.listen(0,'127.0.0.1');
const origin=()=>`http://127.0.0.1:${server.address().port}`;
after(()=>{server.close();app.locals.db.close();fs.rmSync(tmp,{recursive:true,force:true});});
const token='guest-reminder-token';
const eventDate=new Date(Date.now()+10*DAY).toISOString().slice(0,10);
app.locals.db.prepare('INSERT INTO users (id,email,password_hash,created_at,email_verified_at) VALUES (?,?,?,?,?)').run('owner','owner@example.test','unused',Date.now(),Date.now());
const addEvent=(id,status='paid')=>app.locals.db.prepare(`INSERT INTO events (id,status,created_at,expires_at,title,event_date,guest_token,owner_id) VALUES (?,?,?,?,?,?,?,?)`).run(id,status,Date.now(),Date.now()+200*DAY,'Mara & Jonas',eventDate,token,'owner');
const subscription=(n=1)=>({endpoint:`https://fcm.googleapis.com/fcm/send/abc-${n}`,keys:{p256dh:'B'+'a'.repeat(86),auth:'c'.repeat(22)}});
const call=async(url,{method='GET',body}={})=>{const res=await fetch(origin()+url,{method,headers:{Origin:'http://localhost:3000',...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});return {status:res.status,data:res.headers.get('content-type')?.includes('json')?await res.json():await res.text(),res};};

test('reminder schedule: irregular during the party, then two follow-ups, then done',()=>{
  const anchor=Date.UTC(2027,5,12,-2); // Mitternacht Berlin (Sommerzeit)
  const half=()=>0.5;
  // Vor der Feier: erste Erinnerung kurz nach 13 Uhr
  let next=nextReminderAt({anchor,now:anchor-5*DAY,partySent:0,followUpsSent:0,rand:half});
  assert.equal(next.slot,-1);assert.ok(next.at>anchor+PARTY_START&&next.at<anchor+PARTY_START+90*60000);
  // Während der Feier: 50–110 Minuten später
  for(const rand of [()=>0,()=>0.999]){const now=anchor+18*HOUR;next=nextReminderAt({anchor,now,partySent:2,followUpsSent:0,rand});assert.ok(next.at-now>=50*60000&&next.at-now<110*60000);}
  // Höchstens PARTY_MAX während der Feier, danach Folgetag 10:30–12:00
  next=nextReminderAt({anchor,now:anchor+20*HOUR,partySent:PARTY_MAX,followUpsSent:0,rand:half});
  assert.equal(next.slot,0);assert.ok(next.at>=anchor+FOLLOW_UPS[0].from&&next.at<anchor+FOLLOW_UPS[0].from+FOLLOW_UPS[0].span);
  // Kurz vor Feierende: keine Feier-Erinnerung nach 2 Uhr
  next=nextReminderAt({anchor,now:anchor+PARTY_END-10*60000,partySent:1,followUpsSent:0,rand:half});assert.equal(next.slot,0);
  next=nextReminderAt({anchor,now:anchor+DAY+11*HOUR,partySent:PARTY_MAX,followUpsSent:1,rand:half});assert.equal(next.slot,1);
  assert.equal(nextReminderAt({anchor,now:anchor+DAY+11*HOUR,partySent:PARTY_MAX,followUpsSent:2,rand:half}),null);
  assert.equal(nextReminderAt({anchor,now:anchor+10*DAY,partySent:0,followUpsSent:0,rand:half}),null);
});

test('only accepts real browser push services',()=>{
  assert.ok(validSubscription(subscription()));
  assert.ok(validSubscription({...subscription(),endpoint:'https://web.push.apple.com/QGx'}));
  for(const endpoint of ['http://fcm.googleapis.com/x','https://evil.example/fcm.googleapis.com','https://127.0.0.1/x','https://fcm.googleapis.com:8443/x','https://fcm.googleapis.com.evil.example/x'])assert.equal(validSubscription({...subscription(),endpoint}),null,endpoint);
  assert.equal(validSubscription({endpoint:subscription().endpoint,keys:{p256dh:'x',auth:'y'}}),null);
});

test('guests subscribe without an account and receive reminders until the schedule ends',async()=>{
  addEvent('reminder-party');
  assert.equal((await call('/api/event/reminder-party/reminders')).status,403);
  const key=await call(`/api/event/reminder-party/reminders?token=${token}`);
  assert.equal(key.status,200);assert.equal(key.data.available,true);assert.match(key.data.publicKey,/^[A-Za-z0-9_-]{80,}$/);
  assert.equal((await call(`/api/event/reminder-party/reminders?token=${token}`,{method:'POST',body:{subscription:{endpoint:'https://evil.example/x',keys:{}}}})).status,400);
  assert.equal((await call(`/api/event/reminder-party/reminders?token=wrong`,{method:'POST',body:{subscription:subscription(1)}})).status,403);
  const created=await call(`/api/event/reminder-party/reminders?token=${token}`,{method:'POST',body:{subscription:subscription(1)}});
  assert.equal(created.status,200);
  const db=app.locals.db;
  let row=db.prepare('SELECT * FROM push_subscriptions WHERE endpoint=?').get(subscription(1).endpoint);
  assert.equal(row.event_id,'reminder-party');assert.ok(row.guest_token_hash);
  const anchor=row.next_at-((row.next_at-Date.parse(eventDate+'T00:00:00Z'))%DAY);
  assert.ok(row.next_at>Date.now()+9*DAY,'first reminder waits for the event day');
  // Nichts fällig: nichts senden
  assert.equal((await app.locals.guestReminders.tick()).sent,0);
  // Feier durchspielen
  let now=row.next_at,guard=0;
  while(row&&guard++<20){
    await app.locals.guestReminders.tick(now);
    row=db.prepare('SELECT * FROM push_subscriptions WHERE endpoint=?').get(subscription(1).endpoint);
    if(row)now=row.next_at;
  }
  assert.equal(sent.length,PARTY_MAX+FOLLOW_UPS.length);
  assert.ok(anchor);
  const first=sent[0].payload;
  assert.equal(first.title,'📸 Zeit für ein Foto!');assert.match(first.body,/Mara & Jonas/);
  assert.equal(first.url,`/event/reminder-party?token=${token}&erinnerung=1`);
  assert.equal(sent.at(-2).payload.title,'Noch Fotos von gestern auf dem Handy?');
  assert.equal(sent.at(-1).payload.title,'Letzte Erinnerung von FinalSnap');
  assert.equal(db.prepare('SELECT COUNT(*) count FROM push_subscriptions').get().count,0,'subscription is removed when the schedule ends');
});

test('guests can switch reminders off, gone subscriptions and expired albums are cleaned up',async()=>{
  addEvent('reminder-off');
  const db=app.locals.db;
  await call(`/api/event/reminder-off/reminders?token=${token}`,{method:'POST',body:{subscription:subscription(2)}});
  assert.equal((await call(`/api/event/reminder-off/reminders?token=${token}`,{method:'DELETE',body:{endpoint:subscription(2).endpoint}})).status,200);
  assert.equal(db.prepare('SELECT COUNT(*) count FROM push_subscriptions WHERE event_id=?').get('reminder-off').count,0);
  // Browser hat das Abo beendet (410)
  await call(`/api/event/reminder-off/reminders?token=${token}`,{method:'POST',body:{subscription:subscription(3)}});
  failNext=Object.assign(new Error('gone'),{statusCode:410});
  await app.locals.guestReminders.tick(Date.now()+30*DAY);
  assert.equal(db.prepare('SELECT COUNT(*) count FROM push_subscriptions WHERE event_id=?').get('reminder-off').count,0);
  // Abgelaufenes Album: keine Erinnerung, Abo wird gelöscht
  await call(`/api/event/reminder-off/reminders?token=${token}`,{method:'POST',body:{subscription:subscription(4)}});
  db.prepare("UPDATE events SET status='expired' WHERE id='reminder-off'").run();
  const before=sent.length;
  await app.locals.guestReminders.tick(Date.now()+30*DAY);
  assert.equal(sent.length,before);
  assert.equal(db.prepare('SELECT COUNT(*) count FROM push_subscriptions WHERE event_id=?').get('reminder-off').count,0);
});

test('album can be saved to the home screen with the guest link',async()=>{
  addEvent('reminder-app');
  assert.equal((await call('/event/reminder-app/manifest.webmanifest')).status,403);
  const manifest=await call(`/event/reminder-app/manifest.webmanifest?token=${token}`);
  assert.equal(manifest.status,200);assert.match(manifest.res.headers.get('content-type'),/manifest\+json/);
  const data=manifest.data;
  assert.equal(data.start_url,`/event/reminder-app?token=${token}&app=1`);assert.equal(data.display,'standalone');assert.equal(data.scope,'/event/reminder-app');
  for(const icon of data.icons)assert.equal((await call(icon.src)).status,200);
  const worker=await call('/sw.js');assert.equal(worker.status,200);assert.equal(worker.res.headers.get('service-worker-allowed'),'/event/');
  assert.equal((await call('/guest-reminders-client.js')).status,200);
  assert.equal((await call('/apple-touch-icon.png')).status,200);
});
