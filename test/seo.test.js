const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {createApp}=require('../server');

test('robots, sitemap, link previews and a directory reachable only by link',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'finalsnap-seo-'));
  const app=createApp({DB_PATH:path.join(root,'events.db'),UPLOAD_DIR:path.join(root,'uploads'),BASE_URL:'https://finalsnap.de',STRIPE_WEBHOOK_SECRET:'whsec_test',mailer:async()=>{}});
  const server=app.listen(0);await new Promise(resolve=>server.once('listening',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  const get=async url=>{const res=await fetch(base+url,{redirect:'manual'});return {status:res.status,headers:res.headers,text:await res.text()};};
  try {
    const robots=await get('/robots.txt');
    assert.equal(robots.status,200);
    assert.match(robots.text,/Disallow: \/api\//);
    assert.match(robots.text,/Disallow: \/album\//);
    assert.match(robots.text,/Sitemap: https:\/\/finalsnap\.de\/sitemap\.xml/);
    assert.doesNotMatch(robots.text,/Disallow: \/partner\n/);
    const sitemap=await get('/sitemap.xml');
    assert.equal(sitemap.status,200);
    assert.match(sitemap.text,/<loc>https:\/\/finalsnap\.de\/fragen<\/loc>/);
    assert.doesNotMatch(sitemap.text,/finalsnap\.de\/partner<\/loc>/);

    const og=await get('/og-finalsnap.jpg');
    assert.equal(og.status,200);
    for(const page of ['/','/fragen','/partner/anmelden']){
      const html=(await get(page)).text;
      assert.match(html,/<link rel="canonical" href="https:\/\/finalsnap\.de/,page);
      assert.match(html,/property="og:image" content="https:\/\/finalsnap\.de\/og-finalsnap\.jpg"/,page);
      // The directory stays hidden: no public page links to it.
      assert.doesNotMatch(html,/href="\/partner"/,page);
    }
    const directory=await get('/partner');
    assert.equal(directory.status,200);
    assert.match(directory.headers.get('x-robots-tag')||'',/noindex/);
    assert.match(directory.text,/name="robots" content="noindex/);
    assert.doesNotMatch(directory.text,/Premium/);

    const landing=(await get('/')).text;
    assert.match(landing,/class="lp-rating"/);
    assert.equal((landing.match(/Wer steckt dahinter\?/g)||[]).length>=1,true);
    assert.doesNotMatch(landing,/lp-founder"/);
    const partnerPage=(await get('/partner/anmelden')).text.replace(/<[^>]+>/g,' ');
    assert.doesNotMatch(partnerPage,/\b(euer|eure|euren|eurem|euch)\b/i);
    // Never gendered forms anywhere on the public pages.
    for(const page of ['/','/fragen','/partner','/partner/anmelden','/datenschutz'])assert.doesNotMatch((await get(page)).text,/[a-zäöü](:|\*|_)in(nen)?\b|[a-zäöüß]Innen\b/,page);
  } finally { server.close(); app.locals.db?.close?.(); fs.rmSync(root,{recursive:true,force:true}); }
});
