// A text area that follows a document's Y.Text (the text editor's open
// file, plan §7.3): what another wrote — another person, the simulation,
// an undo — comes into the area, the caret and the selection kept where they
// were in the text around them. What one types goes the other way through
// the window (TextEditorWindow.input), with the origin this leaves out.

import type * as Y from 'yjs';

/** A change of a Y.Text as its event gives it (retain, insert, delete). */
export type TextDelta = readonly {
  readonly retain?: number;
  readonly insert?: unknown;
  readonly delete?: number;
}[];

/**
 * Where a place in the text is after another's change: moved by what was
 * inserted before it and by what was deleted before it; an insertion just
 * at it leaves it before the new text (the other's typing goes on after the
 * caret, not under it).
 */
export function mapIndex(index: number, delta: TextDelta): number {
  let old = 0;
  let shift = 0;
  for (const op of delta) {
    if (old >= index) break;
    if (op.retain !== undefined) old += op.retain;
    else if (op.insert !== undefined) shift += typeof op.insert === 'string' ? op.insert.length : 1;
    else if (op.delete !== undefined) {
      shift -= Math.min(op.delete, index - old);
      old += op.delete;
    }
  }
  return index + shift;
}

/** Lets the area follow the text, but for the changes of the origin (its own typing); returns the end of it. */
export function followText(area: HTMLTextAreaElement, text: Y.Text, origin: object): () => void {
  area.value = text.toString();
  const onChange = (event: Y.YTextEvent, transaction: Y.Transaction) => {
    if (transaction.origin === origin) return;
    const delta = event.delta as TextDelta;
    const { selectionStart, selectionEnd, selectionDirection } = area;
    const focused = area.ownerDocument.activeElement === area;
    area.value = text.toString();
    if (focused) area.setSelectionRange(mapIndex(selectionStart, delta), mapIndex(selectionEnd, delta), selectionDirection);
  };
  text.observe(onChange);
  return () => text.unobserve(onChange);
}
