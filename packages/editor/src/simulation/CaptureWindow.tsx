// The data exchange window while the simulation runs, after Java's
// AggregatedExchangeDialog (measured with tools/java-oracle's
// ExchangeWindowRun): a tab per card ("<label> - <address>", or the address
// where the label is it), each with a close button; the card's frames, one
// row per frame in its highest layer's colour (Java's LayerColorVar); the
// chosen frame's details below; „Tabellen löschen“ (every card's list),
// „Als Textdatei exportieren“ (named after the tab, as Java offers) and
// „Automatisches Scrollen“ (on, as in Java). The frames are the room's.
//
// Better than Java: the three are buttons and a box in a bar (Java's are in a
// menu of the right mouse button); a frame is chosen by its number (Java's
// details take the row's index for it); an empty comment is exported empty
// (Java writes "null").

import { memo, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { TraceFrame } from '@mdg-filius/protocol';
import { saveFile } from '../download.js';
import { useLanguage, useTranslate } from '../i18n/i18n.js';
import { captureWords, exportText, frameCells, frameDetails, type CaptureWords } from './captureCells.js';
import type { Simulation } from './useSimulation.js';
import { WindowWatchers } from '../remote/PresenceMarks.js';
import type { PresenceUser } from '../remote/presence.js';

/** A card's tab: its title, the frame chosen in it and whether it scrolls along — each table's own, as in Java, kept while the window is closed. */
export interface CaptureTab {
  readonly port: string;
  readonly title: string;
  readonly chosen: number | undefined;
  readonly autoscroll: boolean;
}

export interface CaptureWindowProps {
  /** Who else in the project has this window open (plan §7.4). */
  readonly watchers?: readonly PresenceUser[] | undefined;
  readonly tabs: readonly CaptureTab[];
  readonly selected: string;
  readonly simulation: Simulation;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly onSelect: (port: string) => void;
  readonly onCloseTab: (port: string) => void;
  readonly onChoose: (port: string, number: number) => void;
  readonly onAutoscroll: (port: string, on: boolean) => void;
  /** "Tabellen löschen": every card's frames, and what was chosen in them. */
  readonly onClear: () => void;
  readonly onMove: (x: number, y: number) => void;
  readonly onFront: () => void;
  readonly onClose: () => void;
}

const FrameRow = memo(function FrameRow({
  frame,
  clock,
  words,
  chosen,
  onChoose,
}: {
  readonly frame: TraceFrame;
  readonly clock: number;
  readonly words: CaptureWords;
  readonly chosen: boolean;
  readonly onChoose: (number: number) => void;
}) {
  const cells = frameCells(frame, clock, words);
  const layer = frame.rows.at(-1)!.layer;
  return (
    <tr
      className={`capture-row capture-${layer}`}
      aria-selected={chosen}
      tabIndex={0}
      onClick={() => onChoose(frame.number)}
      onKeyDown={(event) => (event.key === 'Enter' || event.key === ' ') && onChoose(frame.number)}
    >
      {cells.map((cell, column) => (
        // Java's cell shows a line break as a space.
        <td key={column}>{cell.replaceAll('\n', ' ')}</td>
      ))}
    </tr>
  );
});

export function CaptureWindow({ tabs, selected, simulation, x, y, z, onSelect, onCloseTab, onChoose, onAutoscroll, onClear, onMove, onFront, onClose, watchers }: CaptureWindowProps) {
  const t = useTranslate();
  const language = useLanguage();
  const words = useMemo(() => captureWords(t, language), [t, language]);
  const { watch, clock } = simulation;
  useEffect(() => watch([`trace:${selected}`]), [watch, selected]);
  const frames = simulation.traces.get(selected) ?? [];
  const scroller = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ readonly pointer: number; readonly dx: number; readonly dy: number; moved: boolean } | null>(null);
  const title = t('capture.title');
  const tab = tabs.find((each) => each.port === selected);
  const chosenFrame = frames.find((frame) => frame.number === tab?.chosen);
  const autoscroll = tab?.autoscroll ?? true;

  // New frames scroll the table to its end while "Automatisches Scrollen" is on.
  useEffect(() => {
    if (autoscroll && scroller.current !== null) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [autoscroll, frames.length, selected]);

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

  const choose = useMemo(() => (number: number) => onChoose(selected, number), [onChoose, selected]);

  const download = () => saveFile(new Blob([exportText(frames, clock, words)], { type: 'text/plain;charset=utf-8' }), `${tab?.title ?? title}.txt`);

  return (
    <section className="desktop-window capture-window" role="dialog" aria-label={title} data-capture="" style={{ left: x, top: y, zIndex: 5 + z }} onPointerDownCapture={onFront}>
      <header className="desktop-titlebar" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
        <h2>{title}</h2>
        <WindowWatchers watchers={watchers} />
        <button type="button" className="desktop-close" aria-label={t('sheet.close')} title={t('sheet.close')} onClick={onClose}>
          ×
        </button>
      </header>
      <div className="capture-tabs" role="tablist">
        {tabs.map((each) => (
          <span key={each.port} className="capture-tab">
            <button type="button" role="tab" aria-selected={each.port === selected} onClick={() => onSelect(each.port)}>
              {each.title}
            </button>
            <button type="button" className="capture-tab-close" aria-label={`${t('capture.closeTab')}: ${each.title}`} title={t('capture.closeTab')} onClick={() => onCloseTab(each.port)}>
              ×
            </button>
          </span>
        ))}
      </div>
      <div className="capture-bar">
        <button type="button" onClick={onClear}>
          {t('capture.clear')}
        </button>
        <button type="button" onClick={download}>
          {t('capture.export')}
        </button>
        <label>
          <input type="checkbox" checked={autoscroll} onChange={(event) => onAutoscroll(selected, event.target.checked)} />
          {t('capture.autoscroll')}
        </label>
      </div>
      <div className="capture-table" ref={scroller}>
        <table aria-label={tab?.title ?? title}>
          <thead>
            <tr>
              {words.header.map((column) => (
                <th key={column}>{column}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {frames.map((frame) => (
              <FrameRow key={frame.number} frame={frame} clock={clock} words={words} chosen={frame === chosenFrame} onChoose={choose} />
            ))}
          </tbody>
        </table>
      </div>
      <ul className="capture-details" aria-label={words.detail.comment}>
        {chosenFrame === undefined
          ? null
          : frameDetails(chosenFrame, clock, words).map((line, index) => (
              <li key={index} style={{ paddingLeft: 4 + 16 * line.depth }}>
                {line.text}
              </li>
            ))}
      </ul>
    </section>
  );
}
