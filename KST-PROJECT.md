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

Geplante URL: https://fachschaft-informatik-kst.github.io/network-simulation/ (noch nicht veröffentlicht).
