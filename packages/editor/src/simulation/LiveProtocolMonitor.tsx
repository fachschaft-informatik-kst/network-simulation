// SPDX-License-Identifier: GPL-3.0-only
import { useEffect, useMemo, useState } from 'react';
import { captureCards, type TopologyView } from '@mdg-filius/doc';
import type { TraceFrame } from '@mdg-filius/protocol';
import type * as Y from 'yjs';
import { useTranslate } from '../i18n/i18n.js';
import { filterObservations, protocolObservation } from './monitorFrames.js';
import { timeOfDay } from './timeOfDay.js';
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
  doc: Y.Doc; view: TopologyView; simulation: Simulation; onCapture: (node: string, port: string, number?: number) => void;
}) {
  const t = useTranslate();
  const [expanded, setExpanded] = useState(true);
  const [port, setPort] = useState('');
  const [protocol, setProtocol] = useState('');
  const [address, setAddress] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [eventSelection, setEventSelection] = useState<{ kind: 'packet' | 'frame'; id: number } | null>(null);
  const cards = view.nodes.flatMap(node => captureCards(doc, node.id).map(card => ({ ...card, node: node.id })));
  const portKey = JSON.stringify(cards.map(card => card.portId));
  const ports = useMemo(() => JSON.parse(portKey) as string[], [portKey]);
  const { watch } = simulation;
  useEffect(() => watch(ports.map(port => `trace:${port}` as const)), [watch, ports]);
  useEffect(() => watch(['events']), [watch]);
  useEffect(() => setEventSelection(null), [simulation.eventsRevision]);
  const observations = useMemo(() => filterObservations(simulation.traces, ports, {
    port, protocol, address,
    from: from === '' ? undefined : Number(from) * 1000,
    to: to === '' ? undefined : Number(to) * 1000,
  }), [simulation.traces, ports, port, protocol, address, from, to]);
  const latest = observations.at(-1);
  const protocols = useMemo(() => {
    const found = new Set<string>();
    for (const portId of ports) for (const frame of simulation.traces.get(portId) ?? []) {
      for (const row of frame.rows) {
        const name = row.protocol || (row.layer === 'networkAccess' ? 'Ethernet' : '');
        if (name) found.add(name);
      }
    }
    return [...found].sort();
  }, [simulation.traces, ports]);
  const rows = latest?.frame.layeredRows ?? [];
  const activeTraffic = simulation.traffic?.size ?? 0;
  const card = cards.find(each => each.portId === latest?.port);
  const last = latest?.frame.rows.at(-1);
  // Last few actual captures, including earlier application messages that
  // would otherwise be hidden by the final TCP acknowledgements.
  const recent = useMemo(() => {
    const observed = new Map<string, { protocol: string; time: number; layer: string }>();
    for (const { frame } of observations.slice(-100)) {
      for (const row of frame.layeredRows) {
        const key = row.layer + ':' + row.protocol;
        if ((observed.get(key)?.time ?? -1) <= row.timeMilliseconds) observed.set(key, { protocol: row.protocol || (row.layer === 'networkAccess' ? 'Ethernet' : 'Daten'), time: row.timeMilliseconds, layer: row.layer });
      }
    }
    return [...observed.values()].sort((a,b) => b.time - a.time).slice(0, 12);
  }, [observations]);
  return <section className="kst-live-monitor" aria-label="Live-Protokollmonitor">
    <div className="d-flex align-items-center flex-wrap gap-2">
      <strong>Live-Protokollmonitor</strong>
      <span className={'badge ' + ((activeTraffic || simulation.activeLinks.size) ? 'text-bg-success' : 'text-bg-secondary')}>{(activeTraffic || simulation.activeLinks.size) ? 'Paketverkehr aktiv' : 'Kein Paket auf einer Leitung beobachtet'}</span>
      <span className="small text-body-secondary">{last ? 'Zuletzt beobachtet: ' + last.protocol : 'Warte auf Netzwerkverkehr …'}</span>
      <button type="button" className="btn btn-sm btn-outline-secondary ms-auto" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? 'Einklappen' : 'Schichten anzeigen'}</button>
    </div>
    {expanded && <>
      <div className="kst-monitor-filters">
        <label>{t('monitor.device')}<select value={port} onChange={event => setPort(event.target.value)}><option value="">{t('monitor.all')}</option>{port && !cards.some(each => each.portId === port) && <option value={port}>{t('monitor.unavailable')}</option>}{cards.map(each => <option key={each.portId} value={each.portId}>{each.title}</option>)}</select></label>
        <label>{t('monitor.protocol')}<select value={protocol} onChange={event => setProtocol(event.target.value)}><option value="">{t('monitor.all')}</option>{protocol && !protocols.includes(protocol) && <option>{protocol}</option>}{protocols.map(name => <option key={name}>{name}</option>)}</select></label>
        <label>{t('monitor.address')}<input type="search" value={address} onChange={event => setAddress(event.target.value)} /></label>
        <label>{t('monitor.from')}<input type="number" min="0" step="any" value={from} onChange={event => setFrom(event.target.value)} /></label>
        <label>{t('monitor.to')}<input type="number" min="0" step="any" value={to} onChange={event => setTo(event.target.value)} /></label>
        <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => { setPort(''); setProtocol(''); setAddress(''); setFrom(''); setTo(''); }}>{t('monitor.reset')}</button>
      </div>
      {((from !== '' && Number(from) < 0) || (to !== '' && Number(to) < 0) || (from !== '' && to !== '' && Number(from) > Number(to))) && <p role="alert">{t('monitor.invalidTime')}</p>}
      <small className="text-body-secondary">{t('monitor.filterScope')}</small>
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
      <div className="kst-monitor-observations">
        <strong>{t('monitor.observations')} ({observations.length})</strong>
        <p className="small text-body-secondary">{t('monitor.limitations')}</p>
        {observations.length === 0 ? <p>{t('monitor.empty')}</p> : <>
          {observations.length > 100 && <p className="small">{t('monitor.last100')}</p>}
          <ol>
            {observations.slice(-100).map(({ port: portId, frame, time }) => {
              const observedCard = cards.find(each => each.portId === portId);
              const row = frame.rows.at(-1);
              const detail = protocolObservation(frame);
              return <li key={`${portId}:${frame.number}`}>
                <button type="button" className="kst-monitor-frame" data-port={portId} onClick={() => observedCard && onCapture(observedCard.node, portId, frame.number)}>
                  <span>{timeOfDay(simulation.clock, time, true)} · {observedCard?.title} · #{frame.number} · {row?.protocol || 'Ethernet'} · {[row?.source, row?.destination].filter(Boolean).join(' → ')}</span>
                  {detail?.kind === 'dhcp' && <span>{detail.type} · {t('monitor.client')}: {detail.client || '—'} · IP: {detail.address} · {t('monitor.server')}: {detail.server || '—'} · {t(`monitor.dhcp.${detail.type}`)}</span>}
                  {detail?.kind === 'dns' && <span>DNS {t(detail.response ? 'monitor.dnsResponse' : 'monitor.dnsQuery')} · ID {detail.id} · {detail.questions || '—'}{detail.response ? ` · RCODE ${detail.code} · ${detail.answers || '—'}` : ''} · {t('monitor.dnsExplanation')}</span>}
                </button>
              </li>;
            })}
          </ol>
        </>}
        <p className="small text-body-secondary">{t('monitor.retention')}</p>
      </div>
      <details>
        <summary>{t('monitor.eventsTitle')}</summary>
        <p className="small">{t('monitor.eventsExplanation')}</p>
        {simulation.discardedEvents > 0 && <p role="status">{t('monitor.eventsDiscarded').replace('{count}', String(simulation.discardedEvents))}</p>}
        {eventSelection && <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => setEventSelection(null)}>{t('monitor.eventsAll')}</button>}
        {(() => {
          const events = eventSelection === null ? simulation.events : simulation.events.filter(event => eventSelection.kind === 'packet' ? event.packetIdentity === eventSelection.id : event.frameIdentity === eventSelection.id);
          return <>
            <p>{eventSelection ? `${t(eventSelection.kind === 'packet' ? 'monitor.packetId' : 'monitor.frameId')} ${eventSelection.id} · ` : ''}{events.length} {t('monitor.eventsCount')}</p>
            {events.length > 100 && <p className="small">{t('monitor.last100')}</p>}
            {events.length === 0 ? <p>{t('monitor.eventsEmpty')}</p> : <ol className="kst-event-list">{events.slice(-100).map(event => <li key={event.id}>
              <span>{timeOfDay(simulation.clock, event.timeMilliseconds, true)} · {view.nodes.find(node => node.id === event.nodeId)?.name ?? event.nodeId} · {t(`monitor.direction.${event.direction}`)} · {event.layer} · {t(`monitor.operation.${event.operation}`)}</span>
              {event.detail && <span> · {event.detail}</span>}
              {event.packetIdentity !== undefined && <button type="button" onClick={() => setEventSelection({ kind: 'packet', id: event.packetIdentity! })}>{t('monitor.packetId')} {event.packetIdentity}</button>}
              {event.frameIdentity !== undefined && <button type="button" onClick={() => setEventSelection({ kind: 'frame', id: event.frameIdentity! })}>{t('monitor.frameId')} {event.frameIdentity}</button>}
            </li>)}</ol>}
          </>;
        })()}
      </details>
    </>}
  </section>;
}
