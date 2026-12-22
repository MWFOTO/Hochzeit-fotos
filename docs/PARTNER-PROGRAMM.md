# Partner-Programm (Stufe 1)

## Für den Inhaber
- **Partner anmelden lassen:** Link `https://finalsnap.de/partner/anmelden` an Fotograf:innen, Locations, DJs usw. schicken.
  Wer telefonisch zusagt, kann dort auch direkt von dir eingetragen werden.
- **Freigeben:** `https://finalsnap.de/ops/partners` (nur Admin-Konten aus `PAYMENT_ADMIN_EMAILS`).
  Beim Freigeben entsteht automatisch ein Empfehlungs-Code (z. B. `STUDIOLICH74`), der Partner bekommt ihn per E-Mail.
  Den Code kannst du unter „Bearbeiten“ ändern (z. B. `MUELLER10`). Dort auch Einsatzgebiete und Beschreibung anpassen.
- **Premium:** per Knopf; Premium-Partner stehen oben und tragen den Hinweis „Premium“ (Kennzeichnung bezahlter Platzierung).
- **Dankeschön (kein Geld, Guthaben):** Für jede bezahlte Buchung einer anderen Person mit seinem Code bekommt der Partner 10 € Guthaben.
  Er löst es selbst im Partnerbereich ein: Gutschein über einen Betrag seiner Wahl (ganze Euro, 5 € bis ein ganzes Album) erstellen und weitergeben oder selbst nutzen.
  Die Verwaltung zeigt Guthaben, Gutscheine und Korrekturen; „Guthaben korrigieren“ bucht von Hand Beträge mit Notiz dazu oder ab. Keine Auszahlung.
- **Partnerbereich:** `https://finalsnap.de/partner/konto`. Anmeldung mit einem normalen FinalSnap-Konto, dessen bestätigte E-Mail zur Partner-E-Mail passt
  (E-Mail in der Verwaltung unter „Bearbeiten“ änderbar). Dort: Code teilen, QR-Code, fertige Texte, Guthaben, Gutscheine (Teilen, QR, Zurückziehen),
  Eintrag selbst ändern (Text, Logo, Webseite, Telefon, Ansprechperson, Einsatzgebiete; ohne Freigabe), Push-Mitteilungen freiwillig.
  Installierbar wie eine App (Manifest `/partner/manifest.webmanifest`, Service Worker `/partner/sw.js` nur für `/partner/`).
- **Mails an Partner:** Eingangsbestätigung nach der Anmeldung, Freischaltung mit Code, Link, Textvorlage und Link zum Partnerbereich, Hinweis bei jeder bezahlten Buchung mit neuem Guthaben (ohne Daten des Paares), Hinweis bei eingelöstem Gutschein.

## Regeln
- Modell seit 22.12.2026 (Entscheidung Matthias): 10 € Rabatt (49,90 → 39,90 €) nur auf das erste bezahlte Album eines Kontos,
  auch für den Partner selbst (eigene Alben zählen nicht als Empfehlung). Je bezahlter Empfehlung 10 € Guthaben (nur echte Zahlungen > 0 €).
  Vorher (19.–22.12.): je 3 Empfehlungen ein Gratis-Album; bereits eingelöste Gratis-Alben werden mit 30 € angerechnet. Konstanten in `partners.js`.
- Gutscheine: Code `GS-XXXX-XXXX`, im selben Feld wie der Partner-Code einlösbar (Dashboard „Paket & Buchung“, beim Anlegen, als `?ref=`-Link).
  Ein Gutschein pro Album; er gilt zugleich als Empfehlung des Partners (10 € Rabatt aufs erste Album), falls noch kein Code eingelöst ist.
  Deckt er den Preis ganz, wird das Album sofort ohne Zahlung freigeschaltet (offene Stripe-Checkouts werden vorher beendet); der Rest geht zurück ans Guthaben.
  Vor der Zahlung kann das Paar den Gutschein wieder entfernen; auf gelöschten, unbezahlten Alben wird er wieder frei. Offene Gutscheine kann der Partner zurückziehen.
- Region = die ersten zwei Ziffern der PLZ (Leitregion). Partner geben weitere Bereiche an („32, 59“). Keine externen Geodienste.
- Code einlösen: beim Anlegen (über `?ref=CODE`-Link, im Browser gemerkt) oder im Dashboard unter „Paket & Buchung“.
  Nach der Zahlung ist der Code fest.
  Kommt ein Paar über `?ref=CODE`, zeigen Startseite und Registrierung oben „Empfohlen von …“ mit dem reduzierten Preis (`partner-ref.js`, `GET /api/partners/code/:code`). Ein abgelehnter/gelöschter Partner-Code gibt keinen Rabatt mehr.
- Paare können optional die PLZ der Location angeben und sehen dann „Dienstleister in eurer Nähe“.
  Partner erhalten keine Daten der Paare.

## Technik
- `partners.js`: Tabelle `partners`, Spalten `events.referral_partner_id` und `events.location_postcode`, alle Routen.
- Seiten: `public/partner.html` (Verzeichnis), `partner-signup.html`, `partners-admin.html`, Dashboard-Teil `partner-nearby.js`.
- Checkout nimmt den Preis aus `eventPriceCents(event)`; offene Stripe-Sitzungen mit altem Preis werden ersetzt.
- Tabellen `partner_vouchers`, `partner_credit_adjustments`, `partner_push_subscriptions`, `partner_rewards` (altes Modell); Spalten `events.partner_notified_at`, `events.partner_voucher_id`.
- Partnerbereich: `public/partner-account.html`/`.js`, Styles in `partner.css`. Push nutzt die VAPID-Schlüssel der Foto-Erinnerungen.
- Tests: `test/partners.test.js`, `test/partner-journey.test.js` (ganzer Ablauf inkl. Stripe-Webhook und Gratis-Album).

## Noch offen
- Rechtlich prüfen lassen: Partner-Bedingungen (Gratis-Album, Kündigung), Hinweis zum Rabatt in den Leistungsbedingungen,
  Kennzeichnung „Premium“.
- Stufe 2 (Partner-Login) ist mit dem Partnerbereich erledigt. Offen: „Euer Fotograf“-Hinweis im Album. Stufe 3: Premium als Abo über Stripe.
- Steuer: Gutscheine sind Preisnachlässe auf Alben (keine Auszahlung). Mit Steuerberater klären, wie Gutschein-Freischaltungen (0 €) verbucht werden.
