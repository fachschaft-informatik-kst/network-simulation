// What the windows of a computer's local programs share (text editor, file
// explorer, image viewer): their state is the window's own, without React,
// so that their steps can be played against Java's; React draws them anew
// with each change (version). One window of each program per computer while
// the editor runs, as Java's desktop keeps its windows.

import type * as Y from 'yjs';
import type { Id } from '@mdg-filius/core';

export class WindowState {
  private readonly listeners = new Set<() => void>();
  private versionValue = 0;

  /** Changes with each change of what the window shows (for React). */
  get version(): number {
    return this.versionValue;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  protected changed(): void {
    this.versionValue += 1;
    for (const listener of this.listeners) listener();
  }
}

const windows = new WeakMap<Y.Doc, Map<string, WindowState>>();

/** A computer's window of a program, the same while the editor runs. */
export function windowOf<T extends WindowState>(doc: Y.Doc, node: Id, program: string, make: () => T): T {
  let ofDoc = windows.get(doc);
  if (ofDoc === undefined) windows.set(doc, (ofDoc = new Map()));
  const key = `${node}/${program}`;
  let window = ofDoc.get(key);
  if (window === undefined) ofDoc.set(key, (window = make()));
  return window as T;
}
