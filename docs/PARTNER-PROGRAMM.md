# Partner-Programm (Stufe 1)

## Für den Inhaber
- **Partner anmelden lassen:** Link `https://finalsnap.de/partner/anmelden` an Fotograf:innen, Locations, DJs usw. schicken.
  Wer telefonisch zusagt, kann dort auch direkt von dir eingetragen werden.
- **Freigeben:** `https://finalsnap.de/ops/partners` (nur Admin-Konten aus `PAYMENT_ADMIN_EMAILS`).
  Beim Freigeben entsteht automatisch ein Empfehlungs-Code (z. B. `STUDIOLICH74`), der Partner bekommt ihn per E-Mail.
  Den Code kannst du unter „Bearbeiten“ ändern (z. B. `MUELLER10`). Dort auch Einsatzgebiete und Beschreibung anpassen.
- **Premium:** per Knopf; Premium-Partner stehen oben und tragen den Hinweis „Premium“ (Kennzeichnung bezahlter Platzierung).
- **Dankeschön (kein Geld):** Für je 3 bezahlte Buchungen anderer Personen mit seinem Code bekommt der Partner ein Gratis-Album.
  Die Verwaltung zeigt erfolgreiche Empfehlungen, verdiente und verfügbare Gratis-Alben. „Gratis-Album freischalten“ fragt den Kurznamen
  eines noch nicht bezahlten Albums (eigenes oder eines Paares, dem der Partner es schenkt) und schaltet es ohne Zahlung frei (status paid, amount 0, keine Rechnung).
- **Mails an Partner:** Eingangsbestätigung nach der Anmeldung, Freischaltung mit Code, Link und Textvorlage, Hinweis bei jeder bezahlten Buchung mit Stand bis zum Gratis-Album (ohne Daten des Paares), Mail bei Freischaltung des Gratis-Albums.

## Regeln
- Modell seit 19.12.2026 (Entscheidung Matthias: keine Verdienplattform): 10 € Rabatt (49,90 → 39,90 €) nur auf das erste bezahlte Album eines Kontos,
  auch für den Partner selbst (eigene Alben zählen nicht als Empfehlung). Je 3 Empfehlungen ein Gratis-Album. Konstanten in `partners.js`.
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
- Tabelle `partner_rewards` (eingelöste Gratis-Alben), Spalte `events.partner_notified_at`.
- Tests: `test/partners.test.js`, `test/partner-journey.test.js` (ganzer Ablauf inkl. Stripe-Webhook und Gratis-Album).

## Noch offen
- Rechtlich prüfen lassen: Partner-Bedingungen (Gratis-Album, Kündigung), Hinweis zum Rabatt in den Leistungsbedingungen,
  Kennzeichnung „Premium“.
- Stufe 2: Partner-Login mit Statistik, „Euer Fotograf“-Hinweis im Album. Stufe 3: Premium als Abo über Stripe.
