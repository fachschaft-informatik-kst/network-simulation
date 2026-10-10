// A switch's or a home router's viewer while the simulation runs, after
// Java's SatViewer and NatViewer (measured with tools/java-oracle's
// ViewersRun): titled "SAT Tabelle <name>" or "NAT-Tabelle <name>", the
// table — MAC, port, last update; protocol, port mapping, WAN address, LAN
// address, LAN port, last update — and the table reset. Java opens it as a
// window with a click on the device; here it is the simulation's sheet
// (SimulationSheet), opened from the device's menu. The tables are the room's.
//
// Better than Java: the reset is a button (Java's is in a menu of the right
// mouse button), and a switch's addresses come in their order (Java's in its
// hash map's).

import { useEffect } from 'react';
import type { NatView, SatView } from '@mdg-filius/protocol';
import { ICON_URLS } from '../canvas/icons.js';
import { useTranslate } from '../i18n/i18n.js';
import { timeOfDay } from './timeOfDay.js';
import type { Simulation } from './useSimulation.js';
import { SimulationSheet, type SheetFrame } from './SimulationSheet.js';

export type ViewerKind = 'sat' | 'nat';

export interface ViewerSheetProps {
  /** The sheet's place, its see-through and close, who else has it open. */
  readonly frame: SheetFrame;
  readonly kind: ViewerKind;
  readonly id: string;
  readonly label: string;
  readonly simulation: Simulation;
}

export function ViewerSheet({ frame, kind, id, label, simulation }: ViewerSheetProps) {
  const t = useTranslate();
  const topic = `app:${id}/${kind}` as const;
  const { watch, act, clock } = simulation;
  useEffect(() => watch([topic]), [watch, topic]);
  const view = simulation.views.get(topic) as SatView | NatView | null | undefined;
  const title = `${t(kind === 'sat' ? 'tables.satTitle' : 'tables.natTitle')} ${label}`;

  const columns =
    kind === 'sat' ? ['tables.mac', 'tables.port', 'tables.lastUpdate'] : ['tables.protocol', 'tables.portMapping', 'tables.wanAddress', 'tables.lanAddress', 'tables.lanPort', 'tables.lastUpdate'];
  const rows: readonly (readonly string[])[] =
    view === null || view === undefined
      ? []
      : kind === 'sat'
        ? (view as SatView).rows.map((row) => [row.macAddress, `${t('tables.portNumber')} ${row.port}`, timeOfDay(clock, row.updatedAtMilliseconds)])
        : (view as NatView).rows.map((row) => [...row.cells, row.updatedAtMilliseconds === undefined ? '-' : timeOfDay(clock, row.updatedAtMilliseconds)]);

  return (
    <SimulationSheet frame={frame} title={title} icon={ICON_URLS[kind === 'sat' ? 'switch' : 'router']} attributes={{ 'data-viewer': id }}>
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
    </SimulationSheet>
  );
}
