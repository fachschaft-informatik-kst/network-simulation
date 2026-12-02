// SPDX-License-Identifier: GPL-3.0-only
import { useEffect, useState } from 'react';
import { deviceSheet, type Software, type TopologyView } from '@mdg-filius/doc';
import type { TerminalLine } from '@mdg-filius/protocol';
import type * as Y from 'yjs';
import type { Simulation } from '../simulation/useSimulation.js';
import { commandOutput } from './tutorialEvidence.js';

export function TroubleshootingTutorial({ doc, view, simulation, onSelect, onOpen, onClose }: {
  doc: Y.Doc; view: TopologyView; simulation: Simulation;
  onSelect: (id: string) => void; onOpen: (id: string, program: Software) => void; onClose: () => void;
}) {
  const [step, setStep] = useState(0);
  const [hypothesis, setHypothesis] = useState('');
  const [hints, setHints] = useState(0);
  const [baseline, setBaseline] = useState(0);
  const [visitedDesign, setVisitedDesign] = useState(false);
  const first = view.nodes.find(node => node.name === 'Rechner 1');
  const second = view.nodes.find(node => node.name === 'Rechner 2');
  const sheet = second && deviceSheet(doc, second.id);
  const target = sheet && (sheet.kind === 'pc' || sheet.kind === 'notebook') ? sheet.ipAddress : undefined;
  const topic = first ? `app:${first.id}/terminal` as const : undefined;
  const running = simulation.mode === 'simulation';
  const { watch } = simulation;
  useEffect(() => topic && running ? watch([topic]) : undefined, [topic, running, watch]);
  useEffect(() => {
    if (step === 2 && !running) setVisitedDesign(true);
  }, [step, running]);
  useEffect(() => {
    if (step === 3 && !running) {
      setVisitedDesign(true);
      setStep(2);
    }
  }, [step, running]);
  const lines = (simulation.apps.get(topic ?? '')?.lines ?? []) as readonly TerminalLine[];
  const failed = /0 Paket\(e\) empfangen/.test(commandOutput(lines, 'ping 192.168.10.130'));
  const verified = !!target && /4 Paket\(e\) gesendet, 4 Paket\(e\) empfangen/.test(commandOutput(lines.slice(baseline), `ping ${target}`));
  const hintsText = [
    'Vergleiche IP-Adressen und Netzmasken beider Rechner. Ist für beide das jeweils andere Ziel lokal?',
    'Berechne für beide Rechner die Netzadresse. Prüfe insbesondere, ob die Antwort denselben Weg zurückfindet.',
  ];

  return <section className="kst-tutorial card" aria-label="Geführtes Tutorial" data-lesson="troubleshoot" data-lesson-step={step + 1}>
    <div className="d-flex align-items-center gap-2">
      <span className="badge text-bg-primary">Schritt {step + 1} / 4</span>
      <strong>Warum erreicht der Ping sein Ziel nicht?</strong>
      <button type="button" className="btn-close ms-auto" aria-label="Tutorial beenden" onClick={onClose}/>
    </div>
    {!first || !second || !target ? <div role="alert">Ein benötigter Rechner fehlt oder wurde umbenannt. Starte das Tutorial erneut.</div> : <>
      {step === 0 && <div className="kst-tutorial-copy"><strong>Fehler beobachten</strong><span>Starte die Simulation und führe auf Rechner 1 <code>ping 192.168.10.130</code> aus. Was beobachtest du?</span><small>Ein fehlgeschlagener Ping allein beweist noch nicht, wo der Fehler liegt.</small></div>}
      {step === 1 && <div className="kst-tutorial-copy"><strong>Vermutung festhalten</strong><label>Was könnte die Ursache sein? <textarea className="form-control" value={hypothesis} onChange={event => setHypothesis(event.target.value)} /></label><small>Deine Vermutung wird nicht automatisch bewertet und bleibt nur während dieses Tutorials erhalten.</small></div>}
      {step === 2 && <div className="kst-tutorial-copy"><strong>Untersuchen und reparieren</strong><span>Wechsle in den Entwurf und prüfe die Netzwerkkonfiguration beider Rechner. Repariere die Verbindung auf deine Weise und starte die Simulation erneut.</span><small>Es gibt mehrere mögliche Lösungen. Anschliessend überprüfst du sie mit einem neuen Ping.</small></div>}
      {step === 3 && <div className="kst-tutorial-copy"><strong>Lösung überprüfen</strong><span>Führe auf Rechner 1 einen neuen <code>ping {target}</code> aus.</span><small>Vier tatsächliche Antworten bestätigen die Erreichbarkeit. Vergleiche das Ergebnis mit deiner Vermutung.</small></div>}
      {step >= 1 && step <= 2 && <div>
        <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => setHints(value => value === hintsText.length ? 0 : value + 1)}>{hints === hintsText.length ? 'Hinweise ausblenden' : 'Hinweis anzeigen'}</button>
        {hints > 0 && <ul>{hintsText.slice(0, hints).map(hint => <li key={hint}>{hint}</li>)}</ul>}
      </div>}
      <div className="d-flex flex-wrap gap-2 align-items-center">
        {(step === 0 || step === 3) && running && <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => onOpen(first.id, 'commandPrompt')}>Befehlszeile öffnen</button>}
        {step === 2 && !running && <><button type="button" className="btn btn-sm btn-outline-primary" onClick={() => onSelect(first.id)}>Rechner 1 auswählen</button><button type="button" className="btn btn-sm btn-outline-primary" onClick={() => onSelect(second.id)}>Rechner 2 auswählen</button></>}
        {step === 0 && <button type="button" className="btn btn-sm btn-primary" disabled={!running || !failed} onClick={() => setStep(1)}>Weiter</button>}
        {step === 1 && <button type="button" className="btn btn-sm btn-primary" disabled={!hypothesis.trim()} onClick={() => setStep(2)}>Weiter</button>}
        {step === 2 && <button type="button" className="btn btn-sm btn-primary" disabled={!running || !visitedDesign} onClick={() => { setBaseline(lines.length); setStep(3); }}>Lösung testen</button>}
        {step === 3 && <button type="button" className="btn btn-sm btn-success" disabled={!running || !verified} onClick={onClose}>Tutorial abschliessen</button>}
        {step === 3 && <button type="button" className="btn btn-sm btn-secondary" onClick={() => { setVisitedDesign(false); setStep(2); }}>Zurück zur Reparatur</button>}
        {step === 0 && <small role="status">{!running ? 'Starte die Simulation.' : failed ? 'Fehlgeschlagener Ping beobachtet.' : 'Warte auf den fehlgeschlagenen Ping.'}</small>}
        {step === 3 && <small role="status">{verified && running ? 'Neuer Ping erfolgreich.' : 'Warte auf einen neuen erfolgreichen Ping.'}</small>}
      </div>
    </>}
  </section>;
}
