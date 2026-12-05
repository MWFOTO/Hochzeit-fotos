# Karten-Assistent (Tischkarten-Studio)

Stand: 26.11.2026 · gebaut von Claude

## Was es macht
Im Design-Editor (`/event/:id/design`) führt ein Assistent mit fünf Fragen zur fertigen Tischkarte:
Wer feiert? · Stimmung · Farben · Anrede (ihr/du) · optional ein eigener Satz.
Ergebnis: Titel, Kartentexte (Vorder- und Rückseite), Stil, Akzentfarbe, Schrift. Der echte Event-QR wird automatisch eingesetzt.
Download als druckfertige PDF (Tischaufsteller A4, Karte A6, Poster A4), als PNG oder nur der QR-Code (PNG/SVG/PDF).

## Datenschutz
Alles läuft im Browser (`public/card-studio.js`). Es gibt **keine KI und keine Übertragung an Dritte**.
Gespeichert werden nur die übernommenen Kartentexte im Design des Albums (`cardText`, `qrPosition`).

## Textbausteine erweitern
In `public/card-studio.js`: `KICKERS` (je Anlass), `INVITES` (je Stimmung, ihr/du), `BACK` (Rückseite).
„Neuer Vorschlag“ blättert durch die Varianten. Neue Sätze einfach in die Listen schreiben (max. 120 Zeichen, Kicker max. 40).

## Später: KI?
Entscheidung 26.11.2026: vorerst keine KI, weil Daten sonst in die USA gingen. Falls später gewünscht:
ein EU-Anbieter (z. B. Mistral AI) mit Auftragsverarbeitungsvertrag, Datenschutzerklärung ergänzen,
nur die Fragebogen-Antworten übertragen. Die frühere Claude-Anbindung liegt in der Git-Historie (Commit 0c471e4).

## Update 05.12.2026 (Claude): neuer Design-Editor in vier Schritten
- Der Editor ist jetzt in vier Schritte geteilt: 1 Vorlage, 2 Texte & Farben, 3 Drucken, 4 Album freischalten. Es ist immer nur ein Schritt sichtbar, rechts die große Live-Vorschau.
- Zehn Kartenvorlagen in `public/card-templates.js` (Klassisch, Botanisch, Modern, Nachtblau & Gold, Boho, Aquarell, Party, Winterzauber, Mit eurem Foto, Farbverlauf). Jede hat eigenen Hintergrund, Verzierung und Typografie; der QR-Code steht immer dunkel auf weißem Feld.
- `public/card-studio.js` ist jetzt nur noch die Textbaustein-Bibliothek (`window.fsTexts.suggest`); der Fünf-Fragen-Assistent ist entfallen, die Vorschläge kommen direkt in Schritt 2.
- Gespeichert wird automatisch. Neu im Design: `cardTemplate` (serverseitig gegen eine feste Liste geprüft); `theme` bleibt für die Gästeseiten erhalten.
- Schritt 4 führt zu `/dashboard?event=<id>&buchen=1`; dort öffnet sich „Paket & Buchung“ automatisch.
- Wer abgemeldet eine Seite wie den Editor öffnet, wird zur Anmeldung geleitet und danach zurückgebracht (`/login?next=…`).
- Entfallen: der Abschnitt „Prompt für ChatGPT/Canva kopieren“. Eigene Bilder und fertige Karten lassen sich weiterhin hochladen.
