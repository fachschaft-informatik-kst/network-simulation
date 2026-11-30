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
import simulationDark from '../assets/modes/aktionsmodus_dunkel.png';
import simulationOnDark from '../assets/modes/aktionsmodus_aktiv_dunkel.png';
import designDark from '../assets/modes/entwurfsmodus_dunkel.png';
import designOnDark from '../assets/modes/entwurfsmodus_aktiv_dunkel.png';
import documentationDark from '../assets/modes/dokumodus_dunkel.png';
import documentationOnDark from '../assets/modes/dokumodus_aktiv_dunkel.png';
import { useLanguage, useTranslate } from '../i18n/i18n.js';

/**
 * A mode's picture: Java's (a grey button's gradient, light blue when on),
 * and for the dark scheme the same freed from its ground, the button showing
 * whether it is on (sheet.css: .mode-picture).
 */
function ModePicture({ light, dark }: { readonly light: string; readonly dark: string }) {
  return (
    <>
      <img className="mode-picture" data-scheme="light" src={light} alt="" width={50} height={50} />
      <img className="mode-picture" data-scheme="dark" src={dark} alt="" width={50} height={50} />
    </>
  );
}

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
  classroom = false,
  mode,
  speed,
  onMode,
  onSpeed,
  canRun = true,
}: {
  readonly classroom?: boolean;
  readonly mode: EditorMode;
  readonly speed: number;
  readonly onMode: (mode: EditorMode) => void;
  readonly onSpeed: (value: number) => void;
  /** Whether this person may start and stop the simulation (a write grant on F). */
  readonly canRun?: boolean;
}) {
  const t = useTranslate();
  const de = useLanguage() === 'de';
  return (
    <>
      <button
        type="button"
        name="documentationMode"
        className={classroom ? `mode-button btn ${mode === 'documentation' ? 'btn-primary' : 'btn-outline-secondary'}` : "mode-button"}
        style={classroom ? undefined : modeButton}
        aria-pressed={mode === 'documentation'}
        aria-label={t('mode.documentation')}
        title={t('mode.documentation')}
        disabled={!canRun && mode === 'simulation'}
        onClick={() => onMode('documentation')}
      >
        {classroom ? <><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 3h9l4 4v14H6z M15 3v5h4 M9 12h7m-7 4h7"/></svg><span>{de ? 'Dokumentation' : 'Documentation'}</span></> : <ModePicture light={mode === 'documentation' ? documentationOn : documentation} dark={mode === 'documentation' ? documentationOnDark : documentationDark} />}
      </button>
      <button type="button" name="designMode" className={classroom ? `mode-button btn ${mode === 'design' ? 'btn-primary' : 'btn-outline-secondary'}` : "mode-button"} style={classroom ? undefined : modeButton} aria-pressed={mode === 'design'} aria-label={t('mode.design')} title={t('mode.design')} disabled={!canRun && mode === 'simulation'} onClick={() => onMode('design')}>
        {classroom ? <><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 4h6v6H4z M14 14h6v6h-6z M10 7h7v7"/></svg><span>{de ? 'Entwurf' : 'Design'}</span></> : <ModePicture light={mode === 'design' ? designOn : design} dark={mode === 'design' ? designOnDark : designDark} />}
      </button>
      <button type="button" name="simulationMode" className={classroom ? `mode-button btn ${mode === 'simulation' ? 'btn-primary' : 'btn-outline-secondary'}` : "mode-button"} style={classroom ? undefined : modeButton} aria-pressed={mode === 'simulation'} aria-label={t('mode.simulation')} title={t('mode.simulation')} disabled={!canRun} onClick={() => onMode('simulation')}>
        {classroom ? <><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M8 4v16l13-8z"/></svg><span>{de ? 'Simulation' : 'Simulation'}</span></> : <ModePicture light={mode === 'simulation' ? simulationOn : simulation} dark={mode === 'simulation' ? simulationOnDark : simulationDark} />}
      </button>
      {mode === 'simulation' ? (
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '0 8px', minHeight: 52, borderRadius: 8, background: 'var(--surface-raised)', border: '1px solid var(--border-default)' }}>
          <input type="range" className={classroom ? "form-range" : undefined} name="speed" min={1} max={100} value={speed} disabled={!canRun} aria-label={t('mode.speed')} title={t('mode.speed')} onChange={(event) => onSpeed(Number(event.target.value))} style={{ width: 100 }} />
          <span title={t('mode.currentSpeed')} style={{ minWidth: 40, fontVariantNumeric: 'tabular-nums' }}>
            {speed}%
          </span>
        </label>
      ) : null}
    </>
  );
}
