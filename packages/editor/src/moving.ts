// A device or a documentation item being dragged (plan §7.4, M4): while the
// drag lasts, its place lives in this editor and goes to the others through
// the awareness (presence.ts); the shared document gets it once, when it is
// let go. Written into the document at each pointer move, a drag was 59
// updates a second, and each left about 18 bytes in the document's history
// for good — which every person who opens the project loads again (measured
// on test-filius, 04.10.2026).

import { normalizedFrame } from '@mdg-filius/core';
import { moveDevice, setDocumentationFrame, type TopologyView } from '@mdg-filius/doc';
import type * as Y from 'yjs';

export type Moving =
  | { readonly kind: 'device'; readonly id: string; readonly x: number; readonly y: number }
  | { readonly kind: 'doc'; readonly id: string; readonly x: number; readonly y: number; readonly width: number; readonly height: number };

/** The view with the drags in it: a device at its dragged place, an item in its dragged frame (as the document will hold it), the later of two drags of one thing; the view itself without any. */
export function movedView(view: TopologyView, moves: readonly Moving[]): TopologyView {
  if (moves.length === 0) return view;
  const devices = new Map<string, Moving & { kind: 'device' }>();
  const items = new Map<string, Moving & { kind: 'doc' }>();
  for (const move of moves) {
    if (move.kind === 'device') devices.set(move.id, move);
    else items.set(move.id, move);
  }
  return {
    ...view,
    nodes: view.nodes.map((node) => {
      const move = devices.get(node.id);
      return move === undefined ? node : { ...node, x: move.x, y: move.y };
    }),
    docs: view.docs.map((item) => {
      const move = items.get(item.id);
      return move === undefined ? item : { ...item, ...normalizedFrame({ x: move.x, y: move.y, width: move.width, height: move.height }) };
    }),
  };
}

/** Writes a drag into the document, in one change. */
export function commitMove(doc: Y.Doc, move: Moving, origin: unknown): void {
  if (move.kind === 'device') moveDevice(doc, move.id, move.x, move.y, origin);
  else setDocumentationFrame(doc, move.id, move, origin);
}
