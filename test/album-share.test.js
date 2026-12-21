const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const {createApp}=require('../server');

// Album teilen: Mit-Gastgeber bekommen per widerrufbarem Link alle freigegebenen Fotos, Videogrüße und das Gästebuch samt ZIP.
function unzipNames(buffer){
  let end=buffer.length-22;while(end>=0&&buffer.readUInt32LE(end)!==0x06054b50)end--;
  const names=[];let central=buffer.readUInt32LE(end+16);const count=buffer.readUInt16LE(end+10);
  for(let i=0;i<count;i++){const nameLength=buffer.readUInt16LE(central+28),extra=buffer.readUInt16LE(central+30),comment=buffer.readUInt16LE(central+32);names.push(buffer.subarray(central+46,central+46+nameLength).toString());central+=46+nameLength+extra+comment;}
  return names;
}
test('Album-Link für Mit-Gastgeber: Fotos, Videogrüße, Gästebuch, ZIP, Widerruf',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'finalsnap-share-'));
  const app=createApp({DB_PATH:path.join(root,'db.sqlite'),UPLOAD_DIR:path.join(root,'uploads'),BASE_URL:'http://localhost:3000',VIDEO_GREETINGS_ENABLED:'1',disableReminderTimer:true});
  const db=app.locals.db;
  const now=Date.now(),eventDate=new Date(now+86400000).toISOString().slice(0,10);
  for(const id of ['owner','stranger'])db.prepare('INSERT INTO users (id,email,password_hash,created_at,email_verified_at) VALUES (?,?,?,?,?)').run(id,`${id}@example.test`,'unused',1,now);
  const session=(user,token)=>{db.prepare('INSERT INTO sessions VALUES (?,?,?,?)').run(crypto.createHash('sha256').update(token).digest('hex'),user,'c'.repeat(64),now+86400000);return {Cookie:`event_session=${token}`,'X-CSRF-Token':'c'.repeat(64),Origin:'http://localhost:3000','Content-Type':'application/json'};};
  const ownerHeaders=session('owner','a'.repeat(64)),strangerHeaders=session('stranger','b'.repeat(64));
  db.prepare("INSERT INTO events (id,email,plan,amount_cents,status,created_at,owner_id,title,event_date,guest_token,expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)").run('party-40','owner@example.test','event',4990,'paid',now,'owner','Marcel & Hans',eventDate,'g'.repeat(64),now+100*86400000);
  const dir=path.join(root,'uploads','party-40');fs.mkdirSync(dir,{recursive:true});
  for(const [id,approved] of [['p1',1],['p2',1],['p3',0]]){fs.writeFileSync(path.join(dir,`${id}.jpg`),`jpeg-${id}`);db.prepare('INSERT INTO photos (id,event_id,filename,bytes,approved,created_at,uploader_token_hash) VALUES (?,?,?,?,?,?,?)').run(id,'party-40',`${id}.jpg`,6,approved,now,'x');}
  fs.writeFileSync(path.join(dir,'video-v1.mp4'),'mp4-data');
  db.prepare('INSERT INTO video_greetings (id,event_id,filename,bytes,duration,created_at) VALUES (?,?,?,?,?,?)').run('v1','party-40','video-v1.mp4',8,12.4,now);
  db.prepare('INSERT INTO guestbook_entries (id,event_id,guest_name,message,approved,created_at) VALUES (?,?,?,?,?,?)').run('g1','party-40','Tina','Alles Gute!',1,now);
  db.prepare('INSERT INTO guestbook_entries (id,event_id,guest_name,message,approved,created_at) VALUES (?,?,?,?,?,?)').run('g2','party-40','Spam','nicht freigegeben',0,now);
  const server=app.listen(0);await new Promise(resolve=>server.once('listening',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  let albumCookie='';
  const call=(url,{method='GET',headers={},body}={})=>fetch(base+url,{method,headers:{...(albumCookie&&!headers.Cookie?{Cookie:albumCookie}:{}),...headers},body});
  const unlock=async(key,password)=>{const res=await fetch(`${base}/api/album/party-40/unlock?key=${key}`,{method:'POST',headers:{Origin:'http://localhost:3000','Content-Type':'application/json'},body:JSON.stringify({password})});const cookie=res.headers.get('set-cookie');if(cookie)albumCookie=cookie.split(';')[0];return res;};
  try{
    assert.equal((await (await call('/api/event/party-40/share-link',{headers:ownerHeaders})).json()).shareUrl,null);
    assert.equal((await call('/api/event/party-40/share-link',{method:'POST',headers:strangerHeaders})).status,404,'Nur der Besitzer erstellt Links');
    assert.equal((await call('/api/album/party-40')).status,404,'Ohne Link-Schlüssel kein Zugriff');
    const created=await (await call('/api/event/party-40/share-link',{method:'POST',headers:ownerHeaders})).json();
    const url=new URL(created.shareUrl);assert.equal(url.pathname,'/album/party-40');
    const key=url.searchParams.get('key');assert.match(key,/^[a-f0-9]{64}$/);
    const listed=(await (await call('/api/events',{headers:ownerHeaders})).json()).events[0];assert.equal(listed.shareUrl,created.shareUrl);
    // Passwortschutz: Link allein reicht nicht
    assert.match(created.sharePassword,/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);assert.equal(listed.sharePassword,created.sharePassword);
    const locked=await call(`/api/album/party-40?key=${key}`);assert.equal(locked.status,401);assert.equal((await locked.json()).passwordRequired,true);
    assert.equal((await call(`/api/album/party-40/download?key=${key}`)).status,401,'Kein ZIP ohne Passwort');
    assert.equal((await unlock(key,'AAAA-AAAA')).status,403,'Falsches Passwort');assert.equal(albumCookie,'');
    assert.equal((await unlock('0'.repeat(64),created.sharePassword)).status,404,'Passwort ohne gültigen Link nützt nichts');
    assert.equal((await unlock(key,` ${created.sharePassword.toLowerCase().replace('-','')} `)).status,200,'Klein geschrieben und ohne Bindestrich geht auch');
    assert.match(albumCookie,/^finalsnap_album_[a-f0-9]{16}=[a-f0-9]{64}$/);
    assert.equal((await call(`/api/album/party-40?key=${'0'.repeat(64)}`)).status,404);
    assert.equal((await call(`/api/album/party-40?key=${'g'.repeat(64)}`)).status,404,'Der Gästelink öffnet die Gastgeber-Ansicht nicht');
    const page=await call(`/album/party-40?key=${key}`,{headers:{Accept:'text/html'}});assert.equal(page.status,200);assert.match(await page.text(),/share\.js/);
    assert.equal(page.headers.get('x-robots-tag'),'noindex, nofollow');
    assert.equal((await call('/share.js')).status,200);
    const album=await (await call(`/api/album/party-40?key=${key}`)).json();
    assert.equal(album.title,'Marcel & Hans');
    assert.deepEqual(album.photos.map(p=>p.id),['p1','p2'],'Nur freigegebene Fotos');
    assert.equal(album.videos.length,1);assert.deepEqual(album.guestbook.map(e=>e.name),['Tina']);
    assert.equal(await (await call(album.photos[0].downloadUrl)).text(),'jpeg-p1');
    assert.equal((await call(`/api/album/party-40/photos/p3?key=${key}`)).status,404,'Nicht freigegebene Fotos bleiben verborgen');
    assert.equal((await call(`/api/album/party-40/photos/p1?key=${'0'.repeat(64)}`)).status,404);
    assert.equal(await (await call(album.videos[0].downloadUrl)).text(),'mp4-data');
    const zip=await call(album.downloadUrl);assert.equal(zip.status,200);
    const names=unzipNames(Buffer.from(await zip.arrayBuffer()));
    assert.deepEqual(names.sort(),['Fotos/p1.jpg','Fotos/p2.jpg','Gaestebuch.txt','Videogruesse/Videogruss-01.mp4']);
    // Neuer Link macht den alten ungültig, Zurückziehen sperrt alles
    const rotatedLink=await (await call('/api/event/party-40/share-link',{method:'POST',headers:ownerHeaders})).json();
    const rotated=new URL(rotatedLink.shareUrl).searchParams.get('key');
    assert.notEqual(rotated,key);assert.equal((await call(`/api/album/party-40?key=${key}`)).status,404);
    assert.equal((await call(`/api/album/party-40?key=${rotated}`)).status,401,'Neuer Link braucht das neue Passwort');
    assert.equal((await unlock(rotated,rotatedLink.sharePassword)).status,200);
    assert.equal((await call(`/api/album/party-40?key=${rotated}`)).status,200);
    assert.equal((await call('/api/event/party-40/share-link',{method:'DELETE',headers:ownerHeaders})).status,200);
    assert.equal((await call(`/api/album/party-40?key=${rotated}`)).status,404);
    const gone=await call(`/album/party-40?key=${rotated}`,{headers:{Accept:'text/html'}});assert.equal(gone.status,404);assert.match(await gone.text(),/gilt nicht mehr/);
    // Abgelaufenes Album: Link gilt nicht mehr
    const againLink=await (await call('/api/event/party-40/share-link',{method:'POST',headers:ownerHeaders})).json();
    const again=new URL(againLink.shareUrl).searchParams.get('key');await unlock(again,againLink.sharePassword);
    db.prepare("UPDATE events SET event_date=?,expires_at=? WHERE id=?").run('2020-01-01',1,'party-40');
    assert.equal((await call(`/api/album/party-40?key=${again}`)).status,404);
  }finally{server.close();db.close();fs.rmSync(root,{recursive:true,force:true});}
});

test('Speicher-Streams: ZIP öffnet Dateien nacheinander, abgebrochene Fotoabrufe geben die Verbindung frei',async()=>{
  const {Readable,PassThrough}=require('node:stream');
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'finalsnap-share-s3-'));
  let open=0,maxOpen=0,destroyed=0;
  const photoStorage={mode:'s3',check:async()=>{},deleteEvent:async()=>{},deletePhoto:async()=>{},getStream:async(eventId,filename)=>{
    if(filename==='slow.jpg'){const s=new PassThrough();s.write('x');s.on('close',()=>destroyed++);return s;}
    open++;maxOpen=Math.max(maxOpen,open);
    const s=Readable.from([Buffer.from(`data-${filename}`)]);s.on('close',()=>open--);return s;
  }};
  const app=createApp({DB_PATH:path.join(root,'db.sqlite'),UPLOAD_DIR:path.join(root,'uploads'),BASE_URL:'http://localhost:3000',photoStorage,disableReminderTimer:true});
  const db=app.locals.db,now=Date.now();
  db.prepare('INSERT INTO users (id,email,password_hash,created_at,email_verified_at) VALUES (?,?,?,?,?)').run('owner','o@example.test','unused',1,now);
  db.prepare('INSERT INTO sessions VALUES (?,?,?,?)').run(crypto.createHash('sha256').update('a'.repeat(64)).digest('hex'),'owner','c'.repeat(64),now+86400000);
  db.prepare("INSERT INTO events (id,email,plan,amount_cents,status,created_at,owner_id,title,event_date,guest_token,expires_at,share_token) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)").run('s3-party','o@example.test','event',4990,'paid',now,'owner','S3',new Date(now+86400000).toISOString().slice(0,10),'g'.repeat(64),now+100*86400000,'k'.repeat(64));
  for(let i=0;i<20;i++)db.prepare('INSERT INTO photos (id,event_id,filename,bytes,approved,created_at) VALUES (?,?,?,?,1,?)').run(`p${i}`,'s3-party',`p${i}.jpg`,10,now+i);
  db.prepare("INSERT INTO events (id,email,plan,amount_cents,status,created_at,owner_id,title,event_date,guest_token,expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)").run('s3-slow','o@example.test','event',4990,'paid',now,'owner','Slow',new Date(now+86400000).toISOString().slice(0,10),'h'.repeat(64),now+100*86400000);
  db.prepare('INSERT INTO photos (id,event_id,filename,bytes,approved,created_at) VALUES (?,?,?,?,0,?)').run('slow','s3-slow','slow.jpg',10,now+99);
  const server=app.listen(0);await new Promise(resolve=>server.once('listening',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  try{
    const zip=await fetch(`${base}/api/album/s3-party/download?key=${'k'.repeat(64)}`);assert.equal(zip.status,200);
    assert.equal(unzipNames(Buffer.from(await zip.arrayBuffer())).length,20);
    assert.ok(maxOpen<=2,`Speicherverbindungen je ZIP nacheinander (max. offen: ${maxOpen})`);
    const owner=await fetch(`${base}/api/event/s3-party/download`,{headers:{Cookie:`event_session=${'a'.repeat(64)}`}});
    assert.equal(owner.status,200);assert.equal(unzipNames(Buffer.from(await owner.arrayBuffer())).length,20);
    // Ein Foto, dessen Abruf der Browser abbricht, schließt den Speicher-Stream
    const controller=new AbortController();
    const response=await fetch(`${base}/uploads/s3-slow/slow.jpg`,{headers:{Cookie:`event_session=${'a'.repeat(64)}`},signal:controller.signal});
    assert.equal(response.status,200);controller.abort();
    for(let i=0;i<50&&!destroyed;i++)await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(destroyed,1);
  }finally{server.close();db.close();fs.rmSync(root,{recursive:true,force:true});}
});
