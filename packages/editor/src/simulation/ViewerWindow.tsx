// A switch's or a home router's viewer while the simulation runs, after
// Java's SatViewer and NatViewer (measured with tools/java-oracle's
// ViewersRun): a window titled "SAT Tabelle <name>" or "NAT-Tabelle <name>"
// with the table — MAC, port, last update; protocol, port mapping, WAN
// address, LAN address, LAN port, last update — and the table reset. A tap on
// the device opens it, as Java's click does. The tables are the room's.
//
// Better than Java: the reset is a button (Java's is in a menu of the right
// mouse button), and a switch's addresses come in their order (Java's in its
// hash map's).

import { useEffect, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { NatView, SatView } from '@mdg-filius/protocol';
import { ICON_URLS } from '../canvas/icons.js';
import { useTranslate } from '../i18n/i18n.js';
import { timeOfDay } from './timeOfDay.js';
import type { Simulation } from './useSimulation.js';
import { WindowWatchers } from '../remote/PresenceMarks.js';
import type { PresenceUser } from '../remote/presence.js';

export type ViewerKind = 'sat' | 'nat';

export interface ViewerWindowProps {
  /** Who else in the project has this window open (plan §7.4). */
  readonly watchers?: readonly PresenceUser[] | undefined;
  readonly kind: ViewerKind;
  readonly id: string;
  readonly label: string;
  readonly simulation: Simulation;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly onMove: (x: number, y: number) => void;
  readonly onFront: () => void;
  readonly onClose: () => void;
}

export function ViewerWindow({ kind, id, label, simulation, x, y, z, onMove, onFront, onClose, watchers }: ViewerWindowProps) {
  const t = useTranslate();
  const topic = `app:${id}/${kind}` as const;
  const { watch, act, clock } = simulation;
  useEffect(() => watch([topic]), [watch, topic]);
  const view = simulation.views.get(topic) as SatView | NatView | null | undefined;
  const [drag, setDrag] = useState<{ readonly pointer: number; readonly dx: number; readonly dy: number; moved: boolean } | null>(null);
  const title = `${t(kind === 'sat' ? 'tables.satTitle' : 'tables.natTitle')} ${label}`;

  // The title bar moves the window; the pointer is captured once it moves (pointer-capture trap).
  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if ((event.target as Element).closest('button') !== null) return;
    setDrag({ pointer: event.pointerId, dx: event.clientX - x, dy: event.clientY - y, moved: false });
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    if (drag === null || drag.pointer !== event.pointerId) return;
    if (!drag.moved) {
      drag.moved = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    onMove(Math.max(0, event.clientX - drag.dx), Math.max(0, event.clientY - drag.dy));
  };
  const onPointerUp = () => setDrag(null);

  const columns =
    kind === 'sat' ? ['tables.mac', 'tables.port', 'tables.lastUpdate'] : ['tables.protocol', 'tables.portMapping', 'tables.wanAddress', 'tables.lanAddress', 'tables.lanPort', 'tables.lastUpdate'];
  const rows: readonly (readonly string[])[] =
    view === null || view === undefined
      ? []
      : kind === 'sat'
        ? (view as SatView).rows.map((row) => [row.macAddress, `${t('tables.portNumber')} ${row.port}`, timeOfDay(clock, row.updatedAtMilliseconds)])
        : (view as NatView).rows.map((row) => [...row.cells, row.updatedAtMilliseconds === undefined ? '-' : timeOfDay(clock, row.updatedAtMilliseconds)]);

  return (
    <section className="desktop-window viewer-window" role="dialog" aria-label={title} data-viewer={id} style={{ left: x, top: y, zIndex: 5 + z }} onPointerDownCapture={onFront}>
      <header className="desktop-titlebar" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
        <img src={ICON_URLS[kind === 'sat' ? 'switch' : 'router']} alt="" />
        <h2>{title}</h2>
        <WindowWatchers watchers={watchers} />
        <button type="button" className="desktop-close" aria-label={t('sheet.close')} title={t('sheet.close')} onClick={onClose}>
          ×
        </button>
      </header>
      <div className="viewer-body">
        <table className="viewer-table" aria-label={title}>
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column}>{t(column)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((cells, row) => (
              <tr key={row}>
                {cells.map((cell, column) => (
                  <td key={column}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <div className="viewer-bar">
          <button type="button" onClick={() => act(id, kind, 'reset')}>
            {t(kind === 'sat' ? 'tables.satReset' : 'tables.natReset')}
          </button>
        </div>
      </div>
    </section>
  );
}
