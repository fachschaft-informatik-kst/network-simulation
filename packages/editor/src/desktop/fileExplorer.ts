// A computer's file explorer and image viewer windows, after Java's
// GUIApplicationFileExplorerWindow and GUIApplicationImageViewerWindow
// (measured with tools/java-oracle's FileExplorerWindowRun). Without React,
// so that the windows' steps can be played against Java's
// (test/fileExplorer.test.ts); the panels draw them. The files are the
// document's, changed through the core's operations (filePrograms) with the
// window's origin; while the simulation runs, the room takes them into the
// engine.
//
// The explorer: the tree of all folders and files, the chosen folder's
// entries, the menu of an entry (delete, cut, copy, rename) and of the free
// space (new folder, paste while something is copied or cut — a copy stays
// to paste again, a cut is gone once pasted), the import of a local file.
// Better than Java (each measured):
// - the tree and the list follow the files at once (Java's list shows what
//   the command line did only after "Aktualisieren", which is left out);
// - a file chosen in the tree chooses it in its folder (Java takes the file
//   for a folder: the list is empty, and a new folder lands below the file);
// - what an operation refuses is said (Java's rename of a name there already
//   does nothing); what the core does better (filePrograms.ts) holds here
//   too — a paste where the name is there already, a rename to "/".
//
// The image viewer: "Öffnen" over Java's file dialog, the picture, its name
// as the title (Java's title is the file's name alone). Better than Java:
// one picture (Java lays each one opened over the last), a file that is no
// picture is said (Java shows an empty one), as one that is not there.

import type * as Y from 'yjs';
import {
  deleteEntry,
  entryName,
  folderEntries,
  importFile,
  makeFolder,
  openImage,
  parentPath,
  pasteEntry,
  renameEntry,
  VirtualFileSystem,
  type Clipboard,
  type FolderEntry,
  type Id,
} from '@mdg-filius/core';
import { changeFiles, nodeFiles, onBlobsArrive } from '@mdg-filius/doc';
import { WindowState, windowOf } from './windowState.js';

/** A row of the explorer's tree: every folder and file, each folder's entries after it in the order they were made. */
export interface TreeRow {
  readonly path: string;
  readonly name: string;
  readonly kind: 'file' | 'folder';
  readonly depth: number;
}

/** The items of the explorer's menu (Java's popup): on an entry, or on the free space. */
export type ExplorerItem = 'newFolder' | 'delete' | 'cut' | 'copy' | 'paste' | 'rename';

export type NewFolderResult = 'made' | 'noName' | 'invalidName';
export type PasteResult = 'pasted' | 'invalidTarget' | 'nameTaken' | 'missing';
export type RenameResult = 'renamed' | 'noName' | 'nameTaken' | 'invalidName';
export type ImportResult = 'imported' | 'tooLarge' | 'notImported';

export class FileExplorerWindow extends WindowState {
  private folderValue = '/';
  private selectedValue: string | null = null;
  private clipboardValue: Clipboard | null = null;
  /** The window's origin for what it changes in the document. */
  readonly origin: object = {};

  constructor(
    private readonly doc: Y.Doc,
    private readonly node: Id,
  ) {
    super();
    doc.on('update', () => this.changed());
  }

  /** The computer's files as they are now. */
  files(): VirtualFileSystem {
    return nodeFiles(this.doc, this.node) ?? new VirtualFileSystem();
  }

  /** The chosen folder; the nearest folder above it that is there when another removed it. */
  get folder(): string {
    const files = this.files();
    let folder = this.folderValue;
    while (folder !== '/' && !(files.contains(folder) && files.entry(folder).content.kind === 'directory')) folder = parentPath(folder);
    return folder === '/' ? '/' : files.entry(folder).path;
  }

  /** The chosen entry of the folder; none when another removed it. */
  get selected(): string | null {
    const selected = this.selectedValue;
    if (selected === null) return null;
    const files = this.files();
    return files.contains(selected) ? files.entry(selected).path : null;
  }

  get clipboard(): Clipboard | null {
    return this.clipboardValue;
  }

  tree(): TreeRow[] {
    const files = this.files();
    const below = (folder: string, depth: number): TreeRow[] =>
      folderEntries(files, folder).flatMap((entry) => [{ path: entry.path, name: entry.name, kind: entry.kind, depth }, ...(entry.kind === 'folder' ? below(entry.path, depth + 1) : [])]);
    return [{ path: '/', name: '/', kind: 'folder', depth: 0 }, ...below('/', 1)];
  }

  entries(): FolderEntry[] {
    return folderEntries(this.files(), this.folder);
  }

  /** A row of the tree chosen: a folder is the folder then, a file is chosen in its folder. */
  chooseInTree(path: string): void {
    const files = this.files();
    if (!files.contains(path)) return;
    const entry = files.entry(path);
    if (entry.content.kind === 'directory') {
      this.folderValue = entry.path;
      this.selectedValue = null;
    } else {
      this.folderValue = parentPath(entry.path);
      this.selectedValue = entry.path;
    }
    this.changed();
  }

  /** An entry of the list chosen, or none (the free space). */
  choose(path: string | null): void {
    this.selectedValue = path;
    this.changed();
  }

  /** A folder of the list opened (a double click; Java's list opens nothing). */
  open(path: string): void {
    this.chooseInTree(path);
  }

  /** Java's menu: on an entry delete, cut, copy, rename; on the free space a new folder and, with something to paste, paste. */
  menu(onEntry: boolean): ExplorerItem[] {
    return onEntry ? ['delete', 'cut', 'copy', 'rename'] : ['newFolder', ...(this.clipboardValue === null ? [] : (['paste'] as const))];
  }

  private change<T>(operation: (files: VirtualFileSystem) => T): T {
    return changeFiles(this.doc, this.node, this.origin, operation) as T;
  }

  /** "Neuer Ordner": the name as a path from the folder, nothing for a name there already (makeFolder). */
  newFolder(name: string): NewFolderResult {
    if (name.trim() === '') return 'noName';
    const folder = this.folder;
    return this.change((files) => makeFolder(files, folder, name)) ? 'made' : 'invalidName';
  }

  /** "Löschen" of the chosen entry, a folder with all in it (after Java's question, which the panel asks). */
  delete(): boolean {
    const selected = this.selected;
    if (selected === null) return false;
    const folder = this.folder;
    const done = this.change((files) => deleteEntry(files, folder, entryName(selected)));
    this.changed();
    return done;
  }

  /** "Ausschneiden" and "Kopieren": the chosen entry to paste. */
  take(cut: boolean): void {
    const selected = this.selected;
    if (selected === null) return;
    this.clipboardValue = { path: selected, cut };
    this.changed();
  }

  /** "Einfügen" into the folder; what was cut is gone from the clipboard once pasted, a copy stays. */
  paste(): PasteResult {
    const clipboard = this.clipboardValue;
    if (clipboard === null) return 'missing';
    const folder = this.folder;
    const result = this.change((files) => pasteEntry(files, clipboard, folder));
    if (result === 'pasted' && clipboard.cut) this.clipboardValue = null;
    this.changed();
    return result;
  }

  /** "Umbenennen" of the chosen entry: not to no name, not to a name another entry of the folder has. */
  rename(newName: string): RenameResult {
    const selected = this.selected;
    if (selected === null) return 'invalidName';
    if (newName.trim() === '') return 'noName';
    const folder = this.folder;
    const taken = this.entries().some((entry) => entry.path !== selected && entry.name.toLowerCase() === newName.toLowerCase());
    if (taken) return 'nameTaken';
    const done = this.change((files) => renameEntry(files, folder, entryName(selected), newName));
    if (done) this.selectedValue = `${folder === '/' ? '' : folder}/${newName}`;
    this.changed();
    return done ? 'renamed' : 'invalidName';
  }

  /** "Datei importieren": a local file into the folder under the new name (importFile). */
  importLocal(newName: string, localName: string, bytes: Uint8Array): ImportResult {
    const folder = this.folder;
    return this.change((files) => importFile(files, folder, newName, localName, bytes));
  }
}

export type ViewerOpenResult = 'opened' | 'notFound' | 'notImage';

export class ImageViewerWindow extends WindowState {
  private pathValue: string | null = null;

  constructor(
    private readonly doc: Y.Doc,
    private readonly node: Id,
  ) {
    super();
    doc.on('update', () => this.pathValue !== null && this.changed());
    // A picture that is a blob shows once its bytes have come.
    onBlobsArrive(doc, () => this.pathValue !== null && this.changed());
  }

  private files(): VirtualFileSystem {
    return nodeFiles(this.doc, this.node) ?? new VirtualFileSystem();
  }

  /** The picture shown, as the document has it now; none before one is opened or when another removed it. */
  get picture(): { readonly path: string; readonly data: Uint8Array; readonly mediaType: string } | undefined {
    if (this.pathValue === null) return undefined;
    const found = openImage(this.files(), '/', this.pathValue);
    return typeof found === 'string' ? undefined : found;
  }

  /** The program's name, the picture's name once one is shown (Java's setTitle with the file's name). */
  title(programName: string): string {
    const picture = this.picture;
    return picture === undefined ? programName : entryName(picture.path);
  }

  /** "Öffnen" with the dialog's folder and name. */
  open(folder: string, name: string): ViewerOpenResult {
    const found = openImage(this.files(), folder, name);
    if (typeof found === 'string') return found;
    this.pathValue = found.path;
    this.changed();
    return 'opened';
  }
}

export function fileExplorerWindow(doc: Y.Doc, node: Id): FileExplorerWindow {
  return windowOf(doc, node, 'fileExplorer', () => new FileExplorerWindow(doc, node));
}

export function imageViewerWindow(doc: Y.Doc, node: Id): ImageViewerWindow {
  return windowOf(doc, node, 'imageViewer', () => new ImageViewerWindow(doc, node));
}
