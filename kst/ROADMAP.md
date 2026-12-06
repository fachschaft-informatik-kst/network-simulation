# Network Lab — Unterricht am Gymnasium

## Phase 0/1: Stabilität und Projektbedienung (dieser PR)

- Bestehenden FILIUS-Kern, SVG-Editor, Dateicodec und GPL-Lizenz erhalten.
- Konsistente Projektleiste, thematisch geordnete Originalbeispiele, lokale Statusanzeige, Hell/Dunkel, responsive Bedienung.
- Strg/Cmd+S und Strg/Cmd+O, FLS-Drag-and-drop, Schutz vor versehentlichem Projektwechsel.
- CSS-Tokens und lokal eingebettete SVG-Symbole statt zusätzlicher Framework-Abhängigkeiten; Tailwind/shadcn/ui später mit einem gezielten Komponentenpilot evaluieren.
- Ein Test pro Originalbeispiel und zusätzlicher Test für Projektwechsel im selben Tab. Firefox-Absturz aus dem früheren kombinierten Test noch nicht als behoben deklarieren, bis die CI erfolgreich ist.
- Regressionen auf Pull Requests ausführen; keine Veröffentlichung aus PRs.

## Nächste Phasen

| Priorität | Thema | Abnahmekriterium |
| --- | --- | --- |
| P1 | Geräteeigenschaften und Schnellaktionen | IP-Konfiguration, Terminal, Ping, Serverdienste und Paketmonitor direkt erreichbar; bestehende vollständige Bedienung weiterhin verfügbar |
| P1 | Subnetz-Explorer | CIDR, Maske, Netz-/Broadcastadresse und Hostbereich korrekt; /31 und /32 explizit behandeln; Netzzugehörigkeit aus Konfiguration ableiten, nicht aus Kabeln allein |
| P1 | Paketmonitor | Nach Protokoll und Gerät filtern; Paketdetails, tatsächlicher Pfad, Ursache verworfener Pakete; keine erfundenen Simulationsergebnisse |
| P1 | DHCP/DNS | DORA und DNS-Auflösung aus echten Simulatorereignissen erklären; Fehlerfälle und Gegenbeispiele |
| P2 | Unterrichtsaufträge | Vorlagen, abschaltbare Hinweise und lösungsunabhängige Kriterien; Aufgaben-Metadaten separat versionieren, FLS-Kompatibilität erhalten |
| P2 | Serverdienste | Zentraler virtueller Dateiserver mit Rollen, Berechtigungen, Upload/Download; P2P als Kontrast; spätere Dienste separat evaluieren |
| P2 | Cybersecurity | Ausschliesslich isolierte virtuelle Szenarien für MITM, manipulierte Adress-/Namensauflösung, unverschlüsselten Datenverkehr, Firewall und Segmentierung; Erkennung und Schutzmassnahmen; keine realen Netzwerkzugriffe |
| P3 | Weitere Infrastruktur | Virtuelle REST-Dienste, Reverse Proxy, Load Balancing, Datenbank-Client-Server-Konzepte |

### Paketbeobachtung

Der Live-Monitor bietet Filter für Karte, Protokoll, Adresse und Simulationszeit sowie die Auswahl konkreter Frames im vollständigen Mitschnitt. DHCP und DNS werden anhand einzelner beobachteter Nachrichten erklärt. Die zusätzliche Ereignisansicht zeigt aufgezeichnete Schritte nach Paket- oder Frame-ID und gegebenenfalls die vom Simulator gelieferte Verlustursache. Sie rekonstruiert keine unaufgezeichneten Schritte und verbindet Ereignisse nicht automatisch mit Kartenmitschnitten; Begrenzung und Verlust älterer Ereignisse werden angezeigt. Eine vollständige, durchgängig zuordenbare Pfadverfolgung über Simulationsläufe und getrennte Projekte bleibt offen.

## Qualitätsanforderungen

- Funktionsgleichheit mit FILIUS 2.14 als explizite Referenz prüfen; bekannte Einschränkungen bei Modemverbindungen über getrennte Browser und FLS-Roundtrips transparent halten.
- Neue Funktionen mit fachlichen Unit-Tests und echten Browser-Szenarien prüfen.
- Keine Backend-Pflicht, keine Projektdateien an externe Dienste, keine zusätzlichen Laufzeit-CDNs.
- Bedienung per Maus, Tastatur und Touch; Fehler nicht nur durch Farbe darstellen.
- Schweizer Hochdeutsch in neuen Unterrichtstexten, bestehende FILIUS-Bezeichnungen für vorhandene Arbeitsblätter beibehalten.

## Phase 1b: Direkte Netzwerkdienste (separater PR)

Im Standalone-Editor können PC und Notebook direkt über die Geräteeigenschaften Programme installieren, vorhandene Programme mit Wechsel in den Aktionsmodus öffnen, Server beim Simulationsstart aktivieren sowie die vorhandene HTML-Startseite bearbeiten. DHCP verwendet den vorhandenen Konfigurationsdialog. DNS-Einträge, Mailkonten und virtuelle Hosts werden in den bestehenden Programmfenstern konfiguriert. Keine zusätzlichen realen Dienste, HTTPS/SMB oder externe Verbindungen in diesem PR. Neue Tests prüfen FLS-Roundtrip und HTTP-Abruf vom virtuellen Client; die CI muss vor dem Merge erfolgreich sein.

## Corporate Design: Bootstrap 5.3.9

Bootstrap is the standard CSS component library for Network Lab. Use its navbar, buttons, form controls, cards, badges, alerts, tables, utility classes and native color modes for new UI. The pinned npm package is bundled by Vite; no runtime CDN is required. React manages interactions; Bootstrap's DOM-manipulating JavaScript plugins are not loaded. Corporate colors use Bootstrap CSS variables and the existing semantic tokens. Retain application-specific CSS for the SVG canvas, pointer gestures, virtual desktop geometry and protocol visualization. Existing program windows are migrated incrementally. The local environment could not resolve registry.npmjs.org; npm ci in GitHub Actions must validate the lockfile and the browser regression suite must pass before publication.

## Guided learning labs

The tutorial picker offers ten labs: LAN from scratch, troubleshooting, routing, DHCP, DNS, HTTP, peer-to-peer transfer, a virtual file service, HTTP confidentiality and firewall filtering. The introductory LAN accepts different valid host addresses and /1–/30 masks. The troubleshooting lab asks learners to observe a failure, formulate a hypothesis and verify a repair, with optional progressive hints. Advanced labs use prepared networks and existing document APIs. Verified steps use simulator results; observation steps require learner confirmation. The confidentiality lab uses isolated virtual ARP manipulation and HTTP interception; it does not simulate TLS. P2P uses Gnutella, not a new central SMB server. The Network Lab SVG asset is reused in the header, tutorial picker, and favicon and is bundled locally by Vite.
