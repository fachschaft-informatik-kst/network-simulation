// SPDX-License-Identifier: GPL-3.0-only
import { useEffect, useMemo } from 'react';
import { deviceSheet, installedSoftware, type TopologyView } from '@mdg-filius/doc';
import { terminalScreen, type TerminalLine } from '@mdg-filius/protocol';
import type * as Y from 'yjs';
import type { Simulation } from '../simulation/useSimulation.js';

export function ClassroomTutorial({ doc, view, simulation, onSelect, onClose }: {
  doc: Y.Doc; view: TopologyView; simulation: Simulation;
  onSelect: (id: string) => void; onClose: () => void;
}) {
  const hosts = view.nodes.filter(node => node.kind === 'pc' || node.kind === 'notebook').slice(0, 2);
  const [first, second] = hosts;
  const hub = view.nodes.find(node => node.kind === 'networkSwitch');
  const linked = (id: string) => !!hub && view.links.some(link => (link.sourceNode === id && link.targetNode === hub.id) || (link.targetNode === id && link.sourceNode === hub.id));
  const configured = (id: string, ip: string) => {
    const sheet = deviceSheet(doc, id);
    return sheet !== undefined && (sheet.kind === 'pc' || sheet.kind === 'notebook') && !sheet.dhcpClient && sheet.ipAddress === ip && sheet.subnetMask === '255.255.255.0';
  };
  const topic = first ? `app:${first.id}/terminal` as const : undefined;
  const { watch } = simulation;
  useEffect(() => topic && simulation.mode === 'simulation' ? watch([topic]) : undefined, [topic, simulation.mode, watch]);
  const lines = simulation.apps.get(topic ?? '')?.lines as readonly TerminalLine[] | undefined;
  const passed = useMemo(() => {
    const screen = terminalScreen(lines ?? []);
    // Only count the result after the requested command, not an earlier successful ping.
    const index = screen.text.lastIndexOf('ping 192.168.1.20');
    return index >= 0 && /4 Paket\(e\) gesendet, 4 Paket\(e\) empfangen/.test(screen.text.slice(index));
  }, [lines]);

  let step = 1, title = '', instruction = '', why = '', focus: string | undefined;
  if (simulation.mode === 'simulation' && (!first || !second || !hub || !linked(first.id) || !linked(second.id) || !configured(first.id,'192.168.1.10') || !configured(second.id,'192.168.1.20') || !installedSoftware(doc, first.id)?.includes('commandPrompt'))) {
    title = 'Zurück zum Entwurf'; instruction = 'Wechsle zurück in den Entwurfsmodus, um die fehlende Konfiguration zu ergänzen.'; why = 'Im Simulationsmodus kann die Topologie nicht geändert werden.';
  } else if (!first || !second) {
    title = 'Zwei Rechner hinzufügen'; instruction = 'Klicke zweimal auf Rechner oder Notebook in der Gerätepalette. Du kannst sie auch ziehen. Die Einstellungen bleiben geschlossen, bis du ein Gerät auswählst.'; why = 'Rechner sind Endgeräte. Sie senden und empfangen Daten.';
  } else if (!hub) {
    step = 2; title = 'Switch hinzufügen'; instruction = 'Füge einen Switch hinzu. Platziere ihn zwischen den beiden Rechnern.'; why = 'Ein Switch verbindet Geräte in einem lokalen Netzwerk.';
  } else if (!linked(first.id) || !linked(second.id)) {
    step = 3; title = 'Netzwerkkabel verbinden'; instruction = 'Wähle Kabel. Klicke zuerst auf einen Rechner und dann auf den Switch. Wiederhole dies für den zweiten Rechner.'; why = 'Ein Kabel stellt eine physische Verbindung her. Ein Switch leitet Ethernet-Frames weiter.';
  } else if (!configured(first.id,'192.168.1.10')) {
    step = 4; title = 'Ersten Rechner konfigurieren'; instruction = 'Klicke auf den ersten Rechner oder «Rechner auswählen». Folge der Checkliste in den Einstellungen: DHCP aus, IP 192.168.1.10 und Netzmaske 255.255.255.0.'; why = 'Die IP-Adresse identifiziert den Rechner im Netzwerk.'; focus = first.id;
  } else if (!configured(second.id,'192.168.1.20')) {
    step = 5; title = 'Zweiten Rechner konfigurieren'; instruction = 'Wähle den zweiten Rechner. Folge der Checkliste in seinen Einstellungen: DHCP aus, IP 192.168.1.20 und Netzmaske 255.255.255.0.'; why = 'Beide Adressen gehören zum Subnetz 192.168.1.0/24. Ein Router ist hier nicht nötig.'; focus = second.id;
  } else if (!installedSoftware(doc, first.id)?.includes('commandPrompt')) {
    step = 6; title = 'Befehlszeile installieren'; instruction = 'Wähle den ersten Rechner und installiere unter Netzwerkdienste und Programme die Befehlszeile.'; why = 'Mit der Befehlszeile lassen sich Netzwerkverbindungen prüfen.'; focus = first.id;
  } else if (simulation.mode !== 'simulation') {
    step = 7; title = 'Simulation starten'; instruction = 'Klicke oben auf Simulation. Alternativ öffne die Befehlszeile direkt in den Geräteeigenschaften.'; why = 'Jetzt werden die konfigurierten Geräte und Netzwerkprotokolle ausgeführt.'; focus = first.id;
  } else if (!passed) {
    step = 8; title = 'Verbindung mit Ping testen'; instruction = 'Klicke auf den ersten Rechner, wähle «Desktop anzeigen» und öffne die Befehlszeile. Gib ping 192.168.1.20 ein und bestätige mit Enter. Beobachte die farbigen Kabel und Paket-Icons (ARP und ICMP) sowie den Live-Protokollmonitor.'; why = 'ARP ermittelt die MAC-Adresse, ICMP prüft die Erreichbarkeit. Vier Antworten bestätigen die Verbindung.';
  } else {
    step = 9; title = 'Dein erstes Netzwerk funktioniert!'; instruction = 'Vier ICMP-Antworten sind angekommen. Öffne die Paketdetails im Live-Monitor und speichere dein Projekt als .fls.'; why = 'Du hast ein lokales Netz aufgebaut, IP-Adressen vergeben und die Verbindung mit einem echten simulierten Ping überprüft.';
  }
  return <section className="kst-tutorial card" aria-label="Geführtes Tutorial" data-tutorial-step={step}>
    <div className="d-flex align-items-center gap-2">
      <span className="badge text-bg-primary">Schritt {step} / 9</span>
      <strong>{title}</strong>
      <button type="button" className="btn-close ms-auto" aria-label="Tutorial beenden" onClick={onClose}/>
    </div>
    <div className="progress" role="progressbar" aria-label="Tutorial-Fortschritt" aria-valuenow={step} aria-valuemin={0} aria-valuemax={9}><div className="progress-bar" style={{ width: (step / 9 * 100) + '%' }}/></div>
    <div className="kst-tutorial-copy"><span>{instruction}</span><small>{why}</small></div>
    <div className="d-flex gap-2 align-items-center">
      {focus && <button type="button" className="btn btn-sm btn-primary" onClick={() => onSelect(focus!)}>Rechner auswählen</button>}
      {step === 9 && <button type="button" className="btn btn-sm btn-success" onClick={onClose}>Tutorial abschliessen</button>}
      <span className="small text-body-secondary">Der nächste Schritt erscheint automatisch.</span>
    </div>
  </section>;
}
