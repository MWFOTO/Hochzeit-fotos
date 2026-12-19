'use strict';
/**
 * Foto-Erinnerungen für Gäste per Web-Push (ohne Konto, ohne E-Mail, ohne Telefonnummer).
 * Claude, 19.12.2026.
 *
 * Ablauf: Der Gast tippt im Album auf „Erinnerungen erlauben“. Der Browser erzeugt ein
 * Push-Abo (Adresse beim Push-Dienst des Browsers + Schlüssel). Wir speichern nur dieses Abo,
 * die Veranstaltung und den Hash des Gast-Cookies. Die Nachrichten werden Ende-zu-Ende
 * verschlüsselt an den Push-Dienst übergeben.
 *
 * Zeitplan (Berliner Zeit, bezogen auf das Veranstaltungsdatum):
 *  - Feier: zwischen 13:00 und 02:00 Uhr in unregelmäßigen Abständen (50–110 Min.), höchstens 5-mal
 *  - Folgetag zwischen 10:30 und 12:00 Uhr: „Noch Fotos von gestern auf dem Handy?“
 *  - 3 Tage danach zwischen 18:00 und 20:00 Uhr: letzte Erinnerung
 * Danach wird das Abo gelöscht. Abos von abgelaufenen oder gelöschten Alben ebenfalls.
 */
const crypto = require('node:crypto');

const MINUTE = 60000, HOUR = 3600000, DAY = 86400000;
const PARTY_START = 13 * HOUR, PARTY_END = 26 * HOUR;
const PARTY_MAX = 5;
const FOLLOW_UPS = [
  {from: DAY + 10.5 * HOUR, span: 1.5 * HOUR},
  {from: 3 * DAY + 18 * HOUR, span: 2 * HOUR}
];
const MAX_SUBSCRIPTIONS_PER_EVENT = 2000;
// Nur echte Push-Dienste der Browser, damit der Server keine beliebigen Adressen aufruft.
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /^(?:[a-z0-9-]+\.)*push\.apple\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^push\.services\.mozilla\.com$/, /^(?:[a-z0-9-]+\.)*notify\.windows\.com$/];

const PARTY_MESSAGES = [
  ['📸 Zeit für ein Foto!', 'Was passiert gerade bei {title}? Halte den Moment fest und teile ihn im Album.'],
  ['Wer fehlt noch im Album?', 'Ein schnelles Foto vom Tisch, von der Tanzfläche oder von euren Liebsten – jedes Bild zählt.'],
  ['Kleine Foto-Pause? 📷', 'Schnapp dir dein Handy und teile ein Foto von genau jetzt.'],
  ['Die Tanzfläche wartet 💃', 'Ein Foto oder Selfie vom Feiern? Ab ins Album von {title}.'],
  ['Noch ein Moment für das Album?', 'Die schönsten Bilder entstehen oft spät am Abend. Teile deinen Blickwinkel.']
];
const FOLLOW_UP_MESSAGES = [
  ['Noch Fotos von gestern auf dem Handy?', 'Lade sie jetzt ins Album von {title} hoch, damit kein Moment verloren geht.'],
  ['Letzte Erinnerung von FinalSnap', 'Falls noch Fotos von {title} auf deinem Handy sind: Das Album ist noch offen.']
];

function ensureTables(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id TEXT PRIMARY KEY, event_id TEXT NOT NULL, endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL, auth TEXT NOT NULL, guest_token_hash TEXT, created_at INTEGER NOT NULL,
      next_at INTEGER, next_slot INTEGER NOT NULL DEFAULT -1, party_sent INTEGER NOT NULL DEFAULT 0, follow_ups_sent INTEGER NOT NULL DEFAULT 0,
      last_sent_at INTEGER, failures INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS push_subscriptions_next ON push_subscriptions(next_at);
    CREATE INDEX IF NOT EXISTS push_subscriptions_event ON push_subscriptions(event_id);`);
}

// VAPID-Schlüssel: aus der Umgebung oder einmalig erzeugt und in der Datenbank gespeichert.
function vapidKeys(db, cfg, webpush) {
  if (cfg.VAPID_PUBLIC_KEY && cfg.VAPID_PRIVATE_KEY) return {publicKey: cfg.VAPID_PUBLIC_KEY, privateKey: cfg.VAPID_PRIVATE_KEY};
  const row = db.prepare("SELECT value FROM app_settings WHERE key='vapid_keys'").get();
  if (row) return JSON.parse(row.value);
  const keys = webpush.generateVAPIDKeys();
  db.prepare("INSERT OR IGNORE INTO app_settings (key,value) VALUES ('vapid_keys',?)").run(JSON.stringify(keys));
  return JSON.parse(db.prepare("SELECT value FROM app_settings WHERE key='vapid_keys'").get().value);
}

function validSubscription(value) {
  if (!value || typeof value !== 'object') return null;
  const endpoint = String(value.endpoint || '');
  let url;
  try { url = new URL(endpoint); } catch { return null; }
  if (url.protocol !== 'https:' || url.port || url.username || endpoint.length > 1000) return null;
  if (!PUSH_HOSTS.some(pattern => pattern.test(url.hostname))) return null;
  const p256dh = String(value.keys?.p256dh || ''), auth = String(value.keys?.auth || '');
  if (!/^[A-Za-z0-9_-]{80,100}={0,2}$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,30}={0,2}$/.test(auth)) return null;
  return {endpoint, p256dh, auth};
}

const randomBetween = (min, max, rand) => min + Math.floor(rand() * (max - min));

/**
 * Nächste Erinnerung als {at, slot} oder null (dann ist das Abo fertig).
 * slot -1 = Feier, 0.. = Index in FOLLOW_UPS. anchor = Mitternacht (Berlin) des Veranstaltungstags.
 * followUpsSent ist der Index der nächsten noch offenen Nachfass-Erinnerung.
 */
function nextReminderAt({anchor, now, partySent, followUpsSent, rand = Math.random}) {
  const partyStart = anchor + PARTY_START, partyEnd = anchor + PARTY_END;
  if (partySent < PARTY_MAX && now < partyEnd) {
    const candidate = now < partyStart
      ? partyStart + randomBetween(20 * MINUTE, 80 * MINUTE, rand)
      : now + randomBetween(50 * MINUTE, 110 * MINUTE, rand);
    if (candidate < partyEnd) return {at: candidate, slot: -1};
  }
  for (let index = followUpsSent; index < FOLLOW_UPS.length; index++) {
    const slot = FOLLOW_UPS[index];
    const start = anchor + slot.from, end = start + slot.span;
    if (end <= now) continue;
    return {at: Math.max(now + 5 * MINUTE, start + randomBetween(0, slot.span, rand)), slot: index};
  }
  return null;
}

function createGuestReminders({db, cfg, lookup, active, readable, anchorOf, baseUrl, sender, webpush}) {
  ensureTables(db);
  let keys = null;
  const publicKey = () => {
    if (!keys) {
      keys = vapidKeys(db, cfg, webpush);
      webpush.setVapidDetails(cfg.VAPID_SUBJECT || 'mailto:info@finalsnap.de', keys.publicKey, keys.privateKey);
    }
    return keys.publicKey;
  };
  const send = sender || ((subscription, payload) => {
    publicKey();
    return webpush.sendNotification(subscription, payload, {TTL: 3 * 3600, urgency: 'normal', topic: 'finalsnap-foto'});
  });

  function schedule(row, event, now) {
    return nextReminderAt({anchor: anchorOf(event, row.created_at), now, partySent: row.party_sent, followUpsSent: row.follow_ups_sent});
  }

  function subscribe(event, guestTokenHash, input, now = Date.now()) {
    const subscription = validSubscription(input);
    if (!subscription) return {error: 'Ungültiges Push-Abo.'};
    const existing = db.prepare('SELECT * FROM push_subscriptions WHERE endpoint=?').get(subscription.endpoint);
    if (!existing && db.prepare('SELECT COUNT(*) count FROM push_subscriptions WHERE event_id=?').get(event.id).count >= MAX_SUBSCRIPTIONS_PER_EVENT) return {error: 'Für dieses Album sind gerade keine weiteren Erinnerungen möglich.'};
    const row = existing && existing.event_id === event.id
      ? existing
      : {id: crypto.randomUUID(), created_at: now, party_sent: 0, follow_ups_sent: 0};
    const next = schedule(row, event, now);
    db.prepare(`INSERT INTO push_subscriptions (id,event_id,endpoint,p256dh,auth,guest_token_hash,created_at,next_at,next_slot,party_sent,follow_ups_sent,failures)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,0)
      ON CONFLICT(endpoint) DO UPDATE SET id=excluded.id,event_id=excluded.event_id,p256dh=excluded.p256dh,auth=excluded.auth,guest_token_hash=excluded.guest_token_hash,created_at=excluded.created_at,next_at=excluded.next_at,next_slot=excluded.next_slot,party_sent=excluded.party_sent,follow_ups_sent=excluded.follow_ups_sent,failures=0`)
      .run(row.id, event.id, subscription.endpoint, subscription.p256dh, subscription.auth, guestTokenHash || null, row.created_at, next?.at ?? null, next?.slot ?? -1, row.party_sent, row.follow_ups_sent);
    return {nextAt: next?.at ?? null};
  }

  function unsubscribe(event, endpoint) {
    return db.prepare('DELETE FROM push_subscriptions WHERE event_id=? AND endpoint=?').run(event.id, String(endpoint || '')).changes > 0;
  }

  function message(row, event, isParty) {
    const list = isParty ? PARTY_MESSAGES : FOLLOW_UP_MESSAGES;
    const index = isParty ? (row.party_sent === 0 ? 0 : 1 + crypto.randomInt(list.length - 1)) : Math.min(Math.max(row.next_slot, 0), list.length - 1);
    const title = String(event.title || 'eurer Feier').slice(0, 60);
    const [heading, body] = list[index];
    return {
      title: heading,
      body: body.replace('{title}', title),
      url: `/event/${encodeURIComponent(event.id)}?token=${encodeURIComponent(event.guest_token)}&erinnerung=1`,
      tag: `finalsnap-${event.id}`
    };
  }

  let running = false;
  async function tick(now = Date.now()) {
    if (running) return {sent: 0};
    running = true;
    let sent = 0;
    try {
      const due = db.prepare('SELECT * FROM push_subscriptions WHERE next_at IS NOT NULL AND next_at<=? ORDER BY next_at LIMIT 500').all(now);
      for (const row of due) {
        const event = lookup(row.event_id);
        if (!event || !readable(event) || !active(event)) {
          db.prepare('DELETE FROM push_subscriptions WHERE id=?').run(row.id);
          continue;
        }
        const anchor = anchorOf(event, row.created_at);
        const isParty = row.next_slot < 0;
        try {
          await send({endpoint: row.endpoint, keys: {p256dh: row.p256dh, auth: row.auth}}, JSON.stringify(message(row, event, isParty)));
          sent++;
          const updated = {...row, party_sent: row.party_sent + (isParty ? 1 : 0), follow_ups_sent: isParty ? row.follow_ups_sent : row.next_slot + 1};
          // Nach einer Nachfass-Erinnerung keine Feier-Erinnerungen mehr
          const next = nextReminderAt({anchor, now, partySent: isParty ? updated.party_sent : PARTY_MAX, followUpsSent: updated.follow_ups_sent});
          if (next === null) db.prepare('DELETE FROM push_subscriptions WHERE id=?').run(row.id);
          else db.prepare('UPDATE push_subscriptions SET party_sent=?,follow_ups_sent=?,last_sent_at=?,next_at=?,next_slot=?,failures=0 WHERE id=?').run(updated.party_sent, updated.follow_ups_sent, now, next.at, next.slot, row.id);
        } catch (error) {
          // 404/410: Abo wurde im Browser beendet. Sonst später noch einmal versuchen (höchstens 3-mal).
          if ([404, 410].includes(error.statusCode) || row.failures >= 2) db.prepare('DELETE FROM push_subscriptions WHERE id=?').run(row.id);
          else db.prepare('UPDATE push_subscriptions SET failures=failures+1,next_at=? WHERE id=?').run(now + 15 * MINUTE, row.id);
        }
      }
    } finally {
      running = false;
    }
    return {sent};
  }

  return {publicKey, subscribe, unsubscribe, tick};
}

module.exports = {createGuestReminders, nextReminderAt, validSubscription, PARTY_START, PARTY_END, PARTY_MAX, FOLLOW_UPS};
