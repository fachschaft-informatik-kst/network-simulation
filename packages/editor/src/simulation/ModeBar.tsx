// Java's mode buttons (GUIMainMenu: documentation, design and simulation
// mode, in Java's order, with Java's icons) and, while the simulation runs, its speed slider with the per cent
// beside it. Who only reads (on F) neither starts nor stops the room's
// simulation nor sets its speed; the documentation mode is a view of one's own. Java's keys for the modes (Ctrl+D, Ctrl+R) are not offered: in
// a browser they bookmark and reload the page.

import type { CSSProperties } from 'react';
import simulation from '../assets/modes/aktionsmodus.png';
import simulationOn from '../assets/modes/aktionsmodus_aktiv.png';
import design from '../assets/modes/entwurfsmodus.png';
import designOn from '../assets/modes/entwurfsmodus_aktiv.png';
import documentation from '../assets/modes/dokumodus.png';
import documentationOn from '../assets/modes/dokumodus_aktiv.png';
import { useTranslate } from '../i18n/i18n.js';

const modeButton: CSSProperties = {
  width: 52,
  height: 52,
  padding: 0,
  border: '1px solid var(--border-default)',
  borderRadius: 8,
  background: 'var(--surface-raised)',
  cursor: 'pointer',
};

/** The editor's modes: the room's two, and the documentation mode, which is the design's for the room. */
export type EditorMode = 'documentation' | 'design' | 'simulation';

export function ModeBar({
  mode,
  speed,
  onMode,
  onSpeed,
  canRun = true,
}: {
  readonly mode: EditorMode;
  readonly speed: number;
  readonly onMode: (mode: EditorMode) => void;
  readonly onSpeed: (value: number) => void;
  /** Whether this person may start and stop the simulation (a write grant on F). */
  readonly canRun?: boolean;
}) {
  const t = useTranslate();
  return (
    <>
      <button
        type="button"
        name="documentationMode"
        style={modeButton}
        aria-pressed={mode === 'documentation'}
        aria-label={t('mode.documentation')}
        title={t('mode.documentation')}
        disabled={!canRun && mode === 'simulation'}
        onClick={() => onMode('documentation')}
      >
        <img src={mode === 'documentation' ? documentationOn : documentation} alt="" width={50} height={50} />
      </button>
      <button type="button" name="designMode" style={modeButton} aria-pressed={mode === 'design'} aria-label={t('mode.design')} title={t('mode.design')} disabled={!canRun && mode === 'simulation'} onClick={() => onMode('design')}>
        <img src={mode === 'design' ? designOn : design} alt="" width={50} height={50} />
      </button>
      <button type="button" name="simulationMode" style={modeButton} aria-pressed={mode === 'simulation'} aria-label={t('mode.simulation')} title={t('mode.simulation')} disabled={!canRun} onClick={() => onMode('simulation')}>
        <img src={mode === 'simulation' ? simulationOn : simulation} alt="" width={50} height={50} />
      </button>
      {mode === 'simulation' ? (
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '0 8px', minHeight: 52, borderRadius: 8, background: 'var(--surface-raised)', border: '1px solid var(--border-default)' }}>
          <input type="range" name="speed" min={1} max={100} value={speed} disabled={!canRun} aria-label={t('mode.speed')} title={t('mode.speed')} onChange={(event) => onSpeed(Number(event.target.value))} style={{ width: 100 }} />
          <span title={t('mode.currentSpeed')} style={{ minWidth: 40, fontVariantNumeric: 'tabular-nums' }}>
            {speed}%
          </span>
        </label>
      ) : null}
    </>
  );
}
