# FinalSnap – nächste Einrichtungsschritte

Diese Liste trennt Einrichtungsarbeiten in den Anbieter-Konten von den Änderungen im App-Code. Echte Zahlungen bleiben ausgeschaltet; alle Zahlungsprüfungen erfolgen im Stripe-Testmodus.

## 1. Stripe Tax im Testmodus vorbereiten

Das Stripe-Testkonto ist unter dem bestätigten Arbeitskonto eingerichtet; echte Zahlungen bleiben gesperrt.

1. Geschäftsadresse und deutsche Regelbesteuerungsregistrierung sind in Stripe **Testmodus** hinterlegt. Der Eintrag ersetzt keine Registrierung beim Finanzamt und hat `livemode=false`.
2. Die Steuerberechnung wurde für 49,90 € brutto in Gütersloh geprüft: Stripe berechnet 7,97 € enthaltene USt. und lässt den Gesamtpreis bei 49,90 €.
3. Für den Test ist `txcd_10103000` (SaaS, persönliche Nutzung) als vorläufige Produktkategorie vorgesehen. Vor Verkäufen außerhalb Deutschlands muss die steuerliche Einordnung bestätigt und gegebenenfalls angepasst werden.
4. Nach dem Code-Deploy `STRIPE_TAX_ENABLED=1` und `STRIPE_PRODUCT_TAX_CODE=txcd_10103000` ausschließlich im FinalSnap-Testbetrieb setzen. Vorher die endgültige USt-IdNr.-Anzeige auf der Stripe-Rechnung sicherstellen.

Stripe berechnet nur für Orte mit hinterlegter Registrierung Steuern. Die [Stripe-Einrichtungsanleitung](https://docs.stripe.com/tax/set-up) erklärt Geschäftsadresse, Produktsteuer-Code, Registrierungen und Aktivierung. Stripe erläutert auch, dass ein Tax-Registrierungseintrag Stripe über eine bestehende Registrierung informiert, sie aber nicht selbst bei der Behörde vornimmt ([API-Dokumentation](https://docs.stripe.com/api/tax/registrations)).

Wenn diese Kontoeinrichtung erledigt ist, kann im Render-Dienst der Tax-Schalter für Testzahlungen aktiviert werden. Danach sind zwei erfolgreiche Testkäufe nötig: Privatkunde und Geschäftskunde. Beide müssen insgesamt 49,90 € zahlen; bei 19 % inklusiver USt. sollte die Rechnung die Steuer innerhalb dieses Bruttopreises ausweisen. Firmenname, Rechnungsanschrift, angegebene USt-IdNr., Rechnungs-PDF und Link im FinalSnap-Konto mitprüfen.

## 2. Foto- und Datenbank-Backup

Die tägliche Sicherung in den separaten Hetzner-Bucket ist am 12. Dezember 2026 wieder aktiviert worden. Der Lauf um 19:33 Uhr MEZ war erfolgreich: Datenbankintegrität geprüft, 61 Fotoobjekte abgeglichen (23.300.682 Bytes). Der vorherige letzte Lauf war am 26. November; die Zeit vom 27. November bis 11. Dezember ist eine Sicherungslücke.

Offen ist ein vollständiger Wiederherstellungstest in einer isolierten Umgebung: Datenbank und Fotos wiederherstellen sowie Datenbankintegrität, Albumzuordnung und Fotozugriff dokumentieren. Danach monatlich und vor größeren Datenbankänderungen wiederholen. Geheimnisse nicht in Chat oder GitHub einfügen.

Die Fristen sind festgelegt: tägliche Datenbankkopien 30 Tage, Fotokopien höchstens 7 Tage nach normaler Albumlöschung. Hetzner beschreibt [Versionierung](https://docs.hetzner.com/storage/object-storage/howto-protect-objects/protect-versioning/) und [Lifecycle-Regeln](https://docs.hetzner.com/storage/object-storage/howto-protect-objects/manage-lifecycle/). Änderungen an Bucket-Einstellungen können laut Hetzner einige Minuten benötigen, bevor sie greifen.

## 3. Kontrollierte Testbestellung durchführen

Nach Stripe-Tax-Einrichtung:

1. Im FinalSnap-Veranstalterkonto eine Veranstaltung anlegen und als Privatkunde testbestellen.
2. Bei einem Veranstaltungsdatum innerhalb der Widerrufsfrist die beiden getrennten Erklärungen zum vorzeitigen Leistungsbeginn prüfen.
3. Stripe-Testzahlung abschließen. Es darf keine Livezahlung entstehen.
4. Prüfen: Album freigeschaltet, Vertragsbestätigung samt Bedingungen und Widerrufsinformation per E-Mail zugestellt, Rechnung mit Steuerbetrag verfügbar.
5. Den Ablauf anschließend als Geschäftskunde wiederholen und Firmen-/Steuerangaben auf dem Beleg prüfen.
6. Eine Testerstattung und einen Stripe-Teststreitfall durchführen; Status, Alarm und Albumzugang kontrollieren.

Bis diese Prüfungen und der Backup-Wiederherstellungstest bestanden sind, bleibt der öffentliche Verkauf gesperrt. Die Rechtstexte benötigen zusätzlich eine fachkundige Prüfung.

## 4. Alarmierung praktisch abnehmen

1. Im [GitHub-Workflow „FinalSnap availability“](https://github.com/MWFOTO/Hochzeit-fotos/actions/workflows/finalsnap-availability.yml) einmal **Run workflow** starten. In den Actions-Läufen ist derzeit noch kein Lauf aufgezeichnet.
2. Prüfen, dass `/health` und `/ready` beide erfolgreich geprüft werden.
3. Im GitHub-Konto E-Mail-Benachrichtigungen für fehlgeschlagene Workflow-Läufe aktivieren und den Empfang eines Fehlalarms kontrolliert bestätigen.
4. `PAYMENT_ALERT_EMAIL` in Render auf ein überwachtes Postfach setzen und Zustellung für Speicherwarnung, Refund/Streitfall und fehlgeschlagene Sicherung praktisch bestätigen.
5. Zusätzlich Hetzner-Verbrauchs- und Kostenwarnungen im Hetzner-Konto konfigurieren. Die FinalSnap-App kennt nur die von ihr erfassten Fotodaten, nicht Hetzners Abrechnung.
