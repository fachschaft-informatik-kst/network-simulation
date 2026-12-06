# Network Simulation – KST

Ziel: eine vollwertige, eigenständige FILIUS-Webportierung für den Informatikunterricht, ohne Backend, Login oder Datenbank. **Entwicklungsstand: Upstream importiert; eigenständige Vorschau implementiert, Build und vollständige Funktionsgleichheit noch nicht bestätigt.**

## Grundlage

[mdg-filius](https://gitea.mdg-hamburg.de/julian.kiedaisch/mdg-filius), Ausgangsstand `07e59479d85e82650ec3866dd709f4507745e8c4` (22.11.2026). Das Projekt basiert auf FILIUS von Dr. Stefan Freischlad und dem FILIUS-Projekt sowie filius-ipad. Die Lizenz der Portierung ist GPL-3.0-only; Original-Lizenz, NOTICE und Historie wurden beim Import übernommen. Dieses Projekt ist unabhängig und nicht offiziell mit FILIUS verbunden.

## Abnahmekriterien

- Vollständiger Funktionsumfang einer festgelegten Desktop-Referenzversion, dokumentiert in einer überprüfbaren Funktionsmatrix.
- Originale `.fls`-Projekte lokal öffnen, bearbeiten und speichern; bidirektionale Roundtrip-Tests mit dem Desktopclient, auch für Anwendungen und Dokumentation.
- Netzwerkeditor, Geräte, Protokolle, virtuelle Anwendungen, Datenaustausch und Dokumentationsmodus.
- Lokaler Simulationskern im Web Worker; keine Abhängigkeit von externen Simulationsdiensten.
- GitHub Pages unter `/network-simulation/`; keine Übertragung von Projektdateien an einen Server.
- Browser- und Protokolltests vor Freigabe für den Unterricht.

## Lokaler Build (Node.js 24)

```bash
npm ci
cp kst/standalone.tsx packages/editor/src/main.tsx
npm run dev -w @mdg-filius/editor
```

Für den statischen Build: `npm run build -w @mdg-filius/editor`. Die GitHub Actions prüfen Typen, Protokolle, FLS und einen Browser-Roundtrip. Die lokale Startoberfläche bietet Neu, Öffnen, Speichern, Beispiele und Warnungen. Für GitHub Pages unter Settings → Pages als Source GitHub Actions wählen; dann unter Actions → Build static preview → Run workflow die Option deploy aktivieren. Die Veröffentlichung ist eine Vorschau, keine Freigabe für den Unterricht. Vollständige FLS-Kompatibilität, Simulation und Funktionsgleichheit müssen weiter geprüft werden. Verbindungen zwischen getrennten Browsern bzw. Projekten können ohne Vermittlung nicht vollständig wie der Desktopclient funktionieren.

### Lokale Wiederherstellung

Nach Änderungen legt die Standalone-Version mit kurzer Verzögerung eine Wiederherstellungskopie im lokalen Browser-Speicher (IndexedDB) an. Beim nächsten Öffnen können vorhandene Kopien einzeln wiederhergestellt oder gelöscht werden. Beim Wiederherstellen bleibt die ursprüngliche Kopie erhalten; das geöffnete Projekt gilt als ungespeichert. Der Tutorialfortschritt wird nicht wiederhergestellt.

Die Kopien werden nicht an einen Server übertragen, sind aber für andere Personen mit Zugriff auf dasselbe Browserprofil möglicherweise zugänglich. Sie können durch Browser-Einstellungen, Speicherbereinigung oder einen Ausfall verloren gehen. Eine Kopie ersetzt daher **nicht** das regelmässige Speichern als `.fls`; auch ein gestarteter Download ist noch keine Bestätigung, dass die Datei dauerhaft gespeichert wurde. Ist der lokale Speicher gesperrt oder voll, zeigt die Anwendung eine Warnung. Auf gemeinsam genutzten Geräten sollten Wiederherstellungskopien nach Gebrauch gelöscht werden.

### Lernlabore

Im Einstiegslabor sind die angezeigten IP-Adressen Beispiele: Akzeptiert werden zwei verschiedene gültige Hostadressen im selben Subnetz mit identischer Netzmaske und deaktiviertem DHCP. Für diese Einstiegsaufgabe sind Masken von `/1` bis `/30` vorgesehen; `/31` und `/32` werden hier bewusst nicht behandelt. Der abschliessende Ping verwendet die tatsächlich konfigurierte Zieladresse.

Das Labor «Warum erreicht der Ping sein Ziel nicht?» enthält ein vorbereitetes Netz mit einer fehlerhaften Konfiguration. Die Lernenden beobachten zunächst einen fehlgeschlagenen Ping, halten eine eigene Vermutung fest und können stufenweise Hinweise einblenden. Die Reparatur wird nicht auf einen bestimmten Wert festgelegt; zum Abschluss muss nach der Reparatur ein neuer Ping erfolgreich sein. Die Vermutung und der Tutorialfortschritt werden nicht in der `.fls`-Datei gespeichert.

### Paketmonitor und Simulatorereignisse

Im Aktionsmodus zeigt der Live-Protokollmonitor Frames an Netzwerkkarten. Die Liste lässt sich nach Karte, Protokoll auf beliebiger Schicht, Quell- oder Zieladresse sowie Simulationszeit filtern. Die letzten 100 passenden Beobachtungen sind auswählbar und öffnen den konkreten Frame im vollständigen Datenaustausch. Die Filter ändern weder diesen Mitschnitt noch seinen Textexport. DHCP-Nachrichten und DNS-Anfragen bzw. -Antworten werden einzeln aus ihren tatsächlichen Nutzdaten erläutert; die Liste behauptet nicht, dass beobachtete Nachrichten zu einem abgeschlossenen Austausch gehören.

Unter «Simulatorereignisse und beobachteter Weg» können Ereignisse des aktuellen Simulationslaufs nach Paket- oder Frame-ID betrachtet werden. Sie enthalten protokollierte Schritte, Richtung und gegebenenfalls den technischen Originaltext zu einem Verlust. IDs gelten nur während dieses Laufs und sind nicht automatisch einem Kartenmitschnitt zugeordnet. Ein angezeigter Weg kann unvollständig sein; fehlende Ereignisse belegen weder Zustellung noch Verlust. Die Filter der Kartenliste gelten nicht für die Ereignisansicht. Das Löschen der Datenaustauschtabellen löscht nicht die Simulatorereignisse; diese beginnen mit jedem neuen Simulationslauf neu.

Pro Karte speichert der Simulator höchstens 10'000 Frames und entfernt bei Bedarf die ältesten 1'000. Auch die Simulatorereignisse sind begrenzt; deren Ansicht weist auf bereits entfernte Ereignisse hin. Switches besitzen keine Kartenmitschnitte. Daher dürfen weder die Kartenliste noch die Ereignisansicht als vollständige Aufzeichnung des Netzwerks verstanden werden.

Webversion: https://fachschaft-informatik-kst.github.io/network-simulation/

## Funktionale Regressionstests

GitHub Actions: [Build static preview](https://github.com/fachschaft-informatik-kst/network-simulation/actions). Ein Deployment von main setzt jetzt voraus, dass alle Testgruppen erfolgreich sind.

| Testebene | Abdeckung |
| --- | --- |
| Vitest | core, fls, doc, sim, protocol, editor; Protokolle, Java-Referenzaufzeichnungen, Anwendungen, Dateicodec und Dokumentmodell |
| Playwright – Simulation | Vergleich von Node und Browser für die Beispielprojekte (Modembeispiel ausgenommen), echter Worker, Betriebsmodi, Paketmitschnitt, NAT/Switch-Tabellen und Paketverlust |
| Playwright – Anwendungen | DNS, HTTP, Mail, Echo, Firewall, Gnutella, virtuelle Dateien |
| Playwright – Editor | Geräte, Kabel, Konfiguration, Canvas, Undo/Redo, Dokumentation und Berichte |
| Playwright – Touch | Chromium und emulierte iPad-Ansichten in WebKit; Netzwerkaufbau und Ping |
| Playwright – KST-Standalone | Gebaute statische Seite unter /network-simulation/ in Chromium, Firefox, WebKit: alle Originalbeispiele öffnen, nichtleere FLS exportieren und wieder öffnen (sichtbare Topologie), ungültige Datei abweisen, gerouteter Ping durch NAT, virtueller HTTP-Abruf ohne externe Netzwerkrequests |

Die ursprünglichen Editor-Browsertests verwenden den Upstream-Entwicklungseinstieg mit Test-Hooks; die KST-Tests verwenden dagegen exakt das statische Build-Artefakt. Fehlerberichte, Traces und Screenshots stehen als GitHub-Actions-Artefakte zur Verfügung. Der erste Lauf der erweiterten Tests ist noch nicht als erfolgreich bestätigt.

Die Editor-Tests vergleichen Übersetzungen, Desktop-Programme und Fehlerseiten mit den eingecheckten Java-FILIUS-Referenzdateien in `packages/editor/test/fixtures/java-reference/`. Sie benötigen dafür keinen separaten Java-Checkout; fehlen die Dateien, schlagen die Tests fehl, statt übersprungen zu werden.

### Grenzen

- Die Java-Referenztests vergleichen mit gespeicherten Aufzeichnungen, nicht mit einer bei jedem Build gestarteten aktuellen Desktop-Version.
- Sichtbare Topologie beim FLS-Roundtrip ist keine Garantie, dass alle Anwendungsdaten, Dokumentation und unbekannten Felder verlustfrei sind.
- Modemverbindungen zwischen getrennten Browsern, Dashboard, Anmeldung, serverseitige Speicherung und Kollaboration sind nicht Teil des statischen Betriebs. Sie werden in dieser CI nicht als unterstützt bewertet.
- Browser-Engines und Geräteemulation ersetzen keine Tests auf jedem physischen Gerät. Vollständige Desktop-Funktionsgleichheit erfordert eine versionierte Abnahmematrix und zusätzliche Szenarien.

### Lokal ausführen

```bash
npm ci
npm test -- packages/core packages/fls packages/doc packages/sim packages/protocol packages/editor
npx playwright install chromium firefox webkit
npx playwright test --project=chromium packages/sim/browser/m9.spec.ts packages/editor/browser/simulation.spec.ts
```

Für die Standalone-Tests nach dem Upstream-Browsertest die KST-Startdatei kopieren und bauen (siehe oben). Das Build-Verzeichnis unter dem URL-Pfad `/network-simulation/` auf Port 4173 bereitstellen, dann:

```bash
npx playwright test --config=kst/playwright.config.ts
```
