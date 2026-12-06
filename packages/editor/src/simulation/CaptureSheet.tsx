// The data exchange while the simulation runs, after Java's
// AggregatedExchangeDialog (measured with tools/java-oracle's
// ExchangeWindowRun), as the simulation's sheet (SimulationSheet) instead of
// Java's window: a tab per card ("<label> - <address>", or the address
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

import { memo, useEffect, useMemo, useRef } from 'react';
import type { TraceFrame } from '@mdg-filius/protocol';
import { saveFile } from '../download.js';
import { useLanguage, useTranslate } from '../i18n/i18n.js';
import { captureWords, exportText, frameCells, frameDetails, type CaptureWords } from './captureCells.js';
import type { Simulation } from './useSimulation.js';
import { SimulationSheet, type SheetFrame } from './SimulationSheet.js';

/** A card's tab: its title, the frame chosen in it and whether it scrolls along — each table's own, as in Java, kept while the sheet is closed. */
export interface CaptureTab {
  readonly port: string;
  readonly title: string;
  readonly chosen: number | undefined;
  readonly autoscroll: boolean;
}

export interface CaptureSheetProps {
  /** The sheet's place, its see-through and close, who else has it open. */
  readonly frame: SheetFrame;
  readonly tabs: readonly CaptureTab[];
  readonly selected: string;
  readonly simulation: Simulation;
  readonly onSelect: (port: string) => void;
  readonly onCloseTab: (port: string) => void;
  readonly onChoose: (port: string, number: number) => void;
  readonly onAutoscroll: (port: string, on: boolean) => void;
  /** "Tabellen löschen": every card's frames, and what was chosen in them. */
  readonly onClear: () => void;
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

export function CaptureSheet({ frame, tabs, selected, simulation, onSelect, onCloseTab, onChoose, onAutoscroll, onClear }: CaptureSheetProps) {
  const t = useTranslate();
  const language = useLanguage();
  const words = useMemo(() => captureWords(t, language), [t, language]);
  const { watch, clock } = simulation;
  useEffect(() => watch([`trace:${selected}`]), [watch, selected]);
  const frames = simulation.traces.get(selected) ?? [];
  const scroller = useRef<HTMLDivElement>(null);
  const title = t('capture.title');
  const tab = tabs.find((each) => each.port === selected);
  const chosenFrame = frames.find((frame) => frame.number === tab?.chosen);
  const autoscroll = tab?.autoscroll ?? true;

  // New frames scroll the table to its end while "Automatisches Scrollen" is on.
  useEffect(() => {
    if (autoscroll && scroller.current !== null) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [autoscroll, frames.length, selected]);

  useEffect(() => {
    if (!autoscroll && tab?.chosen !== undefined) scroller.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [selected, tab?.chosen, autoscroll, chosenFrame]);

  const choose = useMemo(() => (number: number) => onChoose(selected, number), [onChoose, selected]);

  const download = () => saveFile(new Blob([exportText(frames, clock, words)], { type: 'text/plain;charset=utf-8' }), `${tab?.title ?? title}.txt`);

  return (
    <SimulationSheet frame={frame} title={title} attributes={{ 'data-capture': '' }} className="capture-sheet">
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
    </SimulationSheet>
  );
}
