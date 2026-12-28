const express = require('express');
const multer = require('multer');
const helmet = require('helmet');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const Stripe = require('stripe');
const sharp = require('sharp');
const QRCode = require('qrcode');
const PDFDocument = require('pdfkit');
const archiver = require('archiver');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const fs = require('node:fs');
const path = require('node:path');
const { openDatabase } = require('./db');
const { prepareVideo, MAX_VIDEO_BYTES, MAX_VIDEOS_PER_EVENT } = require('./video-greetings');
const { createPhotoStorage } = require('./photo-storage');
const { createBackupService } = require('./backup-service');
const { createOperationsMonitor } = require('./operations-monitor');
const { createContractConfirmation } = require('./contract-confirmation');
const { createPaymentReceipt } = require('./payment-receipt');
const { createUploadCapacity, GiB, MiB, MIN_UPLOAD_FREE_BYTES, uploadDiskWarningThreshold } = require('./upload-capacity');
const { createEventUploadQueues } = require('./upload-queues');
const { preparePhoto, originalKey } = require('./photo-processing');
const photoTasks = require('./photo-tasks');
const { createPartnerProgram } = require('./partners');
const { createGuestReminders } = require('./guest-reminders');
const webpush = require('web-push');
const CARD_TEXT_LIMITS = { kicker:40, invite:120, backKicker:40, backInvite:120 };
const scrypt = promisify(crypto.scrypt);
const PLANS = { event:{label:'FinalSnap Fotoalbum',months:3,retentionDays:90,priceCents:4990}, '1m':{label:'1 Monat (alt)',months:1,priceCents:1900,legacy:true}, '3m':{label:'3 Monate (alt)',months:3,priceCents:2900,legacy:true}, '6m':{label:'6 Monate (alt)',months:6,priceCents:3900,legacy:true}, '12m':{label:'12 Monate (alt)',months:12,priceCents:5900,legacy:true} };
const TERMS_VERSION = '2026-11-04-2';
const RETENTION_MS = 90*86400000;
// Event deadlines use calendar days in Europe/Berlin, including DST changes.
function eventDeadline(date) {
  const day=new Date(`${date}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate()+90);
  return berlinMidnight(day.toISOString().slice(0,10));
}
function retentionUntil(e) {
  if(!e?.expires_at)return null;
  // Undated legacy albums keep their existing expiry/download policy.
  return e.event_date ? Math.min(e.expires_at,eventDeadline(e.event_date)) : e.expires_at+RETENTION_MS;
}
const TEST_PHOTO_LIMIT = 25;
const TEST_STORAGE_BYTES = 250*1024**2;
const MAX_UPLOAD_FILE_BYTES = 50*1024*1024;
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const random = () => crypto.randomBytes(32).toString('hex');
const fail = (res, status, error) => res.status(status).json({error});
// Wer eine Album-Adresse im Browser öffnet, bekommt statt rohem JSON eine freundliche Seite
const htmlEscape = value => String(value).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const wantsPage = req => req.method === 'GET' && !req.path.startsWith('/api/') && !req.path.startsWith('/uploads/') && req.accepts(['html','json']) === 'html';
function friendlyPage(res, status, title, text, actions = []) {
  const buttons = actions.map(([label, href, primary]) => `<a class="fs-btn ${primary ? 'fs-btn--primary' : 'fs-btn--secondary'} fs-btn--block" href="${htmlEscape(href)}">${htmlEscape(label)}</a>`).join('');
  res.status(status).type('html').send(`<!DOCTYPE html><html lang="de"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${htmlEscape(title)} · FinalSnap</title><link rel="stylesheet" href="/fs-design.css"></head><body class="fs-page"><header class="site-header fs-header"><a class="brand fs-logo" href="/" aria-label="FinalSnap Startseite"><img src="/finalsnap-logo.webp" alt="FinalSnap" width="64" height="38"></a></header><main class="fs-welcome fs-notice-page"><h1 class="fs-title">${htmlEscape(title)}</h1><p class="fs-lead">${htmlEscape(text)}</p><div class="fs-actions">${buttons}</div></main></body></html>`);
}
const wrap = fn => (req,res,next) => Promise.resolve(fn(req,res,next)).catch(next);
const berlinParts = new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
function berlinMidnight(date) {
  const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date||''));
  if(!match)return NaN;
  const [,year,month,day]=match.map(Number);
  const target=Date.UTC(year,month-1,day);
  let instant=target;
  for(let i=0;i<3;i++) {
    const parts=Object.fromEntries(berlinParts.formatToParts(new Date(instant)).map(part=>[part.type,part.value]));
    const local=Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day),Number(parts.hour),Number(parts.minute),Number(parts.second));
    instant+=target-local;
  }
  return instant;
}
function addMonthsToDate(date,months) {
  const [year,month,day]=date.split('-').map(Number), first=new Date(Date.UTC(year,month-1,1));
  first.setUTCMonth(first.getUTCMonth()+months);
  const last=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();
  first.setUTCDate(Math.min(day,last));
  return first.toISOString().slice(0,10);
}
function validEventDate(value,now=Date.now()) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(value||'')) || !Number.isFinite(berlinMidnight(value)))return false;
  const [year,month,day]=value.split('-').map(Number);
  if(new Date(Date.UTC(year,month-1,day)).toISOString().slice(0,10)!==value)return false;
  const parts=Object.fromEntries(berlinParts.formatToParts(new Date(now)).map(part=>[part.type,part.value]));
  const today=`${parts.year}-${parts.month}-${parts.day}`;
  return value>=today && value<=addMonthsToDate(today,24);
}
const startAt = e => e?.event_date ? berlinMidnight(e.event_date) : Number(e?.created_at||0);
const testMode = e => !!e && (e.status==='trial' || (e.status==='paid' && startAt(e)>Date.now()));
const bookedStorageLimit = cfg => Number(cfg.MAX_EVENT_BYTES || 25 * 1024 ** 3);
const eventStorageLimit = (e,cfg) => testMode(e) ? Math.min(TEST_STORAGE_BYTES, bookedStorageLimit(cfg)) : bookedStorageLimit(cfg);
const eventPhotoLimit = (e,cfg={}) => testMode(e)?TEST_PHOTO_LIMIT:e?.status==='pilot'?Number(cfg.MAX_EVENT_PHOTOS||2000):null;
const active = e => e && ['paid','trial','pilot'].includes(e.status) && Math.min(e.expires_at,retentionUntil(e)) > Date.now() && !e.deleted_at;
const readable = e => e && ['paid','trial','pilot'].includes(e.status) && retentionUntil(e) > Date.now() && !e.deleted_at;
function createApp(options = {}) {
  const cfg = {...process.env, ...options};
  const mailer=options.mailer||require('./mailer').createMailer(cfg);
  const invoicePdfFetcher=options.invoicePdfFetcher||(async(url)=>{
    const response=await fetch(url,{signal:AbortSignal.timeout(15000)});
    if(!response.ok)throw new Error(`Stripe-PDF konnte nicht geladen werden (${response.status}).`);
    const finalUrl=new URL(response.url||url);
    const allowedPdfHost=finalUrl.hostname==='invoice.stripe.com'||finalUrl.hostname==='pay.stripe.com'||finalUrl.hostname==='stripe-upload-api.s3.us-west-1.amazonaws.com';
    if(finalUrl.protocol!=='https:'||!allowedPdfHost)throw new Error(`Stripe-PDF wurde von einem nicht freigegebenen Host geladen (${finalUrl.protocol}//${finalUrl.hostname}).`);
    const content=Buffer.from(await response.arrayBuffer());
    if(content.length>15*1024*1024)throw new Error('Stripe-PDF überschreitet die zulässige Dateigröße.');
    if(content.subarray(0,5).toString()!=='%PDF-')throw new Error('Stripe hat keine gültige PDF-Rechnung geliefert.');
    return content;
  });
  const stripeMode = cfg.STRIPE_MODE || 'test';
  if (!['test', 'live'].includes(stripeMode)) throw new Error('STRIPE_MODE muss test oder live sein.');
  const stripeLive = stripeMode === 'live';
  if (stripeLive) {
    cfg.STRIPE_SECRET_KEY = cfg.STRIPE_LIVE_SECRET_KEY || cfg.STRIPE_SECRET_KEY;
    cfg.STRIPE_WEBHOOK_SECRET = cfg.STRIPE_LIVE_WEBHOOK_SECRET || cfg.STRIPE_WEBHOOK_SECRET;
  }
  if (cfg.STRIPE_SECRET_KEY && !new RegExp(`^(sk|rk)_${stripeMode}_`).test(cfg.STRIPE_SECRET_KEY)) {
    throw new Error(stripeLive ? 'Der Stripe-Live-Modus benötigt einen Live-Schlüssel.' : 'Der Stripe-Testmodus benötigt einen Testschlüssel.');
  }
  if (stripeLive && (!cfg.STRIPE_SECRET_KEY || !cfg.STRIPE_WEBHOOK_SECRET?.startsWith('whsec_'))) {
    throw new Error('Für Stripe Live sind API-Schlüssel und Webhook-Signatur erforderlich.');
  }
  const configuredBase = String(cfg.BASE_URL || cfg.RENDER_EXTERNAL_URL || '').trim();
  const platformDomain = String(cfg.SLIPLANE_DOMAIN || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const unresolvedBase = /\$\{?[A-Za-z_][A-Za-z0-9_]*\}?/.test(configuredBase);
  const base = configuredBase && !unresolvedBase
    ? configuredBase
    : platformDomain ? `https://${platformDomain}` : 'http://localhost:3000';
  const baseUrl = new URL(base);
  if (baseUrl.pathname !== '/' || baseUrl.search || baseUrl.hash || baseUrl.username || !['http:','https:'].includes(baseUrl.protocol)) throw new Error('BASE_URL muss eine HTTP(S)-Origin sein.');
  if (cfg.NODE_ENV === 'production' && (baseUrl.protocol !== 'https:' || !cfg.DB_PATH || !cfg.UPLOAD_DIR)) throw new Error('HTTPS, DB_PATH und UPLOAD_DIR sind im Hosting erforderlich.');
  const root = path.resolve(cfg.UPLOAD_DIR || path.join(__dirname,'uploads'));
  fs.mkdirSync(root, {recursive:true});
  const videoAvailable=cfg.VIDEO_GREETINGS_ENABLED==='1';
  const photoStorage = options.photoStorage || createPhotoStorage(cfg);
  const storageLimit = Number(cfg.S3_MAX_STORAGE_BYTES || 900 * 1024 ** 3);
  if (!Number.isSafeInteger(storageLimit) || storageLimit <= 100 * 1024 ** 2) throw new Error('S3_MAX_STORAGE_BYTES muss größer als 100 MiB sein.');
  const db = openDatabase(cfg.DB_PATH || path.join(__dirname,'events.db'));
  const backupService=createBackupService({config:cfg,db,mailer});
  const operationsMonitor=createOperationsMonitor({config:cfg,db,mailer});
  const uploadCapacity=createUploadCapacity({root,maxConcurrent:2,...options.uploadCapacityOptions,statfs:options.uploadCapacityStatfs});
  const eventUploads=createEventUploadQueues(options.eventUploadQueueOptions);
  sharp.concurrency(1);
  sharp.cache(false);
  // Unpaid draft events from the earlier one-trial-per-account flow can now
  // use the same free 25-photo test as newly created events.
  db.prepare("UPDATE events SET status='trial', trial_used=1 WHERE status='pending' AND owner_id IS NOT NULL AND deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM payments WHERE payments.event_id=events.id)").run();
  // Operator-only pilot provisioning. No guest endpoint can enable a pilot.
  // The original capability and owner remain unchanged; deleted albums stay deleted.
  if (cfg.PILOT_EVENT_ID) {
    const expires = Date.parse(cfg.PILOT_ENDS_AT || '');
    if (!Number.isFinite(expires) || !/^[a-z0-9][a-z0-9_-]{2,63}$/.test(cfg.PILOT_EVENT_ID)) throw new Error('Pilot-Konfiguration ungültig.');
    const title = String(cfg.PILOT_TITLE || '').trim();
    if (title.length > 120) throw new Error('Pilot-Titel zu lang.');
    db.prepare("UPDATE events SET status='pilot', expires_at=?, title=CASE WHEN ?='' THEN title ELSE ? END WHERE id=? AND owner_id IS NOT NULL AND deleted_at IS NULL AND status IN ('pending','trial','pilot')").run(expires,title,title,cfg.PILOT_EVENT_ID);
  }
  const stripe = options.stripe || (cfg.STRIPE_SECRET_KEY ? new Stripe(cfg.STRIPE_SECRET_KEY) : null);
  const paymentAdminEmails=new Set(String(cfg.PAYMENT_ADMIN_EMAILS||'').split(',').map(email=>email.trim().toLowerCase()).filter(Boolean));
  const partnerAdminEmails=new Set(String(cfg.PARTNER_ADMIN_EMAILS||cfg.PAYMENT_ADMIN_EMAILS||'').split(',').map(email=>email.trim().toLowerCase()).filter(Boolean));
  const ownerNotifier=require('./owner-notifications').createOwnerNotifier({cfg,db,mailer,fallbackRecipients:[...paymentAdminEmails],baseOrigin:baseUrl.origin});
  const app = express();
  if (cfg.TRUST_PROXY === '1') app.set('trust proxy', 1);
  app.use(helmet({contentSecurityPolicy:{directives:{'script-src':["'self'"], 'script-src-attr':["'none'"], 'img-src':["'self'",'data:','blob:'], 'upgrade-insecure-requests': baseUrl.protocol === 'https:' ? [] : null}}}));
  app.use((req,res,next)=>{ res.set('Cache-Control','no-store'); next(); });
  const lookup = id => db.prepare('SELECT * FROM events WHERE id=?').get(id);
  const own = (req,e) => !!(req.user && e && e.owner_id === req.user.id);
  const deletingUsers = new Set();
  const readDesign = e => {
    try { return JSON.parse(e?.design_json || '{}'); }
    catch { return {}; }
  };
  // Eigene Kartentexte (vom Veranstalter oder vom KI-Assistenten vorgeschlagen)
  const cardText = value => {
    const out={};
    if(!value||typeof value!=='object'||Array.isArray(value))return out;
    for(const key of ['kicker','invite','backKicker','backInvite']){
      const text=String(value[key]??'').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,CARD_TEXT_LIMITS[key]);
      if(text)out[key]=text;
    }
    return out;
  };
  // Kartenvorlagen des Design-Editors (public/card-templates.js)
  const CARD_TEMPLATES=['verlauf','klassik','botanik','minimal','nacht','boho','aquarell','konfetti','winter','foto'];
  const GALLERY_FRAMES=['polaroid','gallery','none'];
  // Name der Feier: bis zu drei Zeilen, für die Übersicht in einer Zeile mit Gedankenstrich
  const multilineTitle=value=>String(value||'').replace(/\r\n?/g,'\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g,' ').split('\n').map(line=>line.replace(/\s+/g,' ').trim()).filter(Boolean).slice(0,3).join('\n');
  const publicDesign = e => {
    const design=readDesign(e);
    return {
      title:typeof design.title==='string'?design.title:e?.title||'Veranstaltung',
      occasion:['wedding','birthday','party','summer','company','jubilee','graduation','other'].includes(design.occasion)?design.occasion:'other',
      theme:['afterglow','midnight','garden'].includes(design.theme)?design.theme:'afterglow',
      accent:/^#[0-9a-f]{6}$/i.test(design.accent||'')?design.accent:'#e99a69',
      font:['classic','palatino','modern','verdana','relaxed','typewriter'].includes(design.font)?design.font:'classic',
      customArtwork:design.customArtwork===true,
      qrPosition:['center','lowerCenter','lowerRight','none'].includes(design.qrPosition)?design.qrPosition:'center',
      cardText:cardText(design.cardText),
      cardTemplate:CARD_TEMPLATES.includes(design.cardTemplate)?design.cardTemplate:'verlauf',
      hasCover:typeof design.coverFilename==='string'&&/^[a-z0-9-]+\.jpg$/.test(design.coverFilename),
      // Gästeseite: Hintergrundfoto und Bilderrahmen der Galerie
      hasBackground:typeof design.backgroundFilename==='string'&&/^design-[a-z0-9-]+\.jpg$/.test(design.backgroundFilename),
      frame:GALLERY_FRAMES.includes(design.frame)?design.frame:'polaroid',
      titleCustom:design.titleCustom===true
    };
  };
  const relevantPaymentEvents=new Set(['refund.created','refund.updated','refund.failed','charge.refunded','charge.dispute.created','charge.dispute.updated','charge.dispute.closed','charge.dispute.funds_reinstated','charge.dispute.funds_withdrawn','invoice.finalized','invoice.finalization_failed','invoice.paid','invoice.payment_failed']);
  const paymentAlertEvents=new Set(['refund.created','refund.updated','refund.failed','charge.refunded','charge.dispute.created','charge.dispute.updated','charge.dispute.closed','charge.dispute.funds_reinstated','charge.dispute.funds_withdrawn','invoice.finalization_failed','invoice.payment_failed','customer.withdrawal.submitted']);
  function paymentForStripeObject(object) {
    const paymentIntent=typeof object.payment_intent==='string'?object.payment_intent:object.payment_intent?.id;
    if(paymentIntent){const payment=db.prepare('SELECT * FROM payments WHERE stripe_payment_intent_id=?').get(paymentIntent);if(payment)return payment;}
    const paymentId=object.metadata?.paymentId;
    if(paymentId){const payment=db.prepare('SELECT * FROM payments WHERE id=?').get(paymentId);if(payment)return payment;}
    const charge=typeof object.charge==='string'?object.charge:object.charge?.id;
    if(charge){const refund=db.prepare('SELECT payment_id FROM refunds WHERE stripe_refund_id=?').get(charge);if(refund)return db.prepare('SELECT * FROM payments WHERE id=?').get(refund.payment_id);}
    return null;
  }
  function auditPaymentEvent({stripeEventId=null,paymentId,source,eventType,status,amountCents=null,actorEmail=null,note=null,details={}}) {
    const id=crypto.randomUUID(),now=Date.now();
    db.prepare('INSERT INTO payment_events (id,stripe_event_id,payment_id,source,event_type,status,amount_cents,actor_email,note,details_json,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(id,stripeEventId,paymentId,source,eventType,status,amountCents,actorEmail,note,JSON.stringify(details),now);
    if(paymentAlertEvents.has(eventType)||eventType.startsWith('manual.refund.'))db.prepare('INSERT INTO payment_alerts (event_id,status,attempts,created_at) VALUES (?,\'pending\',0,?)').run(id,now);
    return id;
  }
  async function flushPaymentAlerts() {
    const pending=db.prepare("SELECT a.event_id,a.attempts,p.id payment_id,p.event_id album_id,p.amount_cents,e.event_type,e.status,e.amount_cents event_amount,e.note,e.details_json FROM payment_alerts a JOIN payment_events e ON e.id=a.event_id JOIN payments p ON p.id=e.payment_id ORDER BY e.created_at LIMIT 20").all();
    const recipient=String(cfg.PAYMENT_ALERT_EMAIL||[...paymentAdminEmails][0]||cfg.BREVO_SENDER_EMAIL||'').trim();
    for(const alert of pending){
      try{
        if(!recipient||!mailer)throw new Error(!recipient?'PAYMENT_ALERT_EMAIL fehlt.':'Brevo-Versand ist nicht eingerichtet.');
        const info=JSON.parse(alert.details_json||'{}');
        await mailer({to:recipient,subject:`FinalSnap Zahlung: ${alert.event_type}`,text:[`Zahlungsereignis: ${alert.event_type}`,`Status: ${alert.status}`,`Album-ID: ${alert.album_id}`,`Zahlungs-ID: ${alert.payment_id}`,`Betrag: ${((alert.event_amount??alert.amount_cents??alert.amount_cents??0)/100).toFixed(2)} EUR`,alert.note?`Notiz: ${alert.note}`:'',`Details: ${JSON.stringify(info)}`,'Prüfen: Stripe Dashboard und interner Zahlungsablauf.'].filter(Boolean).join('\n')});
        db.prepare("UPDATE payment_alerts SET status='sent',attempts=attempts+1,last_error=NULL,sent_at=? WHERE event_id=?").run(Date.now(),alert.event_id);
      }catch(error){
        db.prepare('UPDATE payment_alerts SET attempts=attempts+1,last_error=? WHERE event_id=?').run(String(error.message||error).slice(0,300),alert.event_id);
        console.error('Zahlungsalarm konnte nicht versendet werden:',String(error.message||error));
      }
    }
  }
  async function flushContractConfirmations() {
    const pending=db.prepare("SELECT c.*,p.amount_cents,p.customer_type,p.early_start_requested_at,p.early_start_acknowledged_at,p.terms_version,p.stripe_invoice_id,e.id album_id,e.title,e.event_date,e.email FROM contract_confirmations c JOIN payments p ON p.id=c.payment_id JOIN events e ON e.id=p.event_id WHERE c.status='pending' ORDER BY c.created_at LIMIT 20").all();
    for(const confirmation of pending){
      try{
        if(!mailer)throw new Error('Brevo-Versand ist nicht eingerichtet.');
        if(!confirmation.stripe_invoice_id||!stripe?.invoices?.retrieve)throw new Error('Die Stripe-Rechnung ist noch nicht verfügbar.');
        const invoice=await stripe.invoices.retrieve(confirmation.stripe_invoice_id);
        if(invoice.status!=='paid'||!invoice.invoice_pdf)throw new Error('Die bezahlte Stripe-PDF-Rechnung ist noch nicht verfügbar.');
        const invoiceUrl=new URL(invoice.invoice_pdf);
        if(invoiceUrl.protocol!=='https:'||!['invoice.stripe.com','pay.stripe.com'].includes(invoiceUrl.hostname))throw new Error('Stripe hat keinen gültigen sicheren Rechnungslink geliefert.');
        const invoicePdf=await invoicePdfFetcher(invoice.invoice_pdf);
        const guidePdf = await fs.promises.readFile(path.join(__dirname, 'assets', 'FinalSnap-Checkliste.pdf'));
        const receiptPdf=await createPaymentReceipt({invoice,isTestMode:invoice.livemode===false});
        const message=createContractConfirmation({confirmation,baseUrl:baseUrl.origin,storageLimitBytes:bookedStorageLimit(cfg),invoiceNumber:invoice.number,invoiceUrl:invoice.invoice_pdf,isTestMode:invoice.livemode===false});
        const safeInvoiceName=String(invoice.number||confirmation.album_id).replace(/[^a-zA-Z0-9_-]/g,'-');
        await mailer({to:confirmation.recipient,...message,attachments:[
          {name:`FinalSnap-Rechnung-${safeInvoiceName}.pdf`,content:invoicePdf.toString('base64')},
          {name:`FinalSnap-Zahlungsbestaetigung-${safeInvoiceName}.pdf`,content:receiptPdf.toString('base64')},
          {name:'FinalSnap-Checkliste.pdf',content:guidePdf.toString('base64')}
        ]});
        db.prepare("UPDATE contract_confirmations SET status='sent',recipient='',attempts=attempts+1,last_error=NULL,sent_at=? WHERE payment_id=?").run(Date.now(),confirmation.payment_id);
      }catch(error){
        db.prepare("UPDATE contract_confirmations SET attempts=attempts+1,last_error=? WHERE payment_id=?").run(String(error.message||error).slice(0,300),confirmation.payment_id);
        console.error('Vertragsbestätigung konnte nicht versendet werden:',String(error.message||error));
      }
    }
  }
  async function flushWithdrawalConfirmations() {
    const sending=app.locals.withdrawalEmailsInFlight||(app.locals.withdrawalEmailsInFlight=new Set());
    const pending=db.prepare("SELECT w.*,e.id album_id,e.title FROM withdrawal_confirmations w JOIN payments p ON p.id=w.payment_id JOIN events e ON e.id=p.event_id WHERE w.status='pending' ORDER BY w.submitted_at LIMIT 20").all();
    for(const notice of pending){
      if(sending.has(notice.payment_id))continue;
      sending.add(notice.payment_id);
      try{
        if(!mailer)throw new Error('Brevo-Versand ist nicht eingerichtet.');
        await mailer({to:notice.recipient,subject:'Eingangsbestätigung deines Widerrufs · FinalSnap',text:[
          'Eingangsbestätigung – Widerruf bei FinalSnap','',
          `Vertrag: FinalSnap Fotoalbum „${notice.title}“ (Album-ID ${notice.album_id}).`,
          `Name: ${notice.customer_name}`,
          `E-Mail für die Eingangsbestätigung: ${notice.recipient}`,
          `Eingang: ${new Date(notice.submitted_at).toLocaleString('de-DE',{dateStyle:'long',timeStyle:'medium',timeZone:'Europe/Berlin'})} Uhr (Europe/Berlin).`,
          '',`Deine Erklärung: ${notice.statement}`,'',
          'Wir bestätigen den Eingang deines Widerrufs. Die Erstattung und die weitere Vertragsabwicklung werden separat geprüft; diese Eingangsbestätigung ist noch keine Bestätigung einer bereits ausgeführten Erstattung.'
        ].join('\n')});
        db.prepare("UPDATE withdrawal_confirmations SET status='sent',attempts=attempts+1,last_error=NULL,sent_at=? WHERE payment_id=?").run(Date.now(),notice.payment_id);
      }catch(error){
        db.prepare('UPDATE withdrawal_confirmations SET attempts=attempts+1,last_error=? WHERE payment_id=?').run(String(error.message||error).slice(0,300),notice.payment_id);
        console.error('Widerrufsbestätigung konnte nicht versendet werden:',String(error.message||error));
      }finally{sending.delete(notice.payment_id);}
    }
  }
  async function flushAccountDeletionConfirmations() {
    const now=Date.now();
    db.prepare('DELETE FROM account_deletion_confirmations WHERE created_at<?').run(now-7*86400000);
    const pending=db.prepare('SELECT * FROM account_deletion_confirmations ORDER BY created_at LIMIT 20').all();
    const sending=app.locals.accountDeletionEmailsInFlight||(app.locals.accountDeletionEmailsInFlight=new Set());
    for(const notice of pending){
      if(sending.has(notice.id))continue;
      sending.add(notice.id);
      try{
        if(!mailer)throw new Error('Brevo-Versand ist nicht eingerichtet.');
        const deletedAt=new Date(notice.created_at).toLocaleString('de-DE',{dateStyle:'long',timeStyle:'short',timeZone:'Europe/Berlin'});
        await mailer({to:notice.recipient,subject:'Dein FinalSnap-Konto wurde gelöscht',text:[
          'Bestätigung der Kontolöschung bei FinalSnap','',
          `Dein Veranstalterkonto wurde am ${deletedAt} dauerhaft gelöscht.`,
          'Deine Anmeldedaten und Sitzungen sowie deine Veranstaltungsalben, Fotos, Gästebucheinträge und Gästelinks wurden aus dem aktiven Dienst gelöscht. Foto-Sicherungskopien werden bei der Löschung ebenfalls zur Entfernung vorgemerkt; frühere Objektversionen laufen spätestens nach sieben Tagen ab. Ältere Datenbank-Sicherungskopien können gelöschte Kontodaten noch bis zu 30 Tage enthalten.',
          'Erforderliche Rechnungs- und Buchungsbelege zu bereits bezahlten Bestellungen bleiben getrennt vom Konto so lange aufbewahrt, wie es gesetzlich vorgeschrieben ist. Rechnungen sind grundsätzlich acht Jahre aufzubewahren (§ 14b UStG).',
          'Die Löschung kann nicht rückgängig gemacht werden. Du kannst ein neues Konto erstellen; frühere Alben und Fotos lassen sich nicht wiederherstellen.',
          '',`Fragen: info@finalsnap.de · ${baseUrl.origin}`
        ].join('\n')});
        db.prepare('DELETE FROM account_deletion_confirmations WHERE id=?').run(notice.id);
      }catch(error){
        db.prepare('UPDATE account_deletion_confirmations SET attempts=attempts+1,last_error=? WHERE id=?').run(String(error.message||error).slice(0,300),notice.id);
        console.error('Kontolöschungsbestätigung konnte nicht versendet werden:',String(error.message||error));
      }finally{sending.delete(notice.id);}
    }
  }
  function refreshRefundState(paymentId) {
    const payment=db.prepare('SELECT * FROM payments WHERE id=?').get(paymentId);
    const refunded=Number(db.prepare("SELECT COALESCE(SUM(amount_cents),0) amount FROM refunds WHERE payment_id=? AND status='succeeded'").get(paymentId).amount);
    if(refunded>=payment.amount_cents){
      db.prepare("UPDATE payments SET status='refunded',refunded_at=COALESCE(refunded_at,?) WHERE id=?").run(Date.now(),paymentId);
    }else if(refunded>0){
      db.prepare("UPDATE payments SET status='partially_refunded' WHERE id=? AND status!='disputed'").run(paymentId);
    }else{
      db.prepare("UPDATE payments SET status='paid',refunded_at=NULL WHERE id=? AND status IN ('refunded','partially_refunded','disputed_lost')").run(paymentId);
      db.prepare("UPDATE events SET status='paid' WHERE id=? AND status='refunded'").run(payment.event_id);
    }
    return refunded;
  }
  function fulfill(notification) {
    const object=notification.data.object,type=notification.type;
    if(notification.livemode!==stripeLive||(typeof object.livemode==='boolean'&&object.livemode!==stripeLive))throw new Error('Stripe-Webhook aus abweichendem Zahlungsmodus.');
    if(db.prepare('SELECT 1 FROM webhook_receipts WHERE id=?').get(notification.id))return false;
    const checkoutTypes=new Set(['checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.async_payment_failed','checkout.session.expired']);
    if(!checkoutTypes.has(type)&&!relevantPaymentEvents.has(type)){db.prepare('INSERT INTO webhook_receipts VALUES (?,?)').run(notification.id,Date.now());return false;}
    let payment;
    if(checkoutTypes.has(type))payment=db.prepare('SELECT p.* FROM payments p LEFT JOIN payment_attempts a ON a.payment_id=p.id WHERE p.stripe_session_id=? OR a.stripe_session_id=? LIMIT 1').get(object.id,object.id);
    else payment=paymentForStripeObject(object);
    if(!payment)throw new Error(`Unbekanntes Zahlungsereignis ${type}; Webhook erneut zustellen`);
    let alert=paymentAlertEvents.has(type);
    let newlyPaid=false;
    db.transaction(()=>{
      const now=Date.now();
      db.prepare('INSERT INTO webhook_receipts VALUES (?,?)').run(notification.id,now);
      const attempt=db.prepare('SELECT * FROM payment_attempts WHERE stripe_session_id=?').get(object.id);
      if(checkoutTypes.has(type)){
        const metadata=object.metadata||{};
        const consentMatches=(metadata.customerType||'consumer')===payment.customer_type&&(metadata.earlyStartRequest||'false')===String(!!payment.early_start_requested_at)&&(metadata.earlyStartAcknowledged||'false')===String(!!payment.early_start_acknowledged_at)&&(metadata.termsAccepted||'false')===String(!!payment.terms_accepted_at)&&(metadata.termsVersion||'')===(payment.terms_version||'');
        if(object.currency!=='eur'||object.amount_total!==payment.amount_cents||object.mode!=='payment'||metadata.paymentId!==payment.id||metadata.eventId!==payment.event_id||!consentMatches)throw new Error('Zahlungsdaten stimmen nicht überein');
        if(attempt)db.prepare('UPDATE payment_attempts SET status=?,updated_at=? WHERE id=?').run(type==='checkout.session.expired'?'expired':type==='checkout.session.async_payment_failed'?'failed':object.payment_status==='paid'?'paid':'complete',now,attempt.id);
        if(object.payment_intent){const pi=typeof object.payment_intent==='string'?object.payment_intent:object.payment_intent.id;db.prepare('UPDATE payments SET stripe_payment_intent_id=? WHERE id=?').run(pi,payment.id);}
        if(object.invoice||object.customer){const invoice=typeof object.invoice==='string'?object.invoice:object.invoice?.id;const customer=typeof object.customer==='string'?object.customer:object.customer?.id;db.prepare('UPDATE payments SET stripe_invoice_id=COALESCE(?,stripe_invoice_id),stripe_customer_id=COALESCE(?,stripe_customer_id) WHERE id=?').run(invoice,customer,payment.id);}
        if(['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(type)&&object.payment_status==='paid'&&payment.status==='pending'){
          const e=lookup(payment.event_id);
          if(['pending','trial'].includes(e.status)&&!e.deleted_at){const eventEnd=e.event_date?eventDeadline(e.event_date):e.expires_at||now+payment.months*30*86400000;db.prepare("UPDATE events SET status='paid',expires_at=? WHERE id=?").run(eventEnd,e.id);db.prepare("UPDATE payments SET status='paid',paid_at=COALESCE(paid_at,?) WHERE id=?").run(now,payment.id);newlyPaid=true;db.prepare("INSERT OR IGNORE INTO contract_confirmations (payment_id,recipient,status,attempts,created_at) VALUES (?,?,'pending',0,?)").run(payment.id,e.email,now);}
        }
      }else if(type.startsWith('refund.')||type==='charge.refunded'){
        const refund=type==='charge.refunded'?null:object;
        const amount=Number(refund?.amount??object.amount_refunded??0),refundStatus=type==='refund.failed'?'failed':refund?.status==='succeeded'||type==='charge.refunded'?'succeeded':'pending';
        if(refund){
          const known=db.prepare('SELECT * FROM refunds WHERE stripe_refund_id=?').get(refund.id)||db.prepare('SELECT * FROM refunds WHERE id=?').get(refund.metadata?.decisionId||'');
          if(known)db.prepare('UPDATE refunds SET stripe_refund_id=COALESCE(stripe_refund_id,?),status=?,updated_at=? WHERE id=?').run(refund.id,refundStatus,now,known.id);
          else db.prepare("INSERT INTO refunds (id,payment_id,stripe_refund_id,amount_cents,reason,decision_note,actor_email,status,created_at,updated_at) VALUES (?,?,?,?,'stripe','Von Stripe gemeldet','Stripe',?,?,?)").run(crypto.randomUUID(),payment.id,refund.id,amount,refundStatus,now,now);
        }else if(object.refunded){db.prepare("UPDATE refunds SET status='succeeded',updated_at=? WHERE payment_id=? AND status IN ('submitted','pending')").run(now,payment.id);}
        refreshRefundState(payment.id);
        alert=true;
      }else if(type.startsWith('charge.dispute.')){
        if(type==='charge.dispute.created'||type==='charge.dispute.updated'||type==='charge.dispute.funds_withdrawn')db.prepare("UPDATE payments SET status='disputed' WHERE id=? AND status NOT IN ('refunded','disputed_lost')").run(payment.id);
        if(type==='charge.dispute.closed'){
          if(['won','warning_closed'].includes(object.status)){db.prepare("UPDATE payments SET status='paid' WHERE id=? AND status IN ('disputed','disputed_lost')").run(payment.id);db.prepare("UPDATE events SET status='paid' WHERE id=? AND status='refunded'").run(payment.event_id);refreshRefundState(payment.id);}
          else if(object.status==='lost'){db.prepare("UPDATE payments SET status='disputed_lost',refunded_at=? WHERE id=?").run(now,payment.id);db.prepare("UPDATE events SET status='refunded' WHERE id=? AND status='paid'").run(payment.event_id);}
        }
        if(type==='charge.dispute.funds_reinstated'){db.prepare("UPDATE payments SET status='paid',refunded_at=NULL WHERE id=? AND status='disputed_lost'").run(payment.id);db.prepare("UPDATE events SET status='paid' WHERE id=? AND status='refunded'").run(payment.event_id);refreshRefundState(payment.id);}
        alert=true;
      }
      const safeDetails={objectId:object.id,status:object.status||object.payment_status||null,reason:object.reason||null,amount:object.amount??object.amount_refunded??object.amount_total??null,currency:object.currency||null,paymentIntent:typeof object.payment_intent==='string'?object.payment_intent:object.payment_intent?.id||null,charge:typeof object.charge==='string'?object.charge:object.charge?.id||null};
      const eventId=auditPaymentEvent({stripeEventId:notification.id,paymentId:payment.id,source:'stripe',eventType:type,status:object.status||object.payment_status||'received',amountCents:safeDetails.amount,details:safeDetails});
      if(alert&&!db.prepare('SELECT 1 FROM payment_alerts WHERE event_id=?').get(eventId))db.prepare("INSERT INTO payment_alerts (event_id,status,attempts,created_at) VALUES (?,'pending',0,?)").run(eventId,now);
    })();
    // Info-Mail an den Betreiber erst nach erfolgreicher Buchung; blockiert den Webhook nicht.
    if(newlyPaid)ownerNotifier.payment({paymentId:payment.id});
    return true;
  }
  app.post('/api/stripe/webhook', express.raw({type:'application/json',limit:'1mb'}),async(req,res)=>{
    if (!stripe || !cfg.STRIPE_WEBHOOK_SECRET) return fail(res,503,'Stripe noch nicht eingerichtet.');
    let event;
    try { event = stripe.webhooks.constructEvent(req.body,req.headers['stripe-signature'],cfg.STRIPE_WEBHOOK_SECRET); }
    catch { return fail(res,400,'Ungültige Webhook-Signatur.'); }
    try { fulfill(event); await flushContractConfirmations(); await flushWithdrawalConfirmations(); await flushPaymentAlerts(); await partnerProgram.flushBookingNotifications().catch(error=>console.error('Partner-Benachrichtigung:',error.message)); res.json({received:true}); }
    catch(err) { console.error('Webhook:',err.message); fail(res,500,'Zahlungsbestätigung konnte nicht verarbeitet werden.'); }
  });
  app.use(express.json({limit:'32kb'}));
  app.use((req,res,next)=>{
    const match = /(?:^|;\s*)event_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '');
    if(match) {
      const session = db.prepare('SELECT s.*, u.email, u.email_verified_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE token_hash=? AND expires_at>?').get(hash(match[1]),Date.now());
      if(session) {req.user={id:session.user_id,email:session.email}; req.session=session;}
    }
    next();
  });
  // Guest uploads are unauthenticated but must originate from the application.
  app.use((req,res,next)=>{
    if (!['POST','PATCH','DELETE','PUT'].includes(req.method)) return next();
    if(req.headers.origin !== baseUrl.origin) return fail(res,403,'Ungültige Herkunft der Anfrage.');
    if(req.user && req.headers['x-csrf-token'] !== req.session.csrf) return fail(res,403,'Sicherheits-Token fehlt.');
    next();
  });
  const authLimit=rateLimit({windowMs:15*60*1000,limit:20,standardHeaders:'draft-8',legacyHeaders:false});
  const uploadLimit=rateLimit({windowMs:60*1000,limit:120,standardHeaders:'draft-8',legacyHeaders:false,keyGenerator:req=>`${ipKeyGenerator(req.ip)}:${req.guestTokenHash||req.user?.id||'guest'}`});
  const guestbookLimit=rateLimit({windowMs:15*60*1000,limit:5,standardHeaders:'draft-8',legacyHeaders:false});
  const experienceReviewLimit=rateLimit({windowMs:6*60*60*1000,limit:3,standardHeaders:'draft-8',legacyHeaders:false});
  function authenticated(req,res,next) { if(!req.user){ if(req.method==='GET'&&!req.path.startsWith('/api/')&&req.accepts(['html','json'])==='html')return res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`); return fail(res,401,'Bitte anmelden.'); } if(deletingUsers.has(req.user.id)) return fail(res,409,'Kontolöschung läuft. Bitte kurz warten.'); next(); }
  function loginRequired(req,res,next) {
    if(!req.user){ if(req.method==='GET'&&!req.path.startsWith('/api/')&&req.accepts(['html','json'])==='html')return res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`); return fail(res,401,'Bitte anmelden.'); }
    if(deletingUsers.has(req.user.id)) return fail(res,409,'Kontolöschung läuft. Bitte kurz warten.');
    if(!req.session.email_verified_at){
      if(req.method==='GET'&&!req.path.startsWith('/api/')&&req.accepts(['html','json'])==='html')return res.redirect('/verify-email?required=1');
      return fail(res,403,'Bitte bestätige zuerst deine E-Mail-Adresse.');
    }
    next();
  }
  async function passwordHash(password,salt=random()) {return `${salt}:${(await scrypt(password,salt,64)).toString('hex')}`;}
  function startSession(req,res,user) {
    const token=random(), csrf=random();
    db.prepare('INSERT INTO sessions VALUES (?,?,?,?)').run(hash(token),user.id,csrf,Date.now()+7*86400000);
    res.cookie('event_session',token,{httpOnly:true,secure:baseUrl.protocol==='https:',sameSite:'lax',maxAge:7*86400000,path:'/'});
    res.json({user:{id:user.id,email:user.email},csrf});
  }
  app.post('/api/auth/register',authLimit,wrap(async(req,res)=>{
    const email=String(req.body.email||'').trim().toLowerCase(), password=req.body.password;
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length>254 || typeof password!=='string' || password.length<12 || password.length>128) return fail(res,400,'Gültige E-Mail und Passwort mit 12–128 Zeichen erforderlich.');
    const encoded=await passwordHash(password);
    const user={id:crypto.randomUUID(),email};
    try {db.prepare('INSERT INTO users (id,email,password_hash,created_at) VALUES (?,?,?,?)').run(user.id,email,encoded,Date.now());}
    catch(err) {if(err.code==='SQLITE_CONSTRAINT_UNIQUE') return fail(res,409,'Mit dieser E-Mail gibt es schon ein Konto. Bitte melde dich an – falls du dein Passwort nicht mehr weißt, kannst du es zurücksetzen.'); throw err;}
    if(mailer){const token=random();db.prepare('INSERT INTO email_verifications VALUES (?,?,?)').run(hash(token),user.id,Date.now()+86400000);
      try{await mailer({to:email,subject:'Willkommen bei FinalSnap – bestätige deine E-Mail',text:`Dein Konto ist erstellt.\nBestätige deine E-Mail-Adresse: ${baseUrl.origin}/verify-email#${token}\nDer Link gilt 24 Stunden.\nDein Veranstalterkonto: ${baseUrl.origin}/dashboard\nFalls du kein Konto erstellt hast, ignoriere diese Nachricht.`});}
      catch{db.prepare('DELETE FROM email_verifications WHERE token_hash=?').run(hash(token));console.error('Registrierungs-E-Mail konnte nicht zugestellt werden.');}}
    ownerNotifier.registration({email});
    startSession(req,res,user);
  }));
  app.post('/api/auth/login',authLimit,wrap(async(req,res)=>{
    const user=db.prepare('SELECT * FROM users WHERE email=?').get(String(req.body.email||'').trim().toLowerCase());
    const password=req.body.password;
    if(typeof password!=='string' || password.length>128) return fail(res,401,'Anmeldedaten stimmen nicht.');
    const [salt,stored]=(user?.password_hash || `${'0'.repeat(64)}:${'0'.repeat(128)}`).split(':');
    const derived=await scrypt(password,salt,64);
    if(!crypto.timingSafeEqual(Buffer.from(stored,'hex'),derived) || !user) return fail(res,401,'Anmeldedaten stimmen nicht.');
    startSession(req,res,user);
  }));
  app.get('/api/auth/me',authenticated,(req,res)=>{
    const profile=db.prepare('SELECT display_name,email_verified_at FROM users WHERE id=?').get(req.user.id);
    res.json({user:{...req.user,displayName:profile?.display_name||''},csrf:req.session.csrf,emailVerified:!!profile?.email_verified_at,emailDeliveryAvailable:!!mailer,canManagePartners:!!profile?.email_verified_at&&partnerAdminEmails.has(String(req.user.email||'').toLowerCase())});
  });
  app.patch('/api/auth/profile',loginRequired,(req,res)=>{
    const displayName=String(req.body.displayName||'').trim().replace(/\s+/g,' ');
    if(!displayName||displayName.length>60||/[<>\x00-\x1f]/.test(displayName))return fail(res,400,'Bitte gib deinen Vornamen ein (höchstens 60 Zeichen).');
    db.prepare('UPDATE users SET display_name=? WHERE id=?').run(displayName,req.user.id);
    res.json({displayName});
  });
  app.post('/api/auth/forgot-password',authLimit,wrap(async(req,res)=>{
    if(!mailer)return fail(res,503,'Passwort zurücksetzen ist noch nicht verfügbar: Der E-Mail-Versand wird gerade eingerichtet.');
    const user=db.prepare('SELECT * FROM users WHERE email=?').get(String(req.body.email||'').trim().toLowerCase());
    if(user){const token=random();db.prepare('INSERT INTO password_resets VALUES (?,?,?)').run(hash(token),user.id,Date.now()+3600000);
      try{await mailer({to:user.email,subject:'Passwort zurücksetzen · FinalSnap',text:`Neues Passwort festlegen: ${baseUrl.origin}/reset-password#${token}\nDieser Link ist eine Stunde gültig. Falls du ihn nicht angefordert hast, ignoriere diese Nachricht.`});}catch{db.prepare('DELETE FROM password_resets WHERE token_hash=?').run(hash(token));}}
    res.json({success:true,message:'Falls ein Konto existiert, erhältst du einen Link zum Zurücksetzen.'});
  }));
  app.post('/api/auth/reset-password',authLimit,wrap(async(req,res)=>{
    const token=String(req.body.token||''),password=req.body.password;
    if(!/^[a-f0-9]{64}$/.test(token)||typeof password!=='string'||password.length<12||password.length>128)return fail(res,400,'Gültigen Link und Passwort mit 12–128 Zeichen verwenden.');
    const encoded=await passwordHash(password);
    const changed=db.transaction(()=>{const record=db.prepare('SELECT * FROM password_resets WHERE token_hash=? AND expires_at>?').get(hash(token),Date.now());if(!record)return false;
      db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(encoded,record.user_id);db.prepare('DELETE FROM password_resets WHERE user_id=?').run(record.user_id);db.prepare('DELETE FROM sessions WHERE user_id=?').run(record.user_id);return true;})();
    if(!changed)return fail(res,400,'Link ungültig oder abgelaufen. Bitte einen neuen anfordern.');res.clearCookie('event_session',{path:'/'});res.json({success:true});
  }));
  app.post('/api/auth/request-verification',authLimit,authenticated,wrap(async(req,res)=>{
    if(!mailer)return fail(res,503,'E-Mail-Versand ist noch nicht eingerichtet.');
    db.prepare('DELETE FROM email_verifications WHERE user_id=?').run(req.user.id);
    const token=random();const expires=Date.now()+86400000;
    db.prepare('INSERT INTO email_verifications VALUES (?,?,?)').run(hash(token),req.user.id,expires);
    try{await mailer({to:req.user.email,subject:'Bestätige deine E-Mail-Adresse · FinalSnap',text:`Bestätige deine E-Mail-Adresse: ${baseUrl.origin}/verify-email#${token}\nDieser Link ist 24 Stunden gültig. Falls du ihn nicht angefordert hast, ignoriere diese Nachricht.`});}
    catch(error){db.prepare('DELETE FROM email_verifications WHERE token_hash=?').run(hash(token));console.error('Bestätigungsmail: Versandstatus',Number(error.deliveryStatus)||'Netzwerkfehler');return fail(res,503,error.deliveryHint||'E-Mail-Versand nicht erreichbar. Bitte später erneut versuchen.');}
    res.json({success:true});
  }));
  app.post('/api/auth/verify-email',authLimit,(req,res)=>{
    const token=String(req.body.token||'');if(!/^[a-f0-9]{64}$/.test(token))return fail(res,400,'Bestätigungslink ungültig oder abgelaufen.');
    const verification=db.prepare('SELECT * FROM email_verifications WHERE token_hash=? AND expires_at>?').get(hash(token),Date.now());
    if(!verification)return fail(res,400,'Bestätigungslink ungültig oder abgelaufen.');
    db.transaction(()=>{db.prepare('UPDATE users SET email_verified_at=? WHERE id=?').run(Date.now(),verification.user_id);db.prepare('DELETE FROM email_verifications WHERE user_id=?').run(verification.user_id);})();res.json({success:true});
  });
  app.post('/api/auth/logout',authenticated,(req,res)=>{db.prepare('DELETE FROM sessions WHERE token_hash=?').run(req.session.token_hash);res.clearCookie('event_session',{path:'/'});res.json({success:true});});
  app.get('/api/storage',loginRequired,(req,res)=>{
    const disk=fs.statfsSync(root);
    const diskFreeBytes=Number(disk.bavail)*Number(disk.bsize);
    const diskTotalBytes=Number(disk.blocks)*Number(disk.bsize);
    const uploadDisk={freeBytes:diskFreeBytes,totalBytes:diskTotalBytes,warning:diskFreeBytes<uploadDiskWarningThreshold(diskTotalBytes),uploadsPaused:diskFreeBytes<MIN_UPLOAD_FREE_BYTES,minimumFreeBytes:MIN_UPLOAD_FREE_BYTES};
    if (photoStorage.mode === 's3') {
      const usedBytes = Number(db.prepare('SELECT COALESCE(SUM(bytes),0) bytes FROM photos').get().bytes);
      const freeBytes = Math.max(0, storageLimit - usedBytes);
      const warning=freeBytes<200*MiB||uploadDisk.warning;
      return res.json({freeBytes,totalBytes:storageLimit,usedBytes,warning,uploadsPaused:freeBytes<100*MiB||uploadDisk.uploadsPaused,location:'object-storage',uploadDisk});
    }
    res.json({freeBytes:diskFreeBytes,totalBytes:diskTotalBytes,usedBytes:diskTotalBytes-diskFreeBytes,warning:uploadDisk.warning,uploadsPaused:uploadDisk.uploadsPaused,location:'server-disk',uploadDisk});
  });
  app.get('/api/plans',(req,res)=>{const plan=PLANS.event;res.json({event:{...plan,photoLimit:null,storageLimitMB:Math.floor(bookedStorageLimit(cfg)/1024**2),storageLimitGB:Number((bookedStorageLimit(cfg)/1024**3).toFixed(1))}});});
  app.get('/api/reviews',(req,res)=>{
    const reviews=db.prepare('SELECT rating,message,created_at FROM experience_reviews WHERE approved=1 AND publish_consent=1 ORDER BY created_at DESC LIMIT 30').all();
    const summary=db.prepare('SELECT COUNT(*) count,AVG(rating) average FROM experience_reviews WHERE approved=1 AND publish_consent=1').get();
    res.json({reviews,summary:{count:Number(summary.count||0),average:summary.average===null?null:Number(Number(summary.average).toFixed(1))}});
  });
  app.post('/api/reviews',experienceReviewLimit,(req,res)=>{
    if(String(req.body?.website||'').trim())return res.status(201).json({success:true});
    const rating=Number(req.body?.rating),message=String(req.body?.message||'').trim(),tried=req.body?.tried===true,publishConsent=req.body?.publishConsent===true;
    if(!Number.isInteger(rating)||rating<1||rating>5)return fail(res,400,'Bitte wähle eine Sternebewertung aus.');
    if(message.length<12||message.length>1200)return fail(res,400,'Bitte schreibe mindestens 12 und höchstens 1.200 Zeichen.');
    if(!tried)return fail(res,400,'Bitte bestätige, dass du FinalSnap selbst ausprobiert hast.');
    const now=Date.now();
    db.prepare('INSERT INTO experience_reviews (id,rating,message,tester_attested,publish_consent,publish_consent_at,approved,created_at) VALUES (?,?,?,?,?,?,0,?)').run(crypto.randomUUID(),rating,message,1,publishConsent?1:0,publishConsent?now:null,now);
    res.status(201).json({success:true,message:'Danke für deine Rückmeldung. Wir prüfen sie, bevor etwas öffentlich erscheint.'});
  });
  app.get('/api/events',loginRequired,(req,res)=>{
    const events=db.prepare(`SELECT e.*, COUNT(p.id) photoCount, COALESCE(SUM(p.bytes),0) storageBytes
      FROM events e LEFT JOIN photos p ON p.event_id=e.id
      WHERE e.owner_id=? AND e.deleted_at IS NULL GROUP BY e.id ORDER BY e.created_at DESC`).all(req.user.id);
    res.json({events:events.map(e=>{const payment=db.prepare('SELECT id,status,customer_type,paid_at,early_start_requested_at,early_start_acknowledged_at,terms_accepted_at,terms_version,stripe_invoice_id FROM payments WHERE event_id=?').get(e.id);const withdrawal=payment?db.prepare('SELECT submitted_at,status FROM withdrawal_confirmations WHERE payment_id=?').get(payment.id):null;return {...e,priceCents:partnerProgram.eventPriceCents(e),videoCount:videoAvailable?db.prepare('SELECT COUNT(*) count FROM video_greetings WHERE event_id=?').get(e.id).count:0,videoAvailable,expires_at:e.event_date?retentionUntil(e):e.expires_at,storageLimitBytes:eventStorageLimit(e,cfg),photoLimit:eventPhotoLimit(e,cfg),stripeLive,checkoutStarted:!!payment,customerType:payment?.customer_type||null,paymentStatus:payment?.status||null,paymentConcludedAt:payment?.paid_at||null,withdrawalSubmittedAt:withdrawal?.submitted_at||null,withdrawalConfirmationStatus:withdrawal?.status||null,earlyStartRequested:!!payment?.early_start_requested_at,earlyStartAcknowledged:!!payment?.early_start_acknowledged_at,termsAccepted:!!payment?.terms_accepted_at,termsVersion:payment?.terms_version||null,hasInvoice:!!payment?.stripe_invoice_id,readOnly:!active(e)&&readable(e),retentionUntil:retentionUntil(e),startsAt:startAt(e),guestUrl:readable(e)?`${baseUrl.origin}/event/${e.id}?token=${e.guest_token}`:null,...shareInfo(e)};})});
  });
  app.post('/api/events/:eventId/withdrawal',loginRequired,owner,wrap(async(req,res)=>{
    const customerName=String(req.body.customerName||'').trim().replace(/\s+/g,' ');
    if(!customerName||customerName.length>160)return fail(res,400,'Bitte deinen vollständigen Namen angeben (höchstens 160 Zeichen).');
    if(req.body.emailConfirmed!==true)return fail(res,400,'Bitte bestätige die E-Mail-Adresse für die Eingangsbestätigung.');
    const payment=db.prepare('SELECT id,status,customer_type,paid_at FROM payments WHERE event_id=?').get(req.event.id);
    if(!payment||payment.customer_type!=='consumer'||!payment.paid_at)return fail(res,409,'Für dieses Album ist kein bezahlter Verbrauchervertrag vorhanden.');
    const statement=`Hiermit widerrufe ich, ${customerName}, den Vertrag über das FinalSnap-Fotoalbum „${req.event.title}“ (Album-ID ${req.event.id}).`;
    const now=Date.now();
    const inserted=db.prepare("INSERT OR IGNORE INTO withdrawal_confirmations (payment_id,customer_name,recipient,statement,submitted_at,status,attempts) VALUES (?,?,?,?,?,'pending',0)").run(payment.id,customerName,req.user.email,statement,now);
    if(inserted.changes){auditPaymentEvent({paymentId:payment.id,source:'customer',eventType:'customer.withdrawal.submitted',status:'received',actorEmail:req.user.email,note:'Elektronischer Widerruf eingegangen',details:{customerName,recipient:req.user.email,statement,submittedAt:now}});}
    const confirmation=db.prepare('SELECT submitted_at FROM withdrawal_confirmations WHERE payment_id=?').get(payment.id);
    await flushWithdrawalConfirmations();
    await flushPaymentAlerts();
    const result=db.prepare('SELECT status,attempts,submitted_at FROM withdrawal_confirmations WHERE payment_id=?').get(payment.id);
    res.status(202).json({received:true,submittedAt:confirmation.submitted_at,confirmationStatus:result.status,email:req.user.email,attempts:result.attempts,message:result.status==='sent'?'Widerruf eingegangen. Die Eingangsbestätigung wurde per E-Mail versandt.':'Widerruf eingegangen und gespeichert. Die E-Mail-Eingangsbestätigung wird erneut versucht.'});
  }));
  app.get('/api/event/:eventId/invoice',loginRequired,owner,wrap(async(req,res)=>{
    const payment=db.prepare('SELECT stripe_invoice_id FROM payments WHERE event_id=?').get(req.event.id);
    if(!payment?.stripe_invoice_id||!stripe?.invoices?.retrieve)return fail(res,404,'Für dieses Album ist noch kein Stripe-Beleg verfügbar.');
    let invoice;
    try{invoice=await stripe.invoices.retrieve(payment.stripe_invoice_id);}catch(error){console.error('Stripe-Beleg konnte nicht geladen werden:',String(error.message||error));return fail(res,502,'Der Beleg ist gerade nicht erreichbar. Bitte später erneut versuchen.');}
    const url=invoice.invoice_pdf||invoice.hosted_invoice_url;
    if(!url)return fail(res,409,'Stripe erstellt den Beleg noch. Bitte später erneut versuchen.');
    let parsed;try{parsed=new URL(url);}catch{return fail(res,502,'Stripe hat keinen gültigen Beleg-Link geliefert.');}
    if(parsed.protocol!=='https:')return fail(res,502,'Stripe hat keinen sicheren Beleg-Link geliefert.');
    res.redirect(302,parsed.href);
  }));
  app.post('/api/events',loginRequired,wrap(async(req,res)=>{
    const id=String(req.body.eventId||''); const plan=PLANS.event; const title=String(req.body.title||'').trim(),eventDate=String(req.body.eventDate||'');
    if(!/^[a-z0-9][a-z0-9_-]{2,63}$/.test(id) || !title || title.length>120 || !validEventDate(eventDate)) return fail(res,400,'Bitte Event-ID, Titel und ein Veranstaltungsdatum innerhalb der nächsten 24 Monate angeben.');
    if(lookup(id) || fs.existsSync(path.join(root,id))) return fail(res,409,'Event-ID bereits vergeben, auch für Bestandsdaten.');
    const occasion=['wedding','birthday','party','summer','company','jubilee','graduation','other'].includes(req.body.occasion)?req.body.occasion:'other';
    const theme=['afterglow','midnight','garden'].includes(req.body.theme)?req.body.theme:'afterglow';
    const accent=/^#[0-9a-f]{6}$/i.test(String(req.body.accent||''))?String(req.body.accent).toLowerCase():'#efb85d';
    // During the test-only phase each newly created event can use the 25-photo
    // trial. Checkout remains a Stripe test checkout and can never charge live.
    const trial=req.body.trial!==false;
    const expiresAt=eventDeadline(eventDate);
    const occasionLabel={wedding:'Hochzeit',birthday:'Geburtstag',party:'Party',summer:'Sommerfest',company:'Firmenfeier',jubilee:'Jubiläum',graduation:'Abschlussfeier',other:'Feier'}[occasion];
    // New albums start as a shared gallery with video greetings on, matching what the home page promises.
    // Organisers can switch both off in the extras.
    db.prepare('INSERT INTO events (id,email,plan,amount_cents,status,created_at,owner_id,title,event_date,guest_token,moderation,guestbook_moderation,expires_at,design_json,guests_see_all,video_greetings_enabled) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,req.user.email,'event',plan.priceCents,'pending',Date.now(),req.user.id,title,eventDate,random(),req.body.moderation===true?1:0,req.body.guestbookModeration===false?0:1,expiresAt,JSON.stringify({occasion,theme,accent,title,occasionLabel}),req.body.sharedGallery===false?0:1,req.body.videoGreetings===false?0:1);
    if(trial)db.prepare("UPDATE events SET status='trial', trial_used=1 WHERE id=?").run(id);
    const {referralApplied,voucherApplied,unlocked}=await partnerProgram.applyToNewEvent(id,req.body);
    res.status(201).json({eventId:id,trial:!!trial,eventDate,referralApplied,voucherApplied:!!voucherApplied,unlocked:!!unlocked});
  }));
  app.get('/api/event/:eventId/availability',(req,res)=>res.json({available:/^[a-z0-9][a-z0-9_-]{2,63}$/.test(req.params.eventId)&&!lookup(req.params.eventId)&&!fs.existsSync(path.join(root,req.params.eventId))}));
  function owner(req,res,next) { const e=lookup(req.params.eventId); if(!own(req,e)) return fail(res,404,'Event nicht gefunden.'); req.event=e; next(); }
  function paymentAdminRequired(req,res,next) {
    if(!req.user) {
      if(req.method==='GET'&&!req.path.startsWith('/api/')&&req.accepts(['html','json'])==='html')return res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
      return fail(res,401,'Bitte anmelden.');
    }
    const user=db.prepare('SELECT email_verified_at FROM users WHERE id=?').get(req.user.id);
    if(!user?.email_verified_at||!paymentAdminEmails.has(String(req.user.email||'').toLowerCase()))return fail(res,403,'Kein Zugriff auf die Zahlungsverwaltung.');
    next();
  }
  function partnerAdminRequired(req,res,next) {
    if(!req.user) {
      if(req.method==='GET'&&!req.path.startsWith('/api/')&&req.accepts(['html','json'])==='html')return res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
      return fail(res,401,'Bitte anmelden.');
    }
    const user=db.prepare('SELECT email_verified_at FROM users WHERE id=?').get(req.user.id);
    if(!user?.email_verified_at||!partnerAdminEmails.has(String(req.user.email||'').toLowerCase()))return fail(res,403,'Kein Zugriff auf die Partnerverwaltung.');
    next();
  }
  const partnerProgram=createPartnerProgram({app,db,cfg,baseUrl,mailer,fail,wrap,loginRequired,owner,partnerAdminRequired,adminEmails:[...partnerAdminEmails],basePriceCents:PLANS.event.priceCents,
    // Gratis-Album für Partner: wie bezahlt, aber ohne Zahlung (keine Rechnung, kein Stripe).
    unlockFreeEvent:e=>db.prepare("UPDATE events SET status='paid',amount_cents=0,expires_at=? WHERE id=? AND status IN ('pending','trial') AND deleted_at IS NULL").run(e.event_date?eventDeadline(e.event_date):Date.now()+RETENTION_MS,e.id).changes===1,
    expireOpenCheckouts,
    // Push für Partner nutzt dieselben VAPID-Schlüssel wie die Foto-Erinnerungen der Gäste.
    push:{publicKey:()=>app.locals.guestReminders.publicKey(),send:(subscription,payload)=>{app.locals.guestReminders.publicKey();return (options.pushSender||((sub,body)=>webpush.sendNotification(sub,body,{TTL:24*3600,urgency:'normal',topic:'finalsnap-partner'})))(subscription,payload);}}});
  // Offene Stripe-Checkouts beenden, bevor ein Album ohne Zahlung freigeschaltet wird (z. B. per Gutschein).
  // false = eine Zahlung läuft gerade oder ist schon durch; dann nicht freischalten.
  async function expireOpenCheckouts(eventId){
    const payment=db.prepare('SELECT id FROM payments WHERE event_id=?').get(eventId);
    if(!payment)return true;
    const attempts=db.prepare("SELECT * FROM payment_attempts WHERE payment_id=? AND status IN ('open','creating','complete','paid')").all(payment.id);
    for(const attempt of attempts){
      if(attempt.status!=='open'||attempt.stripe_session_id.startsWith('creating_')||!stripe)return false;
      let session=null;
      try{session=await stripe.checkout.sessions.retrieve(attempt.stripe_session_id);}catch(error){if(error.code!=='resource_missing')return false;}
      if(session&&(session.status==='complete'||session.payment_status==='paid'))return false;
      if(session?.status==='open'){try{await stripe.checkout.sessions.expire(session.id);}catch{return false;}}
      db.prepare("UPDATE payment_attempts SET status='expired',updated_at=? WHERE id=?").run(Date.now(),attempt.id);
    }
    return true;
  }
  app.get('/ops/events',paymentAdminRequired,(req,res)=>res.sendFile(path.join(__dirname,'public','operations-admin.html')));
  app.get('/api/admin/upcoming-events',paymentAdminRequired,(req,res)=>{
    const parts=Object.fromEntries(berlinParts.formatToParts(new Date()).map(part=>[part.type,part.value]));
    const today=`${parts.year}-${parts.month}-${parts.day}`;
    const untilDate=new Date(`${today}T12:00:00Z`);untilDate.setUTCDate(untilDate.getUTCDate()+3);
    const through=untilDate.toISOString().slice(0,10);
    const events=db.prepare("SELECT id,title,event_date eventDate,status,upload_successes uploadSuccesses,upload_failures uploadFailures FROM events WHERE event_date BETWEEN ? AND ? AND deleted_at IS NULL AND status NOT IN ('expired','cancelled') ORDER BY event_date,id").all(today,through);
    res.json({today,through,events});
  });
  app.get('/ops/reviews',paymentAdminRequired,(req,res)=>res.sendFile(path.join(__dirname,'public','reviews-admin.html')));
  app.get('/api/admin/reviews',paymentAdminRequired,(req,res)=>{
    const reviews=db.prepare('SELECT id,rating,message,tester_attested,publish_consent,publish_consent_at,approved,created_at FROM experience_reviews ORDER BY created_at DESC LIMIT 200').all();
    res.json({reviews});
  });
  app.patch('/api/admin/reviews/:reviewId',paymentAdminRequired,(req,res)=>{
    const review=db.prepare('SELECT * FROM experience_reviews WHERE id=?').get(req.params.reviewId);
    if(!review)return fail(res,404,'Rückmeldung nicht gefunden.');
    if(req.body?.approved===true&&!review.publish_consent)return fail(res,409,'Für diese Rückmeldung liegt keine Zustimmung zur Veröffentlichung vor.');
    db.prepare('UPDATE experience_reviews SET approved=? WHERE id=?').run(req.body?.approved===true?1:0,review.id);
    res.json({success:true});
  });
  app.delete('/api/admin/reviews/:reviewId',paymentAdminRequired,(req,res)=>{
    const result=db.prepare('DELETE FROM experience_reviews WHERE id=?').run(req.params.reviewId);
    if(!result.changes)return fail(res,404,'Rückmeldung nicht gefunden.');
    res.json({success:true});
  });
  app.get('/ops/payments',paymentAdminRequired,(req,res)=>res.sendFile(path.join(__dirname,'public','payments-admin.html')));
  app.get('/ops/backups',paymentAdminRequired,(req,res)=>res.sendFile(path.join(__dirname,'public','backups-admin.html')));
  app.get('/api/admin/backups',paymentAdminRequired,(req,res)=>{
    const cutoff=Date.now()-7*86400000;
    const queued=db.prepare('SELECT COUNT(*) count,MIN(created_at) oldest FROM backup_photo_deletes').get();
    res.json({configuration:backupService.status(),retention:{databaseDays:30,photosAfterAlbumDeletionDays:7},recentRuns:db.prepare('SELECT id,started_at,completed_at,status,db_object_key,photo_objects,photo_bytes,error FROM backup_runs ORDER BY started_at DESC LIMIT 20').all(),queuedPhotoDeletes:Number(queued.count||0),oldestQueuedPhotoDeleteAt:queued.oldest||null,staleQueuedPhotoDeletes:Number(queued.oldest&&queued.oldest<cutoff?queued.count:0)});
  });
  app.get('/api/admin/payments',paymentAdminRequired,(req,res)=>{
    const payments=db.prepare(`SELECT p.*,e.id event_id,e.title,e.email,e.status album_status,e.event_date,e.created_at,
      (SELECT pa.status FROM payment_attempts pa WHERE pa.payment_id=p.id ORDER BY pa.attempt_no DESC LIMIT 1) latest_attempt_status,
      (SELECT COUNT(*) FROM payment_attempts pa WHERE pa.payment_id=p.id) attempt_count
      FROM events e LEFT JOIN payments p ON p.event_id=e.id
      WHERE e.owner_id IS NOT NULL AND e.deleted_at IS NULL
      ORDER BY e.created_at DESC`).all();
    const records=payments.map(payment=>{
      const attempts=payment.id?db.prepare('SELECT id,attempt_no,status,created_at,updated_at FROM payment_attempts WHERE payment_id=? ORDER BY attempt_no DESC').all(payment.id):[];
      const refundedCents=payment.id?Number(db.prepare("SELECT COALESCE(SUM(amount_cents),0) amount FROM refunds WHERE payment_id=? AND status='succeeded'").get(payment.id).amount):0;
      const refunds=payment.id?db.prepare('SELECT id,stripe_refund_id,amount_cents,reason,decision_note,actor_email,status,created_at,updated_at FROM refunds WHERE payment_id=? ORDER BY created_at DESC').all(payment.id):[];
      const events=payment.id?db.prepare('SELECT e.event_type,e.status,e.amount_cents,e.actor_email,e.note,e.details_json,e.created_at,a.status alert_status,a.attempts alert_attempts,a.last_error alert_error FROM payment_events e LEFT JOIN payment_alerts a ON a.event_id=e.id WHERE e.payment_id=? ORDER BY e.created_at DESC LIMIT 30').all(payment.id).map(event=>({...event,details:JSON.parse(event.details_json||'{}')})):[];
      const hasOpenAttempt=['open','creating'].includes(payment.latest_attempt_status);
      let statusCategory='other',statusLabel='Bitte prüfen';
      if(payment.status==='paid'){statusCategory='paid';statusLabel='Bezahlt';}
      else if(payment.status==='partially_refunded'){statusCategory='other';statusLabel='Teilweise erstattet';}
      else if(payment.status==='refunded'){statusCategory='other';statusLabel='Erstattet';}
      else if(['disputed','disputed_lost'].includes(payment.status)){statusCategory='other';statusLabel=payment.status==='disputed'?'Zahlungsfall offen':'Zahlungsfall verloren';}
      else if(['expired','cancelled'].includes(payment.album_status)){statusCategory='other';statusLabel=payment.album_status==='expired'?'Album abgelaufen':'Album storniert';}
      else if(payment.status==='pending'&&hasOpenAttempt){statusCategory='open';statusLabel='Zahlung offen';}
      else if(payment.status==='pending'){statusCategory='unpaid';statusLabel='Noch nicht bezahlt';}
      else if(!payment.id){statusCategory='unpaid';statusLabel=payment.album_status==='trial'?'Kostenloser Test · kein Checkout':'Noch kein Checkout';}
      return {...payment,refunded_cents:refundedCents,attempts,refunds,events,status_category:statusCategory,status_label:statusLabel};
    });
    const summary={total:records.length,paid:records.filter(item=>item.status_category==='paid').length,open:records.filter(item=>item.status_category==='open').length,unpaid:records.filter(item=>item.status_category==='unpaid').length,other:records.filter(item=>item.status_category==='other').length};
    res.json({payments:records,summary});
  });
  app.post('/api/admin/payments/:paymentId/refunds',paymentAdminRequired,wrap(async(req,res)=>{
    const payment=db.prepare('SELECT * FROM payments WHERE id=?').get(req.params.paymentId);
    if(!payment)return fail(res,404,'Zahlung nicht gefunden.');
    if(!stripe||!payment.stripe_payment_intent_id)return fail(res,409,'Für diese Zahlung ist keine erstattungsfähige Stripe-Zahlungsreferenz vorhanden.');
    if(!['paid','partially_refunded'].includes(payment.status))return fail(res,409,'Diese Zahlung kann aktuell nicht manuell erstattet werden.');
    const reason=String(req.body?.reason||'requested_by_customer');
    if(!['duplicate','fraudulent','requested_by_customer'].includes(reason))return fail(res,400,'Bitte einen gültigen Erstattungsgrund wählen.');
    const note=String(req.body?.note||'').trim();
    if(note.length<20||note.length>2000)return fail(res,400,'Bitte die Entscheidung mit mindestens 20 Zeichen dokumentieren.');
    const already=Number(db.prepare("SELECT COALESCE(SUM(amount_cents),0) amount FROM refunds WHERE payment_id=? AND status IN ('requested','submitted','pending','succeeded')").get(payment.id).amount);
    const remaining=Math.max(0,payment.amount_cents-already);
    const amount=req.body?.amountCents===undefined?remaining:Number(req.body.amountCents);
    if(!Number.isSafeInteger(amount)||amount<=0||amount>remaining)return fail(res,400,'Der Erstattungsbetrag überschreitet den noch offenen Betrag.');
    const refundId=crypto.randomUUID(),now=Date.now();
    db.prepare("INSERT INTO refunds (id,payment_id,amount_cents,reason,decision_note,actor_email,status,created_at,updated_at) VALUES (?,?,?,?,?,?,'requested',?,?)").run(refundId,payment.id,amount,reason,note,req.user.email,now,now);
    auditPaymentEvent({paymentId:payment.id,source:'manual',eventType:'manual.refund.requested',status:'requested',amountCents:amount,actorEmail:req.user.email,note,details:{refundId,reason}});
    try{
      const refund=await stripe.refunds.create({payment_intent:payment.stripe_payment_intent_id,amount,reason,metadata:{paymentId:payment.id,decisionId:refundId}},{idempotencyKey:`finalsnap-refund-${refundId}`});
      if(refund.livemode!==stripeLive)throw new Error('Stripe-Erstattung aus abweichendem Zahlungsmodus.');
      const status=refund.status==='succeeded'?'succeeded':refund.status==='failed'?'failed':'pending';
      db.prepare('UPDATE refunds SET stripe_refund_id=?,status=?,updated_at=? WHERE id=?').run(refund.id,status,Date.now(),refundId);
      auditPaymentEvent({paymentId:payment.id,source:'manual',eventType:`manual.refund.${status}`,status,amountCents:amount,actorEmail:req.user.email,note,details:{refundId,stripeRefundId:refund.id,reason}});
      refreshRefundState(payment.id);
      await flushPaymentAlerts();
      return res.status(202).json({id:refundId,refundId,status,amountCents:amount});
    }catch(error){
      const message=String(error.message||error).slice(0,300);
      const definitiveFailure=['StripeInvalidRequestError','StripeAuthenticationError','StripePermissionError','StripeCardError'].includes(error.type)||error.code==='resource_missing';
      const refundStatus=definitiveFailure?'failed':'submitted';
      db.prepare('UPDATE refunds SET status=?,updated_at=? WHERE id=?').run(refundStatus,Date.now(),refundId);
      auditPaymentEvent({paymentId:payment.id,source:'manual',eventType:definitiveFailure?'manual.refund.failed':'manual.refund.uncertain',status:refundStatus,amountCents:amount,actorEmail:req.user.email,note,details:{refundId,error:message}});
      await flushPaymentAlerts();
      console.error('Erstattung fehlgeschlagen:',message);
      if(!definitiveFailure)return res.status(202).json({id:refundId,refundId,status:refundStatus,amountCents:amount,message:'Stripe hat den Status nicht eindeutig bestätigt. Der Vorgang ist gegen eine doppelte Erstattung gesperrt; bitte den Stripe-Testmodus prüfen.'});
      return fail(res,502,'Stripe konnte die Erstattung nicht bestätigen. Bitte Zahlungsstatus in Stripe prüfen, bevor du es erneut versuchst.');
    }
  }));
  app.post('/api/checkout',loginRequired,wrap(async(req,res)=>{
    const e=lookup(String(req.body.eventId||''));
    if(!own(req,e))return fail(res,404,'Event nicht gefunden.');
    if(!['pending','trial'].includes(e.status)||e.deleted_at||(e.status==='trial'&&!active(e)))return fail(res,409,'Dieses Event kann nicht bezahlt werden.');
    if(!stripe||!cfg.STRIPE_WEBHOOK_SECRET)return fail(res,503,'Stripe noch nicht eingerichtet.');
    if(req.body.termsAccepted!==true)return fail(res,400,'Bitte bestätige vor dem Checkout die Leistungsbedingungen.');
    const customerType=['consumer','business'].includes(req.body.customerType)?req.body.customerType:'consumer';
    const earlyStartNeeded=customerType==='consumer'&&!!e.event_date&&startAt(e)<Date.now()+14*86400000;
    if(earlyStartNeeded&&(req.body.earlyStartRequest!==true||req.body.earlyStartAcknowledged!==true))return fail(res,400,'Bitte bestätige den möglichen vorzeitigen Leistungsbeginn und die Hinweise zum Widerruf.');
    const price=partnerProgram.eventPriceCents(e);
    if(price<=0)return fail(res,409,'Dieses Album ist durch einen Gutschein schon komplett bezahlt. Bitte lade die Seite neu.');
    const earlyStartRequestedAt=earlyStartNeeded?Date.now():null;
    const earlyStartAcknowledgedAt=earlyStartNeeded?earlyStartRequestedAt:null;
    if(req.body.plan!==undefined){const plan=PLANS[req.body.plan];if(!plan)return fail(res,400,'Bitte ein gültiges Paket wählen.');if(req.body.plan!==e.plan)return fail(res,409,'Das Paket und der Preis für dieses Album sind bereits festgelegt.');}
    let payment=db.prepare('SELECT * FROM payments WHERE event_id=?').get(e.id);
    if(!payment){const plan=PLANS.event;db.prepare('INSERT INTO payments (id,event_id,amount_cents,months) VALUES (?,?,?,?)').run(crypto.randomUUID(),e.id,price,plan.months);payment=db.prepare('SELECT * FROM payments WHERE event_id=?').get(e.id);}
    if(['refunded','disputed','disputed_lost'].includes(payment.status))return fail(res,409,'Für diese Zahlung ist aktuell kein neuer Checkout möglich. Bitte kontaktiere den Support.');
    let attempt=db.prepare('SELECT * FROM payment_attempts WHERE payment_id=? ORDER BY attempt_no DESC LIMIT 1').get(payment.id);
    let session=null;
    if(attempt&&attempt.status==='open'&&!attempt.stripe_session_id.startsWith('creating_')){
      try{session=await stripe.checkout.sessions.retrieve(attempt.stripe_session_id);}catch(error){if(error.code!=='resource_missing'||!attempt.stripe_session_id.startsWith('cs_test_'))throw error;db.prepare("UPDATE payment_attempts SET status='expired',updated_at=? WHERE id=?").run(Date.now(),attempt.id);attempt=null;}
      if(session&&session.livemode!==stripeLive)throw new Error('Stripe-Checkout aus abweichendem Zahlungsmodus.');
      if(session?.status==='open'&&session.amount_total===price&&payment.amount_cents===price&&session.metadata?.customerType===customerType&&session.metadata?.earlyStartRequest===String(earlyStartNeeded))return res.json({url:session.url||`${baseUrl.origin}/success?session_id=${session.id}`,attempt:attempt.attempt_no});
      if(session?.status==='open'){
        await stripe.checkout.sessions.expire(session.id);
        db.prepare("UPDATE payment_attempts SET status='expired',updated_at=? WHERE id=?").run(Date.now(),attempt.id);
        attempt=null;
      }
      if(session?.status==='expired')db.prepare("UPDATE payment_attempts SET status='expired',updated_at=? WHERE id=?").run(Date.now(),attempt.id);
      else if(session?.status==='complete'&&session.payment_status!=='paid')return fail(res,409,'Die Zahlung wird noch verarbeitet. Bitte aktualisiere die Seite in Kürze.');
      else if(session?.payment_status==='paid')return fail(res,409,'Die Zahlung ist bereits eingegangen. Bitte lade dein Album neu.');
      if(session?.status==='complete')db.prepare("UPDATE payment_attempts SET status='failed',updated_at=? WHERE id=?").run(Date.now(),attempt.id);
      if(session?.status==='expired'||session?.status==='complete')attempt=null;
    }
    if(payment.status==='pending'&&(payment.amount_cents!==price||e.amount_cents!==price)){
      const canonicalPrice=price;
      db.transaction(()=>{
        db.prepare('UPDATE payments SET amount_cents=? WHERE id=? AND status=\'pending\'').run(canonicalPrice,payment.id);
        db.prepare('UPDATE events SET amount_cents=? WHERE id=? AND status IN (\'pending\',\'trial\')').run(canonicalPrice,e.id);
      })();
      payment.amount_cents=canonicalPrice;
    }
    if(!attempt||!['open','creating'].includes(attempt.status)){
      const attemptNo=Number(db.prepare('SELECT COALESCE(MAX(attempt_no),0)+1 n FROM payment_attempts WHERE payment_id=?').get(payment.id).n);
      const id=crypto.randomUUID(),placeholder=`creating_${id}`;
      db.prepare("INSERT INTO payment_attempts (id,payment_id,stripe_session_id,attempt_no,status,created_at,updated_at) VALUES (?,?,?,?, 'creating',?,?)").run(id,payment.id,placeholder,attemptNo,Date.now(),Date.now());
      attempt=db.prepare('SELECT * FROM payment_attempts WHERE id=?').get(id);
    }
    const taxEnabled=String(cfg.STRIPE_TAX_ENABLED||'0')==='1';
    // Albumname im Stripe-Checkout, damit klar ist, welches Album freigeschaltet wird
    const albumName=String(e.title&&e.title!=='Veranstaltung'?e.title:e.id).replace(/\s+/g,' ').trim().slice(0,80);
    const priceData={currency:'eur',unit_amount:payment.amount_cents,tax_behavior:'inclusive',product_data:{name:`Album „${albumName}“ freischalten`,description:PLANS.event.label}};
    const productTaxCode=String(cfg.STRIPE_PRODUCT_TAX_CODE||'').trim();
    if(taxEnabled&&!productTaxCode)return fail(res,503,'Die Steuerkategorie für den Checkout ist noch nicht eingerichtet.');
    if(taxEnabled)priceData.product_data.tax_code=productTaxCode;
    const checkoutAmount=(payment.amount_cents/100).toFixed(2).replace('.',',');
    const taxDescription=taxEnabled?'inkl. 19 % deutscher USt.':'Steuer ist in diesem Testlauf nicht aktiviert';
    const params={
      mode:'payment',
      integration_identifier:`finalsnap-${Array.from(crypto.randomBytes(8),value=>String.fromCharCode(97+value%26)).join('')}`,
      locale:'de',
      submit_type:'pay',
      customer_email:e.email,
      customer_creation:'always',
      billing_address_collection:'required',
      tax_id_collection:{enabled:true},
      name_collection:{individual:{enabled:true},business:{enabled:true,optional:true}},
      invoice_creation:{enabled:true},
      line_items:[{price_data:priceData,quantity:1}],
      custom_text:{submit:{message:stripeLive?`Einmaliger Gesamtbetrag: ${checkoutAmount} €. Anbieter: Matthias Wendland Fotografie (Einzelunternehmen), Gütersloh.`:`TESTBETRIEB – Es wird kein echtes Geld eingezogen. Gesamtbetrag: ${checkoutAmount} € (${taxDescription}). Testalbum: höchstens 250 MB. Anbieter: Matthias Wendland Fotografie (Einzelunternehmen), Gütersloh.`}},
      metadata:{eventId:e.id,paymentId:payment.id,attemptId:attempt.id,customerType,earlyStartRequest:String(earlyStartNeeded),earlyStartAcknowledged:String(earlyStartNeeded),termsAccepted:'true',termsVersion:TERMS_VERSION},
      success_url:`${baseUrl.origin}/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url:`${baseUrl.origin}/dashboard`
    };
    if(taxEnabled){
      params.automatic_tax={enabled:true};
    }
    try{session=await stripe.checkout.sessions.create(params,{idempotencyKey:`finalsnap-checkout-${attempt.id}`});}
    catch(error){console.error('Stripe-Checkout fehlgeschlagen:',error.type||error.code||'Stripe-Fehler');return fail(res,502,'Der Checkout konnte gerade nicht geöffnet werden. Es wurde keine Zahlung bestätigt. Bitte versuche es erneut.');}
    if(session.livemode!==stripeLive)return fail(res,503,'Der Stripe-Checkout verwendet den falschen Zahlungsmodus.');
    const now=Date.now();
    db.transaction(()=>{
      db.prepare('UPDATE payments SET customer_type=?,early_start_requested_at=?,early_start_acknowledged_at=?,terms_accepted_at=?,terms_version=? WHERE id=?').run(customerType,earlyStartRequestedAt,earlyStartAcknowledgedAt,now,TERMS_VERSION,payment.id);
      db.prepare("UPDATE payment_attempts SET stripe_session_id=?,status='open',updated_at=? WHERE id=?").run(session.id,now,attempt.id);
      db.prepare('UPDATE payments SET stripe_session_id=? WHERE id=?').run(session.id,payment.id);
      db.prepare('UPDATE events SET stripe_session_id=? WHERE id=?').run(session.id,e.id);
    })();
    res.json({url:session.url||`${baseUrl.origin}/success?session_id=${session.id}`,attempt:attempt.attempt_no});
  }));
  app.get('/api/checkout/:sessionId',loginRequired,(req,res)=>{
    const e=db.prepare('SELECT e.* FROM events e JOIN payments p ON p.event_id=e.id LEFT JOIN payment_attempts a ON a.payment_id=p.id WHERE e.stripe_session_id=? OR p.stripe_session_id=? OR a.stripe_session_id=? LIMIT 1').get(req.params.sessionId,req.params.sessionId,req.params.sessionId);
    if(!own(req,e))return fail(res,404,'Bestellung nicht gefunden.');
    const payment=db.prepare('SELECT * FROM payments WHERE event_id=?').get(e.id);
    const attempt=db.prepare('SELECT status FROM payment_attempts WHERE stripe_session_id=?').get(req.params.sessionId);
    const status=['refunded','disputed_lost'].includes(payment?.status)?'refunded':payment?.status==='disputed'?'disputed':['expired','failed'].includes(attempt?.status)?'retry_available':payment?.status==='paid'?'paid':e.status;
    res.json({eventId:e.id,status,retryAvailable:status==='retry_available',expiresAt:e.event_date?retentionUntil(e):e.expires_at,amountCents:payment?.amount_cents||null});
  });
  function access(req,res,next) {
    const e=lookup(req.params.eventId);
    if(!e) return wantsPage(req)
      ? friendlyPage(res,404,'Dieses Album gibt es nicht','Bitte prüft die Adresse oder scannt den QR-Code auf der Karte noch einmal.',[['Zur Startseite','/',true]])
      : fail(res,404,'Album nicht gefunden.');
    if(!readable(e)) return wantsPage(req)
      ? friendlyPage(res,402,'Dieses Album ist nicht mehr verfügbar','Der Zeitraum für Uploads und Downloads ist abgelaufen.',[['Ich bin Gastgeber – anmelden',`/login?event=${encodeURIComponent(e.id)}`,true]])
      : fail(res,402,'Album und Downloadzeitraum sind abgelaufen.');
    if(!own(req,e)) {
      const token=req.query.token || req.headers['x-event-token'];
      if(typeof token!=='string' || !e.guest_token || Buffer.byteLength(token)!==Buffer.byteLength(e.guest_token) || !crypto.timingSafeEqual(Buffer.from(token),Buffer.from(e.guest_token))) return wantsPage(req)
        ? friendlyPage(res,403,'Bitte den QR-Code scannen','Dieser Link ist nicht vollständig. Scannt den QR-Code auf der Karte oder nutzt den Album-Link, den euch die Gastgeber geschickt haben.',[['Ich bin Gastgeber – anmelden',`/login?event=${encodeURIComponent(e.id)}`,true]])
        : fail(res,403,'Gültiger Veranstaltungslink erforderlich.');
      const cookieName=`finalsnap_guest_${e.id}`;
      const escapedName=cookieName.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
      const match=new RegExp(`(?:^|;\\s*)${escapedName}=([a-f0-9]{64})(?:;|$)`).exec(req.headers.cookie||'');
      let guestToken=match?.[1];
      if(!guestToken) {
        guestToken=random();
        res.cookie(cookieName,guestToken,{httpOnly:true,secure:baseUrl.protocol==='https:',sameSite:'lax',maxAge:Math.max(0,Math.min(500*86400000,retentionUntil(e)-Date.now())),path:'/'});
      }
      req.guestTokenHash=hash(guestToken);
    }
    req.event=e; next();
  }
  app.get('/api/event/:eventId/design',loginRequired,owner,(req,res)=>{
    if(!readable(req.event))return fail(res,402,'Für dieses Event ist noch kein Gästezugang verfügbar.');
    res.json({event:{id:req.event.id,title:req.event.title,eventDate:req.event.event_date,status:req.event.status,priceCents:partnerProgram.eventPriceCents(req.event),designSaved:Number(req.event.design_saved)===1},design:publicDesign(req.event)});
  });
  app.patch('/api/event/:eventId/design',loginRequired,owner,(req,res)=>{
    if(!readable(req.event))return fail(res,402,'Für dieses Event ist noch kein Gästezugang verfügbar.');
    const value=req.body?.design;
    if(!value||typeof value!=='object'||Array.isArray(value))return fail(res,400,'Bitte ein gültiges Design senden.');
    // Titel darf bis zu drei Zeilen haben (z. B. Namen und darunter ein Motto)
    const title=multilineTitle(value.title);
    const occasion=String(value.occasion||'');
    const theme=String(value.theme||'');
    const accent=String(value.accent||'');
    const font=String(value.font||'');
    if(title.length>100||!['wedding','birthday','party','summer','company','jubilee','graduation','other'].includes(occasion)||!['afterglow','midnight','garden'].includes(theme)||!/^#[0-9a-f]{6}$/i.test(accent)||!['classic','palatino','modern','verdana','relaxed','typewriter'].includes(font))return fail(res,400,'Bitte prüfe Titel, Anlass, Vorlage, Farbe und Schrift.');
    const qrPosition=['center','lowerCenter','lowerRight','none'].includes(value.qrPosition)?value.qrPosition:'center';
    const cardTemplate=CARD_TEMPLATES.includes(value.cardTemplate)?value.cardTemplate:(readDesign(req.event).cardTemplate||'verlauf');
    // Leeres Namensfeld im Editor überschreibt keinen schon vergebenen Namen (z. B. aus den Extras)
    const design={...readDesign(req.event),title:title||(readDesign(req.event).titleCustom?readDesign(req.event).title||'':''),occasion,theme,accent,font,customArtwork:value.customArtwork===true,qrPosition,cardText:cardText(value.cardText),cardTemplate};
    db.prepare('UPDATE events SET design_json=?,design_saved=1 WHERE id=?').run(JSON.stringify(design),req.event.id);
    // Name im Editor geändert: auch in der Übersicht anzeigen
    if(title)db.prepare('UPDATE events SET title=? WHERE id=?').run(title.replace(/\n/g,' – ').slice(0,120),req.event.id);
    res.json({success:true,design:publicDesign(lookup(req.event.id))});
  });
  app.patch('/api/event/:eventId',loginRequired,owner,(req,res)=>{
    const updates=[];
    if(req.body.eventDate!==undefined) {
      if(startAt(req.event)<=Date.now())return fail(res,409,'Das Veranstaltungsdatum kann nach Beginn der Sammlung nicht mehr geändert werden.');
      if(!validEventDate(req.body.eventDate))return fail(res,400,'Bitte ein gültiges Veranstaltungsdatum innerhalb der nächsten 24 Monate angeben.');
      updates.push(['event_date',req.body.eventDate]);updates.push(['expires_at',eventDeadline(req.body.eventDate)]);
    }
    if(typeof req.body.moderation==='boolean')updates.push(['moderation',req.body.moderation?1:0]);
    if(typeof req.body.guestbookModeration==='boolean')updates.push(['guestbook_moderation',req.body.guestbookModeration?1:0]);
    if(videoAvailable&&typeof req.body.videoGreetings==='boolean')updates.push(['video_greetings_enabled',req.body.videoGreetings?1:0]);
    if(!updates.length)return fail(res,400,'Mindestens eine gültige Freigabeeinstellung ist erforderlich.');
    for(const [column,value] of updates)db.prepare(`UPDATE events SET ${column}=? WHERE id=?`).run(value,req.event.id);
    res.json({success:true});
  });
  app.post('/api/event/:eventId/rotate-token',loginRequired,owner,(req,res)=>{db.prepare('UPDATE events SET guest_token=? WHERE id=?').run(random(),req.event.id);res.json({success:true});});
  app.get('/api/event/:eventId/qr',loginRequired,owner,wrap(async(req,res)=>{
    if(!readable(req.event)) return fail(res,402,'Album und Downloadzeitraum sind abgelaufen.');
    const url=`${baseUrl.origin}/event/${req.event.id}?token=${req.event.guest_token}`;
    db.prepare('UPDATE events SET qr_downloaded=1 WHERE id=?').run(req.event.id);
    res.type('png').attachment(`${req.event.id}-qr.png`).send(await QRCode.toBuffer(url,{width:2000,margin:4,errorCorrectionLevel:'M'}));
  }));
  app.get('/api/event/:eventId/qr.svg',loginRequired,owner,wrap(async(req,res)=>{
    if(!readable(req.event))return fail(res,402,'Album und Downloadzeitraum sind abgelaufen.');
    const url=`${baseUrl.origin}/event/${req.event.id}?token=${req.event.guest_token}`;
    db.prepare('UPDATE events SET qr_downloaded=1 WHERE id=?').run(req.event.id);
    const svg=await QRCode.toString(url,{type:'svg',width:2000,margin:4,errorCorrectionLevel:'M'});
    res.type('svg').attachment(`${req.event.id}-qr.svg`).send(svg);
  }));
  app.get('/api/event/:eventId/qr.pdf',loginRequired,owner,wrap(async(req,res)=>{
    if(!readable(req.event))return fail(res,402,'Album und Downloadzeitraum sind abgelaufen.');
    const url=`${baseUrl.origin}/event/${req.event.id}?token=${req.event.guest_token}`;
    db.prepare('UPDATE events SET qr_downloaded=1 WHERE id=?').run(req.event.id);
    const qr=QRCode.create(url,{errorCorrectionLevel:'M'}),quiet=4,total=qr.modules.size+quiet*2,doc=new PDFDocument({size:[283.46,283.46],margin:0,compress:true});
    const chunks=[];doc.on('data',chunk=>chunks.push(chunk));
    const done=new Promise((resolve,reject)=>{doc.on('end',resolve);doc.on('error',reject);});
    const moduleSize=283.46/total;
    doc.fillColor('#fff').rect(0,0,283.46,283.46).fill();doc.fillColor('#000');
    for(let y=0;y<qr.modules.size;y++)for(let x=0;x<qr.modules.size;x++)if(qr.modules.get(x,y))doc.rect((x+quiet)*moduleSize,(y+quiet)*moduleSize,moduleSize+.15,moduleSize+.15).fill();
    doc.end();await done;res.type('pdf').attachment(`${req.event.id}-qr-10cm.pdf`).send(Buffer.concat(chunks));
  }));
  app.get('/api/event/:eventId/guest-qr.png',access,wrap(async(req,res)=>{
    const url=`${baseUrl.origin}/event/${encodeURIComponent(req.event.id)}?token=${encodeURIComponent(req.event.guest_token)}`;
    res.set('Cache-Control','private, no-store').type('png').send(await QRCode.toBuffer(url,{width:520,margin:4,errorCorrectionLevel:'M'}));
  }));
  // Disk staging bounds RAM usage. Original files are retained, with GPS metadata removed.
  const temp=path.join(root,'.tmp');fs.mkdirSync(temp,{recursive:true});
  const upload=multer({dest:temp,limits:{fileSize:MAX_UPLOAD_FILE_BYTES,files:10,fields:0,parts:10}}).array('photos',10);
  const designCoverUpload=multer({dest:temp,limits:{fileSize:8*1024*1024,files:1,fields:0,parts:1}}).single('cover');
  const designPrintUpload=multer({storage:multer.memoryStorage(),limits:{fileSize:8*1024*1024,files:1,fields:0,parts:1}}).single('design');
  app.post('/api/event/:eventId/design-print.pdf',loginRequired,owner,uploadLimit,(req,res,next)=>designPrintUpload(req,res,err=>err?next(err):next()),wrap(async(req,res)=>{
    if(!readable(req.event))return fail(res,402,'Für dieses Event ist noch kein Gästezugang verfügbar.');
    const format=String(req.query.format||''),dimensions={tent:[1600,1141,303,216,'Tischaufsteller'],card:[1020,1414,111,154,'QR-Karte'],poster:[1000,1403,216,303,'Willkommensposter']}[format];
    if(!dimensions||!req.file)return fail(res,400,'Bitte wähle ein gültiges Druckformat und Motiv.');
    const [width,height,pageWidthMm,pageHeightMm,label]=dimensions;
    let metadata;try{metadata=await sharp(req.file.buffer).metadata();}catch{return fail(res,400,'Die Druckdatei ist ungültig.');}
    if(metadata.format!=='png'||metadata.width!==width||metadata.height!==height)return fail(res,400,'Die Druckdatei passt nicht zum gewählten Format.');
    const bleed=3,ptPerMm=72/25.4,pageWidth=(pageWidthMm+bleed*2)*ptPerMm,pageHeight=(pageHeightMm+bleed*2)*ptPerMm;
    const doc=new PDFDocument({size:[pageWidth,pageHeight],margin:0,compress:true}),chunks=[];
    doc.on('data',chunk=>chunks.push(chunk));const done=new Promise((resolve,reject)=>{doc.on('end',resolve);doc.on('error',reject);});
    doc.image(req.file.buffer,0,0,{width:pageWidth,height:pageHeight});doc.end();await done;
    res.type('pdf').attachment(`finalsnap-${format}-${req.event.id}.pdf`).set('X-FinalSnap-Print-Format',label).send(Buffer.concat(chunks));
  }));
  app.get('/api/event/:eventId/design-cover',access,wrap(async(req,res)=>{
    const filename=readDesign(req.event).coverFilename;
    if(typeof filename!=='string'||!/^design-[a-z0-9-]+\.jpg$/.test(filename))return fail(res,404,'Kein Titelmotiv vorhanden.');
    res.type('jpeg').set('Cache-Control','private, no-store');
    if(photoStorage.mode==='local')return res.sendFile(path.join(root,req.event.id,filename));
    const stream=await photoStorage.getStream(req.event.id,filename);
    stream.on('error',()=>res.destroy());stream.pipe(res);
  }));
  app.post('/api/event/:eventId/design-cover',loginRequired,owner,uploadLimit,(req,res,next)=>designCoverUpload(req,res,err=>err?next(err):next()),wrap(async(req,res)=>{
    if(!readable(req.event))return fail(res,402,'Für dieses Event ist noch kein Gästezugang verfügbar.');
    if(!req.file)return fail(res,400,'Bitte wähle ein Titelmotiv aus.');
    const processed=path.join(temp,`${random()}.jpg`);
    const filename=`design-${crypto.randomUUID()}.jpg`;
    let stored=false;
    try {
      await sharp(req.file.path).rotate().resize(2000,2000,{fit:'inside',withoutEnlargement:true}).jpeg({quality:84,mozjpeg:true}).toFile(processed);
      if(photoStorage.mode==='local') {
        const eventDirectory=path.join(root,req.event.id);
        await fs.promises.mkdir(eventDirectory,{recursive:true});
        await fs.promises.copyFile(processed,path.join(eventDirectory,filename));
      } else await photoStorage.put(req.event.id,filename,processed);
      stored=true;
      const previous=readDesign(req.event).coverFilename;
      const next={...readDesign(req.event),coverFilename:filename};
      db.prepare('UPDATE events SET design_json=? WHERE id=?').run(JSON.stringify(next),req.event.id);
      if(typeof previous==='string'&&/^design-[a-z0-9-]+\.jpg$/.test(previous)){await photoStorage.deletePhoto(req.event.id,previous);await backupService.deletePhoto(req.event.id,previous);}
      res.json({success:true,design:publicDesign(lookup(req.event.id))});
    } catch(error) {
      if(stored)try{await photoStorage.deletePhoto(req.event.id,filename);await backupService.deletePhoto(req.event.id,filename);}catch(cleanupError){console.error('Designmotiv konnte nicht aufgeräumt werden:',cleanupError.message);}
      throw error;
    } finally {
      fs.rmSync(req.file.path,{force:true});
      fs.rmSync(processed,{force:true});
    }
  }));
  // Hintergrundfoto der Gästeseite (Galerie & Upload), wird halbtransparent hinterlegt
  const designBackgroundUpload=multer({dest:temp,limits:{fileSize:8*1024*1024,files:1,fields:0,parts:1}}).single('background');
  const validDesignFile=name=>typeof name==='string'&&/^design-[a-z0-9-]+\.jpg$/.test(name);
  app.get('/api/event/:eventId/design-background',access,wrap(async(req,res)=>{
    const filename=readDesign(req.event).backgroundFilename;
    if(!validDesignFile(filename))return fail(res,404,'Kein Hintergrundfoto vorhanden.');
    res.type('jpeg').set('Cache-Control','private, no-store');
    if(photoStorage.mode==='local')return res.sendFile(path.join(root,req.event.id,filename));
    const stream=await photoStorage.getStream(req.event.id,filename);
    stream.on('error',()=>res.destroy());stream.pipe(res);
  }));
  app.post('/api/event/:eventId/design-background',loginRequired,owner,uploadLimit,(req,res,next)=>designBackgroundUpload(req,res,err=>err?next(err):next()),wrap(async(req,res)=>{
    if(!readable(req.event))return fail(res,402,'Für dieses Event ist noch kein Gästezugang verfügbar.');
    if(!req.file)return fail(res,400,'Bitte wählt ein Foto aus.');
    const processed=path.join(temp,`${random()}.jpg`);
    const filename=`design-${crypto.randomUUID()}.jpg`;
    let stored=false;
    try {
      await sharp(req.file.path).rotate().resize(2000,2000,{fit:'inside',withoutEnlargement:true}).jpeg({quality:80,mozjpeg:true}).toFile(processed);
      if(photoStorage.mode==='local') {
        const eventDirectory=path.join(root,req.event.id);
        await fs.promises.mkdir(eventDirectory,{recursive:true});
        await fs.promises.copyFile(processed,path.join(eventDirectory,filename));
      } else await photoStorage.put(req.event.id,filename,processed);
      stored=true;
      const previous=readDesign(req.event).backgroundFilename;
      db.prepare('UPDATE events SET design_json=? WHERE id=?').run(JSON.stringify({...readDesign(req.event),backgroundFilename:filename}),req.event.id);
      if(validDesignFile(previous)){await photoStorage.deletePhoto(req.event.id,previous);await backupService.deletePhoto(req.event.id,previous);}
      res.json(extrasState(lookup(req.event.id)));
    } catch(error) {
      if(stored)try{await photoStorage.deletePhoto(req.event.id,filename);await backupService.deletePhoto(req.event.id,filename);}catch(cleanupError){console.error('Hintergrundfoto konnte nicht aufgeräumt werden:',cleanupError.message);}
      throw error;
    } finally {
      fs.rmSync(req.file.path,{force:true});
      fs.rmSync(processed,{force:true});
    }
  }));
  app.delete('/api/event/:eventId/design-background',loginRequired,owner,wrap(async(req,res)=>{
    if(!readable(req.event))return fail(res,402,'Für dieses Event ist noch kein Gästezugang verfügbar.');
    const current=readDesign(req.event),previous=current.backgroundFilename;
    const next={...current};delete next.backgroundFilename;
    db.prepare('UPDATE events SET design_json=? WHERE id=?').run(JSON.stringify(next),req.event.id);
    if(validDesignFile(previous)){
      try{await photoStorage.deletePhoto(req.event.id,previous);await backupService.deletePhoto(req.event.id,previous);}catch(error){console.error('Hintergrundfoto konnte nicht gelöscht werden:',error.message);}
    }
    res.json(extrasState(lookup(req.event.id)));
  }));
  // Fotoaufgaben: Gäste sehen die Auswahl des Veranstalters, sonst eine feste Standardauswahl je Anlass
  const savedPhotoTasks=e=>{try{const v=JSON.parse(e?.photo_tasks_json||'null');return v&&typeof v==='object'?photoTasks.sanitize(v):null;}catch{return null;}};
  app.get('/api/event/:eventId/photo-tasks',access,(req,res)=>{
    if(!req.event.photo_tasks_enabled&&!own(req,req.event))return fail(res,404,'Die Fotoaufgaben sind für diese Feier ausgeschaltet.');
    res.json({tasks:photoTasks.resolve(savedPhotoTasks(req.event),publicDesign(req.event).occasion,req.event.id)});
  });
  app.get('/api/event/:eventId/photo-tasks/manage',loginRequired,owner,(req,res)=>{
    if(!readable(req.event))return fail(res,402,'Für dieses Event ist noch kein Gästezugang verfügbar.');
    const occasion=publicDesign(req.event).occasion,saved=savedPhotoTasks(req.event);
    const plan=saved&&(saved.selected.length||saved.custom.length)?saved:{selected:photoTasks.defaultSelection(occasion,req.event.id),custom:[]};
    res.json({event:{id:req.event.id,title:req.event.title,guestUrl:`/event/${encodeURIComponent(req.event.id)}/games?token=${encodeURIComponent(req.event.guest_token||'')}`},occasion,saved:!!saved,limits:photoTasks.LIMITS,pool:photoTasks.poolFor(occasion),catalog:photoTasks.catalog(),selected:plan.selected,custom:plan.custom});
  });
  app.put('/api/event/:eventId/photo-tasks',loginRequired,owner,(req,res)=>{
    if(!readable(req.event))return fail(res,402,'Für dieses Event ist noch kein Gästezugang verfügbar.');
    const plan=photoTasks.sanitize(req.body);
    if(!plan.selected.length&&!plan.custom.length)return fail(res,400,'Bitte wählt mindestens eine Aufgabe aus.');
    db.prepare('UPDATE events SET photo_tasks_json=? WHERE id=?').run(JSON.stringify(plan),req.event.id);
    res.json({success:true,selected:plan.selected,custom:plan.custom,tasks:photoTasks.resolve(plan,publicDesign(req.event).occasion,req.event.id)});
  });
  // Station „Extras für eure Gäste“: Gästebuch, Fotoaufgaben und Videogrüße an einem Ort
  const extrasState=e=>{
    const saved=savedPhotoTasks(e),occasion=publicDesign(e).occasion;
    const taskCount=saved&&(saved.selected.length||saved.custom.length)?saved.selected.length+saved.custom.length:photoTasks.defaultSelection(occasion,e.id).length;
    const count=(table)=>db.prepare(`SELECT COUNT(*) count FROM ${table} WHERE event_id=?`).get(e.id).count;
    const design=publicDesign(e);
    return {event:{id:e.id,title:e.title,guestUrl:`/event/${encodeURIComponent(e.id)}?token=${encodeURIComponent(e.guest_token||'')}`},saved:!!e.extras_saved,readOnly:!active(e),
      page:{title:design.title,frame:design.frame,hasBackground:design.hasBackground,sharedGallery:!!e.guests_see_all},
      guestbook:{enabled:!!e.guestbook_enabled,moderation:!!e.guestbook_moderation,entries:count('guestbook_entries')},
      photoTasks:{enabled:!!e.photo_tasks_enabled,count:taskCount,custom:!!saved},
      video:{available:videoAvailable,enabled:videoAvailable&&!!e.video_greetings_enabled,count:videoAvailable?count('video_greetings'):0}};
  };
  app.get('/api/event/:eventId/extras',loginRequired,owner,(req,res)=>{
    if(!readable(req.event))return fail(res,402,'Für dieses Event ist noch kein Gästezugang verfügbar.');
    res.json(extrasState(req.event));
  });
  app.patch('/api/event/:eventId/extras',loginRequired,owner,(req,res)=>{
    if(!readable(req.event))return fail(res,402,'Für dieses Event ist noch kein Gästezugang verfügbar.');
    const updates=[['extras_saved',1]];
    if(req.body.title!==undefined||req.body.frame!==undefined){
      const next={...readDesign(req.event)};
      if(req.body.title!==undefined){
        const title=multilineTitle(req.body.title);
        if(!title||title.length>100)return fail(res,400,'Bitte gebt einen Namen mit höchstens 100 Zeichen ein.');
        next.title=title;next.titleCustom=true;updates.push(['title',title.replace(/\n/g,' – ').slice(0,120)]);
      }
      if(req.body.frame!==undefined){if(!GALLERY_FRAMES.includes(req.body.frame))return fail(res,400,'Unbekannter Bilderrahmen.');next.frame=req.body.frame;}
      updates.push(['design_json',JSON.stringify(next)]);
    }
    if(typeof req.body.guestbook==='boolean')updates.push(['guestbook_enabled',req.body.guestbook?1:0]);
    if(typeof req.body.guestbookModeration==='boolean')updates.push(['guestbook_moderation',req.body.guestbookModeration?1:0]);
    if(typeof req.body.sharedGallery==='boolean')updates.push(['guests_see_all',req.body.sharedGallery?1:0]);
    if(typeof req.body.photoTasks==='boolean')updates.push(['photo_tasks_enabled',req.body.photoTasks?1:0]);
    if(videoAvailable&&typeof req.body.videoGreetings==='boolean')updates.push(['video_greetings_enabled',req.body.videoGreetings?1:0]);
    for(const [column,value] of updates)db.prepare(`UPDATE events SET ${column}=? WHERE id=?`).run(value,req.event.id);
    res.json(extrasState(lookup(req.event.id)));
  });
  // Eigenes Bild bzw. fertige Karte wieder entfernen
  app.delete('/api/event/:eventId/design-cover',loginRequired,owner,wrap(async(req,res)=>{
    if(!readable(req.event))return fail(res,402,'Für dieses Event ist noch kein Gästezugang verfügbar.');
    const current=readDesign(req.event),previous=current.coverFilename;
    const next={...current,customArtwork:false};delete next.coverFilename;
    db.prepare('UPDATE events SET design_json=? WHERE id=?').run(JSON.stringify(next),req.event.id);
    if(typeof previous==='string'&&/^design-[a-z0-9-]+\.jpg$/.test(previous)){
      try{await photoStorage.deletePhoto(req.event.id,previous);await backupService.deletePhoto(req.event.id,previous);}catch(error){console.error('Designmotiv konnte nicht gelöscht werden:',error.message);}
    }
    res.json({success:true,design:publicDesign(lookup(req.event.id))});
  }));
  const isUploadBusy=id=>eventUploads.isBusy(id);
  function recordUploadFailure(eventId,errorOrReason){
    const value=typeof errorOrReason==='string'?errorOrReason:String(errorOrReason?.message||'');
    const reason=/speicher|disk|storage|space|limit_file_size/i.test(value)?'storage':/datei|format|bild|image|heif|jpeg|webp|png|raw|dng/i.test(value)?'format':/timeout|zeitüberschreitung/i.test(value)?'timeout':/warteschlange|queue|zu viele|429/i.test(value)?'queue':'other';
    try{operationsMonitor.recordUploadAttempt(eventId,'failure',reason);}catch(logError){console.error('Upload-Fehler konnte nicht für den Betriebsmonitor erfasst werden:',logError.message);}
  }
  let remoteStorageReservedBytes=0;
  const storedObjectBytes=()=>db.prepare(`SELECT
    (SELECT COALESCE(SUM(bytes),0) FROM photos)+(SELECT COALESCE(SUM(bytes),0) FROM video_greetings) AS bytes`).get().bytes;
  const videoUpload=multer({dest:temp,limits:{fileSize:MAX_VIDEO_BYTES,files:1,fields:0,parts:1}}).single('video');
  const videoRoute='/api/event/:eventId/video-greetings';

  app.post(videoRoute,access,uploadLimit,(req,res)=>{
    const initial=req.event;
    if(!videoAvailable||!initial.video_greetings_enabled)return fail(res,404,'Die Videogrußbox ist ausgeschaltet.');
    if(!active(initial)||deletingUsers.has(initial.owner_id))return fail(res,409,'Diese Feier nimmt gerade keine Videogrüße an.');
    const queued=eventUploads.reserve(initial.id);
    if(!queued.ok){res.set('Retry-After','3');return fail(res,429,'Viele Gäste laden gerade hoch. Dein Videogruß wartet kurz in der Warteschlange.');}
    const staged=uploadCapacity.reserveStaging(req,{maxBytes:MAX_VIDEO_BYTES+64*1024});
    if(!staged.ok){queued.release();res.set('Retry-After','5');return fail(res,staged.reason==='disk'?503:429,'Der Upload ist gerade ausgelastet. Bitte versuche es gleich erneut.');}
    videoUpload(req,res,async uploadError=>{
      const id=crypto.randomUUID(),filename=`video-${id}.mp4`,output=path.join(temp,filename);
      let stored=false,reserved=0;
      try {
        if(uploadError?.code==='LIMIT_FILE_SIZE')return fail(res,413,'Bitte ein Video mit höchstens 50 MB auswählen.');
        if(uploadError||!req.file)return fail(res,400,'Bitte genau ein Video auswählen.');
        const queueOutcome=await queued.run(async()=>{
          const capacity=await uploadCapacity.acquire();
          if(!capacity.ok)return {status:429,message:'Viele Gäste laden gerade hoch. Dein Videogruß wartet kurz in der Warteschlange.'};
          try {
            const current=lookup(initial.id);
            if(!active(current)||!current.video_greetings_enabled||deletingUsers.has(current.owner_id))return {status:409,message:'Diese Feier nimmt gerade keine Videogrüße an.'};
            const count=db.prepare('SELECT COUNT(*) AS total FROM video_greetings WHERE event_id=?');
            const limit=current.status==='trial'?3:MAX_VIDEOS_PER_EVENT;
            if(count.get(current.id).total>=limit)return {status:409,message:'Die Videogrußbox dieser Feier ist voll.'};
            const {duration,size}=await prepareVideo(req.file.path,output,cfg);
            if(photoStorage.mode==='s3'){
              if(storedObjectBytes()+remoteStorageReservedBytes+size>storageLimit)return {status:503,message:'Der gemeinsame Speicher ist ausgeschöpft.'};
              remoteStorageReservedBytes+=size;reserved=size;stored=true;await photoStorage.put(current.id,filename,output,'video/mp4');
            }else{const dir=path.join(root,current.id);fs.mkdirSync(dir,{recursive:true});fs.renameSync(output,path.join(dir,filename));stored=true;}
            const latest=lookup(current.id);
            if(!active(latest)||!latest.video_greetings_enabled||deletingUsers.has(latest.owner_id))throw Error('Diese Feier nimmt gerade keine Videogrüße an.');
            db.prepare('INSERT INTO video_greetings (id,event_id,filename,bytes,duration,created_at) VALUES (?,?,?,?,?,?)').run(id,current.id,filename,size,duration,Date.now());
            stored=false;return {status:201,body:{success:true}};
          } finally {capacity.release();}
        });
        if(!queueOutcome.ok){res.set('Retry-After','3');return fail(res,429,'Viele Gäste laden gerade hoch. Dein Videogruß wartet kurz in der Warteschlange.');}
        const result=queueOutcome.value;
        if(result.status!==201){if(result.status===429||result.status===503)res.set('Retry-After','3');return fail(res,result.status,result.message);}
        res.status(result.status).json(result.body);
      }catch(error){
        if(stored)try{await photoStorage.deletePhoto(initial.id,filename);await backupService.deletePhoto(initial.id,filename);}catch{console.error('FinalSnap: Videodatei konnte nach fehlgeschlagenem Upload nicht entfernt werden.');}
        const unavailable=error.code==='PHOTO_STORAGE_UNAVAILABLE'||error.message==='Die Videoverarbeitung ist momentan nicht verfügbar.';
        fail(res,unavailable?503:400,error.message);
      }finally{
        remoteStorageReservedBytes-=reserved;
        if(req.file)fs.rmSync(req.file.path,{force:true});fs.rmSync(output,{force:true});
        staged.release();queued.release();
      }
    });
  });
  app.get(videoRoute,loginRequired,owner,(req,res)=>{
    if(!readable(req.event))return fail(res,404,'Dieses Album ist abgelaufen.');
    const videos=db.prepare('SELECT id,duration,bytes,created_at FROM video_greetings WHERE event_id=? ORDER BY created_at DESC').all(req.event.id);
    res.json({videos});
  });
  app.get(`${videoRoute}/:videoId`,loginRequired,owner,wrap(async(req,res)=>{
    const video=readable(req.event)&&db.prepare('SELECT * FROM video_greetings WHERE event_id=? AND id=?').get(req.event.id,req.params.videoId);
    if(!video)return fail(res,404,'Videogruß nicht gefunden.');
    await streamVideo(req,res,req.event,video);
  }));
  async function streamVideo(req,res,e,video){
    res.set('Cache-Control','private, no-store');
    res.type('video/mp4');
    if(req.query.download==='1')res.attachment(video.filename);
    if(photoStorage.mode==='local')return res.sendFile(path.join(root,e.id,video.filename));
    const ranges=req.headers.range&&req.range(video.bytes);
    if(ranges===-1){
      res.set('Content-Range',`bytes */${video.bytes}`);
      return res.sendStatus(416);
    }
    const range=Array.isArray(ranges)&&ranges.type==='bytes'&&ranges.length===1?ranges[0]:null;
    const stream=await photoStorage.getStream(e.id,video.filename,range&&`bytes=${range.start}-${range.end}`);
    res.set('Accept-Ranges','bytes');
    if(range)res.status(206).set('Content-Range',`bytes ${range.start}-${range.end}/${video.bytes}`);
    res.set('Content-Length',String(range?range.end-range.start+1:video.bytes));
    res.on('close',()=>stream.destroy());
    stream.on('error',()=>res.destroy());
    stream.pipe(res);
  }
  app.delete(`${videoRoute}/:videoId`,loginRequired,owner,wrap(async(req,res)=>{
    const video=db.prepare('SELECT * FROM video_greetings WHERE event_id=? AND id=?').get(req.event.id,req.params.videoId);
    if(!video)return fail(res,404,'Videogruß nicht gefunden.');
    await photoStorage.deletePhoto(req.event.id,video.filename);
    await backupService.deletePhoto(req.event.id,video.filename);
    db.prepare('DELETE FROM video_greetings WHERE event_id=? AND id=?').run(req.event.id,video.id);
    res.json({success:true});
  }));
  app.post('/api/event/:eventId/upload',access,uploadLimit,(req,res)=>{
    const initial=req.event;
    if(initial.owner_id && deletingUsers.has(initial.owner_id)) return fail(res,409,'Das Konto wird gerade gelöscht. Uploads sind gesperrt.');
    if(!active(initial)) return fail(res,402,'Der Albumzeitraum ist beendet. Fotos können noch während der Downloadphase angesehen und heruntergeladen werden.');
    const queued=eventUploads.reserve(initial.id);
    if(!queued.ok){db.prepare('UPDATE events SET upload_failures=upload_failures+1 WHERE id=?').run(initial.id);recordUploadFailure(initial.id,'queue');res.set('Retry-After','3');return fail(res,429,'Viele Gäste laden gerade hoch. Bitte versuche es gleich erneut.');}
    const staged=uploadCapacity.reserveStaging(req,{maxBytes:10*MAX_UPLOAD_FILE_BYTES+64*1024});
    if(!staged.ok){queued.release();db.prepare('UPDATE events SET upload_failures=upload_failures+1 WHERE id=?').run(initial.id);recordUploadFailure(initial.id,staged.reason==='disk'?'storage':'queue');res.set('Retry-After',staged.reason==='disk'?'10':'3');return fail(res,staged.reason==='disk'?503:429,staged.reason==='disk'?'Der temporäre Uploadspeicher ist gerade stark belegt. Bitte in einigen Minuten erneut versuchen.':'Die Upload-Warteschlange ist voll. Bitte gleich erneut versuchen.');}
    upload(req,res,async err=>{
      const written=[];
      try {
        if(err) throw err;
        if(!req.files?.length)return fail(res,400,'Keine Fotos empfangen.');
        const queueOutcome=await queued.run(async()=>{
          const capacity=await uploadCapacity.acquire();
          if(!capacity.ok)return {status:429,message:'Viele Gäste laden gerade hoch. Dein Foto wartet kurz in der Warteschlange.'};
          try {
            const current=lookup(initial.id);
            if(current.owner_id && deletingUsers.has(current.owner_id))return {status:409,message:'Das Konto wird gerade gelöscht. Uploads sind gesperrt.'};
            if(!active(current))return {status:402,message:'Der Albumzeitraum ist beendet. Fotos können noch während der Downloadphase angesehen und heruntergeladen werden.'};
            req.event=current;
            const requestId=String(req.get('X-Upload-Id')||req.get('X-FinalSnap-Upload-Id')||crypto.randomUUID());
            if(!/^[A-Za-z0-9_-]{16,80}$/.test(requestId))return {status:400,message:'Ungültige Upload-Kennung.'};
            const existing=db.prepare('SELECT photo_count FROM photo_upload_requests WHERE event_id=? AND request_id=?').get(current.id,requestId);
            if(existing){operationsMonitor.recordUploadAttempt(current.id,'success');return {status:200,body:{success:true,count:existing.photo_count,pending:!!current.moderation}};}
            const disk=fs.statfsSync(root);if(Number(disk.bavail)*Number(disk.bsize)<100*1024**2)return {status:503,message:'Fotospeicher vorübergehend ausgelastet. Bitte den Veranstalter informieren.'};
            const dir=photoStorage.mode==='local'?path.join(root,current.id):temp;if(photoStorage.mode==='local')fs.mkdirSync(dir,{recursive:true});
            const total=db.prepare('SELECT COUNT(*) count, COALESCE(SUM(bytes),0) bytes FROM photos WHERE event_id=?').get(current.id);
            const photoLimit=eventPhotoLimit(current,cfg),storageLimit=eventStorageLimit(current,cfg);
            if(photoLimit!==null&&total.count+req.files.length>photoLimit)throw new Error('Die 25 kostenlosen Testfotos sind genutzt. Nach bestätigter Buchung gilt das Eventpaket ab dem Veranstaltungsdatum.');
            let bytes=total.bytes;
            for(const file of req.files) {
              if(file.size>MAX_UPLOAD_FILE_BYTES)throw new Error('Ein Foto darf höchstens 50 MB groß sein.');
              const processed=await preparePhoto({inputPath:file.path,outputDirectory:dir,id:crypto.randomUUID(),originalName:file.originalname});
              const objects=[
                {filename:processed.originalKey,path:processed.originalPath,contentType:processed.originalMime},
                {filename:processed.displayFilename,path:processed.displayPath,contentType:'image/jpeg'},
                {filename:processed.thumbFilename,path:processed.thumbPath,contentType:'image/jpeg'},
              ];
              written.push({...processed,objects});
              bytes+=processed.bytes;
              if(bytes>storageLimit)throw new Error('Der Fotospeicher dieses Albums ist ausgeschöpft. Bitte den Veranstalter informieren.');
            }
            if(photoStorage.mode==='s3') {
              const usedBytes=storedObjectBytes(),incomingBytes=written.reduce((sum,file)=>sum+file.bytes,0);
              if(usedBytes+remoteStorageReservedBytes+incomingBytes>storageLimit)throw new Error('Der gemeinsame Fotospeicher ist ausgeschöpft. Bitte den Veranstalter informieren.');
              remoteStorageReservedBytes+=incomingBytes;
              try{for(const file of written)for(const object of file.objects)await photoStorage.put(current.id,object.filename,object.path,object.contentType);}
              finally{remoteStorageReservedBytes-=incomingBytes;}
            }
            const latest=lookup(current.id);
            if(!active(latest)||latest.owner_id&&deletingUsers.has(latest.owner_id))throw new Error('Event inzwischen abgelaufen.');
            db.transaction(()=>{
              db.prepare('INSERT INTO photo_upload_requests (event_id,request_id,photo_count,pending,created_at) VALUES (?,?,?,?,?)').run(current.id,requestId,written.length,current.moderation?1:0,Date.now());
              for(const f of written)db.prepare('INSERT INTO photos (id,event_id,filename,bytes,approved,created_at,uploader_token_hash,original_filename,original_bytes,original_mime,display_filename,thumb_filename) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(f.id,current.id,f.displayFilename,f.bytes,current.moderation?0:1,Date.now(),req.guestTokenHash||null,f.originalFilename,f.originalBytes,f.originalMime,f.displayFilename,f.thumbFilename);
              db.prepare('UPDATE events SET upload_successes=upload_successes+1 WHERE id=?').run(current.id);
              operationsMonitor.recordUploadAttempt(current.id,'success');
            })();
            return {status:200,body:{success:true,count:written.length,pending:!!current.moderation}};
          } finally {capacity.release();}
        });
        if(!queueOutcome.ok){db.prepare('UPDATE events SET upload_failures=upload_failures+1 WHERE id=?').run(initial.id);recordUploadFailure(initial.id,'queue');res.set('Retry-After','3');return fail(res,429,'Viele Gäste laden gerade hoch. Dein Foto wartet kurz in der Warteschlange.');}
        const queuedResult=queueOutcome.value;
        if(queuedResult.status!==200){db.prepare('UPDATE events SET upload_failures=upload_failures+1 WHERE id=?').run(initial.id);recordUploadFailure(initial.id,queuedResult.message);if(queuedResult.status===429||queuedResult.status===503)res.set('Retry-After','3');return fail(res,queuedResult.status,queuedResult.message);}
        res.status(queuedResult.status).json(queuedResult.body);
      } catch(error) {
        db.prepare('UPDATE events SET upload_failures=upload_failures+1 WHERE id=?').run(initial.id);
        recordUploadFailure(initial.id,error);
        for(const f of written){for(const object of f.objects){try{if(photoStorage.mode==='s3'){await photoStorage.deletePhoto(initial.id,object.filename);await backupService.deletePhoto(initial.id,object.filename);}else fs.rmSync(object.path,{force:true});}catch(cleanupError){console.error('Upload-Aufräumen fehlgeschlagen:',cleanupError.message);}}}
        if(error.code==='PHOTO_STORAGE_UNAVAILABLE')console.error('Hetzner Object Storage:',error.cause?.message||error.message);
        // Upload-Fehler auch ins Log schreiben (ohne Inhalte), damit sie in den Render-Logs sichtbar sind
        console.error('Upload fehlgeschlagen:',initial.id,String(error.message||error).slice(0,200),'Länge',req.get('content-length')||'-',String(req.get('user-agent')||'').slice(0,160));
        const incomplete=/Unexpected end of form|Request aborted|Part terminated early/i.test(String(error.message||''));
        fail(res,error.code==='PHOTO_STORAGE_UNAVAILABLE'?503:400,incomplete?'Das Foto kam unvollständig an. Bitte wähle es noch einmal aus und versuche es erneut.':error.message);
      } finally {
        for(const f of req.files||[])fs.rmSync(f.path,{force:true});
        if(photoStorage.mode==='s3')for(const f of written)for(const object of f.objects)fs.rmSync(object.path,{force:true});
        staged.release();queued.release();
      }
    });
  });
  function photoUrl(req,p,variant='display') {const query=new URLSearchParams();if(variant!=='display')query.set('variant',variant);if(!own(req,req.event))query.set('token',req.event.guest_token);return `/uploads/${req.event.id}/${encodeURIComponent(p.filename)}${query.size?`?${query}`:''}`;}
  app.get('/api/event/:eventId/info',access,(req,res)=>{
    const canManage=own(req,req.event);
    const photoCount=canManage
      ? db.prepare('SELECT COUNT(*) count FROM photos WHERE event_id=?').get(req.event.id).count
      : db.prepare('SELECT COUNT(*) count FROM photos WHERE event_id=? AND uploader_token_hash=?').get(req.event.id,req.guestTokenHash).count;
    res.json({title:req.event.title,eventDate:req.event.event_date,startsAt:startAt(req.event),expiresAt:req.event.event_date?retentionUntil(req.event):req.event.expires_at,retentionUntil:retentionUntil(req.event),readOnly:!active(req.event),moderation:!!req.event.moderation,guestbookModeration:!!req.event.guestbook_moderation,videoGreetings:videoAvailable&&!!req.event.video_greetings_enabled,guestbook:!!req.event.guestbook_enabled,photoTasks:!!req.event.photo_tasks_enabled,sharedGallery:!!req.event.guests_see_all,trial:req.event.status==='trial',preEventTest:req.event.status==='paid'&&startAt(req.event)>Date.now(),testMode:testMode(req.event),photoCount,photoLimit:eventPhotoLimit(req.event,cfg),storageBytes:Number(db.prepare('SELECT COALESCE(SUM(bytes),0) bytes FROM photos WHERE event_id=?').get(req.event.id).bytes),storageLimitBytes:eventStorageLimit(req.event,cfg),pilot:req.event.status==='pilot',canManage,design:publicDesign(req.event)});
  });
  // Foto-Erinnerungen per Web-Push und Album als App auf dem Home-Bildschirm (ohne Konto)
  const berlinDay=ms=>{const p=Object.fromEntries(berlinParts.formatToParts(new Date(ms)).map(part=>[part.type,part.value]));return `${p.year}-${p.month}-${p.day}`;};
  const guestReminders=createGuestReminders({db,cfg,lookup,active,readable,webpush,sender:options.pushSender,anchorOf:(e,createdAt)=>berlinMidnight(e.event_date||berlinDay(createdAt||Date.now()))});
  app.locals.guestReminders=guestReminders;
  const reminderLimit=rateLimit({windowMs:15*60*1000,limit:30,standardHeaders:'draft-8',legacyHeaders:false});
  app.get('/api/event/:eventId/reminders',access,(req,res)=>{
    let publicKey=null;
    try{publicKey=guestReminders.publicKey();}catch(error){console.error('Push-Schlüssel nicht verfügbar:',error.message);}
    res.json({available:!!publicKey&&active(req.event),publicKey});
  });
  app.post('/api/event/:eventId/reminders',reminderLimit,access,(req,res)=>{
    if(!active(req.event))return fail(res,409,'Für dieses Album sind keine Erinnerungen mehr möglich.');
    const result=guestReminders.subscribe(req.event,req.guestTokenHash,req.body?.subscription);
    if(result.error)return fail(res,400,result.error);
    res.json({ok:true,nextAt:result.nextAt});
  });
  app.delete('/api/event/:eventId/reminders',reminderLimit,access,(req,res)=>{
    guestReminders.unsubscribe(req.event,req.body?.endpoint);
    res.json({ok:true});
  });
  app.get('/event/:eventId/manifest.webmanifest',access,(req,res)=>{
    const id=encodeURIComponent(req.event.id),token=encodeURIComponent(req.event.guest_token);
    const title=String(req.event.title||'Fotoalbum').slice(0,45);
    res.type('application/manifest+json').send(JSON.stringify({
      id:`/event/${id}`,name:`${title} · FinalSnap`,short_name:title.slice(0,12)||'Fotos',
      description:'Fotos teilen und das Album ansehen.',lang:'de',
      start_url:`/event/${id}?token=${token}&app=1`,scope:`/event/${id}`,display:'standalone',
      background_color:'#1c1e23',theme_color:'#1c1e23',
      icons:[{src:'/app-icon-192.png',sizes:'192x192',type:'image/png',purpose:'any'},{src:'/app-icon-512.png',sizes:'512x512',type:'image/png',purpose:'any'},{src:'/app-icon-maskable-512.png',sizes:'512x512',type:'image/png',purpose:'maskable'}]
    }));
  });
  app.get('/sw.js',(req,res)=>{res.set('Service-Worker-Allowed','/event/');res.type('application/javascript');res.sendFile(path.join(pub,'sw.js'));});
  for(const file of ['app-icon-192.png','app-icon-512.png','app-icon-maskable-512.png','apple-touch-icon.png'])app.get(`/${file}`,(req,res)=>{res.set('Cache-Control','public, max-age=604800');res.sendFile(path.join(pub,file));});
  if(!options.disableReminderTimer){
    app.locals.reminderTimer=setInterval(()=>{guestReminders.tick().catch(error=>console.error('Foto-Erinnerungen konnten nicht gesendet werden:',error.message));},60000);
    app.locals.reminderTimer.unref();
  }
  app.get('/api/event/:eventId/guestbook',access,(req,res)=>{
    if(!req.event.guestbook_enabled&&!own(req,req.event))return fail(res,404,'Das Gästebuch ist für diese Feier ausgeschaltet.');
    const entries=own(req,req.event)
      ? db.prepare('SELECT id,guest_name name,message,approved,created_at createdAt FROM guestbook_entries WHERE event_id=? ORDER BY created_at DESC LIMIT 200').all(req.event.id)
      : db.prepare('SELECT id,guest_name name,message,approved,created_at createdAt FROM guestbook_entries WHERE event_id=? AND approved=1 ORDER BY created_at DESC LIMIT 200').all(req.event.id);
    res.json({entries,canManage:own(req,req.event),moderation:!!req.event.guestbook_moderation});
  });
  app.post('/api/event/:eventId/guestbook',guestbookLimit,access,(req,res)=>{
    if(!active(req.event))return fail(res,402,'Das Album ist in der Downloadphase. Neue Gästebucheinträge sind geschlossen.');
    if(!req.event.guestbook_enabled)return fail(res,404,'Das Gästebuch ist für diese Feier ausgeschaltet.');
    const name=String(req.body.name||'').trim(),message=String(req.body.message||'').trim();
    if(name.length>40||!message||message.length>500)return fail(res,400,'Bitte einen Namen mit höchstens 40 und eine Nachricht mit höchstens 500 Zeichen eingeben.');
    if(db.prepare('SELECT COUNT(*) count FROM guestbook_entries WHERE event_id=?').get(req.event.id).count>=500)return fail(res,429,'Das Gästebuch ist voll. Bitte wende dich an den Veranstalter.');
    const approved=req.event.guestbook_moderation?0:1,id=crypto.randomUUID();
    db.prepare('INSERT INTO guestbook_entries (id,event_id,guest_name,message,approved,created_at) VALUES (?,?,?,?,?,?)').run(id,req.event.id,name,message,approved,Date.now());
    res.status(201).json({success:true,pending:!approved});
  });
  app.patch('/api/event/:eventId/guestbook/:entryId',loginRequired,owner,(req,res)=>{
    if(typeof req.body.approved!=='boolean')return fail(res,400,'Freigabe muss true oder false sein.');
    const result=db.prepare('UPDATE guestbook_entries SET approved=? WHERE id=? AND event_id=?').run(req.body.approved?1:0,req.params.entryId,req.event.id);
    if(!result.changes)return fail(res,404,'Eintrag nicht gefunden.');res.json({success:true});
  });
  app.delete('/api/event/:eventId/guestbook/:entryId',loginRequired,owner,(req,res)=>{
    const result=db.prepare('DELETE FROM guestbook_entries WHERE id=? AND event_id=?').run(req.params.entryId,req.event.id);
    if(!result.changes)return fail(res,404,'Eintrag nicht gefunden.');res.json({success:true});
  });
  // Gäste sehen ihre eigenen Fotos – oder alle freigegebenen, wenn die Gastgeber die gemeinsame Galerie eingeschaltet haben
  const guestPhotos=req=>req.event.guests_see_all
    ? db.prepare('SELECT * FROM photos WHERE event_id=? AND approved=1 ORDER BY created_at,id').all(req.event.id)
    : db.prepare('SELECT * FROM photos WHERE event_id=? AND approved=1 AND uploader_token_hash=? ORDER BY created_at,id').all(req.event.id,req.guestTokenHash);
  app.get('/api/event/:eventId/photos',access,(req,res)=>{
    const admin=own(req,req.event)&&req.query.manage==='1';
    const photos=own(req,req.event)
      ? db.prepare(`SELECT * FROM photos WHERE event_id=? ${admin?'':'AND approved=1'} ORDER BY created_at,id`).all(req.event.id)
      : guestPhotos(req);
    res.json({photos:photos.map(p=>({id:p.id,url:photoUrl(req,p),thumbUrl:photoUrl(req,p,'thumb'),downloadUrl:photoUrl(req,p,'original'),timestamp:p.created_at,approved:!!p.approved})),serverTime:Date.now()});
  });
  app.get('/uploads/:eventId/:filename',access,wrap(async(req,res)=>{
    const p=db.prepare('SELECT * FROM photos WHERE event_id=? AND filename=?').get(req.event.id,req.params.filename);
    if(!p || (!own(req,req.event)&&(!p.approved||(!req.event.guests_see_all&&p.uploader_token_hash!==req.guestTokenHash)))) return fail(res,404,'Foto nicht gefunden.');
    await sendPhoto(req,res,req.event,p);
  }));
  async function sendPhoto(req,res,e,p){
    const variant=['original','display','thumb'].includes(req.query.variant)?req.query.variant:'display';
    const filename=variant==='original'?(p.original_filename?originalKey(p):p.filename):variant==='thumb'?(p.thumb_filename||p.display_filename||p.filename):(p.display_filename||p.filename);
    const contentType=variant==='original'?(p.original_mime||'image/jpeg'):'image/jpeg';
    res.set('Cache-Control','private, no-store').type(contentType);
    if(variant==='original')res.attachment(p.original_filename||p.filename);
    if(photoStorage.mode==='local')return res.sendFile(path.join(root,e.id,filename));
    const stream=await photoStorage.getStream(e.id,filename);
    // Bricht der Browser ab (z. B. beim schnellen Scrollen), den Speicher-Stream schließen, damit die Verbindung frei wird
    res.on('close',()=>stream.destroy?.());
    stream.on('error',()=>res.destroy());stream.pipe(res);
  }
  // ZIP aus dem Speicher: Dateien nacheinander öffnen statt alle auf einmal, und bei Abbruch alles schließen
  async function zipFromStorage(res,e,files,extra){
    const archive=new archiver.ZipArchive({store:true});
    let current=null,closed=false;
    archive.on('error',()=>res.destroy());
    res.on('close',()=>{closed=true;current?.destroy?.();archive.abort();});
    archive.pipe(res);
    for(const {filename,name} of files){
      if(closed)return;
      if(photoStorage.mode==='local'){archive.file(path.join(root,e.id,filename),{name});continue;}
      current=await photoStorage.getStream(e.id,filename);
      if(closed){current.destroy?.();return;}
      const done=new Promise((resolve,reject)=>{archive.once('entry',resolve);archive.once('error',reject);current.once('error',reject);});
      archive.append(current,{name});
      try{await done;}catch{return res.destroy();}
      current=null;
    }
    if(closed)return;
    extra?.(archive);
    archive.finalize();
  }
  app.patch('/api/event/:eventId/photos/:photoId',loginRequired,owner,(req,res)=>{
    if(typeof req.body.approved!=='boolean') return fail(res,400,'Freigabe muss true oder false sein.');
    const result=db.prepare('UPDATE photos SET approved=? WHERE id=? AND event_id=?').run(req.body.approved?1:0,req.params.photoId,req.event.id);
    if(!result.changes) return fail(res,404,'Foto nicht gefunden.');res.json({success:true});
  });
  app.delete('/api/event/:eventId/photos/:photoId',loginRequired,owner,wrap(async(req,res)=>{
    const p=db.prepare('SELECT * FROM photos WHERE id=? AND event_id=?').get(req.params.photoId,req.event.id);
    if(!p) return fail(res,404,'Foto nicht gefunden.');
    const files=[p.filename,p.original_filename?originalKey(p):null,p.display_filename,p.thumb_filename].filter(Boolean);
    for(const filename of new Set(files)){await photoStorage.deletePhoto(req.event.id,filename);await backupService.deletePhoto(req.event.id,filename);}
    db.prepare('DELETE FROM photos WHERE id=?').run(p.id);res.json({success:true});
  }));
  app.get('/api/event/:eventId/download',access,wrap(async(req,res)=>{
    // Komplett-Download nur für die Gastgeber; Gäste bekommen nur ihre eigenen Uploads als ZIP
    const isOwner=own(req,req.event);
    const photos=isOwner
      ? db.prepare('SELECT * FROM photos WHERE event_id=?').all(req.event.id)
      : db.prepare('SELECT * FROM photos WHERE event_id=? AND approved=1 AND uploader_token_hash=? ORDER BY created_at,id').all(req.event.id,req.guestTokenHash);
    if(!photos.length) return req.accepts(['html','json'])==='html'
      ? friendlyPage(res,404,'Noch keine Fotos',isOwner?'Sobald Fotos hochgeladen sind, könnt ihr sie hier als ZIP herunterladen.':'Sobald du selbst Fotos hochgeladen hast, kannst du sie hier als ZIP herunterladen.',[['Zurück zur Galerie',`/event/${encodeURIComponent(req.event.id)}/gallery${req.query.token?`?token=${encodeURIComponent(req.query.token)}`:''}`,true]])
      : fail(res,404,'Keine Fotos vorhanden.');
    res.attachment(`event-${req.event.id}-fotos.zip`);
    await zipFromStorage(res,req.event,photos.map(p=>({filename:p.original_filename?originalKey(p):p.filename,name:p.original_filename||p.filename})));
  }));
  // Album teilen: Link für Mit-Gastgeber (z. B. die Geehrten, wenn jemand anderes das Album angelegt hat).
  // Zeigt alle freigegebenen Fotos, Videogrüße und Gästebuch, mit ZIP. Nur lesen, widerrufbar, endet mit dem Album.
  const shareUrlFor=e=>readable(e)&&e.share_token?`${baseUrl.origin}/album/${encodeURIComponent(e.id)}?key=${e.share_token}`:null;
  // Passwort zum Album-Link (21.12.2026): getrennt vom Link verschicken. Wer nur den Link hat (weitergeleitet, mitgelesen), sieht nichts.
  // Lesbar ohne Verwechslungsgefahr (kein 0/O, 1/I/L), 8 Zeichen, Anzeige als XXXX-XXXX. Ältere Links ohne Passwort bleiben gültig.
  const sharePasswordChars='ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const newSharePassword=()=>Array.from(crypto.randomBytes(8),b=>sharePasswordChars[b%sharePasswordChars.length]).join('');
  const formatSharePassword=pw=>pw?`${pw.slice(0,4)}-${pw.slice(4)}`:null;
  const normalizeSharePassword=pw=>String(pw||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,32);
  const shareCookieName=e=>`finalsnap_album_${hash(e.id).slice(0,16)}`;
  const shareCookieValue=e=>hash(`${e.share_token}:${e.share_password}`);
  const shareUnlocked=(req,e)=>{
    if(!e.share_password)return true;
    const match=new RegExp(`(?:^|;\\s*)${shareCookieName(e)}=([a-f0-9]{64})(?:;|$)`).exec(req.headers.cookie||'');
    const expected=shareCookieValue(e);
    return !!match&&crypto.timingSafeEqual(Buffer.from(match[1]),Buffer.from(expected));
  };
  const shareInfo=e=>({shareUrl:shareUrlFor(e),sharePassword:shareUrlFor(e)?formatSharePassword(e.share_password):null});
  app.get('/api/event/:eventId/share-link',loginRequired,owner,(req,res)=>res.json(shareInfo(req.event)));
  app.post('/api/event/:eventId/share-link',loginRequired,owner,(req,res)=>{
    if(!readable(req.event))return fail(res,402,'Das Album ist noch nicht freigeschaltet oder bereits abgelaufen.');
    db.prepare('UPDATE events SET share_token=?,share_password=? WHERE id=?').run(random(),newSharePassword(),req.event.id);
    res.json(shareInfo(lookup(req.event.id)));
  });
  app.delete('/api/event/:eventId/share-link',loginRequired,owner,(req,res)=>{
    db.prepare('UPDATE events SET share_token=NULL,share_password=NULL WHERE id=?').run(req.event.id);
    res.json({success:true,shareUrl:null,sharePassword:null});
  });
  // Link-Schlüssel prüfen; mit requirePassword zusätzlich das Passwort-Cookie (die Seite selbst lädt ohne, zeigt dann das Passwortfeld)
  const shareAccessWith=requirePassword=>function shareAccess(req,res,next){
    const e=lookup(req.params.eventId);
    const key=req.query.key;
    const valid=e&&readable(e)&&typeof e.share_token==='string'&&typeof key==='string'&&Buffer.byteLength(key)===Buffer.byteLength(e.share_token)&&crypto.timingSafeEqual(Buffer.from(key),Buffer.from(e.share_token));
    res.set('X-Robots-Tag','noindex, nofollow');
    if(!valid)return req.path.startsWith('/api/')
      ? fail(res,404,'Dieser Album-Link ist ungültig oder abgelaufen.')
      : friendlyPage(res,404,'Dieser Album-Link gilt nicht mehr','Der Link wurde vom Gastgeber zurückgezogen oder das Album ist abgelaufen. Bitte frag beim Gastgeber nach einem neuen Link.',[['Zur Startseite','/',true]]);
    if(requirePassword&&!shareUnlocked(req,e))return res.status(401).json({error:'Bitte gib das Passwort zum Album ein.',passwordRequired:true});
    req.event=e;next();
  };
  const shareAccess=shareAccessWith(true),shareKeyOnly=shareAccessWith(false);
  const shareUnlockLimit=rateLimit({windowMs:15*60*1000,limit:10,skipSuccessfulRequests:true,standardHeaders:'draft-8',legacyHeaders:false,message:{error:'Zu viele Versuche. Bitte warte 15 Minuten und versuch es dann noch einmal.'}});
  app.post('/api/album/:eventId/unlock',shareUnlockLimit,shareKeyOnly,(req,res)=>{
    const e=req.event;
    if(!e.share_password)return res.json({success:true});
    const given=normalizeSharePassword(req.body?.password);
    if(Buffer.byteLength(given)!==Buffer.byteLength(e.share_password)||!crypto.timingSafeEqual(Buffer.from(given),Buffer.from(e.share_password)))return fail(res,403,'Das Passwort stimmt nicht. Bitte prüf die Schreibweise oder frag beim Absender nach.');
    res.cookie(shareCookieName(e),shareCookieValue(e),{httpOnly:true,secure:baseUrl.protocol==='https:',sameSite:'lax',maxAge:Math.max(0,Math.min(30*86400000,retentionUntil(e)-Date.now())),path:'/'});
    res.json({success:true});
  });
  const sharedPhotos=e=>db.prepare('SELECT * FROM photos WHERE event_id=? AND approved=1 ORDER BY created_at,id').all(e.id);
  const sharedVideos=e=>videoAvailable?db.prepare('SELECT * FROM video_greetings WHERE event_id=? ORDER BY created_at').all(e.id):[];
  const sharedGuestbook=e=>db.prepare('SELECT guest_name name,message,created_at createdAt FROM guestbook_entries WHERE event_id=? AND approved=1 ORDER BY created_at LIMIT 500').all(e.id);
  app.get('/album/:eventId',shareKeyOnly,(req,res)=>res.sendFile(path.join(__dirname,'public','share.html')));
  app.get('/api/album/:eventId',shareAccess,(req,res)=>{
    const e=req.event,key=encodeURIComponent(req.query.key),base=`/api/album/${encodeURIComponent(e.id)}`;
    res.json({
      title:e.title,eventDate:e.event_date,retentionUntil:retentionUntil(e),design:publicDesign(e),
      downloadUrl:`${base}/download?key=${key}`,
      photos:sharedPhotos(e).map(p=>({id:p.id,thumbUrl:`${base}/photos/${encodeURIComponent(p.id)}?variant=thumb&key=${key}`,url:`${base}/photos/${encodeURIComponent(p.id)}?key=${key}`,downloadUrl:`${base}/photos/${encodeURIComponent(p.id)}?variant=original&key=${key}`})),
      videos:sharedVideos(e).map(v=>({id:v.id,duration:v.duration,createdAt:v.created_at,url:`${base}/videos/${encodeURIComponent(v.id)}?key=${key}`,downloadUrl:`${base}/videos/${encodeURIComponent(v.id)}?download=1&key=${key}`})),
      guestbook:sharedGuestbook(e)
    });
  });
  app.get('/api/album/:eventId/photos/:photoId',shareAccess,wrap(async(req,res)=>{
    const p=db.prepare('SELECT * FROM photos WHERE event_id=? AND id=? AND approved=1').get(req.event.id,req.params.photoId);
    if(!p)return fail(res,404,'Foto nicht gefunden.');
    await sendPhoto(req,res,req.event,p);
  }));
  app.get('/api/album/:eventId/videos/:videoId',shareAccess,wrap(async(req,res)=>{
    const video=videoAvailable&&db.prepare('SELECT * FROM video_greetings WHERE event_id=? AND id=?').get(req.event.id,req.params.videoId);
    if(!video)return fail(res,404,'Videogruß nicht gefunden.');
    await streamVideo(req,res,req.event,video);
  }));
  app.get('/api/album/:eventId/download',shareAccess,wrap(async(req,res)=>{
    const e=req.event,photos=sharedPhotos(e),videos=sharedVideos(e),entries=sharedGuestbook(e);
    if(!photos.length&&!videos.length&&!entries.length)return fail(res,404,'Im Album ist noch nichts enthalten.');
    res.attachment(`${e.id}-album.zip`);
    const files=[...photos.map(p=>({filename:p.original_filename?originalKey(p):p.filename,name:`Fotos/${p.original_filename||p.filename}`})),...videos.map((v,i)=>({filename:v.filename,name:`Videogruesse/Videogruss-${String(i+1).padStart(2,'0')}.mp4`}))];
    await zipFromStorage(res,e,files,archive=>{
      if(!entries.length)return;
      const when=ms=>new Date(ms).toLocaleString('de-DE',{timeZone:'Europe/Berlin',dateStyle:'medium',timeStyle:'short'});
      const text=`Gästebuch – ${e.title}\r\n\r\n`+entries.map(x=>`${x.name||'Gast'} (${when(x.createdAt)}):\r\n${x.message}\r\n`).join('\r\n');
      archive.append(Buffer.from('\ufeff'+text,'utf8'),{name:'Gaestebuch.txt'});
    });
  }));
  async function erase(e) {
    if(isUploadBusy(e.id)) return false;
    // Legacy unowned events are never removed automatically: review/import first.
    await photoStorage.deleteEvent(e.id);
    await backupService.deleteEvent(e.id);
    db.transaction(()=>{db.prepare('DELETE FROM photos WHERE event_id=?').run(e.id);db.prepare('DELETE FROM guestbook_entries WHERE event_id=?').run(e.id);db.prepare('DELETE FROM video_greetings WHERE event_id=?').run(e.id);db.prepare("UPDATE events SET status='expired', deleted_at=?, guest_token=NULL WHERE id=?").run(Date.now(),e.id);})();
    return true;
  }
  app.delete('/api/event/:eventId',loginRequired,owner,wrap(async(req,res)=>{if(!await erase(req.event)) return fail(res,409,'Upload läuft. Bitte erneut versuchen.');res.json({success:true});}));
  app.delete('/api/auth/account',authLimit,authenticated,wrap(async(req,res)=>{
    const password=req.body.password;
    if(req.body.confirm!=='KONTO LÖSCHEN') return fail(res,400,'Bitte die Löschung mit „KONTO LÖSCHEN“ bestätigen.');
    if(typeof password!=='string'||password.length>128) return fail(res,400,'Bitte dein Passwort eingeben.');
    const user=db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
    const [salt,stored]=(user?.password_hash||`${'0'.repeat(64)}:${'0'.repeat(128)}`).split(':');
    const derived=await scrypt(password,salt,64);
    if(!user||!crypto.timingSafeEqual(Buffer.from(stored,'hex'),derived)) return fail(res,401,'Das Passwort stimmt nicht.');
    const confirmationRecipient=user.email;
    const events=db.prepare('SELECT * FROM events WHERE owner_id=?').all(req.user.id);
    if(events.some(event=>isUploadBusy(event.id))) return fail(res,409,'Für eine Veranstaltung läuft gerade ein Foto-Upload. Bitte warte kurz und versuche es erneut.');
    deletingUsers.add(req.user.id);
    try {
      // Prevent a still-open checkout from charging after the owner has deleted the albums.
      for(const event of events) {
        const payment=db.prepare('SELECT * FROM payments WHERE event_id=?').get(event.id);
        if(!payment?.stripe_session_id||['paid','partially_refunded','refunded','disputed','disputed_lost'].includes(payment.status)) continue;
        if(!stripe) return fail(res,503,'Ein offener Zahlungs-Checkout kann gerade nicht geprüft werden. Bitte später erneut versuchen.');
        let session;
        try {
          session=await stripe.checkout.sessions.retrieve(payment.stripe_session_id);
        } catch(error) {
          // Only missing test sessions can be discarded. A missing live session
          // could still charge if the configured Stripe account changed.
          if(error.code!=='resource_missing'||!payment.stripe_session_id.startsWith('cs_test_')) throw error;
          db.prepare("UPDATE payment_attempts SET status='expired',updated_at=? WHERE payment_id=? AND status='open'").run(Date.now(),payment.id);
          continue;
        }
        if(session.livemode!==stripeLive) throw new Error('Stripe-Checkout aus abweichendem Zahlungsmodus.');
        if(session.status==='open') await stripe.checkout.sessions.expire(session.id);
        if(session.payment_status==='paid'&&payment.status!=='paid') db.prepare("UPDATE payments SET status='paid' WHERE id=?").run(payment.id);
      }
      for(const event of events) if(!await erase(event)) return fail(res,409,'Für eine Veranstaltung läuft gerade ein Foto-Upload. Bitte versuche es erneut.');
      const retainedPayments=events.filter(event=>db.prepare("SELECT 1 FROM payments WHERE event_id=? AND status IN ('paid','partially_refunded','refunded','disputed','disputed_lost')").get(event.id)).length;
      db.transaction(()=>{
        const updatePaid=db.prepare("UPDATE events SET owner_id=NULL,email=NULL,title='Gelöschtes Album',event_date=NULL,design_json='{}',guest_token=NULL,stripe_session_id=NULL,status='expired',deleted_at=?,upload_successes=0,upload_failures=0 WHERE id=?");
        const deletePayments=db.prepare("DELETE FROM payments WHERE event_id=? AND status NOT IN ('paid','partially_refunded','refunded','disputed','disputed_lost')");
        const deleteUnpaid=db.prepare('DELETE FROM events WHERE id=?');
        for(const event of events) {
          deletePayments.run(event.id);
          if(db.prepare("SELECT 1 FROM payments WHERE event_id=? AND status IN ('paid','partially_refunded','refunded','disputed','disputed_lost')").get(event.id)) updatePaid.run(Date.now(),event.id);
          else deleteUnpaid.run(event.id);
        }
        db.prepare('INSERT INTO account_deletion_confirmations (id,recipient,created_at) VALUES (?,?,?)').run(crypto.randomUUID(),confirmationRecipient,Date.now());
        db.prepare('DELETE FROM sessions WHERE user_id=?').run(req.user.id);
        db.prepare('DELETE FROM password_resets WHERE user_id=?').run(req.user.id);
        db.prepare('DELETE FROM email_verifications WHERE user_id=?').run(req.user.id);
        db.prepare('DELETE FROM users WHERE id=?').run(req.user.id);
      })();
      res.clearCookie('event_session',{path:'/'});
      await flushAccountDeletionConfirmations();
      res.json({success:true,deletedEvents:events.length,retainedPayments});
    } finally {deletingUsers.delete(req.user.id);}
  }));
  function cleanup() {
    const expired=db.prepare("SELECT * FROM events WHERE owner_id IS NOT NULL AND deleted_at IS NULL AND status IN ('paid','trial','pilot','refunded') ").all().filter(e=>retentionUntil(e)<=Date.now());
    const pruneRecords=()=>{
      db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(Date.now());
      db.prepare('DELETE FROM email_verifications WHERE expires_at<=?').run(Date.now());
      db.prepare('DELETE FROM password_resets WHERE expires_at<=?').run(Date.now());
      db.prepare('DELETE FROM experience_reviews WHERE created_at<?').run(Date.now()-365*86400000);
      db.prepare('DELETE FROM photo_upload_requests WHERE created_at<?').run(Date.now()-30*86400000);
      for(const entry of fs.readdirSync(temp)) {const file=path.join(temp,entry);if(fs.statSync(file).mtimeMs<Date.now()-86400000) fs.rmSync(file,{force:true});}
    };
    if(photoStorage.mode==='local') {for(const e of expired) {if(!isUploadBusy(e.id)){fs.rmSync(path.join(root,e.id),{recursive:true,force:true});db.transaction(()=>{db.prepare('DELETE FROM photos WHERE event_id=?').run(e.id);db.prepare('DELETE FROM guestbook_entries WHERE event_id=?').run(e.id);db.prepare('DELETE FROM video_greetings WHERE event_id=?').run(e.id);db.prepare("UPDATE events SET status='expired', deleted_at=?, guest_token=NULL WHERE id=?").run(Date.now(),e.id);})();}}pruneRecords();return;}
    return (async()=>{for(const e of expired) await erase(e);pruneRecords();})();
  }
  const pub=path.join(__dirname,'public');
  function sendPaymentPage(res,file) {
    const page=fs.readFileSync(path.join(pub,file),'utf8');
    const hiddenMode=stripeLive?'test':'live';
    const hiddenSection=new RegExp(`<!-- stripe-${hiddenMode}-only -->[\\s\\S]*?<!-- /stripe-${hiddenMode}-only -->`,'g');
    return res.type('html').send(page.replace(hiddenSection,''));
  }
  // Pages that may load the Meta Pixel after consent: home page, registration and the organiser dashboard (checkout start).
  const metaPagePolicy=()=>[
      "default-src 'self'",
      "base-uri 'self'",
      "connect-src 'self' https://*.trustpilot.com https://www.facebook.com https://connect.facebook.net",
      "font-src 'self' https: data:",
      "form-action 'self'",
      "frame-ancestors 'self'",
      "frame-src https://*.trustpilot.com https://www.facebook.com https://connect.facebook.net https://www.youtube-nocookie.com",
      "img-src 'self' data: blob: https://*.trustpilot.com https://www.facebook.com https://connect.facebook.net",
      "object-src 'none'",
      "script-src 'self' https://widget.trustpilot.com https://connect.facebook.net",
      "script-src-attr 'none'",
      "style-src 'self' 'unsafe-inline'",
      ...(baseUrl.protocol==='https:'?['upgrade-insecure-requests']:[])
    ].join('; ');
  app.get('/',(req,res)=>{
    res.set('Content-Security-Policy',metaPagePolicy());
    sendPaymentPage(res,'landing.html');
  });
  app.get(['/forgot-password','/reset-password'],(req,res)=>res.sendFile(path.join(pub,'password-recovery.html')));
  app.get('/verify-email',(req,res)=>res.sendFile(path.join(pub,'verify-email.html')));
  app.get('/bewerten',(req,res)=>res.redirect(302,'https://de.trustpilot.com/evaluate/finalsnap.de'));
  app.get('/robots.txt',(req,res)=>res.type('text/plain').set('Cache-Control','public, max-age=86400').send(['User-agent: *','Disallow: /api/','Disallow: /ops/','Disallow: /event/','Disallow: /album/','Disallow: /uploads/','Disallow: /dashboard','Disallow: /partner/konto','Disallow: /partner/infos/','',`Sitemap: ${baseUrl.origin}/sitemap.xml`,''].join('\n')));
  app.get('/sitemap.xml',(req,res)=>{const urls=['/','/fragen','/partner/anmelden','/impressum','/datenschutz','/bedingungen','/widerruf'];res.type('application/xml').set('Cache-Control','public, max-age=86400').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u=>`  <url><loc>${baseUrl.origin}${u}</loc></url>`).join('\n')}\n</urlset>\n`);});
  app.get('/impressum',(req,res)=>res.sendFile(path.join(pub,'impressum.html')));
  app.get('/datenschutz',(req,res)=>sendPaymentPage(res,'datenschutz.html'));
  app.get('/widerruf',(req,res)=>res.sendFile(path.join(pub,'widerruf.html')));
  app.get('/bedingungen',(req,res)=>res.sendFile(path.join(pub,'bedingungen.html')));
  app.get('/register',(req,res)=>{if(req.user)return res.redirect(['event','1m','3m','6m'].includes(req.query.plan)?`/dashboard?plan=${encodeURIComponent(req.query.plan)}`:'/dashboard');res.set('Content-Security-Policy',metaPagePolicy());res.sendFile(path.join(pub,'login.html'));});
  app.get('/login',(req,res)=>res.sendFile(path.join(pub,'login.html')));
  app.get('/dashboard',(req,res)=>{if(!req.user)return res.redirect('/login');if(!req.session.email_verified_at)return res.redirect('/verify-email?required=1');res.set('Content-Security-Policy',metaPagePolicy());sendPaymentPage(res,'dashboard.html');});
  app.get('/success',(req,res)=>!req.user?res.redirect('/login'):!req.session.email_verified_at?res.redirect('/verify-email?required=1'):(res.set('Content-Security-Policy',metaPagePolicy()),res.sendFile(path.join(pub,'success.html'))));
  app.locals.paymentAlertTimer=setInterval(()=>{flushPaymentAlerts().catch(error=>console.error('Zahlungsalarme konnten nicht verarbeitet werden:',error.message));flushContractConfirmations().catch(error=>console.error('Vertragsbestätigungen konnten nicht verarbeitet werden:',error.message));flushWithdrawalConfirmations().catch(error=>console.error('Widerrufsbestätigungen konnten nicht verarbeitet werden:',error.message));flushAccountDeletionConfirmations().catch(error=>console.error('Kontolöschungsbestätigungen konnten nicht verarbeitet werden:',error.message));},60000);app.locals.paymentAlertTimer.unref();
  app.get('/event/:eventId/admin',loginRequired,owner,(req,res)=>res.redirect('/dashboard'));
  app.get('/event/:eventId/design',loginRequired,owner,(req,res)=>{
    if(!readable(req.event))return res.redirect(`/dashboard?event=${encodeURIComponent(req.event.id)}`);
    // The editor's print window builds a self-contained page with inline layout styles.
    // Allow those styles only on this authenticated editor page; other pages keep Helmet's policy.
    res.set('Content-Security-Policy',[
      "default-src 'self'",
      "base-uri 'self'",
      "font-src 'self' https: data:",
      "form-action 'self'",
      "frame-ancestors 'self'",
      "img-src 'self' data: blob:",
      "object-src 'none'",
      "script-src 'self'",
      "script-src-attr 'none'",
      "style-src 'self' 'unsafe-inline'",
      ...(baseUrl.protocol==='https:'?['upgrade-insecure-requests']:[])
    ].join('; '));
    res.sendFile(path.join(pub,'design-editor.html'));
  });
  app.get('/event/:eventId/extras',loginRequired,owner,(req,res)=>{
    if(!readable(req.event))return res.redirect(`/dashboard?event=${encodeURIComponent(req.event.id)}`);
    res.sendFile(path.join(pub,'extras.html'));
  });
  app.get('/event/:eventId/fotoaufgaben',loginRequired,owner,(req,res)=>{
    if(!readable(req.event))return res.redirect(`/dashboard?event=${encodeURIComponent(req.event.id)}`);
    res.sendFile(path.join(pub,'photo-tasks.html'));
  });
  for(const [suffix,file] of [['','upload.html'],['/upload','upload.html'],['/gallery','gallery.html'],['/slideshow','slideshow.html'],['/games','games.html'],['/guestbook','guestbook.html']]) app.get(`/event/:eventId${suffix}`,access,(req,res)=>res.sendFile(path.join(pub,file)));
  app.get('/event/:eventId/video-grussbox',access,(req,res)=>{
    if(!videoAvailable||!req.event.video_greetings_enabled||!active(req.event))return fail(res,404,'Die Videogrußbox ist für diese Feier geschlossen.');
    res.set('Permissions-Policy','camera=(self), microphone=(self)');
    const policy=res.get('Content-Security-Policy');
    if(policy)res.set('Content-Security-Policy',policy+";media-src 'self' blob:");
    res.sendFile(path.join(pub,'video-grussbox.html'));
  });
  // Only intended public assets; source code and generic HTML routes cannot bypass guards.
  for(const file of ['style.css','fs-design.css','guest-experience.js','event-journey.js','event-wizard.js','gallery-experience.js','design-editor.css','design-editor.js','card-studio.js','card-templates.js','landing.css','partner.js','partner.css','partner-account.js','partner-signup.js','partners-admin.js','partner-nearby.js','partner-ref.js','upload.js','slideshow.js','guest-access.js','account.js','verify-email.js','password-recovery.js','games.js','photo-tasks.css','photo-tasks-admin.js','extras.js','extras.css','guestbook.js','video-grussbox.js','payments-admin.js','backups-admin.js','operations-admin.js','landing.js','faq-videos.js','meta-pixel.js','reviews.js','reviews-admin.js','finalsnap-logo.webp','success.js','gallery-init.js','admin.js','guest-reminders-client.js','share.js','johanna-bastian.png','photographer.webp','event-wedding.webp','event-birthday.jpg','event-summer.jpg','event-company.jpg','og-finalsnap.jpg']) app.get(`/${file}`,(req,res)=>res.sendFile(path.join(pub,file)));
  for(const file of ['hero-handy.webp','gast-filmt-tanz.webp','gaeste-oldtimer.webp','gast-handy-garten.webp','gaeste-gruppe.webp','paar-oldtimer.webp','ringe-haende.webp','gaestefoto-torte.webp','paar-nah.webp','braut-lacht.webp','paar-lacht.webp','paar-bruecke.webp']) app.get(`/landing-img/${file}`,(req,res)=>{res.set('Cache-Control','public, max-age=604800');res.sendFile(path.join(pub,'landing-img',file));});
  for(const file of ['qr-einladung.webp','fotos-sammeln.webp','live-diashow.webp','hochzeit-party.webp','geburtstag.webp','party.webp','why-finalsnap-poster.jpg']) app.get(`/preview-assets/${file}`,(req,res)=>res.sendFile(path.join(pub,'preview-assets',file)));
  // Q&A-Videos und Snappy-Cover: nur Dateien aus public/fragen mit sicherem Namen.
  const faqMedia=new Set(fs.readdirSync(path.join(pub,'fragen')).filter(file=>/^[a-z0-9-]+\.(mp4|webp)$/.test(file)));
  app.get('/fragen/:file',(req,res,next)=>{if(!faqMedia.has(req.params.file))return next();res.set('Cache-Control','public, max-age=604800');res.sendFile(path.join(pub,'fragen',req.params.file));});
  app.get('/fragen',(req,res)=>sendPaymentPage(res,'fragen.html'));
  for(const file of ['finalsnap-mascot-landscape-poster.jpg','finalsnap-mascot-landscape.mp4','finalsnap-erklaervideo.mp4','finalsnap-erklaervideo-poster.webp','finalsnap-erklaervideo-teaser.mp4','finalsnap-erklaervideo-web.mp4']) app.get(`/animations/${file}`,(req,res)=>res.sendFile(path.join(pub,'animations',file)));
  // Liveness stays cheap for the host's restart check. Readiness checks critical dependencies.
  app.get('/health',(req,res)=>res.json({ok:true}));
  app.get('/ready',async(req,res)=>{
    try {
      db.prepare('SELECT 1').get();
      const disk=fs.statfsSync(root),freeBytes=Number(disk.bavail)*Number(disk.bsize);
      if(freeBytes<100*1024**2)throw new Error('Upload volume below the 100 MiB operating reserve.');
      await photoStorage.check();
      res.json({ok:true});
    } catch(error) {
      console.error('Readiness check failed:',error.message);
      res.status(503).json({ok:false});
    }
  });
  app.use((req,res)=>fail(res,404,'Nicht gefunden.'));
  app.use((err,req,res,next)=>{console.error(err.message);if(!res.headersSent) fail(res,500,'Interner Fehler.');});
  app.locals.db=db;app.locals.cleanup=cleanup;app.locals.fulfill=fulfill;app.locals.flushPaymentAlerts=flushPaymentAlerts;app.locals.flushContractConfirmations=flushContractConfirmations;app.locals.flushWithdrawalConfirmations=flushWithdrawalConfirmations;app.locals.flushAccountDeletionConfirmations=flushAccountDeletionConfirmations;app.locals.photoStorage=photoStorage;app.locals.backupService=backupService;app.locals.operationsMonitor=operationsMonitor;app.locals.uploadQueues=eventUploads;app.locals.uploadCapacity=uploadCapacity;
  return app;
}
if(require.main===module) {
  const app=createApp();
  app.locals.backupService.start();
  app.locals.operationsMonitor.start();
  Promise.resolve(app.locals.cleanup()).catch(err=>console.error('Löschung fehlgeschlagen:',err.message));
  const disk=fs.statfsSync(path.resolve(process.env.UPLOAD_DIR || path.join(__dirname,'uploads')));
  console.info(app.locals.photoStorage.mode==='s3'?'Temporärer Upload-Speicher verfügbar (MiB):':'Fotospeicher verfügbar (MiB):',Math.floor(Number(disk.bavail)*Number(disk.bsize)/1024**2));
  const cleanupTimer=setInterval(()=>{try{Promise.resolve(app.locals.cleanup()).catch(err=>console.error('Löschung fehlgeschlagen:',err.message));}catch(err){console.error('Löschung fehlgeschlagen:',err.message);}},3600000);
  cleanupTimer.unref();
  const server=app.listen(process.env.PORT||3000,()=>console.log('Event-Foto-Plattform gestartet (Stripe-Testmodus).'));
  let shuttingDown=false;
  const shutdown=signal=>{
    if(shuttingDown)return;
    shuttingDown=true;
    console.info(`${signal}: Beende laufende Anfragen.`);
    clearInterval(cleanupTimer);
    app.locals.backupService.stop();
    app.locals.operationsMonitor.stop();
    const timeout=setTimeout(()=>{
      console.error('Geordnetes Herunterfahren dauerte zu lange; offene Verbindungen werden geschlossen.');
      server.closeAllConnections?.();
      try{app.locals.db.close();}catch{}
      process.exit(1);
    },25000);
    timeout.unref();
    server.close(()=>{
      clearTimeout(timeout);
      app.locals.db.close();
      console.info('Server sauber beendet.');
    });
  };
  process.once('SIGTERM',()=>shutdown('SIGTERM'));
  process.once('SIGINT',()=>shutdown('SIGINT'));
}
module.exports={createApp,eventDeadline,retentionUntil};
