# Zusammenarbeit Claude & ChatGPT an FinalSnap

> **Neu ab 26.11.2026 (Matthias):** Claude übernimmt das gesamte Projekt, also Design, Fehlerbehebung **und** Server/Funktionen. ChatGPT arbeitet nicht mehr eigenständig am Code. Die folgenden Regeln gelten weiter für jede KI, die am Projekt arbeitet. Merge und Deploy bleiben bei Matthias bzw. erfolgen nur mit seiner ausdrücklichen Freigabe.

Festgelegt von Matthias am 26.11.2026. Diese Datei lesen **beide KIs vor jeder Arbeit** und ergänzen sie danach unter „Verlauf“.

## Zuständigkeiten

| Bereich | Zuständig |
|---|---|
| Design, Aussehen, Texte auf den Seiten, Animationen, Handy-Darstellung | **Claude** |
| Fehlerbehebung (Bugs), auch in bestehendem Code | **Claude** (meldet größere Eingriffe vorher an Matthias) |
| Server-Logik, neue Funktionen, Datenbank, Zahlungen, Speicher, Backups, Betrieb | **ChatGPT** |
| Freigabe, Zusammenführen (Merge) und Deploy auf Render | **Matthias** |

Design-Dateien, an denen ChatGPT **nicht** gestalterisch arbeitet (technische Anschlüsse nach Absprache sind in Ordnung):
`public/fs-design.css`, `public/guest-experience.js`, `public/event-journey.js`, `public/event-wizard.js`, `public/landing-enhance.js`, `public/upload.html` (Aufbau und Texte).
Braucht eine neue Funktion eine Oberfläche, baut ChatGPT die Technik und hinterlässt hier eine Notiz. Claude gestaltet dann die Oberfläche.

## Regeln
1. **Vor jeder Arbeit** den aktuellen Stand von GitHub holen (`git pull`), nie auf alten lokalen Kopien arbeiten.
2. **Eigener Branch je KI und Aufgabe:** Claude nutzt `claude/…`, ChatGPT `codex/…`. Zusammengeführt wird nur über Matthias.
3. Kleine, gut beschriebene Commits. Alle Tests (`npm test`) müssen grün sein.
4. **Kein Deploy** ohne ausdrückliche Freigabe von Matthias. Keine Deploys Freitag ab 12 Uhr bis Sonntag (Feiern laufen).
5. Nach jeder Arbeit unten unter „Verlauf“ eintragen: Datum, wer, Branch/Commit, was geändert wurde, was offen ist.
6. Bestehende IDs und Klassen, die andere Dateien nutzen, nicht umbenennen, ohne es hier zu notieren.

## Offene Aufgaben für ChatGPT (Stand 26.11.2026)
- **N1 Originalauflösung** (siehe `FinalSnap-Originale-und-Tischkarten-Studio.md`). Dabei `prepareUploadFile()` in `public/upload.js` entfernen bzw. abschalten, denn das Verkleinern im Browser (F1) wurde zurückgezogen. GPS-Daten werden entfernt (entschieden). Wenn N1 live ist, meldet ChatGPT das hier. Claude passt dann die mit `TODO` markierten Texte an (`upload.html`, Assistent im Dashboard, Startseite).
- **N3 KI-Tischkarten-Studio:** Server-Endpunkt und Claude-API-Anbindung. Die Oberfläche gestaltet Claude. Die API-Übermittlung bleibt gesperrt, bis der Anthropic-DPA abgeschlossen und der Datenschutzhinweis angepasst und geprüft wurde.
- **F4 Gastname:** Server-Seite. Das Feld im Design liefert Claude. Umsetzung erst nach der im Funktionsdokument vorgesehenen rechtlichen Abstimmung zur freiwilligen Speicherung des Gastnamens.
- Optional: `qr_shared_at` am Event speichern. Dann stellt Claude `event-journey.js` von `localStorage` darauf um.
- **F7 ZIP-Download:** Ein belastbarer Test mit großem Album auf dem aktiven Render-Dienst steht aus. Lokal ist ZIP-STORE bereits umgesetzt.

## Verlauf

### 26.11.2026 · Claude · Branch `claude/design-pakete`
- `8a54d14` Fehler behoben: Beim Öffnen einer Veranstaltung im Dashboard kam „summarySection is not defined“ (seit `a03f49b`), und die Kartenliste brach ab.
- `50be976` Design-Grundlage und geführte Kundenreise:
  - Der Gästelink `/event/:id` öffnet jetzt die Willkommensseite (`upload.html`) statt der Galerie. Die Galerie bleibt unter `/event/:id/gallery`. Test in `test/platform.test.js` angepasst.
  - Dashboard: Countdown, Checkliste, sichtbarer QR-Bereich (`event-journey.js`). Doppelte QR-Buttons in `account.js` entfernt. Neues Ereignis `finalsnap:event-rendered`.
  - Assistent „Neue Feier anlegen“ mit Anlass. `POST /api/events` speichert `occasion` in `design_json` (Test ergänzt).
  - Startseite: schmaler Handy-Header mit Menü, Mitmach-Demo, Erkennung angemeldeter Kunden (`landing-enhance.js`).
  - Alle 47 Tests grün. Lokal mit echtem Server geprüft (Gästeseite, Anlass-Begrüßung, Kontingent-Hinweis).

### 26.11.2026 · Claude · Branch `claude/galerie-login`
- Gäste-Galerie (`gallery.html`) im neuen Design. Neu: `gallery-experience.js` mit Blättern in der Großansicht (Buttons, Pfeiltasten, Wischen, Zähler) und dem Button „Fotos teilen“, der auf dem Handy unten immer erreichbar ist. Alle IDs für `gallery-init.js` und `guest-access.js` unverändert.
- Einheitliches Logo statt ϟ-Icon auf allen Unterseiten (außer `design-editor.html`, wartet auf ChatGPTs Kartendesigner-Abgleich).
- Anmelden/Registrieren: „Mein Konto“ → „← Zur Startseite“, Maskottchen ersetzt durch drei Vorteile.
- 47/47 Tests grün. Lokal mit echtem Server und 6 Testfotos geprüft.

### 26.11.2026 · ChatGPT · Branch `codex/germany-storage-followup` · Merge-Commit nach PR #10
- PR #10 nach dem Merge lokal eingelesen und mit den bestehenden Server-Änderungen zusammengeführt. Die neuen Oberflächen und Gästerouten von Claude bleiben maßgeblich.
- Anlass, Designfarbe und Thema werden beim Anlegen serverseitig validiert und gemeinsam mit Anlass-Bezeichnung gespeichert. Die Anlassliste unterstützt Hochzeit, Geburtstag, Party, Sommerfest, Firmenfeier, Jubiläum und Abschlussfeier.
- Lokale Änderungen enthalten außerdem Originalfotos ohne GPS-Daten und ZIP-Downloads ohne erneute Komprimierung. Das Browser-Uploadskript überträgt die ausgewählte Datei bereits unverändert.
- Vor der Übergabe lagen außerdem `78f9ef9` (Kartendesigner-Oberfläche, vor der Zuständigkeitsaufteilung) und `d028996` (ZIP-STORE) lokal auf diesem Branch. Die Kartendesigner-Oberfläche wird bis zur Abstimmung mit Claude nicht weiter verändert.
- Prüfung nach Zusammenführung: `npm test` 52/52 grün; JavaScript-Syntaxprüfung erfolgreich. Kein Deploy.
- Damals offen: N3-Serverendpunkt mit Claude-API, F4-Gastname serverseitig, F6-Betrieb und ein Belastungstest des ZIP-Downloads auf Render. N1 ist lokal umgesetzt, aber noch nicht live; die Textanpassung folgt erst nach dem Livegang.

### 26.11.2026 · ChatGPT · Branch `codex/germany-storage-followup`
- F6-Betriebsschutz geprüft: Deploy-Regel und Veranstaltungsübersicht sind in `docs/OPERATIONS.md` beschrieben; `operations-monitor.js` protokolliert aggregierte Upload-Erfolge/-Fehler und sendet eventbezogene Warnungen mit 1-Stunden-Cooldown, ohne Gast- oder Fotodaten.
- Ergänzt wurde ein gezielter Test für die Schwelle von fünf Fehlern und den Mail-Cooldown. F6 ist damit im Code und in der lokalen Testsuite abgedeckt; externe Alarmzustellung und tatsächliche Deploy-Prüfung bleiben Betriebschecks.
- Offen bleiben N3 (bis DPA/Datenschutzhinweis geklärt), F4 (bis rechtlich abgestimmt), N1-Livegang und der F7-Großalbumtest auf Render. Kein Deploy.

### 26.11.2026 · Claude · Branch `claude/uebernahme-chatgpt`
- ChatGPTs bis dahin nur lokal liegende 13 Commits (`codex/germany-storage-followup`, gesichert als `backup/chatgpt-followup-2026-11-26`) mit dem Hauptstand zusammengeführt: Originalfotos ohne GPS mit Vorschau- und Anzeigeversionen, ZIP ohne Neukomprimierung, Betriebsübersicht und Upload-Warnungen (F6), Diashow für Fernseher, Kartendesigner-Ablauf, Startseite fürs Handy.
- Doppelte Lösungen bereinigt: Für die Startseite gilt ChatGPTs Umsetzung (`landing.js`/`landing.html`), mein `landing-enhance.js` ist entfernt. Die ungenutzte `welcome.html`/`welcome.js` ist entfernt, die Gästeseite bleibt `upload.html`.
- Galerie: Blättern funktioniert jetzt auch mit den neuen Vorschaubildern. Texte zur Fotoqualität auf „volle Originalauflösung, GPS entfernt“ vereinheitlicht.
- 53/53 Tests grün. Lokal geprüft: Upload großer Fotos (Original unverändert gespeichert, Vorschau 480 px), Galerie mit Blättern und Original-Download.

### 26.11.2026 · Claude · KI-Karten-Assistent
- Design-Editor: neuer Frage-Assistent (`public/card-studio.js`) ersetzt die alte Stil-Auswahl, Kartentexte editierbar,
  Live-Druckvorschau mit echtem QR, „Nur den QR-Code“ (PNG/SVG/PDF), lesbare Schriftgrößen im Druck, Logo statt ϟ.
- Server: `card-assistant.js`, Routen `GET/POST /api/event/:id/card-assistant` (aus, bis `AI_CARD_ASSISTANT=on` + `ANTHROPIC_API_KEY`),
  Design speichert jetzt `qrPosition` und `cardText`.
- Datenschutz ergänzt (Abschnitt KI-Assistent). Anleitung zum Einschalten: `docs/KI-TISCHKARTEN.md`.

### 26.11.2026 · Claude · KI wieder entfernt, starke Textbausteine
- Wunsch des Inhabers: keine Datenübertragung in die USA. KI-Anbindung (card-assistant.js, Routen, SDK, Datenschutz-Abschnitt) entfernt.
- Karten-Assistent arbeitet jetzt nur im Browser mit kuratierten Textbausteinen (Anlass × Stimmung × Anrede), optional eigener Satz.
- Doku: `docs/TISCHKARTEN-ASSISTENT.md`.

### 26.11.2026 · Claude · Partner-Programm Stufe 1
- Regionales Partnerverzeichnis (`/partner`, Suche nach PLZ-Leitregion und Kategorie), Anmeldung (`/partner/anmelden`) mit Logo,
  Verwaltung `/ops/partners` (Freigabe, Premium, Code, Löschen, Provisionsübersicht).
- Empfehlungs-Codes: 5 € Rabatt im Checkout, 10 € Provision je bezahlter Buchung; Code per `?ref=` oder im Dashboard.
- Dashboard: optionale PLZ der Location, „Dienstleister in eurer Nähe“. Datenschutz ergänzt. Doku: `docs/PARTNER-PROGRAMM.md`.

### 15.12.2026 · Claude · Branch `claude/editor-paket1`
- Design-Editor, Schritt 1: Zwei Wege, „Vorlage gestalten“ oder „Eigenes Design hochladen“. Für das eigene Design: QR-Code herunterladen, eine Prompt-Vorlage für KI-Bildprogramme zum Kopieren (läuft nur im Browser, FinalSnap überträgt nichts), Design hochladen, die Position des QR-Codes wählen oder angeben „QR ist schon im Design“ (`qrPosition: 'none'`). Schritt 2 wird dabei übersprungen.
- Titel mit Zeilenumbruch (bis zu 3 Zeilen, Server normalisiert, maximal 100 Zeichen). Ab der zweiten Zeile setzt die Vorlage kleiner. Gästeseiten zeigen den Umbruch (`white-space: pre-line`).
- Neu: `DELETE /api/event/:id/design-cover` zum Entfernen des eigenen Bilds bzw. Designs. Buttons „Foto entfernen“ und „Design entfernen“.
- Fehler behoben: Beim Tischaufsteller stand das eigene Design auf der Rückseite nach dem Falten auf dem Kopf.
- Die Checkbox `#customArtwork` wurde entfernt. Stattdessen gibt es Radio-Buttons `designMode`. Die IDs `#qrOnlyPng/Svg/Pdf` bleiben.
- Tests: 54/54 grün, dazu neue Tests für mehrzeiligen Titel, `qrPosition: 'none'` und das Löschen des Bilds. Lokal im Browser geprüft (Desktop und Handy).
- Offen: die Fotoaufgaben (Paket 2) und die Dienstleister-Liste als Option nur für Premium (später).

### 15.12.2026 · Claude · Branch `claude/fotoaufgaben`
- Fotoaufgaben (Paket 2): Pool mit 111 Aufgaben nach Anlass in `photo-tasks.js` (Server-Modul). **Die IDs sind dauerhaft und dürfen nicht geändert werden.** Ohne Auswahl sehen Gäste 12 feste, passende Aufgaben je Event (6 zum Anlass, 6 allgemeine, gleicher Seed = Event-ID).
- Neue Spalte `events.photo_tasks_json` mit `{selected:[ids], custom:[{title,text}]}`. APIs: `GET /api/event/:id/photo-tasks` (Gäste), `GET …/photo-tasks/manage` und `PUT …/photo-tasks` (Veranstalter).
- Neue Seite für Veranstalter `/event/:id/fotoaufgaben` (`photo-tasks.html`, `photo-tasks-admin.js`, `photo-tasks.css`) mit 15 Vorschlägen, „Neue Vorschläge“, allen Aufgaben, eigenen Aufgaben und automatischem Speichern. Im Dashboard verlinkt unter „Gästezugang & QR“.
- `games.js` lädt die Aufgaben vom Server. Die Häkchen werden jetzt pro Aufgaben-ID gespeichert (neuer localStorage-Schlüssel). Alte Häkchen gehen einmalig verloren.
- Fehler behoben: Auf den Seiten Fotoaufgaben und Gästebuch hat `guest-access.js` die Überschrift und den Einleitungstext überschrieben. Das ist jetzt mit `data-keep-text` geschützt.
- Startseite: „über 100 Fotoaufgaben zur Auswahl“ statt „12 Fotoaufgaben“.
- Tests: 55/55 grün. Lokal im Browser geprüft (Desktop und Handy).

### 15.12.2026 · Claude · Branch `claude/paket-a-aufraeumen`
- Geführter Ablauf, Paket A (siehe `Gefuehrter-Ablauf-Vorschlag.md` im Arbeitsordner): Die Seite zur E-Mail-Bestätigung ist neu. Ohne Token heißt es „Schau in dein Postfach“ mit der Adresse und „Neue E-Mail senden“. Mit Token bestätigt ein Klick, danach geht es automatisch weiter zum Dashboard. Fehler behoben: `?required=1` wurde vor dem Auslesen gelöscht.
- Dashboard, erster Besuch: „Willkommen“ statt „Willkommen zurück“, keine Zähler, nur der Assistent. Der doppelte Button `#list-new-event` ist entfernt.
- Assistent: PLZ-Feld entfernt. Dienstleister in der Nähe werden nicht mehr angezeigt (`partner-nearby.js` bleibt für die spätere Premium-Option).
- Seite der Feier: „Uploads x/y“, „MB belegt“ bei Testfotos und den Kurznamen entfernt. Die Buttons „Design-Editor öffnen“, „Fotos ansehen & verwalten“ und „Gästezugang & QR öffnen“ sind raus, Checkliste und Reiter führen dorthin.
- Anrede rund um die Feier auf „ihr“ umgestellt.
- Tests 55/55 grün. Durchlauf als neue Kundin im Browser.

### 15.12.2026 · Claude · Branch `claude/paket-b-extras`
- Geführter Ablauf, Paket B: Die neue Seite `/event/:id/extras` (`extras.html/.js/.css`) bündelt Gästebuch, Fotoaufgaben und Videogrüße mit echten Schaltern. Jede Änderung wird sofort gespeichert. Die Videogrüße erscheinen nur, wenn `VIDEO_GREETINGS_ENABLED=1` gesetzt ist.
- Neue Spalten in `events`: `guestbook_enabled` und `photo_tasks_enabled` (Standard 1), `extras_saved` (Standard 0). Neue API: `GET/PATCH /api/event/:id/extras`. Ausgeschaltete Extras liefern Gästen 404 und verschwinden als Kachel im Album. Der Veranstalter sieht sie weiterhin.
- Die Checkliste wird zum „Fahrplan“ mit sechs Stationen und der Zeile „Als Nächstes“: Feier anlegen, Karte & QR-Code, Extras, Selbst ausprobieren, Paket buchen, Am Tag & danach (Live-Diashow und Fotos, sobald die Feier begonnen hat).
- Der Link „Fotoaufgaben auswählen“ in den Pop-ups ist ersetzt durch „Extras für eure Gäste“. Die Aufgabenauswahl führt zurück zu den Extras, wenn man von dort kommt.
- Tests 56/56 grün (neuer Test für die Extras). Durchlauf im Browser am Desktop und mobil.

### 15.12.2026 · Claude · Branch `claude/paket-c-seiten`
- Geführter Ablauf, Paket C: Die Reiter einer Feier öffnen kein Pop-up mehr. Übersicht, Fotos, Gästezugang & QR und Einstellungen erscheinen direkt unter den Reitern. Der Bereich steht in der Adresse (`?event=…&bereich=fotos|qr|einstellungen`) und bleibt beim Neuladen erhalten. Die Fotoverwaltung öffnet im Bereich „Fotos“ direkt mit.
- Einstellungen neu: „Fotos vorher prüfen“ ist ein echter Schalter, dazu „Datum der Feier“ und „Gästelink erneuern“ mit Erklärung. Die Schalter für Gästebuch-Freigabe und Videogrußbox sind entfernt (stehen in den Extras), dort steht jetzt ein Hinweis mit Link.
- Fotos-Bereich: Galerie, Live-Diashow, Gästebuch lesen, Alle Fotos herunterladen. Die Videogrüße sind ein sichtbarer Abschnitt statt einer zugeklappten Box (`videoCount` neu in `/api/events`). Die doppelten Buttons „Gästebuch ansehen/verwalten“ und „Fotos verwalten“ sind entfernt.
- Tests 56/56 grün. Durchlauf im Browser am Desktop und mobil.
- Nachtrag (Wunsch Matthias): Die Fotoaufgaben-Seite hat oben „← Zurück“ und unten „✓ Fertig – zurück zu den Extras“, beides führt zu den Extras. Erledigte Stationen im Fahrplan sind nicht mehr durchgestrichen. Sie haben jetzt einen kleinen Button („Datum ändern“, „Design ändern“, „Extras ändern“, „Nochmal testen“). Die Haken setzt das System anhand echter Aktionen, deshalb gibt es kein manuelles Enthaken.

### 15.12.2026 · Claude · Branch `claude/fahrplan-paket-button`
- Fehler behoben: Bei der Station „Paket buchen“ fehlte der Button. Der Fahrplan wird gebaut, bevor der Bereich „Paket & Buchung“ existiert (`finalsnap:event-rendered` kommt vor `card.append(chooser)`). Jetzt sucht „Paket ansehen“ den Bereich erst beim Klick, klappt ihn auf und springt hin. Der Buchungstext verweist nicht mehr auf den entfernten Button „Fotos verwalten“.

### 15.12.2026 · ChatGPT · Branch `codex/bestaetigung-fotospeicher`
- Auf Matthias’ Auftrag die Bestellbestätigung für zukünftige Feiern korrigiert. HTML, Klartext und Leistungstext verwenden das gebuchte Kontingent. Originalauflösung, GPS-Entfernung und kleinere Galerieversionen sind erklärt.
- Testzahlung und Vorabtest getrennt. Checkout-Test ergänzt. Acht lokale Kombinationen von Datum, Zahlungsmodus und Speicherlimit geprüft. Freigabe für Merge und Deploy nach erfolgreichen Tests erteilt.
- Die Bestellmail enthält zusätzlich die einseitige FinalSnap-Checkliste für Veranstalter mit DJ-Ansage, QR-Tipps und Hinweisen zur Trauung. Der Versandtest vergleicht den Anhang mit der PDF-Datei.
- Nachtrag auf Matthias’ Wunsch (codex/checkliste-design): PDF mit Original-Logo, violettem Blitz, fliederfarbenem Hintergrund und gelben Akzenten. Alle 56 Tests bestanden.
- Matthias wünscht einen persönlichen Einstieg in der Bestellmail (codex/persoenlicher-gruss). Gruß, gemeinsames erstes Foto und Hinweis auf die PDF stehen vor den Buchungsdetails in HTML und Klartext.

### 16.12.2026 · Claude · Branch `claude/gaesteseite-neu`
- Fehler (Hinweis Matthias): Der Name ließ sich nicht ändern. Bei „Eigenes Design“ war das Namensfeld des Editors ausgeblendet, sonst gab es keins. Neu: „Name im Album“ auf der Extras-Seite (`PATCH /extras {title}`, bis 3 Zeilen, setzt `design.title`, `titleCustom` und `events.title`) und Schritt 4 „Name auf der Gästeseite“ im Editor-Modus „Eigenes Design“. Speichern im Editor aktualisiert jetzt auch `events.title`. Ein leeres Editorfeld überschreibt keinen Namen aus den Extras.
- Gästeseite neu: Glas-Karten für Willkommen und Galeriekopf, farbiges Leuchten im Hintergrund, Motto-Zeile kleiner unter dem Namen. Die Galerie ist jetzt eine zentrierte Fotowand mit Rahmen in drei Stilen: `polaroid` (Standard), `gallery` (dunkler Rahmen mit Passepartout), `none`. Die leichte Neigung hängt an der Foto-ID.
- Hintergrundfoto: `GET/POST/DELETE /api/event/:id/design-background` (Feld `background`, max. 8 MB, gespeichert wie das Titelmotiv). Es liegt mit 42 % Deckkraft hinter Upload- und Galerie-Seite. `publicDesign` liefert `hasBackground`, `frame` und `titleCustom`.
- Die Einblend-Animation auf `.fs-welcome` ist entfernt, weil der Inhalt zusammen mit `backdrop-filter` blass blieb.
- Tests 57/57 grün (neuer Test für Name, Rahmen und Hintergrund). Durchlauf im Browser am Desktop und mobil.

### 16.12.2026 · Claude · Branch `claude/vertrauen-texte` (Paket D aus dem Testbericht)
- Neuer Schalter in den Extras: „Gäste sehen alle Fotos“ (`events.guests_see_all`, Standard aus). `PATCH /extras {sharedGallery}`. Ist er an, liefern Galerie, Fotodateien und ZIP den Gästen alle freigegebenen Fotos. `info.sharedGallery` steuert die Texte der Gästeseite.
- Startseite, FAQ, Kartentexte und Fotoaufgaben-Seite versprechen keine gemeinsame Galerie mehr, die es nicht gibt. Der Satz „über 100 Vorschläge“ für einen einzelnen Anlass ist korrigiert, gezählt sind 111 insgesamt.
- Der Tischkarten-Editor übernimmt den beim Anlegen eingetragenen Namen, statt „Musterveranstaltung“ zu zeigen.
- Den Testfoto-Hinweis sehen nur noch Gastgeber, Gäste nicht mehr.
- Album-Adressen ohne Token, unbekannte Alben und abgelaufene Alben zeigen im Browser eine freundliche Seite statt JSON (`friendlyPage`). Die API antwortet weiter mit JSON, unbekannte Alben jetzt mit 404 statt „abgelaufen“.
- Ein ZIP ohne Fotos zeigt eine freundliche Seite, und der ZIP-Button bleibt ausgeblendet, solange es keine Fotos gibt.
- Registrieren mit einer vorhandenen E-Mail nennt jetzt den Grund. Das Passwortfeld zeigt beim Registrieren „Mindestens 12 Zeichen“.
- Tests 58/58 (neu: gemeinsame Galerie und freundliche Seiten).

### 16.12.2026 · Claude · Branch `claude/mobil-checkout-video` (Paket E aus dem Testbericht)
- Checkout: Die Texte der Einwilligungs-Checkboxen stehen jetzt in einem `span`. Vorher wurden die einzelnen Textstücke als Flex-Elemente auf schmalen Handys auseinandergerissen. Neu ist die Leiste „Album freischalten · 49,90 € einmalig“ mit „Jetzt buchen“ oben in der Übersicht, solange nicht gebucht ist. Sie öffnet „Paket & Buchung“.
- Meta-Einwilligung auf der Startseite: kompakte, dunkle und gut lesbare Leiste (`.fs-consent`) mit zwei gleichwertigen Buttons statt eines großen weißen Kastens. Der Wortlaut ist unverändert.
- Diashow mobil: Die alte Regel `.slideshow-back {position:fixed}` hat die Zurück-Links übereinandergelegt. Jetzt sind es zwei saubere Reihen, der Tipp steht darunter.
- Anlege-Assistent: Nach „Weiter“ oder „Zurück“ scrollt die Seite zur Schrittanzeige. Die Legend ist als normale Überschrift gesetzt (`float`).
- Dashboard: Die Kennzahlen sind bis zum Laden ausgeblendet, „0 Veranstaltungen“ blitzt nicht mehr auf.
- Videogruß-Seite neu im Album-Look (`fs-design.css`): Name, Farbe, Titelbild und Hintergrund der Feier. Vorher stand ein unstylter Inline-Block auf `style.css`. Alle IDs für `video-grussbox.js` sind unverändert.
- Tests 58/58. Mobil (375 px) im Browser geprüft.

### 16.12.2026 · Claude · Branch `claude/videogruesse-bewerben`
- Videogrüße werden beworben: Kachel „Videogrüße“ im Bereich „Alles drin“, eine Zeile in der Vergleichstabelle, ein Punkt in der Paketliste der Startseite und im Text der Anmeldeseite.
- Die Kachel „Dienstleister in eurer Nähe“ ist von der Startseite entfernt. Die Funktion ist im Dashboard nicht mehr sichtbar (später nur als Premium-Opt-in) und wäre sonst ein leeres Versprechen.
- „prüft ihr neue Fotos, bevor alle Gäste sie sehen“ heißt jetzt „bevor sie im Album erscheinen“, passend zur standardmäßig privaten Gästegalerie.

### 18.12.2026 · Claude · Branch `claude/startseite-registrierungen`
- Startseite auf Registrierungen ausgerichtet (Anzeigen-Traffic, 0 Registrierungen bei 120 Aufrufen): Haupt-Button „25 Fotos kostenlos testen“ mit „Keine Zahlungsdaten nötig“, eigener Abschnitt Videogrüße, Gründer-Abschnitt weiter oben mit Platz für Matthias’ Porträt (`/landing-img/matthias.webp`, bis dahin Initialen), FAQ „Zahlungsdaten zum Testen?“.
- Meta-Einwilligung auf dem Handy als schmale Leiste, Details aufklappbar.
- Neue Alben starten als gemeinsames Album mit eingeschalteten Videogrüßen (`guests_see_all=1`, `video_greetings_enabled=1` beim Anlegen; abschaltbar in den Extras). Bestehende Alben unverändert.
- Meta Pixel: neue Datei `public/meta-pixel.js`. Mit Einwilligung (`fs_meta_v1=yes`) feuern `CompleteRegistration` nach dem Anlegen des Kontos und `InitiateCheckout` vor der Weiterleitung zu Stripe. CSP für `/register` und `/dashboard` entsprechend erweitert, Datenschutzhinweis ergänzt.
- Preis und 90 Tage unverändert. 58/58 Tests grün.

### 18.12.2026 · Claude · Branch `claude/p1-gast-checkout`
- Gastvorschau: „Als Gast testen“ und die Handy-Vorschau im Dashboard öffnen die Gästeseite mit `?ansicht=gast`. `guest-access.js` zeigt dann die Gästetexte statt der Veranstaltertexte (gelbe Leiste „Vorschau“), blendet Testkontingent und Moderationsknöpfe im Gästebuch aus.
- Buchung auf dem Handy: große, umrandete Häkchen-Felder, Preis groß, Kauf-Button breit und hoch, Empfehlungs-Code eingeklappt, Überschrift „Paket & Buchung · Album buchen für …“.
- Gästelink im Assistenten: Hinweis, dass der fertige Link einen Sicherheitscode enthält (der Kurzname allein öffnet das Album nicht).
- 58/58 Tests grün.

### 19.12.2026 · Claude · Branch `claude/erklaervideo-oben`
- Erklärvideo direkt unter die Vertrauensleiste verschoben (Wunsch Matthias), auf dem Handy Überschrift → Video → Text → Button „25 Fotos kostenlos testen“. Hero-Link „Erklärvideo ansehen (43 Sek.)“ springt zu `#video`. 58/58 Tests grün.

### 19.12.2026 · Claude · Branch `claude/startseite-bewegung`
- Einstieg: Erklärvideo statt Bild. Stummer 12-Sekunden-Ausschnitt (`animations/finalsnap-erklaervideo-teaser.mp4`, 0,7 MB, in die Whitelist eingetragen) läuft automatisch im Handy-Rahmen, Button „Ganzes Video mit Ton“ lädt das volle Video. Separater Videoabschnitt entfernt.
- Bewegung (landing.js/landing.css): Einblenden beim Scrollen, Karten nacheinander, sanftes Mitlaufen von Bildern und Überschriften, schwebende Hinweis-Kärtchen, Glanz auf dem Haupt-Button, Reaktion auf Tippen/Hover. Alles aus bei `prefers-reduced-motion`.
- 58/58 Tests grün.

### 19.12.2026 · Claude · Branch `claude/gaeste-erinnerungen`
- Foto-Erinnerungen für Gäste ohne Konto (Wunsch Matthias): Web-Push über `web-push` (neue Abhängigkeit). Server: `guest-reminders.js`, Routen `GET/POST/DELETE /api/event/:id/reminders` (Gast-Token wie überall), Tabellen `push_subscriptions` und `app_settings`. VAPID-Schlüssel kommen aus `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` oder werden beim ersten Aufruf erzeugt und in der Datenbank gespeichert (nicht wechseln, sonst sind alle Abos ungültig). Nur echte Push-Dienste (Google, Apple, Mozilla, Microsoft) als Ziel erlaubt.
- Zeitplan (Berlin): am Veranstaltungstag 13–02 Uhr unregelmäßig alle 50–110 Min., höchstens 5; Folgetag 10:30–12 Uhr; drei Tage später 18–20 Uhr; danach wird das Abo gelöscht. Timer läuft minütlich im Server.
- Album als App: `/event/:id/manifest.webmanifest` (mit Gast-Link als Start-URL), `/sw.js` (nur Push, kein Cache), App-Icons. Karte im Album (`public/guest-reminders-client.js`): Android „Erinnerungen erlauben“ + „Album als App speichern“, iPhone Anleitung „Zum Home-Bildschirm“ (Push auf dem iPhone nur aus der Home-Bildschirm-App). Solange das Album offen ist: kleine Erinnerung alle 15–27 Min. ohne Upload und beim Zurückkehren nach 20 Min.
- Datenschutz um Abschnitt „Foto-Erinnerungen per Push-Nachricht“ ergänzt.
- 63/63 Tests grün (neu: `test/guest-reminders.test.js`). Lokal mit Chrome (Android- und iPhone-Ansicht) geprüft; echte Zustellung nur auf einem Handy testbar.

### 19.12.2026 · Claude · Branch `claude/hero-ganzes-video`
- Wunsch Matthias: oben das ganze Erklärvideo statt des 12-Sekunden-Ausschnitts. Neue Web-Fassung `animations/finalsnap-erklaervideo-web.mp4` (43 Sek., 480 px breit, mit Ton, ≈ 2,4 MB; erzeugt mit `ffmpeg -i finalsnap-erklaervideo.mp4 -vf "scale=480:-2,fps=30" -c:v libx264 -profile:v main -pix_fmt yuv420p -crf 32 -preset slow -c:a aac -b:a 64k -ac 1 -movflags +faststart`), in die Whitelist eingetragen. Startet stumm (Browser erlauben Autoplay nur ohne Ton) und in Schleife; Button „Mit Ton von vorn ansehen“ schaltet Ton und Steuerung ein und springt an den Anfang. Der Ausschnitt `-teaser.mp4` wird nicht mehr verwendet.

### 19.12.2026 · Claude · Branch `claude/verbesserungsbrief`
- Verbesserungsbrief von Matthias gegen den Stand geprüft. Schon erledigt waren: Test-Button vor dem Preis, Gästeansicht ohne Veranstalter-Texte (`?ansicht=gast`), keine Kurz-URL `/e/…` mehr, Kauf-Leiste „Album freischalten“, Checkbox mobil, freundliche ZIP-Seite bei 0 Fotos, klare Meldung bei schon registrierter E-Mail, CompleteRegistration/InitiateCheckout.
- Neu: Hero und Einwilligungsleiste mobil (Leiste unten bündig, kompakter, „Details“ in der Zeile; kleine Handys bis 720 px Höhe mit kleinerer Überschrift) – bei 375×667 sind Überschrift, Test-Button und Preis über der Leiste sichtbar. Beispielzahlen „312 Fotos von 48 Gästen“ ersetzt, Handy-Attrappe als „Beispiel“ gekennzeichnet.
- ZIP-Download: Gäste bekommen nur noch ihre eigenen Uploads, auch bei gemeinsamer Galerie (Test ergänzt). Stripe-Checkout nennt den Albumnamen („Album „…“ freischalten“, Test ergänzt). Tischkarten-Editor füllt den Albumnamen vor, wenn kein eigener Titel gespeichert ist.
- Meta-Ereignis `Purchase` (Wert aus der Zahlung, EUR) auf `/success`, einmal pro Checkout-Sitzung; `/api/checkout/:id` liefert dafür `amountCents`, `/success` bekommt die Meta-CSP.

### 19.12.2026 · Claude · Branch `claude/partnerprogramm`
- Partner-Ablauf komplett getestet (Anmeldung → Freigabe → Paar über `?ref` → 44,90 € → Stripe-Webhook → Provision). Kernablauf funktionierte; es fehlten Auszahlung, Mails an Partner und Schutz gegen Eigen-Empfehlung.
- Neu: Auszahlungen verbuchen in `/ops/partners` (fällig 14 Tage nach Zahlung, Buchungsliste, Hinweis bei Erstattung nach Auszahlung), Eingangsbestätigung für Partner, Buchungs-Mail an Partner, Dankes-Mail bei Auszahlung, Textvorlage in der Freischalt-Mail, eigener Code nicht einlösbar, „Empfohlen von …“-Leiste auf Startseite und Registrierung (`partner-ref.js`, in Whitelist).
- Partnerseite `/partner/anmelden` überarbeitet: Nutzen für Paare zuerst, „So läuft es ab“, FAQ. „Provision“ in Texten → „Dankeschön“. Betrag (10 €) unverändert.
- 64/64 Tests grün (neu: `test/partner-journey.test.js`).
- Modellwechsel (Entscheidung Matthias 19.12.2026, „keine Verdienplattform“): keine Geld-Provision, keine Auszahlungen mehr. Partner-Code = 10 € Rabatt (39,90 €) nur aufs erste bezahlte Album eines Kontos, auch für den Partner selbst. Je 3 Empfehlungen ein Gratis-Album, freizuschalten in `/ops/partners` (Tabelle `partner_rewards`). Texte auf Partnerseiten und Startseite angepasst. 64/64 Tests grün.
- Textprüfung nach Livegang (Wunsch Matthias): Datenschutz (keine Provision mehr), Code-Box im Dashboard, Empfohlen-von-Leiste, Freischalt-Mail und Startseiten-FAQ sagen jetzt „10 € aufs erste Album“; Partnerverwaltung erklärt das Gratis-Album. Code wird bei Konten mit bereits bezahltem Album nicht mehr übernommen. 64/64 Tests grün.

### 19.12.2026 – Claude – iPhone-HEIC-Uploads (Branch `claude/iphone-heic-upload`)
- Fehler auf einer laufenden Feier: iPhone-Gäste konnten keine Fotos aus der Galerie hochladen. Ursache: iOS schickt HEIC (HEVC), die vorkompilierte sharp-Version hat keinen HEVC-Decoder („Support for this compression format has not been built in: HEVC“). Nicht durch die Änderungen vom 19.12. verursacht.
- Fix: `photo-processing.js` dekodiert HEIC/HEVC mit `heic-decode` (libheif-js, WebAssembly) und erzeugt daraus Anzeige- und Vorschau-JPEG. Original bleibt HEIC (GPS entfernt).
- Test mit echter HEIC-Datei nur bei gesetztem `FINALSNAP_HEIC_SAMPLE` (Beispieldatei nicht im Repo). 64/64 grün, 1 übersprungen.
- Workaround bis Livegang: im iPhone-Fotoauswahlfenster „Optionen“ › „Kompatibelster“ oder „Foto aufnehmen“ nutzen.

### 20.12.2026 · Claude · Branch `claude/album-teilen`
- Neu: **Album mit Gastgebern teilen.** Im Dashboard unter „Fotos“ erstellt der Besitzer einen Album-Link (`/album/:id?key=…`, Spalte `events.share_token`). Wer den Link hat, sieht alle freigegebenen Fotos, alle Videogrüße und die freigegebenen Gästebucheinträge und lädt alles als ZIP (`Fotos/`, `Videogruesse/`, `Gaestebuch.txt`). Nur lesen, kein Verwalten.
- Gäste sehen weiterhin nur ihre eigenen Fotos; der Gästelink öffnet die Gastgeber-Ansicht nicht. Neuer Link macht den alten ungültig, „Link zurückziehen“ sperrt ihn sofort, mit Ablauf des Albums gilt er nicht mehr. `noindex`.
- Routen: `GET/POST/DELETE /api/event/:id/share-link`, `GET /album/:id`, `GET /api/album/:id`, `…/photos/:photoId`, `…/videos/:videoId`, `…/download`. Foto- und Videoausgabe in `sendPhoto()`/`streamVideo()` zusammengefasst. Neue Dateien `public/share.html`, `public/share.js` (Whitelist ergänzt).
- Test `test/album-share.test.js`. `npm test` grün.

### 20.12.2026 · Claude · Branch `claude/fotos-haengen`
- Fehler: Nach dem Öffnen der Galerie mit 129 Fotos luden keine Fotos mehr, `/ready` meldete 503. Ursache: Bricht der Browser einen Bildabruf ab, blieb der Stream aus dem Object Storage offen und hielt seine Verbindung fest. Nach ~50 solchen Abbrüchen war der Verbindungs-Pool des S3-Clients voll und jeder weitere Abruf (auch Uploads) hing.
- Fix: `sendPhoto()` schließt den Speicher-Stream, sobald die Antwort abbricht. S3-Client mit `socketTimeout` 60 s, `connectionTimeout` 5 s und 100 Verbindungen. ZIP-Downloads (`zipFromStorage()`) öffnen die Dateien nacheinander statt alle auf einmal und schließen bei Abbruch alles.
- Dashboard: „Album mit Gastgebern teilen“ steht jetzt direkt unter den Foto-Knöpfen (vorher unter den Videogrüßen).
- Test in `test/album-share.test.js` ergänzt. `npm test` grün.

### 20.12.2026 · Claude · Branch `claude/datenschutz-hinweis`
- Datenschutzseite: interner Hinweis „Noch offen sind insbesondere …“ am Ende von Abschnitt 8 entfernt (auf Wunsch von Matthias). Sonst keine Textänderung.

### 21.12.2026 · Claude · Branch `claude/social-trust`
- Startseite: neuer Abschnitt „Eure Erfahrungen“ (`#erfahrungen`) vor dem Preis, mit dem vorhandenen eigenen Bewertungsformular (`public/reviews.js`, `/api/reviews`, Freigabe in `/ops/reviews`) und freigegebenen Rückmeldungen. Kein Trustpilot-Skript, nur ein einfacher Link „Auf Trustpilot bewerten“, daher keine Einwilligung nötig. Menüpunkt „Erfahrungen“.
- Kurzlink `/bewerten` leitet auf `/#bewerten` (Formular) – zum Teilen an Paare/Gastgeber für Testimonials.
- Social Media: Instagram und TikTok (@finalsnap.de) als Knöpfe im Footer der Startseite, als Textlinks in den Footern von Partner-, Partner-Anmelde-, Impressum-, Datenschutz-, Bedingungen- und Widerrufsseite. Datenschutz: Absatz zu den Links (keine Einbindung, keine Datenübertragung vor dem Klick).
- Test in `test/platform.test.js` ergänzt. `npm test` grün.
- Offen: Die alte Trustpilot-Ladefunktion in `landing.js` ist ohne Widget wirkungslos und kann später weg.

### 21.12.2026 · Claude · Branch `claude/trustpilot-only`
- Auf Wunsch von Matthias: Abschnitt „Eure Erfahrungen“ mit eigenem Bewertungsformular wieder von der Startseite entfernt (inkl. Menüpunkt und `reviews.js`-Einbindung). Stattdessen nur ein Trustpilot-Symbol als Link neben Instagram und TikTok im Footer. Weiterhin kein Trustpilot-Skript.
- Kurzlink `/bewerten` leitet jetzt direkt auf `https://de.trustpilot.com/evaluate/finalsnap.de`.
- `/api/reviews`, `/ops/reviews` und `public/reviews.js` bleiben unverändert im Code, werden auf der Startseite aber nicht mehr genutzt.
- Test in `test/platform.test.js` angepasst. `npm test` grün.

### 21.12.2026 · Claude · Branch `claude/partner-nur-dienstleister`
- Auf Wunsch von Matthias: Das Partnerprogramm wird ausdrücklich nur für Dienstleister (Unternehmen, Selbstständige, Freiberufler) beworben, nicht für Privatpersonen. Nur Texte, keine Logik geändert.
- Anmeldeseite: Titel/Eyebrow „Partnerprogramm für Dienstleister“, Hinweis „Nur für Dienstleister“ im Kopf, neue FAQ „Wer kann Partner werden?“, Zustimmung „Ich melde mich als Dienstleister an …“. Gratis-Album jetzt „zum Weiterverschenken an ein Paar oder für ein eigenes Event eures Unternehmens“ statt „eigene Feier“; „Ihr spart selbst 10 €“ aus dem Werbetext genommen (Rabatt gilt technisch weiter).
- Startseite (Teaser + Footer-Link) und Verzeichnis (`/partner`) entsprechend angepasst; Freischaltungs-Mail in `partners.js` ohne „eigene Feier“.

### 21.12.2026 · Claude · Branch `claude/album-passwort`
- Anregung von Kollegen (über Matthias): Album-Link für Gastgeber zusätzlich mit Passwort schützen. Jeder neu erstellte Album-Link bekommt ein Passwort (8 Zeichen ohne 0/O/1/I/L, Anzeige `XXXX-XXXX`, Spalte `events.share_password`). Das Dashboard zeigt es unter dem Link mit „Passwort kopieren“ und dem Hinweis, Link und Passwort getrennt zu schicken. „Teilen …“ verschickt nur den Link.
- `/album/:id?key=…` lädt die Seite weiter nur mit dem Link-Schlüssel und fragt dann das Passwort ab (`POST /api/album/:id/unlock`, 10 Fehlversuche je 15 Min.). Danach ein httpOnly-Cookie `finalsnap_album_<hash>` (max. 30 Tage, bis Albumende); ohne Cookie liefern `/api/album/…` (Liste, Fotos, Videos, ZIP) 401. Groß-/Kleinschreibung und Bindestrich egal.
- Neuer Link oder Zurückziehen macht Link, Passwort und alle Cookies ungültig. Bereits verschickte Links ohne Passwort (vor diesem Stand) bleiben gültig; das Dashboard bietet dort „Neuen Link mit Passwort“ an.
- Test in `test/album-share.test.js` ergänzt. `npm test` grün (66 bestanden, 1 übersprungen).

### 21.12.2026 · Claude · Branch `claude/gaeste-link-sichern`
- Anlass: Gäste vom Wochenende fragten, wie sie nachträglich Fotos hochladen können (QR-Code nicht mehr zur Hand). Der Gästelink `/event/<id>?token=…` bleibt gültig, solange das Album offen ist; es fehlte nur ein Weg, ihn wiederzufinden.
- Gästeseite (`guest-experience.js`): Karte „Morgen noch Fotos hochladen?“ direkt unter „Fotos teilen“ (auch im Album unter den Kacheln) mit „Event-Link sichern“ (Teilen-Menü des Handys, sonst Kopieren) und „Link kopieren“. Im Danke-Moment nach dem Upload ein hervorgehobener Kasten „Du hast morgen noch mehr Fotos?“. Danach kompakt „Link gesichert“ (localStorage `fs-link-saved-<id>`). Nicht für Veranstalter (außer in der Gastvorschau) und nicht in der Downloadphase.
- `guest-access.js` merkt sich die Feier im Browser (`finalsnap_recent_events`, max. 5, bis Albumende). `landing.js` zeigt auf finalsnap.de oben „Zuletzt besuchte Feier“ mit „Weitere Fotos hochladen“. Nur auf dem Gerät, nichts geht an den Server.
- Dashboard (`event-journey.js`): Box „Gästelink verschicken“ mit fertiger, änderbarer Nachricht („Habt ihr noch Fotos von gestern …“), „Per WhatsApp senden“ (wa.me), „Teilen …“, „Text kopieren“. Im Bereich „Gästezugang & QR“ immer, in der Übersicht ab Beginn der Feier ganz oben.
- Home-Bildschirm-Karte (`guest-reminders-client.js`) unverändert als freiwillige Zusatzoption. `npm test` grün (66 bestanden, 1 übersprungen); Gästeseite, Danke-Moment, Startseite und Dashboard lokal im Headless-Chrome geprüft.

### 21.12.2026 · Claude · Branch `claude/betreiber-info-mails`
- Wunsch von Matthias: Mail bei neuer Registrierung und bei eingegangener Zahlung, mit kleiner Übersicht. Neues Modul `owner-notifications.js`, angebunden in `POST /api/auth/register` und in `fulfill()` (nur beim echten Wechsel auf „bezahlt“, doppelte Webhooks lösen keine zweite Mail aus).
- Inhalt: Registrierung = E-Mail des Kontos, Zeitpunkt, Zähler heute/Monat/gesamt. Zahlung = Betrag, Album (Name + Kurzname), Datum der Feier, Kunden-E-Mail, Zähler und Summen heute/Monat/gesamt (Europe/Berlin). Keine Passwörter oder Zahlungsdetails.
- Empfänger `OWNER_NOTIFY_EMAIL`, sonst `PAYMENT_ALERT_EMAIL` (live: info@finalsnap.de). Abschalten mit `OWNER_NOTIFICATIONS=0`. Gratis-Freischaltungen (Partner-Gratisalbum) lösen keine Zahlungs-Mail aus.
- Test `test/owner-notifications.test.js`. `npm test` grün.

### 21.12.2026 – Claude – iPhone-Uploads scheitern weiter (Branch `claude/iphone-upload-speicher`)
- Gast meldet trotz HEIC-Fix (PR 48) weiter Fehler beim iPhone-Upload. Messung: HEIC-Dekodierung mit libheif-js braucht bei 24-MP-Fotos (Standard ab iPhone 15) ca. 450 MB RAM, 12 MP ca. 300 MB; ein 24-MP-JPEG nur ca. 170 MB. Render Starter hat 512 MB → Dienst läuft voll bzw. wird neu gestartet.
- Fix: `public/upload.js` fordert auf iPhone/iPad nur JPEG/PNG/WebP an, Safari wandelt HEIC dann selbst in JPEG um (volle Auflösung, Aufnahmedatum bleibt). Server: HEIC-Dekodierung nie parallel, Vorschaubild aus dem Anzeigebild.
- Alternativ/zusätzlich: Render-Plan auf Standard (2 GB) heben.

### 21.12.2026 abends – Claude – „Unexpected end of form“ auf dem iPhone (Branch `claude/iphone-upload-leerer-body`)
- Gast (Safari aus WhatsApp, Album Marcel & Hans) bekam nach PR 58: „0 Fotos hochgeladen, 2 konnten nicht hochgeladen werden: Unexpected end of form“. Ursache: Safari-26.5-Regression (WebKit-Bug 319985): Dateien aus der Fotoauswahl bzw. aus IndexedDB werden teils mit leerem Inhalt gesendet, v. a. wenn ein Service Worker die Seite steuert.
- Fix: `public/upload.js` kopiert jedes Foto direkt nach der Auswahl und vor jedem Senden in den Arbeitsspeicher (`new Blob([await file.arrayBuffer()])`), Dateiname wird mitgegeben. `guest-reminders-client.js` registriert im iPhone-Safari-Tab keinen Service Worker mehr und entfernt alte (Push geht dort ohnehin nur aus der Home-Bildschirm-App). Server: verständliche Meldung bei unvollständigem Upload und Upload-Fehler jetzt im Log.

### 22.12.2026 · Claude · Branch `claude/partnerbereich`
- Entscheidung Matthias: Guthaben statt „3 Empfehlungen = Gratis-Album“. 10 € Guthaben je bezahlter Buchung mit Partner-Code, ausgegeben über Gutscheine (`GS-XXXX-XXXX`), keine Auszahlung. Partner ändern ihren Eintrag selbst (ohne Freigabe) und lösen selbst ein.
- Neuer Partnerbereich `/partner/konto` (Login über normales Konto mit Partner-E-Mail): Code teilen, QR-Code, Textvorlagen, Guthaben, Gutscheine erstellen/teilen/zurückziehen, Eintrag und Logo bearbeiten, Push freiwillig. Installierbar (eigenes Manifest, Service Worker nur unter `/partner/`, damit Upload-Seiten nicht betroffen sind).
- Gutscheine im selben Feld wie der Partner-Code (Dashboard, Anlegen, `?ref=`). Voll gedeckt → sofort freigeschaltet (offene Stripe-Checkouts werden vorher beendet). `POST /api/events` ist dafür jetzt async.
- Verwaltung: Guthaben-Anzeige, Gutscheinliste, „Guthaben korrigieren“, E-Mail änderbar; alter Endpunkt `/rewards` entfernt.
- Texte angepasst: Partner-Anmeldung, Mails, Datenschutz (Push, Gutscheine). `npm test` grün (68 bestanden, 1 übersprungen); Partnerbereich, Gutschein-Banner und Dashboard-Feld lokal auf Handygröße geprüft.
