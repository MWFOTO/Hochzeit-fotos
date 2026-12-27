// Partner-Programm: regionales Dienstleister-Verzeichnis und Empfehlungs-Codes.
// Regionen werden über die ersten zwei Ziffern der Postleitzahl (Leitregion)
// abgeglichen – ohne externe Geodienste, alles bleibt in der eigenen Datenbank.
const crypto = require('node:crypto');
const path = require('node:path');
const multer = require('multer');
const sharp = require('sharp');
const { rateLimit } = require('express-rate-limit');
const QRCode = require('qrcode');
const { validSubscription } = require('./guest-reminders');

const PARTNER_CATEGORIES = {
  photographer: 'Fotograf:in',
  videographer: 'Videograf:in',
  location: 'Location',
  music: 'DJ & Musik',
  flowers: 'Floristik & Deko',
  cake: 'Konditorei & Catering',
  planner: 'Hochzeits- & Eventplanung',
  officiant: 'Freie Trauung & Redner:in',
  styling: 'Styling, Haare & Make-up',
  other: 'Weitere Dienstleister'
};
// Modell (Matthias, 22.12.2026): kein Geld für Partner, sondern Guthaben. Wer mit einem Partner-Code kommt,
// spart einmalig 10 € auf das erste eigene Album (auch der Partner selbst). Für jedes Paar, das mit dem Code
// bucht und bezahlt, bekommt der Partner 10 € Guthaben. Das Guthaben gibt er über Gutscheine aus:
// an seine Kund:innen weiterschenken oder selbst nutzen, auch angespart bis zum ganzen Album. Keine Auszahlung.
const REFERRAL_DISCOUNT_CENTS = 1000;
const CREDIT_PER_BOOKING_CENTS = 1000;
// Vor dem Guthaben-Modell: je 3 Empfehlungen ein Gratis-Album. Bereits eingelöste Gratis-Alben zählen als 30 € ausgegeben.
const LEGACY_FREE_ALBUM_CENTS = 3000;
const VOUCHER_MIN_CENTS = 500;
const VOUCHER_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const euroText = cents => `${(cents / 100).toFixed(2).replace('.', ',')} €`;
const UPDATES_CONSENT_TEXT = 'Ja, ich möchte per E-Mail über neue FinalSnap-Partnerangebote informiert werden. Absender ist Matthias Wendland (FinalSnap). Ich kann mich jederzeit über den Link in jeder E-Mail wieder abmelden.';
const LIMITS = { company:80, contactName:80, email:120, phone:40, website:200, description:600, city:60 };

const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const cleanText = (value, max) => String(value ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
const validPostcode = value => /^\d{5}$/.test(String(value || ''));
const normalizeCode = value => String(value || '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 20);
const validCode = value => /^[A-Z0-9][A-Z0-9-]{3,19}$/.test(value);
// Gutschein-Codes: GS + 8 Zeichen, angezeigt als GS-XXXX-XXXX. Bindestriche und Leerzeichen beim Eintippen egal.
const voucherKey = value => { const raw = String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return /^GS[A-Z0-9]{8}$/.test(raw) ? raw : null; };
const voucherDisplay = key => `${key.slice(0, 2)}-${key.slice(2, 6)}-${key.slice(6, 10)}`;

function parseRegions(value, postcode) {
  const regions = new Set();
  if (validPostcode(postcode)) regions.add(postcode.slice(0, 2));
  for (const part of String(value || '').split(/[^0-9]+/)) if (/^\d{2}$/.test(part)) regions.add(part);
  return [...regions].sort().slice(0, 20);
}
function normalizeWebsite(value) {
  const raw = clean(value, LIMITS.website);
  if (!raw) return '';
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname.includes('.')) return null;
    return url.href;
  } catch { return null; }
}
function slugify(value) {
  return String(value || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'partner';
}

function setupPartnerTables(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS partners (
    id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, company TEXT NOT NULL, category TEXT NOT NULL,
    contact_name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', website TEXT NOT NULL DEFAULT '',
    postcode TEXT NOT NULL, city TEXT NOT NULL DEFAULT '', regions TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
    logo BLOB, status TEXT NOT NULL DEFAULT 'pending', premium INTEGER NOT NULL DEFAULT 0,
    referral_code TEXT UNIQUE, consent_at INTEGER NOT NULL, created_at INTEGER NOT NULL, approved_at INTEGER, updated_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS partners_status ON partners(status,premium,company);`);
  const columns = new Set(db.prepare('PRAGMA table_info(events)').all().map(x => x.name));
  for (const [name, type] of Object.entries({ referral_partner_id: 'TEXT', location_postcode: 'TEXT' }))
    if (!columns.has(name)) db.exec(`ALTER TABLE events ADD COLUMN ${name} ${type}`);
  if (!columns.has('partner_notified_at')) {
    db.exec('ALTER TABLE events ADD COLUMN partner_notified_at INTEGER');
    // Bestehende Buchungen nicht nachträglich melden.
    db.prepare('UPDATE events SET partner_notified_at=? WHERE referral_partner_id IS NOT NULL').run(Date.now());
  }
  db.exec(`CREATE TABLE IF NOT EXISTS partner_rewards (
    event_id TEXT PRIMARY KEY, partner_id TEXT NOT NULL, actor_email TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS partner_rewards_partner ON partner_rewards(partner_id,created_at);
    CREATE TABLE IF NOT EXISTS partner_vouchers (
      id TEXT PRIMARY KEY, partner_id TEXT NOT NULL, code TEXT UNIQUE NOT NULL, amount_cents INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'open', event_id TEXT, consumed_cents INTEGER,
      created_at INTEGER NOT NULL, redeemed_at INTEGER, cancelled_at INTEGER);
    CREATE INDEX IF NOT EXISTS partner_vouchers_partner ON partner_vouchers(partner_id,created_at);
    CREATE TABLE IF NOT EXISTS partner_credit_adjustments (
      id TEXT PRIMARY KEY, partner_id TEXT NOT NULL, amount_cents INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '',
      actor_email TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS partner_credit_adjustments_partner ON partner_credit_adjustments(partner_id,created_at);
    CREATE TABLE IF NOT EXISTS partner_push_subscriptions (
      id TEXT PRIMARY KEY, partner_id TEXT NOT NULL, endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL,
      created_at INTEGER NOT NULL, failures INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS partner_push_subscriptions_partner ON partner_push_subscriptions(partner_id);`);
  if (!columns.has('partner_voucher_id')) db.exec('ALTER TABLE events ADD COLUMN partner_voucher_id TEXT');
  db.exec(`CREATE TABLE IF NOT EXISTS partner_info_requests (
    id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, contact_name TEXT NOT NULL DEFAULT '', company TEXT NOT NULL,
    token TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL, last_sent_at INTEGER NOT NULL,
    updates_consent_text TEXT, updates_requested_at INTEGER, updates_confirmed_at INTEGER, unsubscribed_at INTEGER);`);
}

function createPartnerProgram({ app, db, cfg, baseUrl, mailer, fail, wrap, loginRequired, owner, partnerAdminRequired, adminEmails, basePriceCents, unlockFreeEvent, expireOpenCheckouts = async () => true, push = null }) {
  setupPartnerTables(db);
  const signupLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false });
  const referralLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false });
  const logoUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 4 * 1024 * 1024, files: 1, fields: 20, parts: 21 } }).single('logo');

  const partnerById = id => db.prepare('SELECT * FROM partners WHERE id=?').get(id);
  const partnerByCode = code => validCode(code) ? db.prepare("SELECT * FROM partners WHERE referral_code=? AND status='approved'").get(code) : null;
  const ownPartner = (partner, email) => !!partner && !!email && partner.email === String(email).toLowerCase();
  // Erfolgreiche Empfehlungen: bezahlte Alben anderer Personen mit dem Code (eigene Nutzung zählt nicht).
  // Nur echte Zahlungen: per Gutschein komplett freigeschaltete Alben haben keine Zahlung und zählen nicht.
  const referralsOf = partnerId => db.prepare(`SELECT e.id event_id, e.event_date, e.email, p.status, p.paid_at
    FROM events e JOIN payments p ON p.event_id=e.id
    WHERE e.referral_partner_id=? AND p.paid_at IS NOT NULL AND p.amount_cents>0 ORDER BY p.paid_at DESC`).all(partnerId);
  // Gutscheine auf Alben, die vor der Zahlung gelöscht wurden, gehen zurück ans Guthaben.
  function releaseStaleVouchers() {
    db.prepare(`UPDATE partner_vouchers SET status='open', event_id=NULL, redeemed_at=NULL, consumed_cents=NULL
      WHERE status='redeemed' AND (event_id IS NULL OR event_id NOT IN (SELECT id FROM events)
        OR event_id IN (SELECT id FROM events WHERE deleted_at IS NOT NULL AND status IN ('pending','trial')))`).run();
  }
  const voucherSpent = v => v.status === 'open' ? v.amount_cents : v.status === 'redeemed' ? (v.consumed_cents ?? v.amount_cents) : 0;
  function creditState(partner) {
    releaseStaleVouchers();
    const rows = referralsOf(partner.id).map(r => ({ ...r, own: ownPartner(partner, r.email) }));
    const successful = rows.filter(r => !r.own && r.status === 'paid').length;
    const earnedCents = successful * CREDIT_PER_BOOKING_CENTS;
    const adjustments = db.prepare('SELECT amount_cents, note, created_at FROM partner_credit_adjustments WHERE partner_id=? ORDER BY created_at DESC').all(partner.id);
    const adjustCents = adjustments.reduce((sum, a) => sum + a.amount_cents, 0);
    const legacy = db.prepare('SELECT event_id, created_at FROM partner_rewards WHERE partner_id=? ORDER BY created_at DESC').all(partner.id);
    const vouchers = db.prepare(`SELECT v.*, e.status event_status FROM partner_vouchers v LEFT JOIN events e ON e.id=v.event_id
      WHERE v.partner_id=? ORDER BY v.created_at DESC`).all(partner.id);
    const spentCents = vouchers.reduce((sum, v) => sum + voucherSpent(v), 0) + legacy.length * LEGACY_FREE_ALBUM_CENTS;
    const balanceCents = earnedCents + adjustCents - spentCents;
    return { rows, successful, earnedCents, adjustCents, adjustments, legacy, vouchers, spentCents, balanceCents, availableCents: Math.max(0, balanceCents) };
  }
  // Rabatt nur auf das erste bezahlte Album eines Kontos.
  const hasPaidAlbum = event => !!db.prepare("SELECT 1 FROM events e JOIN payments p ON p.event_id=e.id WHERE e.owner_id=? AND e.id<>? AND p.paid_at IS NOT NULL LIMIT 1").get(event.owner_id, event.id);
  const referralDiscountFor = event => {
    if (!event?.referral_partner_id) return 0;
    const partner = db.prepare("SELECT status FROM partners WHERE id=?").get(event.referral_partner_id);
    return partner?.status === 'approved' && !hasPaidAlbum(event) ? REFERRAL_DISCOUNT_CENTS : 0;
  };
  const voucherOfEvent = event => event?.partner_voucher_id
    ? db.prepare("SELECT v.*, p.company FROM partner_vouchers v LEFT JOIN partners p ON p.id=v.partner_id WHERE v.id=? AND v.event_id=? AND v.status='redeemed'").get(event.partner_voucher_id, event.id)
    : null;
  const rawPriceCents = event => basePriceCents - referralDiscountFor(event) - (voucherOfEvent(event)?.amount_cents || 0);
  const eventPriceCents = event => Math.max(0, rawPriceCents(event));
  const voucherByKey = key => key ? db.prepare('SELECT v.*, p.company, p.status partner_status FROM partner_vouchers v JOIN partners p ON p.id=v.partner_id WHERE v.code=?').get(key) : null;
  function uniqueVoucherKey() {
    for (let i = 0; i < 50; i++) {
      let key = 'GS';
      for (let j = 0; j < 8; j++) key += VOUCHER_ALPHABET[crypto.randomInt(VOUCHER_ALPHABET.length)];
      if (!db.prepare('SELECT 1 FROM partner_vouchers WHERE code=?').get(key)) return key;
    }
    throw new Error('Kein freier Gutschein-Code gefunden.');
  }
  function createVoucher(partner, amountCents) {
    const amount = Number(amountCents);
    if (!Number.isInteger(amount) || amount % 100 !== 0 || amount < VOUCHER_MIN_CENTS) return { error: [400, `Bitte einen Betrag in ganzen Euro ab ${euroText(VOUCHER_MIN_CENTS)} angeben.`] };
    if (amount > Math.ceil(basePriceCents / 100) * 100) return { error: [400, `Ein Gutschein kann höchstens ein ganzes Album abdecken (${euroText(Math.ceil(basePriceCents / 100) * 100)}).`] };
    let result = null;
    db.transaction(() => {
      if (creditState(partner).availableCents < amount) { result = { error: [409, 'Dafür reicht dein Guthaben gerade nicht.'] }; return; }
      const id = crypto.randomUUID(), code = uniqueVoucherKey();
      db.prepare("INSERT INTO partner_vouchers (id,partner_id,code,amount_cents,status,created_at) VALUES (?,?,?,?,'open',?)").run(id, partner.id, code, amount, Date.now());
      result = { voucher: db.prepare('SELECT * FROM partner_vouchers WHERE id=?').get(id) };
    })();
    return result;
  }
  function cancelVoucher(partner, voucherId) {
    return db.prepare("UPDATE partner_vouchers SET status='cancelled', cancelled_at=? WHERE id=? AND partner_id=? AND status='open'").run(Date.now(), String(voucherId || ''), partner.id).changes === 1;
  }
  // Deckt der Gutschein (zusammen mit dem Rabatt) den ganzen Preis, wird das Album sofort freigeschaltet.
  // Was über den Preis hinausgeht, bleibt im Guthaben des Partners.
  async function settleIfFree(eventId) {
    const event = db.prepare('SELECT * FROM events WHERE id=?').get(eventId);
    if (!event || !['pending', 'trial'].includes(event.status) || eventPriceCents(event) > 0) return false;
    if (!await expireOpenCheckouts(event.id)) return false;
    let unlocked = false;
    db.transaction(() => {
      const fresh = db.prepare('SELECT * FROM events WHERE id=?').get(eventId);
      const raw = rawPriceCents(fresh);
      if (raw > 0 || !unlockFreeEvent(fresh)) return;
      const voucher = voucherOfEvent(fresh);
      if (voucher) db.prepare('UPDATE partner_vouchers SET consumed_cents=? WHERE id=?').run(Math.max(0, voucher.amount_cents + raw), voucher.id);
      unlocked = true;
    })();
    return unlocked;
  }
  // Gutschein an ein Album hängen. Gibt { error } oder { voucher, referralSet } zurück.
  function attachVoucher(event, voucher) {
    if (!voucher || voucher.partner_status === 'deleted') return { error: [404, 'Diesen Gutschein kennen wir nicht. Bitte prüfe die Schreibweise.'] };
    if (voucher.status === 'cancelled') return { error: [409, 'Dieser Gutschein wurde zurückgezogen.'] };
    if (voucher.status !== 'open') return { error: [409, voucher.event_id === event.id ? 'Dieser Gutschein ist für dieses Album schon eingelöst.' : 'Dieser Gutschein wurde schon eingelöst.'] };
    if (event.partner_voucher_id && voucherOfEvent(event)) return { error: [409, 'Für dieses Album ist schon ein Gutschein eingelöst. Pro Album geht ein Gutschein.'] };
    let error = null, referralSet = false;
    db.transaction(() => {
      if (!db.prepare("UPDATE partner_vouchers SET status='redeemed', event_id=?, redeemed_at=?, consumed_cents=NULL WHERE id=? AND status='open'").run(event.id, Date.now(), voucher.id).changes) { error = [409, 'Dieser Gutschein wurde gerade schon eingelöst.']; return; }
      db.prepare('UPDATE events SET partner_voucher_id=? WHERE id=?').run(voucher.id, event.id);
      // Ein Gutschein vom Partner gilt auch als Empfehlung von ihm (10 € aufs erste Album), wenn noch kein Code eingelöst ist.
      if (!event.referral_partner_id && voucher.partner_status === 'approved' && !hasPaidAlbum(event)) {
        db.prepare('UPDATE events SET referral_partner_id=? WHERE id=?').run(voucher.partner_id, event.id);
        referralSet = true;
      }
    })();
    return error ? { error } : { voucher, referralSet };
  }
  function detachVoucher(event) {
    const voucher = voucherOfEvent(event);
    db.transaction(() => {
      if (voucher) db.prepare("UPDATE partner_vouchers SET status='open', event_id=NULL, redeemed_at=NULL, consumed_cents=NULL WHERE id=? AND status='redeemed'").run(voucher.id);
      db.prepare('UPDATE events SET partner_voucher_id=NULL WHERE id=?').run(event.id);
    })();
    return !!voucher;
  }
  async function pushToPartner(partnerId, message) {
    if (!push) return;
    const subs = db.prepare('SELECT * FROM partner_push_subscriptions WHERE partner_id=?').all(partnerId);
    for (const sub of subs) {
      try {
        await push.send({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify({ tag: 'finalsnap-partner', url: '/partner/konto', ...message }));
        db.prepare('UPDATE partner_push_subscriptions SET failures=0 WHERE id=?').run(sub.id);
      } catch (error) {
        if ([404, 410].includes(error?.statusCode) || sub.failures >= 4) db.prepare('DELETE FROM partner_push_subscriptions WHERE id=?').run(sub.id);
        else db.prepare('UPDATE partner_push_subscriptions SET failures=failures+1 WHERE id=?').run(sub.id);
      }
    }
  }
  async function voucherRedeemedNotice(voucher, unlocked) {
    const partner = partnerById(voucher.partner_id);
    if (!partner?.email || partner.status === 'deleted') return;
    const code = voucherDisplay(voucher.code);
    await notify({ to: partner.email, subject: 'Dein FinalSnap-Gutschein wurde eingelöst', text: [
      `Hallo ${partner.contact_name},`, '',
      `dein Gutschein ${code} über ${euroText(voucher.amount_cents)} wurde gerade eingelöst${unlocked ? '. Das Album ist damit komplett bezahlt und freigeschaltet' : ''}.`,
      `Deinen Stand siehst du jederzeit im Partnerbereich: ${baseUrl.origin}/partner/konto`, '',
      'Viele Grüße', 'Matthias von FinalSnap'
    ].join('\n') });
    await pushToPartner(partner.id, { title: 'Gutschein eingelöst 🎁', body: `${code} über ${euroText(voucher.amount_cents)} wurde gerade eingelöst.` });
  }
  const publicPartner = p => ({
    id: p.id, slug: p.slug, company: p.company, category: p.category, categoryLabel: PARTNER_CATEGORIES[p.category] || PARTNER_CATEGORIES.other,
    website: p.website, city: p.city, postcode: p.postcode, regions: p.regions.split(',').filter(Boolean), description: p.description,
    premium: !!p.premium, logoUrl: p.logo ? `/api/partners/${encodeURIComponent(p.id)}/logo?v=${p.updated_at}` : null
  });
  function uniqueCode(company) {
    const stem = slugify(company).replace(/-/g, '').toUpperCase().slice(0, 10) || 'PARTNER';
    for (let i = 0; i < 20; i++) {
      const code = `${stem}${String(crypto.randomInt(10, 100))}`;
      if (!db.prepare('SELECT 1 FROM partners WHERE referral_code=?').get(code)) return code;
    }
    return `P${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
  }
  function uniqueSlug(company, city) {
    const base = slugify(`${company} ${city}`);
    let slug = base;
    for (let i = 2; db.prepare('SELECT 1 FROM partners WHERE slug=?').get(slug); i++) slug = `${base}-${i}`;
    return slug;
  }
  async function notify(message) {
    try { await mailer(message); } catch (error) { console.error('Partner-Mail fehlgeschlagen:', String(error.message || error)); }
  }
  function findNearby(postcode, category, limit = 60) {
    const region = validPostcode(postcode) ? postcode.slice(0, 2) : /^\d{2}$/.test(String(postcode || '')) ? String(postcode) : null;
    const params = [];
    let sql = "SELECT * FROM partners WHERE status='approved'";
    if (region) { sql += " AND (','||regions||',') LIKE ?"; params.push(`%,${region},%`); }
    if (category && PARTNER_CATEGORIES[category]) { sql += ' AND category=?'; params.push(category); }
    sql += ' ORDER BY premium DESC, company COLLATE NOCASE LIMIT ?'; params.push(limit);
    return db.prepare(sql).all(...params).map(publicPartner);
  }

  // ---- Öffentliche Seiten ----
  const pub = path.join(__dirname, 'public');
  // Verzeichnis vorerst nur per Link: nirgends verlinkt und für Suchmaschinen gesperrt, bis genug Partner eingetragen sind.
  app.get('/partner', (req, res) => { res.set('X-Robots-Tag', 'noindex, nofollow'); res.sendFile(path.join(pub, 'partner.html')); });
  app.get('/partner/anmelden', (req, res) => res.sendFile(path.join(pub, 'partner-signup.html')));
  app.get('/ops/partners', partnerAdminRequired, (req, res) => res.sendFile(path.join(pub, 'partners-admin.html')));

  app.get('/api/partners', (req, res) => {
    const postcode = String(req.query.plz || '').trim();
    const category = String(req.query.category || '');
    res.json({ categories: PARTNER_CATEGORIES, partners: findNearby(postcode, category) });
  });
  app.get('/api/partners/:partnerId/logo', (req, res) => {
    const partner = db.prepare("SELECT logo,status FROM partners WHERE id=?").get(req.params.partnerId);
    if (!partner?.logo || partner.status !== 'approved') return fail(res, 404, 'Kein Logo vorhanden.');
    res.type('webp').set('Cache-Control', 'public, max-age=86400').send(partner.logo);
  });

  // Für die Startseite: Wer hat das Paar geschickt? (nur Firmenname, keine Kontaktdaten)
  app.get('/api/partners/code/:code', referralLimit, (req, res) => {
    const voucher = voucherByKey(voucherKey(req.params.code));
    if (voucher && voucher.status === 'open' && voucher.partner_status !== 'deleted') {
      const discount = voucher.partner_status === 'approved' ? REFERRAL_DISCOUNT_CENTS : 0;
      return res.json({ type: 'voucher', code: voucherDisplay(voucher.code), company: voucher.company, voucherCents: voucher.amount_cents, discountCents: discount, priceCents: Math.max(0, basePriceCents - discount - voucher.amount_cents), basePriceCents });
    }
    const partner = partnerByCode(normalizeCode(req.params.code));
    if (!partner) return fail(res, 404, 'Diesen Empfehlungs-Code kennen wir nicht.');
    res.json({ type: 'referral', code: partner.referral_code, company: partner.company, categoryLabel: PARTNER_CATEGORIES[partner.category] || PARTNER_CATEGORIES.other, discountCents: REFERRAL_DISCOUNT_CENTS, priceCents: basePriceCents - REFERRAL_DISCOUNT_CENTS, basePriceCents });
  });

  app.post('/api/partners/signup', signupLimit, (req, res, next) => logoUpload(req, res, err => err ? fail(res, 400, err.code === 'LIMIT_FILE_SIZE' ? 'Das Logo darf höchstens 4 MB groß sein.' : 'Die Anmeldung konnte nicht gelesen werden.') : next()), wrap(async (req, res) => {
    const body = req.body || {};
    if (clean(body.website_confirm, 20)) return res.status(201).json({ success: true });
    const data = {
      company: clean(body.company, LIMITS.company), category: String(body.category || ''), contactName: clean(body.contactName, LIMITS.contactName),
      email: clean(body.email, LIMITS.email).toLowerCase(), phone: clean(body.phone, LIMITS.phone), postcode: clean(body.postcode, 5),
      city: clean(body.city, LIMITS.city), description: cleanText(body.description, LIMITS.description)
    };
    const website = normalizeWebsite(body.website);
    if (data.company.length < 2) return fail(res, 400, 'Bitte den Namen deines Unternehmens angeben.');
    if (!PARTNER_CATEGORIES[data.category]) return fail(res, 400, 'Bitte eine Kategorie wählen.');
    if (data.contactName.length < 2) return fail(res, 400, 'Bitte eine Ansprechperson angeben.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) return fail(res, 400, 'Bitte eine gültige E-Mail-Adresse angeben.');
    if (!validPostcode(data.postcode)) return fail(res, 400, 'Bitte eine fünfstellige Postleitzahl angeben.');
    if (website === null) return fail(res, 400, 'Die Webseite sieht nicht wie eine gültige Adresse aus.');
    if (body.consent !== 'true') return fail(res, 400, 'Bitte bestätige, dass dein Eintrag veröffentlicht werden darf.');
    let logo = null;
    if (req.file) {
      try { logo = await sharp(req.file.buffer).rotate().resize(480, 480, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 86 }).toBuffer(); }
      catch { return fail(res, 400, 'Das Logo konnte nicht gelesen werden. Bitte JPG, PNG oder WebP verwenden.'); }
    }
    const now = Date.now(), id = crypto.randomUUID();
    db.prepare(`INSERT INTO partners (id,slug,company,category,contact_name,email,phone,website,postcode,city,regions,description,logo,status,premium,consent_at,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'pending',0,?,?,?)`).run(id, uniqueSlug(data.company, data.city), data.company, data.category, data.contactName, data.email, data.phone, website || '', data.postcode, data.city, parseRegions(body.regions, data.postcode).join(','), data.description, logo, now, now, now);
    for (const to of adminEmails) await notify({ to, subject: `Neue Partner-Anmeldung: ${data.company}`, text: [`${data.company} (${PARTNER_CATEGORIES[data.category]}) aus ${data.postcode} ${data.city} möchte Partner werden.`, `Ansprechperson: ${data.contactName}, ${data.email}`, '', `Prüfen und freigeben: ${baseUrl.origin}/ops/partners`].join('\n') });
    await notify({ to: data.email, subject: 'Deine FinalSnap-Partner-Anmeldung ist angekommen', text: [
      `Hallo ${data.contactName},`, '',
      `danke, dass du FinalSnap unterstützen möchtest! Deine Anmeldung für „${data.company}“ ist bei uns angekommen.`,
      'Wir schauen sie uns persönlich an, meist innerhalb von zwei Werktagen. Sobald dein Eintrag freigeschaltet ist, bekommst du eine E-Mail mit deinem persönlichen Code und einem Link für deine Paare.',
      `Mit dem Code sparen deine Paare ${euroText(REFERRAL_DISCOUNT_CENTS)} auf ihr erstes Album. Für jede Buchung bekommst du ${euroText(CREDIT_PER_BOOKING_CENTS)} Guthaben, das du als Gutschein an deine Kund:innen weitergeben oder selbst nutzen kannst.`, '',
      'Fragen? Antworte einfach auf diese E-Mail oder schreib an info@finalsnap.de.', '',
      'Viele Grüße', 'Matthias von FinalSnap'
    ].join('\n') });
    res.status(201).json({ success: true, message: 'Danke! Wir prüfen deine Anmeldung und melden uns per E-Mail, sobald dein Eintrag freigeschaltet ist.' });
  }));

  // ---- Partnerinfos per E-Mail (einmalig angefordert, getrennt von freiwilligen Updates) ----
  const infoLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Zu viele Anfragen. Bitte versuch es später noch einmal.' } });
  const infoLinkLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false });
  const INFO_RESEND_MS = 24 * 60 * 60 * 1000;
  function infoMail(name) {
    const o = baseUrl.origin;
    return [
      name ? `Hallo ${name},` : 'Hallo,', '',
      'danke für dein Interesse an FinalSnap! Hier sind die Infos zum Partnerprogramm.', '',
      'WAS IST FINALSNAP?',
      'Die Gäste scannen auf der Feier einen QR-Code und laden ihre Handyfotos in ein gemeinsames Album. Ohne App und ohne Konto. Die Fotos liegen auf Servern in Deutschland.',
      `So sieht das für Gäste aus: ${o}/#ablauf`,
      `Alle Fragen im Video: ${o}/fragen`, '',
      'WAS HAST DU ALS PARTNER DAVON?',
      '- Ein kostenloser Eintrag im FinalSnap-Partnerverzeichnis. Paare aus deiner Region sehen dich, wenn sie ihre Feier anlegen.',
      `- Mit deinem Code sparen deine Kund:innen ${euroText(REFERRAL_DISCOUNT_CENTS)}. Ein Album kostet dann einmalig ${euroText(basePriceCents - REFERRAL_DISCOUNT_CENTS)} statt ${euroText(basePriceCents)}.`,
      `- Für jede bezahlte Buchung mit deinem Code bekommst du ${euroText(CREDIT_PER_BOOKING_CENTS)} Guthaben. Daraus machst du Gutscheine für deine Kund:innen oder sparst auf ein eigenes Album. Eine Auszahlung in Geld gibt es nicht.`,
      '- Keine Kosten, keine Mindestmenge, keine Vertragslaufzeit.',
      '- Du bekommst keine Daten deiner Kund:innen und sie keine von dir. Du siehst nur, dass mit deinem Code gebucht wurde.', '',
      'SO STARTEST DU',
      `1. Anmelden, das dauert zwei Minuten: ${o}/partner/anmelden#partner-form`,
      '2. Ich prüfe jeden Eintrag persönlich, meist innerhalb von zwei Werktagen.',
      '3. Du bekommst deinen Code und einen fertigen Link für deine Kund:innen.', '',
      `Kurze Videos von mir zum Partnerprogramm: ${o}/partner/anmelden#partner-videos-titel`, '',
      'Lieber persönlich sprechen? Antworte einfach auf diese E-Mail, dann melde ich mich bei dir.', '',
      'Viele Grüße', 'Matthias von FinalSnap'
    ].join('\n');
  }
  app.post('/api/partners/info-request', infoLimit, wrap(async (req, res) => {
    const body = req.body || {};
    const done = { success: true, message: 'Danke! Die Partnerinfos sind unterwegs. Schau in ein paar Minuten in dein Postfach.' };
    if (clean(body.website_confirm, 20)) return res.status(201).json(done);
    const data = { company: clean(body.company, LIMITS.company), contactName: clean(body.contactName, LIMITS.contactName), email: clean(body.email, LIMITS.email).toLowerCase() };
    const wantsUpdates = body.updates === true || body.updates === 'true';
    if (data.company.length < 2) return fail(res, 400, 'Bitte den Namen deines Unternehmens angeben.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) return fail(res, 400, 'Bitte eine gültige E-Mail-Adresse angeben.');
    const now = Date.now();
    let row = db.prepare('SELECT * FROM partner_info_requests WHERE email=?').get(data.email);
    // Schutz vor Mail-Flut an fremde Adressen: höchstens eine Info-Mail pro Adresse und Tag.
    if (row && now - row.last_sent_at < INFO_RESEND_MS) return res.status(201).json(done);
    if (row) db.prepare('UPDATE partner_info_requests SET contact_name=?,company=?,last_sent_at=? WHERE id=?').run(data.contactName, data.company, now, row.id);
    else {
      db.prepare('INSERT INTO partner_info_requests (id,email,contact_name,company,token,created_at,last_sent_at) VALUES (?,?,?,?,?,?,?)')
        .run(crypto.randomUUID(), data.email, data.contactName, data.company, crypto.randomBytes(24).toString('base64url'), now, now);
    }
    row = db.prepare('SELECT * FROM partner_info_requests WHERE email=?').get(data.email);
    await notify({ to: data.email, subject: 'Deine FinalSnap-Partnerinfos', text: infoMail(data.contactName) });
    const askUpdates = wantsUpdates && !(row.updates_confirmed_at && !row.unsubscribed_at);
    if (askUpdates) {
      db.prepare('UPDATE partner_info_requests SET updates_consent_text=?,updates_requested_at=? WHERE id=?').run(UPDATES_CONSENT_TEXT, now, row.id);
      await notify({ to: data.email, subject: 'Bitte bestätigen: Neuigkeiten zum FinalSnap-Partnerprogramm', text: [
        data.contactName ? `Hallo ${data.contactName},` : 'Hallo,', '',
        'du möchtest per E-Mail über neue FinalSnap-Partnerangebote informiert werden. Bitte bestätige das mit einem Klick:',
        `${baseUrl.origin}/partner/infos/bestaetigen?t=${row.token}`, '',
        'Warst du das nicht? Dann ignoriere diese E-Mail einfach, du bekommst nichts weiter.', '',
        'Viele Grüße', 'Matthias von FinalSnap'
      ].join('\n') });
    }
    for (const to of adminEmails) await notify({ to, subject: `Partnerinfos angefordert: ${data.company}`, text: [
      `${data.company} hat die Partnerinfos per E-Mail angefordert.`,
      `Ansprechperson: ${data.contactName || '(nicht angegeben)'}, ${data.email}`,
      `Weitere Neuigkeiten gewünscht: ${askUpdates ? 'ja, Bestätigung per Link steht noch aus' : 'nein'}`, '',
      'Die Anfrage deckt genau diese eine Info-Mail und deine Antworten auf Rückfragen ab, keine Rundmails.'
    ].join('\n') });
    res.status(201).json(done);
  }));
  const infoRow = token => /^[A-Za-z0-9_-]{20,64}$/.test(String(token || '')) ? db.prepare('SELECT * FROM partner_info_requests WHERE token=?').get(String(token)) : null;
  const esc = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function infoPage(res, status, title, text, form) {
    res.status(status).type('html').set('Cache-Control', 'no-store').set('X-Robots-Tag', 'noindex').send(`<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)} · FinalSnap</title><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/partner.css"></head><body><header class="site-header"><a class="brand" href="/" aria-label="FinalSnap Startseite"><img src="/finalsnap-logo.webp" alt="FinalSnap" width="150" height="89"></a></header><main class="partner-page partner-info-result"><h1>${esc(title)}</h1><p>${esc(text)}</p>${form ? `<form method="post" action="${esc(form.action)}"><button class="primary" type="submit">${esc(form.label)}</button></form>` : '<p><a class="button secondary" href="/partner/anmelden">Zur Partnerseite</a></p>'}</main></body></html>`);
  }
  // Bestätigen und Abmelden erst per Klick auf den Knopf (POST), damit Link-Scanner im Postfach nichts auslösen.
  app.get('/partner/infos/bestaetigen', (req, res) => {
    const row = infoRow(req.query.t);
    if (!row || !row.updates_requested_at) return infoPage(res, 404, 'Link ungültig', 'Dieser Bestätigungslink ist nicht mehr gültig.');
    infoPage(res, 200, 'Neuigkeiten bestätigen', 'Mit dem Knopf bestätigst du, dass du per E-Mail über neue FinalSnap-Partnerangebote informiert werden möchtest. Abmelden geht jederzeit über den Link in jeder E-Mail.', { action: `/partner/infos/bestaetigen?t=${row.token}`, label: 'Ja, ich möchte Neuigkeiten bekommen' });
  });
  app.post('/partner/infos/bestaetigen', infoLinkLimit, (req, res) => {
    const row = infoRow(req.query.t);
    if (!row || !row.updates_requested_at) return infoPage(res, 404, 'Link ungültig', 'Dieser Bestätigungslink ist nicht mehr gültig.');
    db.prepare('UPDATE partner_info_requests SET updates_confirmed_at=?,unsubscribed_at=NULL WHERE id=?').run(Date.now(), row.id);
    infoPage(res, 200, 'Danke, bestätigt!', 'Du bekommst ab jetzt Neuigkeiten zum FinalSnap-Partnerprogramm per E-Mail. Abmelden geht jederzeit über den Link in jeder E-Mail.');
  });
  app.get('/partner/infos/abmelden', (req, res) => {
    const row = infoRow(req.query.t);
    if (!row) return infoPage(res, 404, 'Link ungültig', 'Dieser Abmeldelink ist nicht gültig.');
    infoPage(res, 200, 'Von Neuigkeiten abmelden', 'Mit dem Knopf meldest du dich von E-Mails über neue FinalSnap-Partnerangebote ab.', { action: `/partner/infos/abmelden?t=${row.token}`, label: 'Abmelden' });
  });
  app.post('/partner/infos/abmelden', infoLinkLimit, (req, res) => {
    const row = infoRow(req.query.t);
    if (!row) return infoPage(res, 404, 'Link ungültig', 'Dieser Abmeldelink ist nicht gültig.');
    db.prepare('UPDATE partner_info_requests SET unsubscribed_at=? WHERE id=?').run(Date.now(), row.id);
    infoPage(res, 200, 'Abgemeldet', 'Du bekommst keine Neuigkeiten zum Partnerprogramm mehr per E-Mail.');
  });

  // ---- Verwaltung ----
  app.get('/api/admin/partners', partnerAdminRequired, (req, res) => {
    const rows = db.prepare("SELECT * FROM partners WHERE status<>'deleted' ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, created_at DESC").all();
    const stats = db.prepare(`SELECT e.referral_partner_id id, COUNT(*) referred,
      SUM(CASE WHEN p.status='paid' THEN 1 ELSE 0 END) paid
      FROM events e LEFT JOIN payments p ON p.event_id=e.id WHERE e.referral_partner_id IS NOT NULL GROUP BY e.referral_partner_id`).all();
    const byId = new Map(stats.map(s => [s.id, s]));
    res.json({ categories: PARTNER_CATEGORIES, creditPerBookingCents: CREDIT_PER_BOOKING_CENTS, discountCents: REFERRAL_DISCOUNT_CENTS, partners: rows.map(p => {
      const s = byId.get(p.id) || { referred: 0, paid: 0 };
      const r = creditState(p);
      return { ...publicPartner(p), logoUrl: p.logo ? `/api/admin/partners/${encodeURIComponent(p.id)}/logo?v=${p.updated_at}` : null, contactName: p.contact_name, email: p.email, phone: p.phone, status: p.status, referralCode: p.referral_code, createdAt: p.created_at, approvedAt: p.approved_at, referred: Number(s.referred || 0), paid: Number(s.paid || 0),
        successful: r.successful, earnedCents: r.earnedCents, adjustCents: r.adjustCents, spentCents: r.spentCents, balanceCents: r.balanceCents,
        bookings: r.rows.map(b => ({ eventId: b.event_id, eventDate: b.event_date, paidAt: b.paid_at, status: b.status, own: b.own })),
        vouchers: r.vouchers.map(v => ({ code: voucherDisplay(v.code), amountCents: v.amount_cents, status: v.status, eventId: v.event_id, consumedCents: v.consumed_cents, createdAt: v.created_at, redeemedAt: v.redeemed_at })),
        adjustments: r.adjustments.map(a => ({ amountCents: a.amount_cents, note: a.note, createdAt: a.created_at })),
        rewards: r.legacy.map(x => ({ eventId: x.event_id, createdAt: x.created_at })) };
    }) });
  });
  app.get('/api/admin/partners/:partnerId/logo', partnerAdminRequired, (req, res) => {
    const partner = db.prepare('SELECT logo FROM partners WHERE id=?').get(req.params.partnerId);
    if (!partner?.logo) return fail(res, 404, 'Kein Logo vorhanden.');
    res.type('webp').send(partner.logo);
  });
  app.patch('/api/admin/partners/:partnerId', partnerAdminRequired, wrap(async (req, res) => {
    const partner = partnerById(req.params.partnerId);
    if (!partner) return fail(res, 404, 'Partner nicht gefunden.');
    const body = req.body || {};
    const next = { status: partner.status, premium: partner.premium, referral_code: partner.referral_code, regions: partner.regions, description: partner.description, approved_at: partner.approved_at, email: partner.email };
    if (body.email !== undefined) {
      const email = clean(body.email, LIMITS.email).toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(res, 400, 'Bitte eine gültige E-Mail-Adresse angeben.');
      next.email = email;
    }
    if (body.status !== undefined) {
      if (!['pending', 'approved', 'rejected'].includes(body.status)) return fail(res, 400, 'Ungültiger Status.');
      next.status = body.status;
      if (body.status === 'approved' && !next.approved_at) next.approved_at = Date.now();
    }
    if (body.premium !== undefined) next.premium = body.premium === true ? 1 : 0;
    if (body.regions !== undefined) next.regions = parseRegions(body.regions, partner.postcode).join(',');
    if (body.description !== undefined) next.description = cleanText(body.description, LIMITS.description);
    if (body.referralCode !== undefined) {
      const code = normalizeCode(body.referralCode);
      if (!validCode(code)) return fail(res, 400, 'Der Code braucht 4 bis 20 Zeichen (Buchstaben, Zahlen, Bindestrich).');
      if (db.prepare('SELECT 1 FROM partners WHERE referral_code=? AND id<>?').get(code, partner.id)) return fail(res, 409, 'Dieser Code ist schon vergeben.');
      next.referral_code = code;
    }
    if (next.status === 'approved' && !next.referral_code) next.referral_code = uniqueCode(partner.company);
    db.prepare('UPDATE partners SET status=?,premium=?,referral_code=?,regions=?,description=?,approved_at=?,email=?,updated_at=? WHERE id=?').run(next.status, next.premium, next.referral_code, next.regions, next.description, next.approved_at, next.email, Date.now(), partner.id);
    if (partner.status !== 'approved' && next.status === 'approved') {
      await notify({ to: next.email, subject: 'Dein FinalSnap-Partnereintrag ist freigeschaltet', text: [
        `Hallo ${partner.contact_name},`, '',
        `dein Eintrag „${partner.company}“ ist jetzt im FinalSnap-Partnerverzeichnis sichtbar:`, `${baseUrl.origin}/partner?plz=${partner.postcode}`, '',
        `Dein persönlicher Empfehlungs-Code: ${next.referral_code}`,
        `Deine Paare sparen damit ${euroText(REFERRAL_DISCOUNT_CENTS)} auf ihr erstes FinalSnap-Album. Du selbst übrigens auch: Gib den Code einfach bei deinem ersten eigenen Album ein.`,
        `Als Dankeschön bekommst du für jedes Paar, das mit deinem Code bucht, ${euroText(CREDIT_PER_BOOKING_CENTS)} Guthaben. Daraus erstellst du Gutscheine: zum Weiterschenken an deine Kund:innen oder für ein eigenes Album. Du kannst auch ansparen, bis ein ganzes Album bezahlt ist.`,
        `Direkter Link für deine Kund:innen: ${baseUrl.origin}/?ref=${encodeURIComponent(next.referral_code)}`,
        'Wer den Link öffnet, sieht sofort, dass er über dich spart. Der Code wird automatisch übernommen.', '',
        'Vorlage zum Weitergeben (z. B. für Angebot oder Vertragsmail):', '---',
        `Tipp für eure Gästefotos: Mit FinalSnap laden eure Gäste ihre Handyfotos per QR-Code in ein gemeinsames Album – ohne App und ohne Anmeldung. Mit meinem Code ${next.referral_code} spart ihr ${euroText(REFERRAL_DISCOUNT_CENTS)} auf euer erstes Album: ${baseUrl.origin}/?ref=${encodeURIComponent(next.referral_code)}`, '---', '',
        `Dein Partnerbereich mit Code, QR-Code, Guthaben und Gutscheinen: ${baseUrl.origin}/partner/konto`,
        `Melde dich dort mit einem FinalSnap-Konto an, das diese E-Mail-Adresse (${next.email}) nutzt. Noch kein Konto? Dann registriere dich einfach mit dieser Adresse. Den Partnerbereich kannst du auf dem Handy auch wie eine App auf den Home-Bildschirm legen.`, '',
        'Sobald jemand mit deinem Code bucht, sagen wir dir Bescheid.', '',
        'Danke, dass du FinalSnap unterstützt!', 'Matthias von FinalSnap'
      ].join('\n') });
    }
    res.json({ success: true });
  }));
  // Guthaben von Hand korrigieren (Kulanz, Fehler), mit Notiz.
  app.post('/api/admin/partners/:partnerId/credit', partnerAdminRequired, (req, res) => {
    const partner = partnerById(req.params.partnerId);
    if (!partner || partner.status === 'deleted') return fail(res, 404, 'Partner nicht gefunden.');
    const amount = Number(req.body?.amountCents);
    if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 100000) return fail(res, 400, 'Bitte einen Betrag in Cent angeben (positiv = gutschreiben, negativ = abziehen).');
    const note = clean(req.body?.note, 200);
    if (note.length < 3) return fail(res, 400, 'Bitte kurz notieren, warum das Guthaben geändert wird.');
    db.prepare('INSERT INTO partner_credit_adjustments (id,partner_id,amount_cents,note,actor_email,created_at) VALUES (?,?,?,?,?,?)').run(crypto.randomUUID(), partner.id, amount, note, String(req.user?.email || ''), Date.now());
    res.status(201).json({ success: true, balanceCents: creditState(partner).balanceCents });
  });

  // Nach einer bezahlten Buchung den Partner informieren (ohne Daten des Paares).
  async function flushBookingNotifications() {
    const rows = db.prepare(`SELECT e.id, e.email, e.referral_partner_id FROM events e JOIN payments p ON p.event_id=e.id
      WHERE e.referral_partner_id IS NOT NULL AND e.partner_notified_at IS NULL AND p.status='paid' LIMIT 20`).all();
    for (const row of rows) {
      if (!db.prepare('UPDATE events SET partner_notified_at=? WHERE id=? AND partner_notified_at IS NULL').run(Date.now(), row.id).changes) continue;
      const partner = partnerById(row.referral_partner_id);
      if (!partner?.email || partner.status === 'deleted' || ownPartner(partner, row.email)) continue;
      const amount = db.prepare('SELECT amount_cents FROM payments WHERE event_id=?').get(row.id)?.amount_cents || 0;
      if (amount <= 0) continue;
      const r = creditState(partner);
      await notify({ to: partner.email, subject: 'Ein Paar hat mit deinem Code FinalSnap gebucht', text: [
        `Hallo ${partner.contact_name},`, '',
        `gerade hat ein Paar mit deinem Code ${partner.referral_code} FinalSnap gebucht. Danke für deine Empfehlung!`,
        `Dafür bekommst du ${euroText(CREDIT_PER_BOOKING_CENTS)} Guthaben. Dein Guthaben jetzt: ${euroText(r.availableCents)}.`, '',
        `Im Partnerbereich machst du daraus Gutscheine für deine Kund:innen oder für dich: ${baseUrl.origin}/partner/konto`, '',
        'Viele Grüße', 'Matthias von FinalSnap'
      ].join('\n') });
      await pushToPartner(partner.id, { title: 'Neue Buchung mit deinem Code 🎉', body: `+${euroText(CREDIT_PER_BOOKING_CENTS)} Guthaben. Stand jetzt: ${euroText(r.availableCents)}.` });
    }
  }

  app.delete('/api/admin/partners/:partnerId', partnerAdminRequired, (req, res) => {
    const partner = partnerById(req.params.partnerId);
    if (!partner) return fail(res, 404, 'Partner nicht gefunden.');
    db.transaction(() => {
      // Bezahlte Vermittlungen bleiben als Zahl erhalten, verlieren aber den Bezug.
      db.prepare('UPDATE events SET referral_partner_id=NULL WHERE referral_partner_id=? AND status IN (\'pending\',\'trial\')').run(partner.id);
      db.prepare('DELETE FROM partner_push_subscriptions WHERE partner_id=?').run(partner.id);
      db.prepare("UPDATE partners SET status='deleted',company='Gelöschter Partner',contact_name='',email='',phone='',website='',description='',logo=NULL,city='',updated_at=? WHERE id=?").run(Date.now(), partner.id);
    })();
    res.json({ success: true });
  });

  // ---- Für Veranstalter ----
  app.get('/api/event/:eventId/partners', loginRequired, owner, (req, res) => {
    const postcode = req.event.location_postcode || '';
    const referral = req.event.referral_partner_id ? db.prepare('SELECT company,referral_code FROM partners WHERE id=? AND status=\'approved\'').get(req.event.referral_partner_id) : null;
    res.json({ postcode, partners: postcode ? findNearby(postcode, '', 6) : [], referral: referral ? { company: referral.company, code: referral.referral_code } : null, voucher: voucherInfo(req.event), priceCents: eventPriceCents(req.event), basePriceCents, discountCents: referral ? referralDiscountFor(req.event) : REFERRAL_DISCOUNT_CENTS });
  });
  app.patch('/api/event/:eventId/location', loginRequired, owner, (req, res) => {
    const postcode = clean(req.body?.postcode, 5);
    if (postcode && !validPostcode(postcode)) return fail(res, 400, 'Bitte eine fünfstellige Postleitzahl angeben.');
    db.prepare('UPDATE events SET location_postcode=? WHERE id=?').run(postcode || null, req.event.id);
    res.json({ success: true, postcode });
  });
  const voucherInfo = event => { const v = voucherOfEvent(event); return v ? { code: voucherDisplay(v.code), amountCents: v.amount_cents, company: v.company || '' } : null; };
  const codeOpen = event => {
    const payment = db.prepare('SELECT status FROM payments WHERE event_id=?').get(event.id);
    return ['pending', 'trial'].includes(event.status) && (!payment || payment.status === 'pending');
  };
  const eventState = async (eventId, extra = {}) => {
    const unlocked = await settleIfFree(eventId);
    const fresh = db.prepare('SELECT * FROM events WHERE id=?').get(eventId);
    const referral = fresh.referral_partner_id ? db.prepare("SELECT company,referral_code FROM partners WHERE id=? AND status='approved'").get(fresh.referral_partner_id) : null;
    return { success: true, ...extra, unlocked: unlocked || fresh.status === 'paid', referral: referral ? { company: referral.company, code: referral.referral_code } : null, voucher: voucherInfo(fresh), priceCents: eventPriceCents(fresh) };
  };
  // Ein Feld für beides: Partner-Code (10 € aufs erste Album) oder Gutschein eines Partners.
  app.post('/api/event/:eventId/referral', referralLimit, loginRequired, owner, wrap(async (req, res) => {
    const e = req.event;
    if (!codeOpen(e)) return fail(res, 409, 'Für dieses Album kann kein Code mehr eingelöst werden.');
    const key = voucherKey(req.body?.code);
    const voucher = key ? voucherByKey(key) : null;
    if (voucher) {
      const result = attachVoucher(e, voucher);
      if (result.error) return fail(res, result.error[0], result.error[1]);
      const state = await eventState(e.id);
      await voucherRedeemedNotice(voucher, state.unlocked);
      return res.json(state);
    }
    const code = normalizeCode(req.body?.code);
    if (!code) { db.prepare('UPDATE events SET referral_partner_id=NULL WHERE id=?').run(e.id); return res.json(await eventState(e.id)); }
    const partner = partnerByCode(code);
    if (!partner) return fail(res, 404, key ? 'Diesen Gutschein kennen wir nicht. Bitte prüfe die Schreibweise.' : 'Diesen Code kennen wir nicht. Bitte prüfe die Schreibweise.');
    if (hasPaidAlbum(e)) return fail(res, 409, 'Der Code gilt nur für das erste Album. Ihr habt schon ein Album bezahlt.');
    db.prepare('UPDATE events SET referral_partner_id=? WHERE id=?').run(partner.id, e.id);
    res.json(await eventState(e.id));
  }));
  app.delete('/api/event/:eventId/voucher', loginRequired, owner, wrap(async (req, res) => {
    if (!codeOpen(req.event)) return fail(res, 409, 'Das Album ist schon bezahlt. Der Gutschein bleibt eingelöst.');
    detachVoucher(req.event);
    res.json(await eventState(req.event.id));
  }));

  // Beim Anlegen einer Feier: optionaler Code und Location-PLZ.
  async function applyToNewEvent(eventId, body) {
    const postcode = clean(body?.locationPostcode, 5);
    const voucher = voucherByKey(voucherKey(body?.referralCode));
    let partner = !voucher && body?.referralCode ? partnerByCode(normalizeCode(body.referralCode)) : null;
    // Rabatt gilt nur fürs erste Album: bei Konten mit bezahltem Album den Code nicht übernehmen.
    const event = db.prepare('SELECT * FROM events WHERE id=?').get(eventId);
    if (partner && event && hasPaidAlbum(event)) partner = null;
    db.prepare('UPDATE events SET location_postcode=?, referral_partner_id=? WHERE id=?').run(validPostcode(postcode) ? postcode : null, partner?.id || null, eventId);
    if (voucher && event) {
      const result = attachVoucher({ ...event, referral_partner_id: null }, voucher);
      if (!result.error) {
        const unlocked = await settleIfFree(eventId);
        await voucherRedeemedNotice(voucher, unlocked);
        return { referralApplied: true, voucherApplied: true, unlocked };
      }
    }
    return { referralApplied: !!partner };
  }

  // ---- Partnerbereich (/partner/konto) ----
  // Anmeldung mit dem normalen FinalSnap-Konto: die bestätigte Konto-E-Mail muss zur Partner-E-Mail passen.
  // Installierbar als App (Manifest + Service Worker nur unter /partner/), Push freiwillig.
  const partnerLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false });
  const partnerForUser = user => user?.email ? db.prepare("SELECT * FROM partners WHERE email=? AND status IN ('approved','pending') ORDER BY CASE status WHEN 'approved' THEN 0 ELSE 1 END, created_at DESC LIMIT 1").get(String(user.email).toLowerCase()) : null;
  function partnerRequired(req, res, next) {
    const partner = partnerForUser(req.user);
    if (!partner) return res.status(404).json({ error: 'Zu diesem Konto gibt es keinen Partnereintrag.', email: req.user?.email || '', noPartner: true });
    req.partner = partner; next();
  }
  const refUrl = code => `${baseUrl.origin}/?ref=${encodeURIComponent(code)}`;
  const voucherStatus = v => v.status === 'cancelled' ? 'cancelled' : v.status === 'open' ? 'open' : v.event_status === 'paid' ? 'used' : 'redeemed';
  function partnerView(partner) {
    const r = creditState(partner);
    const approved = partner.status === 'approved' && !!partner.referral_code;
    return {
      partner: { ...publicPartner(partner), logoUrl: partner.logo ? `/api/partner/me/logo?v=${partner.updated_at}` : null, contactName: partner.contact_name, email: partner.email, phone: partner.phone, status: partner.status,
        referralCode: approved ? partner.referral_code : null, refUrl: approved ? refUrl(partner.referral_code) : null, directoryUrl: `${baseUrl.origin}/partner?plz=${partner.postcode}` },
      credit: { balanceCents: r.availableCents, earnedCents: r.earnedCents, spentCents: r.spentCents, adjustCents: r.adjustCents, successful: r.successful,
        bookings: r.rows.filter(b => !b.own && b.status === 'paid').map(b => ({ paidAt: b.paid_at })),
        vouchers: r.vouchers.map(v => ({ id: v.id, code: voucherDisplay(v.code), amountCents: v.amount_cents, consumedCents: v.consumed_cents, status: voucherStatus(v), createdAt: v.created_at, redeemedAt: v.redeemed_at, url: v.status === 'open' ? refUrl(voucherDisplay(v.code)) : null })) },
      rules: { creditPerBookingCents: CREDIT_PER_BOOKING_CENTS, discountCents: REFERRAL_DISCOUNT_CENTS, basePriceCents, voucherMinCents: VOUCHER_MIN_CENTS, voucherMaxCents: Math.ceil(basePriceCents / 100) * 100 },
      categories: PARTNER_CATEGORIES
    };
  }
  app.get('/partner/konto', loginRequired, (req, res) => res.sendFile(path.join(pub, 'partner-account.html')));
  app.get('/partner/manifest.webmanifest', (req, res) => {
    res.type('application/manifest+json').send(JSON.stringify({
      id: '/partner/konto', name: 'FinalSnap Partner', short_name: 'FS Partner', description: 'Dein Code, dein Guthaben und deine Gutscheine.', lang: 'de',
      start_url: '/partner/konto?app=1', scope: '/partner/', display: 'standalone', background_color: '#22242a', theme_color: '#22242a',
      icons: [{ src: '/app-icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' }, { src: '/app-icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' }, { src: '/app-icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }]
    }));
  });
  // Eigener Pfad, damit der Service Worker nur den Partnerbereich steuert (nie Upload- oder Gästeseiten).
  app.get('/partner/sw.js', (req, res) => { res.type('application/javascript').set('Cache-Control', 'no-cache'); res.sendFile(path.join(pub, 'sw.js')); });

  app.get('/api/partner/me', loginRequired, partnerRequired, (req, res) => {
    let publicKey = null;
    try { publicKey = push?.publicKey() || null; } catch { publicKey = null; }
    res.json({ ...partnerView(req.partner), pushPublicKey: publicKey });
  });
  app.patch('/api/partner/me', partnerLimit, loginRequired, partnerRequired, (req, res) => {
    const p = req.partner, body = req.body || {};
    const next = { description: p.description, website: p.website, phone: p.phone, regions: p.regions, contact_name: p.contact_name };
    if (body.description !== undefined) next.description = cleanText(body.description, LIMITS.description);
    if (body.phone !== undefined) next.phone = clean(body.phone, LIMITS.phone);
    if (body.contactName !== undefined) { next.contact_name = clean(body.contactName, LIMITS.contactName); if (next.contact_name.length < 2) return fail(res, 400, 'Bitte eine Ansprechperson angeben.'); }
    if (body.website !== undefined) { const website = normalizeWebsite(body.website); if (website === null) return fail(res, 400, 'Die Webseite sieht nicht wie eine gültige Adresse aus.'); next.website = website || ''; }
    if (body.regions !== undefined) next.regions = parseRegions(body.regions, p.postcode).join(',');
    db.prepare('UPDATE partners SET description=?,website=?,phone=?,regions=?,contact_name=?,updated_at=? WHERE id=?').run(next.description, next.website, next.phone, next.regions, next.contact_name, Date.now(), p.id);
    res.json(partnerView(partnerById(p.id)));
  });
  app.get('/api/partner/me/logo', loginRequired, partnerRequired, (req, res) => {
    if (!req.partner.logo) return fail(res, 404, 'Kein Logo vorhanden.');
    res.type('webp').set('Cache-Control', 'private, max-age=3600').send(req.partner.logo);
  });
  app.post('/api/partner/me/logo', partnerLimit, loginRequired, partnerRequired, (req, res, next) => logoUpload(req, res, err => err ? fail(res, 400, err.code === 'LIMIT_FILE_SIZE' ? 'Das Logo darf höchstens 4 MB groß sein.' : 'Das Logo konnte nicht gelesen werden.') : next()), wrap(async (req, res) => {
    if (!req.file?.buffer?.length) return fail(res, 400, 'Bitte ein Bild auswählen.');
    let logo;
    try { logo = await sharp(req.file.buffer).rotate().resize(480, 480, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 86 }).toBuffer(); }
    catch { return fail(res, 400, 'Das Logo konnte nicht gelesen werden. Bitte JPG, PNG oder WebP verwenden.'); }
    db.prepare('UPDATE partners SET logo=?,updated_at=? WHERE id=?').run(logo, Date.now(), req.partner.id);
    res.json(partnerView(partnerById(req.partner.id)));
  }));
  app.delete('/api/partner/me/logo', partnerLimit, loginRequired, partnerRequired, (req, res) => {
    db.prepare('UPDATE partners SET logo=NULL,updated_at=? WHERE id=?').run(Date.now(), req.partner.id);
    res.json(partnerView(partnerById(req.partner.id)));
  });
  // QR-Code für den Empfehlungs-Link oder einen offenen Gutschein (zum Vorzeigen oder Ausdrucken).
  app.get('/api/partner/me/qr.svg', loginRequired, partnerRequired, wrap(async (req, res) => {
    let url = null;
    if (req.query.voucher) {
      const v = db.prepare("SELECT code FROM partner_vouchers WHERE id=? AND partner_id=? AND status='open'").get(String(req.query.voucher), req.partner.id);
      if (v) url = refUrl(voucherDisplay(v.code));
    } else if (req.partner.status === 'approved' && req.partner.referral_code) url = refUrl(req.partner.referral_code);
    if (!url) return fail(res, 404, 'Kein QR-Code verfügbar.');
    res.type('image/svg+xml').set('Cache-Control', 'private, no-store').send(await QRCode.toString(url, { type: 'svg', margin: 2, errorCorrectionLevel: 'M', color: { dark: '#111111', light: '#ffffff' } }));
  }));
  app.post('/api/partner/me/vouchers', partnerLimit, loginRequired, partnerRequired, (req, res) => {
    if (req.partner.status !== 'approved') return fail(res, 409, 'Gutscheine gibt es, sobald dein Eintrag freigeschaltet ist.');
    const result = createVoucher(req.partner, req.body?.amountCents);
    if (result.error) return fail(res, result.error[0], result.error[1]);
    res.status(201).json({ ...partnerView(partnerById(req.partner.id)), createdVoucherId: result.voucher.id });
  });
  app.delete('/api/partner/me/vouchers/:voucherId', partnerLimit, loginRequired, partnerRequired, (req, res) => {
    if (!cancelVoucher(req.partner, req.params.voucherId)) return fail(res, 409, 'Dieser Gutschein kann nicht mehr zurückgezogen werden.');
    res.json(partnerView(partnerById(req.partner.id)));
  });
  app.post('/api/partner/me/push', partnerLimit, loginRequired, partnerRequired, (req, res) => {
    const sub = validSubscription(req.body?.subscription);
    if (!sub) return fail(res, 400, 'Mitteilungen konnten nicht eingerichtet werden.');
    if (db.prepare('SELECT COUNT(*) n FROM partner_push_subscriptions WHERE partner_id=?').get(req.partner.id).n >= 10) db.prepare('DELETE FROM partner_push_subscriptions WHERE id IN (SELECT id FROM partner_push_subscriptions WHERE partner_id=? ORDER BY created_at LIMIT 1)').run(req.partner.id);
    db.prepare(`INSERT INTO partner_push_subscriptions (id,partner_id,endpoint,p256dh,auth,created_at,failures) VALUES (?,?,?,?,?,?,0)
      ON CONFLICT(endpoint) DO UPDATE SET partner_id=excluded.partner_id,p256dh=excluded.p256dh,auth=excluded.auth,failures=0`).run(crypto.randomUUID(), req.partner.id, sub.endpoint, sub.p256dh, sub.auth, Date.now());
    res.json({ success: true });
  });
  app.delete('/api/partner/me/push', partnerLimit, loginRequired, partnerRequired, (req, res) => {
    db.prepare('DELETE FROM partner_push_subscriptions WHERE partner_id=? AND endpoint=?').run(req.partner.id, String(req.body?.endpoint || ''));
    res.json({ success: true });
  });

  return { eventPriceCents, applyToNewEvent, flushBookingNotifications, categories: PARTNER_CATEGORIES };
}

module.exports = { createPartnerProgram, PARTNER_CATEGORIES, REFERRAL_DISCOUNT_CENTS, CREDIT_PER_BOOKING_CENTS, parseRegions, voucherKey, voucherDisplay };
