// SPDX-License-Identifier: GPL-3.0-only
import { useEffect, useMemo, useState } from 'react';
import { captureCards, type TopologyView } from '@mdg-filius/doc';
import type { TraceFrame } from '@mdg-filius/protocol';
import type * as Y from 'yjs';
import type { Simulation } from './useSimulation.js';

const layers = [
  { key: 'application', label: '4 · Anwendung', examples: 'HTTP, DNS, DHCP' },
  { key: 'transport', label: '3 · Transport', examples: 'TCP, UDP' },
  { key: 'internet', label: '2 · Internet', examples: 'IPv4, ICMP, ARP' },
  { key: 'networkAccess', label: '1 · Netzzugang', examples: 'Ethernet' },
] as const;

export function latestObserved(traces: ReadonlyMap<string, readonly TraceFrame[]>, ports: readonly string[]) {
  let latest: { port: string; frame: TraceFrame; time: number } | undefined;
  for (const port of ports) {
    const frame = traces.get(port)?.at(-1);
    const row = frame?.layeredRows.at(-1);
    if (frame && row && (!latest || row.timeMilliseconds >= latest.time)) latest = { port, frame, time: row.timeMilliseconds };
  }
  return latest;
}

export function LiveProtocolMonitor({ doc, view, simulation, onCapture }: {
  doc: Y.Doc; view: TopologyView; simulation: Simulation; onCapture: (node: string, port: string) => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const cards = view.nodes.flatMap(node => captureCards(doc, node.id).map(card => ({ ...card, node: node.id })));
  const portKey = JSON.stringify(cards.map(card => card.portId));
  const ports = useMemo(() => JSON.parse(portKey) as string[], [portKey]);
  const { watch } = simulation;
  useEffect(() => watch(ports.map(port => `trace:${port}` as const)), [watch, ports]);
  const latest = latestObserved(simulation.traces, ports);
  const rows = latest?.frame.layeredRows ?? [];
  const activeTraffic = simulation.traffic?.size ?? 0;
  const card = cards.find(each => each.portId === latest?.port);
  const last = latest?.frame.rows.at(-1);
  // Last few actual captures, including earlier application messages that
  // would otherwise be hidden by the final TCP acknowledgements.
  const recent = useMemo(() => {
    const observed = new Map<string, { protocol: string; time: number; layer: string }>();
    for (const port of ports) for (const frame of simulation.traces.get(port)?.slice(-16) ?? []) {
      for (const row of frame.layeredRows) {
        const key = row.layer + ':' + row.protocol;
        if ((observed.get(key)?.time ?? -1) <= row.timeMilliseconds) observed.set(key, { protocol: row.protocol || (row.layer === 'networkAccess' ? 'Ethernet' : 'Daten'), time: row.timeMilliseconds, layer: row.layer });
      }
    }
    return [...observed.values()].sort((a,b) => b.time - a.time).slice(0, 12);
  }, [simulation.traces, ports]);
  return <section className="kst-live-monitor" aria-label="Live-Protokollmonitor">
    <div className="d-flex align-items-center flex-wrap gap-2">
      <strong>Live-Protokollmonitor</strong>
      <span className={'badge ' + ((activeTraffic || simulation.activeLinks.size) ? 'text-bg-success' : 'text-bg-secondary')}>{(activeTraffic || simulation.activeLinks.size) ? 'Paketverkehr aktiv' : 'Kein Paket auf einer Leitung beobachtet'}</span>
      <span className="small text-body-secondary">{last ? 'Zuletzt beobachtet: ' + last.protocol : 'Warte auf Netzwerkverkehr …'}</span>
      <button type="button" className="btn btn-sm btn-outline-secondary ms-auto" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? 'Einklappen' : 'Schichten anzeigen'}</button>
    </div>
    {expanded && <>
      <div className="kst-layer-grid">
        {layers.map(layer => {
          const protocols = [...new Set(rows.filter(row => row.layer === layer.key).map(row => (row.protocol || (layer.key === 'networkAccess' ? 'Ethernet' : 'Daten'))))];
          return <div key={layer.key} className={'card kst-layer ' + (protocols.length ? 'kst-layer-observed' : '')} data-layer={layer.key} data-observed={protocols.length > 0}>
            <strong><span className="kst-layer-dot" aria-hidden="true"/>{layer.label}</strong>
            <span className="kst-layer-protocol">{protocols.length ? protocols.join(' · ') : '—'}</span>
            <small>{layer.examples}</small>
          </div>;
        })}
      </div>
      <div className="d-flex flex-wrap align-items-center gap-2 small">
        <span>{last ? [last.source, last.destination].filter(Boolean).join(' → ') : 'Starte z. B. einen Ping oder öffne eine Webseite.'}</span>
        {card && <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => onCapture(card.node, card.portId)}>Paketdetails · {card.title}</button>}
        <span className="text-body-secondary">TCP/IP-Modell · Kabelfarbe: höchste beobachtete Schicht; Karten: Schichten des letzten Frames.</span>
      </div>
      {recent.length > 0 && <div className="d-flex flex-wrap align-items-center gap-1 small" aria-label="Kürzlich beobachtete Protokolle"><span className="text-body-secondary">Kürzlich beobachtet:</span>{recent.map(row => <span key={row.layer + ':' + row.protocol} data-layer={row.layer} className="kst-protocol-chip">{row.protocol}</span>)}</div>}
    </>}
  </section>;
}
