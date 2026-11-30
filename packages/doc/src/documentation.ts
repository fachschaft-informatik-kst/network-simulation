// The documentation items of a document, changed as Java's documentation mode
// changes them (JDocuElement, measured with tools/java-oracle's DocuRun): a
// new text or rectangle where it is dropped, moved and resized in whole
// pixels, its colour, its font size and style, removed. A text's words are
// its Y.Text, typed into by everyone at once.

import * as Y from 'yjs';
import {
  DOCUMENTATION_BLACK,
  DOCUMENTATION_GREY,
  DOCUMENTATION_NEW_SIZE,
  normalizedFrame,
  type DocumentationColor,
  type DocumentationFontStyle,
  type DocumentationItemKind,
  type Id,
  type Rect,
} from '@mdg-filius/core';
import { ROOTS } from './projectDoc.js';

const docs = (doc: Y.Doc) => doc.getMap<Y.Map<unknown>>(ROOTS.docs);

/**
 * A new item, its top left corner at (x, y): 100 × 50, a text empty and black
 * in Dialog 12, a rectangle grey; after all others in the list, so of its kind
 * the lowest, as Java adds it.
 */
export function addDocumentation(doc: Y.Doc, item: { readonly id: Id; readonly kind: DocumentationItemKind; readonly x: number; readonly y: number }, origin: unknown): void {
  doc.transact(() => {
    const order = Math.max(-1, ...[...docs(doc).values()].map((each) => each.get('order') as number)) + 1;
    const color = item.kind === 'text' ? DOCUMENTATION_BLACK : DOCUMENTATION_GREY;
    const map = new Y.Map<unknown>();
    map.set('kind', item.kind);
    map.set('x', Math.round(item.x));
    map.set('y', Math.round(item.y));
    map.set('width', DOCUMENTATION_NEW_SIZE.width);
    map.set('height', DOCUMENTATION_NEW_SIZE.height);
    map.set('text', new Y.Text(''));
    map.set('red', color.red);
    map.set('green', color.green);
    map.set('blue', color.blue);
    map.set('alpha', color.alpha);
    map.set('font', 'Dialog');
    map.set('size', 12);
    map.set('bold', false);
    map.set('italic', false);
    map.set('order', order);
    docs(doc).set(item.id, map);
  }, origin);
}

/** Its place and size, in whole pixels (Java's bounds are ints), inside the editor's world. */
export function setDocumentationFrame(doc: Y.Doc, id: Id, frame: Rect, origin: unknown): void {
  const map = docs(doc).get(id);
  if (map === undefined) return;
  const normalized = normalizedFrame({ x: Math.round(frame.x), y: Math.round(frame.y), width: Math.round(frame.width), height: Math.round(frame.height) });
  doc.transact(() => {
    for (const key of ['x', 'y', 'width', 'height'] as const) if (map.get(key) !== normalized[key]) map.set(key, normalized[key]);
  }, origin);
}

export function setDocumentationColor(doc: Y.Doc, id: Id, color: DocumentationColor, origin: unknown): void {
  const map = docs(doc).get(id);
  if (map === undefined) return;
  doc.transact(() => {
    map.set('red', color.red);
    map.set('green', color.green);
    map.set('blue', color.blue);
    map.set('alpha', color.alpha);
  }, origin);
}

/** A text's font size, or its style, which replaces the one it had (Java's deriveFont: italic, then bold, is bold). */
export function setDocumentationFont(doc: Y.Doc, id: Id, font: { readonly size?: number; readonly style?: DocumentationFontStyle }, origin: unknown): void {
  const map = docs(doc).get(id);
  if (map === undefined || map.get('kind') !== 'text') return;
  doc.transact(() => {
    if (font.size !== undefined) map.set('size', font.size);
    if (font.style !== undefined) {
      map.set('bold', font.style === 'bold');
      map.set('italic', font.style === 'italic');
    }
  }, origin);
}

export function removeDocumentation(doc: Y.Doc, id: Id, origin: unknown): void {
  doc.transact(() => docs(doc).delete(id), origin);
}

/** A text's words, to type into; undefined for a rectangle or no item. */
export function documentationText(doc: Y.Doc, id: Id): Y.Text | undefined {
  const map = docs(doc).get(id);
  return map?.get('kind') === 'text' ? (map.get('text') as Y.Text) : undefined;
}
