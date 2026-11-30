# Network Simulation – KST

Ziel: eine vollwertige, eigenständige FILIUS-Webportierung für den Informatikunterricht, ohne Backend, Login oder Datenbank. **Entwicklungsstand: Initialisierung; noch keine einsatzbereite Simulation.**

## Grundlage

[mdg-filius](https://gitea.mdg-hamburg.de/julian.kiedaisch/mdg-filius), Ausgangsstand `07e59479d85e82650ec3866dd709f4507745e8c4` (22.11.2026). Das Projekt basiert auf FILIUS von Dr. Stefan Freischlad und dem FILIUS-Projekt sowie fili us-ipad. Die Lizenz der Portierung ist GPL-3.0-only; Original-Lizenz, NOTICE und Historie werden beim Import unverändert übernommen. Dieses Projekt ist unabhängig und nicht offiziell mit FILIUS verbunden.

## Abnahmekriterien

- Vollständiger Funktionsumfang einer festgelegten Desktop-Referenzversion, dokumentiert in einer überprüfbaren Funktionsmatrix.
- Originale `.fls`-Projekte lokal öffnen, bearbeiten und speichern; bidirektionale Roundtrip-Tests mit dem Desktopclient, auch für Anwendungen und Dokumentation.
- Netzwerkeditor, Geräte, Protokolle, virtuelle Anwendungen, Datenaustausch und Dokumentationsmodus.
- Lokaler Simulationskern im Web Worker; keine Abhängigkeit von externen Simulationsdiensten.
- GitHub Pages unter `/network-simulation/`; keine Übertragung von Projektdateien an einen Server.
- Browser- und Protokolltests vor Freigabe für den Unterricht.

## Nächster Schritt

Upstream importieren und lokalen Editor mit Node.js 24 prüfen. Der Import soll die originale Git-Historie erhalten. Eine vollständige Funktionsgleichheit ist noch nicht nachgewiesen.

Geplante URL: https://fachschaft-informatik-kst.github.io/network-simulation/ (noch nicht veröffentlicht).
