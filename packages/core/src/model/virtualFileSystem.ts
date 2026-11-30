// Ported from filius-ipad (GPLv2/GPLv3):
//   State/TopologyVirtualFileSystem.swift
// The files of one PC or notebook: a flat map from normalized absolute paths
// to directories and files, case-insensitive lookup that keeps the spelling
// it was created with, and quotas. Every change works on a copy and replaces
// the state only when it succeeds, as Swift's value type does.
//
// Swift compares the path keys by canonical equivalence (a dictionary of
// Strings); the map here is keyed by the NFC form and keeps the spelling of
// the first insertion. Ordering and trimming follow Swift (swiftString.ts).

import {
  containsSwiftControlCharacter,
  swiftBase64Decode,
  swiftCompare,
  swiftEqual,
  swiftHasPrefix,
  swiftLowercased,
  swiftPathExtension,
  swiftTrim,
} from '../util/swiftString.js';
import { DEFAULT_IMAGE_FILES, LEGACY_DEFAULT_IMAGE_BASE64 } from './defaultImages.js';

export type VirtualFileContent =
  | { readonly kind: 'directory' }
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'binary'; readonly data: Uint8Array; readonly mediaType?: string }
  | { readonly kind: 'image'; readonly data: Uint8Array; readonly mediaType: string };

export interface VirtualFileEntry {
  readonly path: string;
  readonly content: VirtualFileContent;
}

export type VirtualFileSystemErrorCode =
  | 'pathMustBeAbsolute'
  | 'pathEscapesRoot'
  | 'invalidPathComponent'
  | 'itemAlreadyExists'
  | 'caseInsensitiveSiblingCollision'
  | 'itemNotFound'
  | 'parentDirectoryNotFound'
  | 'expectedDirectory'
  | 'expectedFile'
  | 'expectedTextFile'
  | 'expectedImageFile'
  | 'directoryNotEmpty'
  | 'cannotMutateRoot'
  | 'cannotMoveDirectoryIntoItself'
  | 'fileSizeQuotaExceeded'
  | 'deviceSizeQuotaExceeded'
  | 'deviceEntryQuotaExceeded'
  | 'totalSizeQuotaExceeded'
  | 'totalEntryQuotaExceeded';

/** Swift's TopologyVirtualFileSystemError: the case and its associated values. */
export class VirtualFileSystemError extends Error {
  constructor(
    readonly code: VirtualFileSystemErrorCode,
    readonly values: readonly (string | number)[] = [],
  ) {
    super(`${code}(${values.join(', ')})`);
    this.name = 'VirtualFileSystemError';
  }
}

function fail(code: VirtualFileSystemErrorCode, ...values: (string | number)[]): never {
  throw new VirtualFileSystemError(code, values);
}

export function isDirectoryContent(content: VirtualFileContent): boolean {
  return content.kind === 'directory';
}

const encoder = new TextEncoder();

/** A text's bytes as UTF-8 — how a text file goes out of a computer (F8) and how the import reads one. */
export function textBytes(text: string): Uint8Array {
  return encoder.encode(text);
}

export function contentByteCount(content: VirtualFileContent): number {
  switch (content.kind) {
    case 'directory':
      return 0;
    case 'text':
      return encoder.encode(content.text).length;
    case 'binary':
    case 'image':
      return content.data.length;
  }
}

export function entryName(path: string): string {
  if (path === '/') return '/';
  return path.split('/').filter((part) => part !== '').at(-1) ?? '';
}

export function parentPath(normalizedPath: string): string {
  if (normalizedPath === '/') return '/';
  const separator = normalizedPath.lastIndexOf('/');
  if (separator < 0) return '/';
  return separator === 0 ? '/' : normalizedPath.slice(0, separator);
}

function depth(path: string): number {
  return path.split('/').filter((part) => part !== '').length;
}

/** Shallow first, then by path — the order Swift applies a set of entries in. */
function byDepthThenPath(lhs: string, rhs: string): number {
  return depth(lhs) - depth(rhs) || swiftCompare(lhs, rhs);
}

/**
 * An absolute path with `\` as `/`, empty and `.` components dropped and `..`
 * resolved; a component with surrounding whitespace or a control character
 * is invalid.
 */
export function normalizedAbsolutePath(rawPath: string): string {
  const path = rawPath.replaceAll('\\', '/');
  if (!path.startsWith('/')) fail('pathMustBeAbsolute', rawPath);
  const components: string[] = [];
  for (const component of path.split('/')) {
    if (component === '' || component === '.') continue;
    if (component === '..') {
      if (components.length === 0) fail('pathEscapesRoot', rawPath);
      components.pop();
      continue;
    }
    if (!swiftEqual(component, swiftTrim(component)) || containsSwiftControlCharacter(component)) {
      fail('invalidPathComponent', component);
    }
    components.push(component);
  }
  return components.length === 0 ? '/' : `/${components.join('/')}`;
}

export const VIRTUAL_FILE_SYSTEM_LIMITS = {
  // The 64 MiB project ceiling leaves headroom below the 128 MiB
  // konfiguration.xml archive-entry limit for Base64 and XML structure.
  maximumFileBytes: 8 * 1024 * 1024,
  maximumDeviceBytes: 32 * 1024 * 1024,
  maximumProjectBytes: 64 * 1024 * 1024,
  maximumDeviceEntries: 4096,
  maximumProjectEntries: 16_384,
} as const;

type Store = Map<string, { path: string; content: VirtualFileContent }>;

function keyOf(path: string): string {
  return path.normalize('NFC');
}

/** The text types Java's importer reads as text, named by a file's extension. */
const TEXT_EXTENSIONS = new Set(['txt', 'html', 'htm', 'css', 'xml', 'csv', 'conf', 'log']);

/** "image/png" → "png", "image/jpeg" → "jpg", as Java names them. */
function javaSubtype(mediaType: string): string {
  const name = mediaType.slice(mediaType.indexOf('/') + 1);
  return name === 'jpeg' ? 'jpg' : name;
}

/**
 * A file's type as Java FILIUS keeps it (Datei.dateiTyp), from what the
 * model keeps: a text file its extension when Java reads that as text, else
 * "text"; an image or binary file its media type's subtype (none: empty).
 * The project export writes it, and a server that names it (Gnutella's
 * Content-type) says it.
 */
export function javaFileTypeName(name: string, content: Exclude<VirtualFileContent, { kind: 'directory' }>): string {
  if (content.kind === 'text') {
    const dot = name.lastIndexOf('.');
    const extension = dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
    return TEXT_EXTENSIONS.has(extension) ? extension : 'text';
  }
  if (content.kind === 'image') return javaSubtype(content.mediaType);
  return content.mediaType === undefined ? '' : javaSubtype(content.mediaType);
}

const IMAGE_TYPES = new Set(['png', 'jpg', 'jpeg', 'gif', 'bmp', 'image']);
const TEXT_TYPES = new Set(['', 'text', 'txt', 'text/txt', 'html', 'htm', 'css', 'xml', 'csv', 'conf', 'log']);

/**
 * Swift's importedContent: an image by type or extension (Base64), text by
 * type, else Base64 as binary data, else text — each fallback with a warning.
 */
/**
 * A file's content as the model keeps it, from Java's type and content
 * (Datei.dateiTyp, getDateiInhalt): an image or an unknown type decoded
 * from Base64, a text type as text; what is no Base64 kept as text or bytes,
 * with a warning. The project import reads files so, and a program that
 * gets a file from another (Gnutella's download).
 */
export function fileContentOfJavaType(rawType: string, content: string, path: string, warn: (message: string) => void = () => {}): VirtualFileContent {
  const type = swiftLowercased(swiftTrim(rawType));
  const extension = swiftLowercased(swiftPathExtension(path));
  const binary = (data: Uint8Array): VirtualFileContent =>
    type === '' ? { kind: 'binary', data } : { kind: 'binary', data, mediaType: `application/${type}` };
  if (IMAGE_TYPES.has(type) || IMAGE_TYPES.has(extension)) {
    const data = swiftBase64Decode(content);
    if (data !== undefined) {
      const subtype = type === 'image' || type === '' ? (extension === '' ? 'png' : extension) : type;
      return { kind: 'image', data, mediaType: `image/${subtype === 'jpg' ? 'jpeg' : subtype}` };
    }
    warn(`Java file '${path}' declared image type '${type}' but was not valid Base64; imported as UTF-8 binary data.`);
    return binary(encoder.encode(content));
  }
  if (TEXT_TYPES.has(type)) return { kind: 'text', text: content };
  const data = swiftBase64Decode(content);
  if (data !== undefined && (data.length > 0 || swiftTrim(content) === '')) {
    warn(`Java file '${path}' used unknown type '${type}'; preserved as binary data.`);
    return binary(data);
  }
  warn(`Java file '${path}' used unknown type '${type}'; preserved as UTF-8 text.`);
  return { kind: 'text', text: content };
}

export class VirtualFileSystem {
  private store: Store;
  private revisionValue = 0;

  constructor() {
    this.store = new Map([[keyOf('/'), { path: '/', content: { kind: 'directory' } }]]);
  }

  /** Counts the changes: different after each one (the simulation room writes a file system back when it changed). */
  get revision(): number {
    return this.revisionValue;
  }

  /** `init(entries:)`: shallow entries first; each parent must exist. */
  static fromEntries(entries: readonly VirtualFileEntry[]): VirtualFileSystem {
    const fileSystem = new VirtualFileSystem();
    const sorted = [...entries].sort((lhs, rhs) => byDepthThenPath(lhs.path, rhs.path));
    for (const entry of sorted) {
      const path = normalizedAbsolutePath(entry.path);
      if (path === '/') fail('itemAlreadyExists', '/');
      if (fileSystem.has(path)) fail('itemAlreadyExists', path);
      if (fileSystem.get(parentPath(path))?.kind !== 'directory') fail('parentDirectoryNotFound', path);
      fileSystem.ensureNoCaseInsensitiveSiblingCollision(path);
      fileSystem.set(path, entry.content);
    }
    fileSystem.validateQuotas();
    return fileSystem;
  }

  /** What a new PC or notebook starts with: notes, a log and three images. */
  static defaultForDevice(): VirtualFileSystem {
    const fileSystem = new VirtualFileSystem();
    const attempt = (change: () => void) => {
      try {
        change();
      } catch {
        // `try?` in Swift: a default that cannot be written is skipped.
      }
    };
    attempt(() => fileSystem.createDirectory('/home'));
    attempt(() => fileSystem.createDirectory('/images'));
    attempt(() => fileSystem.createDirectory('/var/log', true));
    attempt(() => fileSystem.writeTextFile('/home/lab-notes.txt', 'Document deterministic runtime notes here.', false));
    attempt(() => fileSystem.writeTextFile('/home/topology-exports.csv', 'timestamp,event,detail\n', false));
    attempt(() => fileSystem.writeTextFile('/var/log/runtime-events.log', 'Virtual runtime initialized.\n', false));
    for (const image of DEFAULT_IMAGE_FILES) {
      const data = swiftBase64Decode(image.base64);
      if (data === undefined) continue;
      attempt(() => fileSystem.writeImageFile(`/images/${image.name}`, data, 'image/png', false));
    }
    return fileSystem;
  }

  /** Replaces the 1×1 black images of older versions by the current defaults; returns how many. */
  upgradeLegacyDefaultImages(): number {
    const legacy = swiftBase64Decode(LEGACY_DEFAULT_IMAGE_BASE64)!;
    let replaced = 0;
    for (const image of DEFAULT_IMAGE_FILES) {
      const path = `/images/${image.name}`;
      const existing = this.get(path);
      const replacement = swiftBase64Decode(image.base64);
      if (existing?.kind !== 'image' || !bytesEqual(existing.data, legacy) || replacement === undefined) continue;
      this.set(path, { kind: 'image', data: replacement, mediaType: 'image/png' });
      replaced += 1;
    }
    return replaced;
  }

  /** `validateProjectQuotas`: every device's quotas, then the project's totals. */
  static validateProjectQuotas(fileSystems: Iterable<VirtualFileSystem>): void {
    let totalBytes = 0;
    let totalEntries = 0;
    for (const fileSystem of fileSystems) {
      fileSystem.validateQuotas();
      totalBytes += fileSystem.totalFileBytes();
      totalEntries += fileSystem.persistedEntryCount();
    }
    const limits = VIRTUAL_FILE_SYSTEM_LIMITS;
    if (totalBytes > limits.maximumProjectBytes) fail('totalSizeQuotaExceeded', totalBytes, limits.maximumProjectBytes);
    if (totalEntries > limits.maximumProjectEntries) {
      fail('totalEntryQuotaExceeded', totalEntries, limits.maximumProjectEntries);
    }
  }

  // ── Reading ──────────────────────────────────────────────────────────────

  entry(rawPath: string): VirtualFileEntry {
    const path = this.existingPath(rawPath);
    const content = this.get(path);
    if (content === undefined) fail('itemNotFound', path);
    return { path, content };
  }

  contains(rawPath: string): boolean {
    return this.existingPathIfPresent(rawPath) !== undefined;
  }

  allEntries(): VirtualFileEntry[] {
    return [...this.store.values()]
      .map(({ path, content }) => ({ path, content }))
      .sort((lhs, rhs) => swiftCompare(lhs.path, rhs.path));
  }

  /** A directory's entries: directories first, then by name. */
  entries(rawDirectoryPath: string): VirtualFileEntry[] {
    const directoryPath = this.existingPath(rawDirectoryPath);
    const content = this.get(directoryPath);
    if (content === undefined) fail('itemNotFound', directoryPath);
    if (content.kind !== 'directory') fail('expectedDirectory', directoryPath);
    return [...this.store.values()]
      .filter(({ path }) => !swiftEqual(path, directoryPath) && swiftEqual(parentPath(path), directoryPath))
      .map(({ path, content: entryContent }) => ({ path, content: entryContent }))
      .sort((lhs, rhs) => {
        const lhsDirectory = lhs.content.kind === 'directory';
        const rhsDirectory = rhs.content.kind === 'directory';
        if (lhsDirectory !== rhsDirectory) return lhsDirectory ? -1 : 1;
        const byName = swiftCompare(entryName(lhs.path), entryName(rhs.path));
        return byName !== 0 ? byName : swiftCompare(lhs.path, rhs.path);
      });
  }

  /**
   * A directory's entries in the order they were made, as Java's file tree
   * keeps them (its command line lists them so); a file written anew keeps
   * its place.
   */
  entriesInCreationOrder(rawDirectoryPath: string): VirtualFileEntry[] {
    const directoryPath = this.existingPath(rawDirectoryPath);
    if (this.get(directoryPath)?.kind !== 'directory') fail('expectedDirectory', directoryPath);
    return [...this.store.values()]
      .filter(({ path }) => !swiftEqual(path, directoryPath) && swiftEqual(parentPath(path), directoryPath))
      .map(({ path, content }) => ({ path, content }));
  }

  textFile(rawPath: string): string {
    const entry = this.entry(rawPath);
    if (entry.content.kind !== 'text') fail('expectedTextFile', entry.path);
    return entry.content.text;
  }

  imageFile(rawPath: string): { data: Uint8Array; mediaType: string } {
    const entry = this.entry(rawPath);
    if (entry.content.kind !== 'image') fail('expectedImageFile', entry.path);
    return { data: entry.content.data, mediaType: entry.content.mediaType };
  }

  /** Swift's `==`: the same paths (canonically) with equal contents. */
  equals(other: VirtualFileSystem): boolean {
    if (this.store.size !== other.store.size) return false;
    for (const [key, { content }] of this.store) {
      const theirs = other.store.get(key);
      if (theirs === undefined || !contentEqual(content, theirs.content)) return false;
    }
    return true;
  }

  clone(): VirtualFileSystem {
    const copy = new VirtualFileSystem();
    copy.store = new Map(this.store);
    return copy;
  }

  // ── Changing ─────────────────────────────────────────────────────────────

  createDirectory(rawPath: string, recursive = false): void {
    this.transaction((candidate) => candidate.createDirectoryUnchecked(rawPath, recursive));
  }

  writeTextFile(rawPath: string, text: string, overwrite = true): void {
    this.writeFileContent({ kind: 'text', text }, rawPath, overwrite);
  }

  writeBinaryFile(rawPath: string, data: Uint8Array, mediaType?: string, overwrite = true): void {
    this.writeFileContent(
      mediaType === undefined ? { kind: 'binary', data } : { kind: 'binary', data, mediaType },
      rawPath,
      overwrite,
    );
  }

  writeImageFile(rawPath: string, data: Uint8Array, mediaType: string, overwrite = true): void {
    this.writeFileContent({ kind: 'image', data, mediaType }, rawPath, overwrite);
  }

  copyItem(rawSourcePath: string, rawDestinationPath: string, overwrite = false): void {
    this.transaction((candidate) => candidate.copyItemUnchecked(rawSourcePath, rawDestinationPath, overwrite));
  }

  moveItem(rawSourcePath: string, rawDestinationPath: string, overwrite = false): void {
    this.transaction((candidate) => candidate.moveItemUnchecked(rawSourcePath, rawDestinationPath, overwrite));
  }

  /** Renames in place; returns the new path. */
  renameItem(rawPath: string, newName: string): string {
    if (newName.includes('/') || newName.includes('\\')) fail('invalidPathComponent', newName);
    const sourcePath = this.existingPath(rawPath);
    if (sourcePath === '/') fail('cannotMutateRoot');
    const parent = parentPath(sourcePath);
    const destination = normalizedAbsolutePath(parent + (parent === '/' ? '' : '/') + newName);
    this.moveItem(sourcePath, destination);
    return this.existingPath(destination);
  }

  /**
   * Java's rename (Datei.setName, DefaultMutableTreeNode.setUserObject): the
   * entry keeps its place among its folder's entries, also when only its
   * case changes; another entry of the folder may not have the name yet.
   * Returns the new path.
   */
  renameInPlace(rawPath: string, newName: string): string {
    if (newName.includes('/') || newName.includes('\\')) fail('invalidPathComponent', newName);
    const sourcePath = this.existingPath(rawPath);
    if (sourcePath === '/') fail('cannotMutateRoot');
    const destination = normalizedAbsolutePath(join(parentPath(sourcePath), newName));
    if (entryName(destination) !== newName) fail('invalidPathComponent', newName);
    const taken = this.existingPathIfPresent(destination);
    if (taken !== undefined && !swiftEqual(taken, sourcePath)) fail('itemAlreadyExists', destination);
    this.transaction((candidate) => {
      const store: Store = new Map();
      for (const [key, entry] of candidate.store) {
        const inside = entry.path === sourcePath || entry.path.startsWith(`${sourcePath}/`);
        const path = inside ? destination + entry.path.slice(sourcePath.length) : entry.path;
        store.set(inside ? keyOf(path) : key, { path, content: entry.content });
      }
      candidate.store = store;
    });
    return destination;
  }

  deleteItem(rawPath: string, recursive = false): void {
    const path = this.existingPath(rawPath);
    if (path === '/') fail('cannotMutateRoot');
    const content = this.get(path);
    if (content === undefined) fail('itemNotFound', path);
    const descendants = [...this.store.values()].filter((entry) => swiftHasPrefix(entry.path, `${path}/`));
    if (content.kind === 'directory' && !recursive && descendants.length > 0) fail('directoryNotEmpty', path);
    for (const descendant of descendants) this.delete(descendant.path);
    this.delete(path);
  }

  // ── Internals ────────────────────────────────────────────────────────────

  private get(path: string): VirtualFileContent | undefined {
    return this.store.get(keyOf(path))?.content;
  }

  private has(path: string): boolean {
    return this.store.has(keyOf(path));
  }

  /** Assigning to an existing (canonically equal) key keeps its spelling, as a Swift dictionary does. */
  private set(path: string, content: VirtualFileContent): void {
    const key = keyOf(path);
    const existing = this.store.get(key);
    this.store.set(key, { path: existing?.path ?? path, content });
    this.revisionValue += 1;
  }

  private delete(path: string): void {
    this.store.delete(keyOf(path));
    this.revisionValue += 1;
  }

  private transaction(change: (candidate: VirtualFileSystem) => void): void {
    const candidate = this.clone();
    change(candidate);
    candidate.validateQuotas();
    this.store = candidate.store;
    this.revisionValue += 1;
  }

  private persistedEntryCount(): number {
    return Math.max(0, this.store.size - 1);
  }

  private totalFileBytes(): number {
    let total = 0;
    for (const { content } of this.store.values()) total += contentByteCount(content);
    return total;
  }

  private validateQuotas(): void {
    const limits = VIRTUAL_FILE_SYSTEM_LIMITS;
    for (const { path, content } of this.allEntries()) {
      if (content.kind === 'directory') continue;
      const bytes = contentByteCount(content);
      if (bytes > limits.maximumFileBytes) fail('fileSizeQuotaExceeded', path, bytes, limits.maximumFileBytes);
    }
    const bytes = this.totalFileBytes();
    if (bytes > limits.maximumDeviceBytes) fail('deviceSizeQuotaExceeded', bytes, limits.maximumDeviceBytes);
    const entries = this.persistedEntryCount();
    if (entries > limits.maximumDeviceEntries) fail('deviceEntryQuotaExceeded', entries, limits.maximumDeviceEntries);
  }

  private createDirectoryUnchecked(rawPath: string, recursive: boolean): void {
    const normalized = normalizedAbsolutePath(rawPath);
    if (normalized === '/') return;
    const existing = this.existingPathIfPresent(normalized);
    if (existing !== undefined) fail('itemAlreadyExists', existing);

    const rawParent = parentPath(normalized);
    let parent = this.existingPathIfPresent(rawParent);
    if (parent === undefined) {
      if (!recursive) fail('parentDirectoryNotFound', normalized);
      this.createDirectoryUnchecked(rawParent, true);
      parent = this.existingPath(rawParent);
    }
    if (this.get(parent)?.kind !== 'directory') fail('parentDirectoryNotFound', normalized);
    const destination = join(parent, entryName(normalized));
    this.ensureNoCaseInsensitiveSiblingCollision(destination);
    this.set(destination, { kind: 'directory' });
  }

  private writeFileContent(content: VirtualFileContent, rawPath: string, overwrite: boolean): void {
    const candidate = this.clone();
    const normalized = normalizedAbsolutePath(rawPath);
    if (normalized === '/') fail('expectedFile', normalized);

    let destination: string;
    const existing = candidate.existingPathIfPresent(normalized);
    if (existing !== undefined) {
      destination = existing;
      if (!overwrite) {
        if (swiftEqual(existing, normalized)) fail('itemAlreadyExists', existing);
        fail('caseInsensitiveSiblingCollision', existing, normalized);
      }
      if (candidate.get(existing)?.kind === 'directory') fail('expectedFile', existing);
    } else {
      const parent = candidate.existingPath(parentPath(normalized));
      if (candidate.get(parent)?.kind !== 'directory') fail('parentDirectoryNotFound', normalized);
      destination = join(parent, entryName(normalized));
      candidate.ensureNoCaseInsensitiveSiblingCollision(destination);
    }
    candidate.set(destination, content);
    candidate.validateQuotas();
    this.store = candidate.store;
    this.revisionValue += 1;
  }

  /** The subtree at `sourcePath`, shallow first. */
  private subtree(sourcePath: string): { path: string; content: VirtualFileContent }[] {
    return [...this.store.values()]
      .filter(({ path }) => swiftEqual(path, sourcePath) || swiftHasPrefix(path, `${sourcePath}/`))
      .sort((lhs, rhs) => byDepthThenPath(lhs.path, rhs.path));
  }

  /** What copy and move check, and the destination they clear, before they write. */
  private prepareTransfer(
    sourcePath: string,
    sourceContent: VirtualFileContent,
    destinationPath: string,
    overwrite: boolean,
    skipSource: boolean,
  ): void {
    if (
      sourceContent.kind === 'directory' &&
      (swiftHasPrefix(destinationPath, `${sourcePath}/`) || swiftHasPrefix(sourcePath, `${destinationPath}/`))
    ) {
      fail('cannotMoveDirectoryIntoItself', sourcePath, destinationPath);
    }
    const destinationExisting = this.existingPathIfPresent(destinationPath);
    if (destinationExisting !== undefined && !(skipSource && swiftEqual(destinationExisting, sourcePath))) {
      if (!overwrite) fail('itemAlreadyExists', destinationExisting);
      const destinationContent = this.get(destinationExisting);
      if (destinationContent === undefined) fail('itemNotFound', destinationExisting);
      if ((destinationContent.kind === 'directory') !== (sourceContent.kind === 'directory')) {
        fail(sourceContent.kind === 'directory' ? 'expectedDirectory' : 'expectedFile', destinationExisting);
      }
      this.removeItemTree(destinationExisting);
    }
    if (this.get(parentPath(destinationPath))?.kind !== 'directory') fail('parentDirectoryNotFound', destinationPath);
    this.ensureNoCaseInsensitiveSiblingCollision(destinationPath);
  }

  private copyItemUnchecked(rawSourcePath: string, rawDestinationPath: string, overwrite: boolean): void {
    const sourcePath = this.existingPath(rawSourcePath);
    const normalizedDestination = normalizedAbsolutePath(rawDestinationPath);
    if (sourcePath === '/') fail('cannotMutateRoot');
    const sourceContent = this.get(sourcePath);
    if (sourceContent === undefined) fail('itemNotFound', sourcePath);
    const destinationPath = this.canonicalDestinationPath(normalizedDestination);
    if (swiftEqual(destinationPath, sourcePath)) {
      if (overwrite) return;
      fail('itemAlreadyExists', destinationPath);
    }
    this.prepareTransfer(sourcePath, sourceContent, destinationPath, overwrite, true);
    for (const { path, content } of this.subtree(sourcePath)) {
      this.set(destinationPath + path.slice(sourcePath.length), content);
    }
  }

  private moveItemUnchecked(rawSourcePath: string, rawDestinationPath: string, overwrite: boolean): void {
    const sourcePath = this.existingPath(rawSourcePath);
    const normalizedDestination = normalizedAbsolutePath(rawDestinationPath);
    if (sourcePath === '/') fail('cannotMutateRoot');
    const sourceContent = this.get(sourcePath);
    if (sourceContent === undefined) fail('itemNotFound', sourcePath);
    const destinationPath = this.canonicalDestinationPath(normalizedDestination);
    if (swiftEqual(destinationPath, sourcePath)) return;
    this.prepareTransfer(sourcePath, sourceContent, destinationPath, overwrite, false);
    const entries = this.subtree(sourcePath);
    for (const { path } of entries) this.delete(path);
    for (const { path, content } of entries) {
      this.set(destinationPath + path.slice(sourcePath.length), content);
    }
  }

  private canonicalDestinationPath(normalizedPath: string): string {
    const existing = this.existingPathIfPresent(normalizedPath);
    if (existing !== undefined) return existing;
    const parent = this.existingPath(parentPath(normalizedPath));
    return join(parent, entryName(normalizedPath));
  }

  private existingPathIfPresent(rawPath: string): string | undefined {
    try {
      return this.existingPath(rawPath);
    } catch {
      return undefined;
    }
  }

  /** The stored spelling of a path, looked up component by component, case-insensitively. */
  private existingPath(rawPath: string): string {
    const normalized = normalizedAbsolutePath(rawPath);
    if (normalized === '/') return '/';
    let current = '/';
    for (const component of normalized.split('/').filter((part) => part !== '')) {
      const wanted = swiftLowercased(component);
      const candidates = [...this.store.values()]
        .filter(
          ({ path }) => swiftEqual(parentPath(path), current) && swiftEqual(swiftLowercased(entryName(path)), wanted),
        )
        .map(({ path }) => path);
      if (candidates.length !== 1) fail('itemNotFound', normalized);
      current = candidates[0]!;
    }
    return current;
  }

  private removeItemTree(path: string): void {
    for (const entry of [...this.store.values()]) {
      if (swiftEqual(entry.path, path) || swiftHasPrefix(entry.path, `${path}/`)) this.delete(entry.path);
    }
  }

  private ensureNoCaseInsensitiveSiblingCollision(path: string): void {
    const parent = parentPath(path);
    const name = swiftLowercased(entryName(path));
    const existing = [...this.store.values()]
      .map((entry) => entry.path)
      .filter(
        (candidate) =>
          !swiftEqual(candidate, path) &&
          swiftEqual(parentPath(candidate), parent) &&
          swiftEqual(swiftLowercased(entryName(candidate)), name),
      )
      .sort(swiftCompare)[0];
    if (existing !== undefined) fail('caseInsensitiveSiblingCollision', existing, path);
  }
}

function join(parent: string, name: string): string {
  return parent === '/' ? `/${name}` : `${parent}/${name}`;
}

function bytesEqual(lhs: Uint8Array, rhs: Uint8Array): boolean {
  return lhs.length === rhs.length && lhs.every((byte, index) => byte === rhs[index]);
}

function contentEqual(lhs: VirtualFileContent, rhs: VirtualFileContent): boolean {
  if (lhs.kind !== rhs.kind) return false;
  switch (lhs.kind) {
    case 'directory':
      return true;
    case 'text':
      return swiftEqual(lhs.text, (rhs as typeof lhs).text);
    case 'binary':
    case 'image': {
      const other = rhs as typeof lhs;
      return lhs.mediaType === other.mediaType && bytesEqual(lhs.data, other.data);
    }
  }
}
