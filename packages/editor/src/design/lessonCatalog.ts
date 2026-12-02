// SPDX-License-Identifier: GPL-3.0-only
export const LESSONS = [
  { id: 'lan', title: 'Mein erstes Netzwerk', level: 'Grundlagen', minutes: 15, file: null, description: 'Zwei Rechner, Switch, IP-Adressen und Ping selbst aufbauen.' },
  { id: 'troubleshoot', title: 'Warum erreicht der Ping sein Ziel nicht?', level: 'Grundlagen', minutes: 20, file: null, description: 'Ein defektes LAN untersuchen, eine Vermutung festhalten und die Verbindung reparieren.' },
  { id: 'routing', title: 'Zwei Subnetze verbinden', level: 'Grundlagen', minutes: 20, file: 'internetwork_komplett.fls', description: 'Netzmaske, Gateway und Routing über mehrere Netze verstehen.' },
  { id: 'dhcp', title: 'Automatische IP-Konfiguration', level: 'Netzwerkdienste', minutes: 15, file: 'dhcp_test_scenario.fls', description: 'Adressvergabe beobachten und Discover, Offer, Request, ACK untersuchen.' },
  { id: 'dns', title: 'Vom Domainnamen zur IP-Adresse', level: 'Netzwerkdienste', minutes: 20, file: 'email_komplett.fls', description: 'Einen DNS-Eintrag anlegen und auf einem Client auflösen.' },
  { id: 'http', title: 'Meine erste Webseite', level: 'Netzwerkdienste', minutes: 20, file: 'web-pages.fls', description: 'HTML bearbeiten, im Browser aufrufen und HTTP analysieren.' },
  { id: 'p2p', title: 'Dateien im Netzwerk teilen', level: 'Netzwerkdienste', minutes: 20, file: 'email_komplett.fls', description: 'Eine Beispieldatei über Gnutella von einem Peer herunterladen.' },
  { id: 'share', title: 'Zentraler Dateidienst und Rechte', level: 'Netzwerkdienste', minutes: 20, file: null, description: 'Lesen, verweigertes Schreiben und erlaubtes Schreiben über einen virtuellen HTTP-Dateidienst.' },
  { id: 'privacy', title: 'Wer liest meine Daten mit?', level: 'Sicherheit', minutes: 15, file: null, description: 'Isoliertes ARP- und Man-in-the-Middle-Experiment mit realen virtuellen Frames.' },
  { id: 'firewall', title: 'Ein Netzwerk absichern', level: 'Sicherheit', minutes: 25, file: 'email_komplett.fls', description: 'HTTP erlauben, Ping blockieren und die Wirkung der Firewall prüfen.' },
] as const;
export type LessonId = typeof LESSONS[number]['id'];
