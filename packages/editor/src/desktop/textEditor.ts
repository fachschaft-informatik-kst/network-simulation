// A computer's text editor window, after Java's GUIApplicationTextEditorWindow
// (measured with tools/java-oracle's TextEditorWindowRun): „Neu“, „Öffnen“,
// „Speichern“, „Speichern unter“ over Java's file dialog, the title with the
// open file's name. Without React, so that the window's steps can be played
// against Java's (test/textEditor.test.ts); the panel draws it.
//
// The open file's text is its Y.Text in the document (plan §7.3): what one
// types is in the file at once, for everyone who has it open and for the
// running simulation — Java's editor keeps a copy until „Speichern“ and takes
// what another program wrote only while nothing is typed. A new text not yet
// saved is the window's own.
//
// Better than Java (each a mistake of Java's, measured):
// - „Speichern unter“ onto a file that is there writes that file and goes on
//   in it (Java goes on in a copy no folder holds: every later „Speichern“
//   is lost), the title shows the file's own name (Java's the name typed);
// - a file removed while it is open leaves its text as a new text, and
//   „Speichern“ asks for a name (Java's „Speichern“ is lost);
// - „Öffnen“ of a name that is not there, or no name, says so and keeps the
//   open file (Java forgets it silently), and opens no image (Java shows its
//   Base64 text);
// - „Speichern unter“ refuses an empty name and one with blanks at its ends,
//   and takes "ordner/d.txt" as the file d.txt in ordner (Java makes files
//   of such names).

import * as Y from 'yjs';
import { entryName, openText, saveTextAs, type Id } from '@mdg-filius/core';
import { changeFiles, fileText, nodeFiles, replaceText } from '@mdg-filius/doc';

export type OpenResult = 'opened' | 'notFound' | 'notText';
export type SaveResult = 'saved' | 'askName';
export type SaveAsResult = 'saved' | 'folderMissing' | 'isFolder' | 'invalidName';

export class TextEditorWindow {
  private pathValue: string | null = null;
  private draft = '';
  private goneValue: string | null = null;
  private bound: Y.Text | undefined;
  private lastText = '';
  private undoManager: Y.UndoManager | undefined;
  private readonly listeners = new Set<() => void>();
  private versionValue = 0;
  /** The window's origin: what it writes into the document, its own undo takes back. */
  readonly origin: object = {};

  constructor(
    private readonly doc: Y.Doc,
    private readonly node: Id,
  ) {
    doc.on('update', () => this.refresh());
  }

  /** The open file's path; null for a new text. */
  get path(): string | null {
    return this.pathValue;
  }

  /** The open file's text in the document; none for a new text. */
  get file(): Y.Text | undefined {
    return this.bound;
  }

  /** The path of the open file that was removed while it was open, until the window opens or saves another or starts anew. */
  get gone(): string | null {
    return this.goneValue;
  }

  get text(): string {
    return this.bound === undefined ? this.draft : this.bound.toString();
  }

  /** Changes with each change of what the window shows (for React). */
  get version(): number {
    return this.versionValue;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed(): void {
    this.versionValue += 1;
    for (const listener of this.listeners) listener();
  }

  /** GUIApplicationWindow.setTitle: the program's name, " - " and the open file's name. */
  title(programName: string): string {
    return this.pathValue === null ? programName : `${programName} - ${entryName(this.pathValue)}`;
  }

  private readonly remember = () => {
    this.lastText = this.bound?.toString() ?? '';
  };

  private bind(text: Y.Text | undefined, path: string | null, gone: string | null = null): void {
    this.goneValue = gone;
    this.bound?.unobserve(this.remember);
    this.undoManager?.destroy();
    this.bound = text;
    this.pathValue = path;
    this.undoManager = text === undefined ? undefined : new Y.UndoManager(text, { trackedOrigins: new Set([this.origin]), captureTimeout: 500 });
    text?.observe(this.remember);
    this.remember();
  }

  /** After a change of the document: the open file found again (another may have replaced its entry), or gone. */
  private refresh(): void {
    if (this.pathValue === null) return;
    const now = fileText(this.doc, this.node, this.pathValue);
    if (now === this.bound) return;
    if (now === undefined) {
      this.draft = this.lastText;
      this.bind(undefined, null, this.pathValue);
    } else {
      this.bind(now, this.pathValue);
    }
    this.changed();
  }

  /** What the person typed: into the open file (where it differs), or the new text. */
  input(next: string): void {
    if (this.bound === undefined) {
      if (this.draft === next) return;
      this.draft = next;
    } else {
      const text = this.bound;
      this.doc.transact(() => replaceText(text, next), this.origin);
    }
    this.changed();
  }

  /** „Neu“: an empty new text. */
  newText(): void {
    this.draft = '';
    this.bind(undefined, null);
    this.changed();
  }

  /** „Öffnen“ with the dialog's folder and name. */
  open(folder: string, name: string): OpenResult {
    const files = nodeFiles(this.doc, this.node);
    const found = files === undefined ? 'notFound' : openText(files, folder, name);
    if (typeof found === 'string') return found;
    this.bind(fileText(this.doc, this.node, found.path), found.path);
    this.changed();
    return 'opened';
  }

  /** „Speichern“: the open file has the text already; a new text asks for a name („Speichern unter“). */
  save(): SaveResult {
    return this.pathValue === null ? 'askName' : 'saved';
  }

  /** „Speichern unter“ with the dialog's folder and name: the text as that file, which is then the open one. */
  saveAs(folder: string, name: string): SaveAsResult {
    const text = this.text;
    let path: string | undefined;
    const result =
      changeFiles(this.doc, this.node, this.origin, (files) => {
        const saved = saveTextAs(files, folder, name, text);
        if (saved === 'saved') path = files.entry(`${folder === '/' ? '' : folder}/${name}`).path;
        return saved;
      }) ?? 'folderMissing';
    if (path !== undefined) {
      this.bind(fileText(this.doc, this.node, path), path);
      this.changed();
    }
    return result;
  }

  /** The window's own undo in the open file (what it typed). */
  undo(): void {
    this.undoManager?.undo();
  }

  redo(): void {
    this.undoManager?.redo();
  }
}

const windows = new WeakMap<Y.Doc, Map<Id, TextEditorWindow>>();

/** A computer's text editor window, the same while the editor runs (Java's desktop keeps its windows). */
export function textEditorWindow(doc: Y.Doc, node: Id): TextEditorWindow {
  let ofDoc = windows.get(doc);
  if (ofDoc === undefined) windows.set(doc, (ofDoc = new Map()));
  let window = ofDoc.get(node);
  if (window === undefined) ofDoc.set(node, (window = new TextEditorWindow(doc, node)));
  return window;
}
