// What the data exchange window writes of a frame, in the viewer's words: the
// seven cells of its row (Java's columns: number, time, source, destination,
// protocol, layer, comment), its details, the table as a text file. The
// rules are the core's (captureWindow.ts, measured against Java); the words,
// the number format and the time of day are the viewer's, as Java's are its
// locale's and its wall clock's.

import {
  captureCommentText,
  captureDetailLines,
  exchangeExportText,
  exchangeRow,
  type CaptureCommentWords,
  type CaptureDetailLine,
  type CaptureDetailWords,
  type CaptureLayer,
  type CaptureRow,
} from '@mdg-filius/core';
import type { TraceFrame } from '@mdg-filius/protocol';
import { timeOfDay } from './timeOfDay.js';

export interface CaptureWords {
  readonly header: readonly string[];
  readonly layers: Readonly<Record<CaptureLayer, string>>;
  readonly comment: CaptureCommentWords;
  readonly detail: CaptureDetailWords;
  /** The locale's numbers (Java: NumberFormat of its locale, "1.000.000" in German). */
  readonly formatNumber: (value: number) => string;
}

/** The words of the editor's catalog in its language. */
export function captureWords(t: (key: string) => string, language: string): CaptureWords {
  const header = ['number', 'time', 'source', 'destination', 'protocol', 'layer', 'comment'].map((key) => t(`capture.${key}`));
  const numbers = new Intl.NumberFormat(language === 'de' ? 'de-DE' : 'en-GB');
  return {
    header,
    layers: { networkAccess: t('capture.networkAccess'), internet: t('capture.internet'), transport: t('capture.transport'), application: t('capture.application') },
    comment: { protocol: t('capture.protocolWord'), searchForMac: t('capture.searchForMac'), macIs: t('capture.macIs') },
    detail: { number: header[0]!, time: header[1]!, source: header[2]!, destination: header[3]!, protocol: header[4]!, comment: header[6]! },
    formatNumber: (value) => numbers.format(value),
  };
}

const commentOf = (row: CaptureRow, words: CaptureWords) => captureCommentText(row.comment, words.comment, words.formatNumber);

/** The frame's row, its highest layer's, as seven cells; the comment as it is (with its line breaks). */
export function frameCells(frame: TraceFrame, clock: number, words: CaptureWords): string[] {
  const row = exchangeRow(frame.rows);
  return [String(row.number), timeOfDay(clock, row.timeMilliseconds, true), row.source ?? '', row.destination ?? '', row.protocol, words.layers[row.layer], commentOf(row, words)];
}

/** The frame's details, from its layered rows. */
export function frameDetails(frame: TraceFrame, clock: number, words: CaptureWords): CaptureDetailLine[] {
  const first = frame.layeredRows[0];
  if (first === undefined) return [];
  return captureDetailLines(
    frame.layeredRows,
    timeOfDay(clock, first.timeMilliseconds, true),
    words.detail,
    (row) => words.layers[row.layer],
    (row) => commentOf(row, words),
  );
}

/** The card's table as Java's text file. */
export function exportText(frames: readonly TraceFrame[], clock: number, words: CaptureWords): string {
  return exchangeExportText(
    words.header,
    frames.map((frame) => frameCells(frame, clock, words)),
  );
}

/** The card's rows as the report writes them (Lauscher.getDaten with addresses): every layer's row of every frame, seven cells each. */
export function reportRows(frames: readonly TraceFrame[], clock: number, words: CaptureWords): string[][] {
  return frames.flatMap((frame) =>
    frame.rows.map((row) => [String(row.number), timeOfDay(clock, row.timeMilliseconds, true), row.source ?? '', row.destination ?? '', row.protocol, words.layers[row.layer], commentOf(row, words)]),
  );
}

/** The report's data exchange: each card that saw frames, under its device's label and its address, with its rows. */
export function reportTraffic(
  cards: readonly { readonly portId: string; readonly label: string; readonly ipAddress: string }[],
  frames: ReadonlyMap<string, readonly TraceFrame[]>,
  clock: number,
  words: CaptureWords,
): { title: string; header: readonly string[]; rows: string[][] }[] {
  return cards.flatMap((card) => {
    const seen = frames.get(card.portId) ?? [];
    return seen.length === 0 ? [] : [{ title: `${card.label} - ${card.ipAddress}`, header: words.header, rows: reportRows(seen, clock, words) }];
  });
}
