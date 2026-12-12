# FinalSnap – Betriebsablauf

Stand: 12. Dezember 2026. FinalSnap ist auf Render Frankfurt live; echte Zahlungen und externer Verkauf bleiben gesperrt.

## Bekannter Betriebsstand

- Deutschland ist eine feste Vorgabe für den Produktivbetrieb. Ein Dienst außerhalb Deutschlands ist dafür nicht freigegeben.
- Der aktive Dienst heißt `finalsnap-deutschland` (`srv-dbkbkmnf3r2c7399hr9g`), läuft in Frankfurt und ist unter `https://finalsnap.de` erreichbar. Er hängt am GitHub-Zweig `codex/germany-storage`; Auto-Deploy ist ausgeschaltet.
- Die aktive Render Persistent Disk ist 10 GB groß und unter `/data` eingehängt. SQLite liegt unter `/data/events.db`; temporäre Uploads liegen unter `/data/staging`.
- Der aktive Prozess meldet den temporären Uploadspeicher und prüft Hetzner Object Storage beim Bereitschaftscheck. Der konfigurierte S3-Endpunkt ist Nürnberg (`nbg1`); die Anwendung verlangt im Produktionsbetrieb SSE-C-Verschlüsselung.
- Ein älterer Ohio-Dienst existiert getrennt. Vor Kundendaten stets prüfen, dass ausschließlich `finalsnap-deutschland` verwendet wird.
- Die tägliche Datenbank- und Fotosicherung ist in `finalsnap-deutschland` aktiv. Nach einem Zeitraum ohne Lauf seit dem 26. November 2026 wurde am 12. Dezember 2026 um 19:33 Uhr MEZ ein erfolgreicher Lauf abgeschlossen: SQLite-Backup-Integritätsprüfung bestanden, 61 Fotoobjekte (23.300.682 Bytes). Die Sicherungslücke vom 27. November bis 11. Dezember bleibt bestehen; ein vollständiger Restore-Test ist noch offen.
- Brevo dokumentiert EU-weite Verarbeitung und Datenspeicherung auch in Belgien; das erfüllt keine strikte Deutschland-only-Vorgabe. GitHub als Quellcode-/Build-Dienst und Stripe für spätere Zahlungen benötigen eine eigene Standortprüfung. Bis zur Klärung ist eine vollständige Deutschland-Zusage für alle Dienste nicht belegt.
- Die App nutzt SQLite und ist auf eine Instanz ausgelegt. Keine zweite Instanz und keine horizontale Skalierung aktivieren, solange die Datenbank nicht umgestellt ist.
- Zahlungen bleiben technisch auf Stripe-Testmodus gesperrt. `STRIPE_TAX_ENABLED=0`; USt.-Rechnungen wurden im Stripe-Testcheckout noch nicht abgenommen.
- Sobald Stripe eine Rechnung zur Zahlung erstellt hat, kann der berechtigte Veranstalter sie im Dashboard über „Rechnung / Zahlungsbeleg öffnen“ abrufen. Der Link wird nur für das eigene Album ausgegeben; Verfügbarkeit und PDF mit ausgewiesener USt. sind im Testcheckout noch abzunehmen.

## Erreichbarkeit und Bereitschaft

- `GET /health` ist der schnelle Liveness-Endpunkt für den Prozess.
- `GET /ready` prüft SQLite, mindestens 100 MiB freien Upload-Speicher und den konfigurierten Fotospeicher. Bei einem Fehler antwortet die App mit HTTP 503, ohne interne Details öffentlich auszugeben.
- Die App prüft alle fünf Minuten den Render-Datenträger, den aus der Fototabelle summierten Hetzner-Speicher und Upload-Fehler der letzten 15 Minuten. Sie warnt, wenn der freie Render-Platz unter dem höheren Wert aus 25 % der Disk und 2,5 GiB liegt, bei 75-%- und 90-%-Schwellen des Hetzner-Fotospeichers sowie bei mindestens fünf fehlgeschlagenen Uploads pro Album oder einer Fehlerquote über 20 %. Upload-Warnungen enthalten nur Album-ID, Fehlerzahl und grobe Kategorien wie Speicher, Dateiformat, Warteschlange oder Zeitüberschreitung, keine Gastdaten oder Fotos; je Album höchstens eine Warnmail pro Stunde. Speicheralarme werden höchstens einmal in 24 Stunden erneut gemeldet. Bei weniger als 2 GiB freiem Render-Platz werden neue Uploads vor dem Empfang der Dateien pausiert. Es sind höchstens zwei Upload-Requests gleichzeitig aktiv, pro Album einer. Meldungen gehen an `PAYMENT_ALERT_EMAIL`.
- Der Hetzner-Wert ist eine App-Schätzung aus aktiven Fotometadaten. Er umfasst keine verwaisten Objekte oder Anbieter-Abrechnung. Hetzner-Kostenwarnungen müssen zusätzlich im Hetzner-Konto eingerichtet werden.
- Die GitHub-Actions-Datei `.github/workflows/finalsnap-availability.yml` im Standardzweig prüft `/health` und `/ready` alle fünf Minuten von außerhalb Render; nach zwei Wiederholungen schlägt der Workflow fehl. Ein geplanter Lauf ist noch nicht verifiziert, und der E-Mail-Empfang bei fehlgeschlagenen Läufen ist nicht bestätigt. Vor Verlass darauf GitHub-Actions-Fehlerbenachrichtigungen im Konto aktivieren und einen Alarmempfang prüfen.
- Bei wiederholtem Fehler zuerst Providerstatus und Runtime-Logs ansehen, dann Datenbank, Upload-Datenträger und Object Storage prüfen. Nicht durch mehrfaches Neustarten versuchen, einen Speicher- oder Datenbankfehler zu beheben.

## Speicherbetrieb

- Jedes bezahlte Album hat derzeit ein technisches Limit von 25 GB im Hetzner-Fotospeicher. Das Limit zählt Originaldateien sowie Anzeige- und Vorschaubilder. Alle Veranstaltungen teilen sich zusätzlich das Provider-Kontingent. Render hält SQLite und vorübergehend Original- und verarbeitete Uploaddateien; die Anwendung begrenzt die parallele Staging-Last und hält mindestens 2 GiB als Uploadreserve frei.
- Im Object-Storage-Betrieb stoppt die App Uploads standardmäßig bei 900 GiB gemeinsam genutzter Fotos. Das lässt Abstand zum 1-TB-Kontingent; es ist keine separate Warnung im Hostinganbieter.
- Bei lokalem Fotospeicher stoppt die App Uploads ebenfalls bei weniger als 2 GiB freiem Speicher. Der Veranstalterbereich zeigt den Foto- und Uploadspeicher getrennt an.
- Originalfotos bleiben in voller Auflösung erhalten. GPS-Standortdaten werden entfernt, Aufnahmedatum und Kamerainformationen bleiben bestehen. Für Galerie und Diashow erzeugt die App zusätzlich JPEG-Anzeigeversionen bis 2.560 Pixel und Vorschaubilder bis 480 Pixel. Das Speicherlimit zählt alle Versionen; auch alle Versionen werden in den Hetzner-Foto-Backups mitgesichert.
- Hetzner Object Storage verschlüsselt Objekte nicht automatisch im Ruhezustand. Der Produktivcode verlangt für S3-Betrieb SSE-C mit `S3_SSE_C_KEY`; der 32-Byte-Schlüssel muss getrennt vom Hosting-Secret gesichert werden. Bei Schlüsselverlust sind die verschlüsselten Fotos nicht wiederherstellbar. Objektmetadaten werden durch SSE-C nicht verschlüsselt.
- Datierte Alben laufen 90 Kalendertage ab Veranstaltungsdatum (Europe/Berlin), ohne zusätzliche Downloadphase. Der Zugriff endet an der Frist; der stündliche Löschlauf und der Startlauf entfernen die Fotos. Undatierte Altalben behalten ihre bisherige Frist. Der tatsächliche Ablauf muss vor Verkauf mit einem Testevent bestätigt werden.
- Ein Hosting-Datenträger oder Object Storage ist kein geprüftes, unabhängiges Backup.

## Sicherungen und Wiederherstellung

Die Sicherung ist am 12. Dezember 2026 wieder angelaufen. Der erste Lauf hat die SQLite-Momentaufnahme heruntergeladen und mit `PRAGMA integrity_check` geprüft sowie 61 Fotoobjekte abgeglichen. Der konkrete Zielentwurf steht in `docs/BACKUP-RESTORE-PLAN.md`; die Aufbewahrung von 30 Tagen für Datenbanksicherungen und höchstens 7 Tagen nach aktiver Fotolöschung wurde bestätigt. Für die Freigabe muss noch erfolgen:

1. Datenbank und Fotos in einer isolierten Umgebung vollständig wiederherstellen und Albumzuordnung sowie Fotozugriff dokumentiert prüfen; danach monatlich sowie vor größeren Datenbankänderungen wiederholen.

Zwischen dem letzten Lauf am 26. November und der Reaktivierung am 12. Dezember wurden keine täglichen Hetzner-Sicherungen erstellt. Die aktuelle Sicherung stellt keinen älteren Stand aus dieser Lücke wieder her. Render-Datenträger-Snapshots sind separat und haben nur sieben Tage Verfügbarkeit.

Render-Cronjobs können nicht auf die Web-Service-Disk zugreifen. Deshalb läuft die tägliche Sicherung innerhalb der einzelnen Web-Service-Instanz. Keine Datenbankdatei im laufenden Betrieb einfach kopieren; SQLite muss konsistent gesichert werden. Ein Rollback der App setzt Datenbankänderungen nicht zurück.

## Deploy und Störungen

Vor jeder Änderung am Live-Dienst Identität des Dienstes, Branch, Region, Umgebungswerte, Datenpfade und letzten erfolgreichen Deploy verifizieren. Vor einem Datenbank- oder Speicherwechsel zuerst Sicherung und Wiederherstellung nachweisen.

Geplante Deploys finden möglichst Montag bis Donnerstag statt. Freitag ab 12 Uhr sowie Samstag und Sonntag werden keine geplanten Deploys durchgeführt. Vor jedem Deploy die interne Übersicht `https://finalsnap.de/ops/events` prüfen: Sie listet Veranstaltungen von heute bis einschließlich der nächsten drei Tage. Während einer Feier wird kein geplantes Update gestartet. Die Übersicht ist ein Hilfsmittel und ersetzt keine Rückfrage bei unklarer Lage oder technische Prüfung; bei Unsicherheit wird der Deploy verschoben.

Nach einem Deploy `/health`, `/ready`, Anmeldung, Eventübersicht und einen kontrollierten Fotozugriff prüfen. Bei Fehlern Logs sichern und zum vorherigen App-Stand zurückkehren; Datenbank und Fotos nicht zurücksetzen oder löschen, solange Ursache und Kompatibilität unklar sind.

Supportfälle mit Event-Kurzname, Zeitpunkt, Gerät/Browser und genauer Fehlermeldung erfassen. Häufige erste Prüfungen:

- **QR-Code oder Gästelink funktioniert nicht:** Eventstatus und Fristen prüfen. Ein erneuerter Gästelink macht bereits gedruckte QR-Codes ungültig.
- **Foto-Upload schlägt fehl:** Verbindung, Dateityp, Dateigröße, Testfoto-Limit, Eventlimit und gemeinsamen Speicher prüfen.
- **Upload-Alarm:** Alarmmail nennt Album-ID und aggregierte Fehlerkategorien. Zeitraum und Ursache in den Runtime-Logs sowie Status von Render und Hetzner prüfen; keine Gast- oder Fotodaten per E-Mail weiterleiten.
- **Foto fehlt:** Veranstalterfreigabe, Uploadstatus und Eventfilter prüfen. Gäste sehen auf ihrem Gerät nur die dort hochgeladenen Fotos; der Veranstalter sieht alle.
- **Ablauf:** Datierte Alben sind nach 90 Tagen vollständig gesperrt und werden beim nächsten Löschlauf entfernt. Eine getrennte Downloadphase gilt nur noch für undatierte Altalben.

## Noch einzurichten

- Tarif, Standort und Datenpfade regelmäßig in den Anbieter-Konten prüfen und dieses Runbook aktuell halten.
- Geplanten GitHub-Actions-Monitor erfolgreich laufen lassen und Fehlerbenachrichtigungen im Betreiberkonto aktivieren und bestätigen.
- Hetzner-Kosten-/Verbrauchswarnungen im Anbieter-Konto konfigurieren; die FinalSnap-App meldet nur ihre erfasste Fotoauslastung und sieht keine Rechnung.
- SQLite- und Foto-Backups an einem unabhängigen Ziel einrichten und Wiederherstellung nachweisen.
- Alarmkontakt, Supportzeiten und Verantwortlichkeit bei Störungen festlegen.

## Prüfung der 90-Tage-Frist (2026-11-02)

`node --test test/retention.test.js` prüft Vorabbuchung, Datumsänderung,
Zahlungsbestätigung, Sommer-/Winterzeit, bestehende datierte Alben sowie Zugriffssperre
und Löschung am Fristende für lokalen und S3-Speicher. Die bestehende Gesamtsuite
hat bereits im unveränderten Ausgangsstand acht Fehler (unter anderem alte
Event-Erstellung ohne das inzwischen erforderliche Veranstaltungsdatum).
Erinnerungsmails vor der Löschung sind noch nicht implementiert.
