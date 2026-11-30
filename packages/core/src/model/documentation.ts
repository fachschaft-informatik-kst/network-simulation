// Ported from filius-ipad (GPLv2/GPLv3):
//   ios/FiliusPad/TopologyEditor/Model/TopologyDocumentation.swift
// Java counterpart: filius.gui.netzwerksicht.GUIDocuItem (RECT = 1, TEXT = 2).
// Rectangles and text boxes drawn over the network.
//
// Java's rules where they differ from Swift's (measured with
// tools/java-oracle's DocuRun, F4.8a): a new item is 100 × 50, a text black
// in Dialog 12, a rectangle grey (204, 204, 204); an item keeps the size and
// font size its file gives it (Swift enlarges to 32 × 24 and keeps sizes
// within 8…72); a text may be italic (Java's style 2) as well as bold; an
// item without a colour shows light grey (Color.LIGHT_GRAY); a drag leaves
// a rectangle at least 20 × 20 and a text 88 × 20; texts lie over
// rectangles, and of one kind the earlier over the later.

import { compareIds, type Id } from '../ids.js';

export type DocumentationItemKind = 'text' | 'rectangle';

/** Components 0…1, as Swift keeps them. */
export interface DocumentationColor {
  readonly red: number;
  readonly green: number;
  readonly blue: number;
  readonly alpha: number;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface DocumentationItem {
  readonly id: Id;
  kind: DocumentationItemKind;
  frame: Rect;
  text: string;
  color: DocumentationColor;
  fontName: string;
  fontSize: number;
  isBold: boolean;
  isItalic: boolean;
  order: number;
}

/** A new item's size, either kind (JDocuElement's constructor). */
export const DOCUMENTATION_NEW_SIZE = { width: 100, height: 50 } as const;

/**
 * The smallest size a drag leaves (JDocuElement: RECT_MIN_WIDTH/HEIGHT; a
 * text's TEXT_MIN_WIDTH/HEIGHT hold for its frame enlarged by the focus,
 * which is 12 wider and 28 higher than the text).
 */
export function documentationMinimumSize(kind: DocumentationItemKind): { readonly width: number; readonly height: number } {
  return kind === 'rectangle' ? { width: 20, height: 20 } : { width: 88, height: 20 };
}
/** The editor's coordinate range; keeps Java `int` export and rendering safe. */
export const DOCUMENTATION_WORLD_BOUNDS: Rect = { x: -10_000, y: -10_000, width: 20_000, height: 20_000 };

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(Math.max(value, 0), 1);
}

export function documentationColor(red: number, green: number, blue: number, alpha = 1): DocumentationColor {
  return { red: clampUnit(red), green: clampUnit(green), blue: clampUnit(blue), alpha: clampUnit(alpha) };
}

const byte = (red: number, green: number, blue: number) => documentationColor(red / 255, green / 255, blue / 255);

export const DOCUMENTATION_BLACK = byte(0, 0, 0);
/** A new rectangle's colour (JDocuElement.panelColor[1]). */
export const DOCUMENTATION_GREY = byte(204, 204, 204);
/** What Java shows for an item its file gives no colour (JDocuElement.setColor(null)). */
export const DOCUMENTATION_LIGHT_GRAY = byte(192, 192, 192);

/** The colours Java's menu offers a text, in its order, three rows (JDocuElement.fontColor). */
export const DOCUMENTATION_TEXT_COLORS: readonly DocumentationColor[] = [
  [0, 0, 0], [102, 102, 102], [153, 153, 153], [179, 179, 179], [255, 255, 255], [255, 0, 0], [179, 163, 199], [79, 130, 189],
  [156, 186, 89], [148, 138, 84], [148, 56, 54], [94, 74, 122], [31, 74, 125], [110, 135, 56], [89, 84, 48],
].map(([red, green, blue]) => byte(red!, green!, blue!));

/** The colours Java's menu offers a rectangle, in its order, three rows (JDocuElement.panelColor). */
export const DOCUMENTATION_RECTANGLE_COLORS: readonly DocumentationColor[] = [
  [0, 0, 0], [204, 204, 204], [235, 235, 235], [255, 255, 255], [255, 201, 201], [252, 201, 163], [255, 255, 227], [212, 207, 181],
  [222, 212, 255], [209, 232, 255], [191, 255, 219], [204, 222, 173],
].map(([red, green, blue]) => byte(red!, green!, blue!));

/** The font sizes Java's menu offers: „Normal“, „Groß“, „Sehr Groß“. */
export const DOCUMENTATION_FONT_SIZES = [12, 18, 24] as const;

/** The font styles Java's menu offers, one at a time: „Normal“, „Kursiv“, „Fett“. */
export type DocumentationFontStyle = 'plain' | 'italic' | 'bold';

/** CGRect.standardized: a negative width or height moves the origin instead. */
function standardized(frame: Rect): Rect {
  const x = frame.width < 0 ? frame.x + frame.width : frame.x;
  const y = frame.height < 0 ? frame.y + frame.height : frame.y;
  return { x, y, width: Math.abs(frame.width), height: Math.abs(frame.height) };
}

/** Its own size (at least one, at most the world), moved inside the world. */
export function normalizedFrame(frame: Rect): Rect {
  const world = DOCUMENTATION_WORLD_BOUNDS;
  const fallback = { x: world.x, y: world.y, ...DOCUMENTATION_NEW_SIZE };
  if (![frame.x, frame.y, frame.width, frame.height].every(Number.isFinite)) return fallback;
  const rect = standardized(frame);
  const width = Math.min(Math.max(rect.width, 1), world.width);
  const height = Math.min(Math.max(rect.height, 1), world.height);
  const x = Math.min(Math.max(rect.x, world.x), world.x + world.width - width);
  const y = Math.min(Math.max(rect.y, world.y), world.y + world.height - height);
  return { x, y, width, height };
}

/** Positive size, entirely inside the world. */
export function isSafeFrame(frame: Rect): boolean {
  const world = DOCUMENTATION_WORLD_BOUNDS;
  if (![frame.x, frame.y, frame.width, frame.height].every(Number.isFinite)) return false;
  if (frame.width <= 0 || frame.height <= 0 || frame.width > world.width || frame.height > world.height) return false;
  return (
    frame.x >= world.x &&
    frame.y >= world.y &&
    frame.x + frame.width <= world.x + world.width &&
    frame.y + frame.height <= world.y + world.height
  );
}

/** A font size as Java keeps it: any positive one; else Java's 12. */
export function normalizedFontSize(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 12;
}

/** A documentation item as Swift's initializer normalizes it, with Java's sizes and font. */
export function documentationItem(fields: {
  id: Id;
  kind: DocumentationItemKind;
  frame: Rect;
  text?: string;
  color: DocumentationColor;
  fontName?: string;
  fontSize?: number;
  isBold?: boolean;
  isItalic?: boolean;
  order: number;
}): DocumentationItem {
  const fontName = (fields.fontName ?? 'Dialog').trim();
  return {
    id: fields.id,
    kind: fields.kind,
    frame: normalizedFrame(fields.frame),
    text: fields.kind === 'text' ? (fields.text ?? '') : '',
    color: fields.color,
    fontName: fontName === '' ? 'Dialog' : fontName,
    fontSize: normalizedFontSize(fields.fontSize ?? 12),
    isBold: fields.isBold ?? false,
    isItalic: fields.isItalic ?? false,
    order: Math.max(0, fields.order),
  };
}

/** Java's style of a font (Font.PLAIN 0, BOLD 1, ITALIC 2, both 3). */
export function documentationFontStyle(item: Pick<DocumentationItem, 'isBold' | 'isItalic'>): number {
  return (item.isBold ? 1 : 0) | (item.isItalic ? 2 : 0);
}

/**
 * The order to draw them in, the last on top: as Java's panel stacks them
 * (GUIDocumentationPanel.updateViewport, the first component on top) —
 * texts over rectangles, of one kind the earlier over the later.
 */
export function inJavaDrawingOrder<T extends Pick<DocumentationItem, 'id' | 'kind' | 'order'>>(items: readonly T[]): T[] {
  const layer = (item: T): number => (item.kind === 'rectangle' ? 0 : 1);
  return [...items].sort((lhs, rhs) => layer(lhs) - layer(rhs) || rhs.order - lhs.order || compareIds(rhs.id, lhs.id));
}

/** Rectangles first, then text, each by order, then by id: the list of the file. */
export function inDeterministicRenderOrder(items: readonly DocumentationItem[]): DocumentationItem[] {
  const layer = (item: DocumentationItem): number => (item.kind === 'rectangle' ? 0 : 1);
  return [...items].sort(
    (lhs, rhs) => layer(lhs) - layer(rhs) || lhs.order - rhs.order || compareIds(lhs.id, rhs.id),
  );
}

export function nextDocumentationOrder(items: readonly DocumentationItem[]): number {
  return Math.max(-1, ...items.map((item) => item.order)) + 1;
}

const UINT64 = (1n << 64n) - 1n;
const FNV_PRIME = 0x100000001b3n;

/**
 * Swift's `deterministicDocumentationUUID(seed:)`: two 64-bit FNV-1a hashes
 * of the seed's UTF-8 bytes (the second with the length mixed in) as the
 * UUID's sixteen bytes, upper case like `uuidString`.
 */
export function deterministicDocumentationUuid(seed: string): Id {
  const bytes = new TextEncoder().encode(seed);
  const hash = (offset: bigint): bigint => {
    let value = offset;
    for (const byte of bytes) value = ((value ^ BigInt(byte)) * FNV_PRIME) & UINT64;
    return value;
  };
  const high = hash(0xcbf29ce484222325n);
  const low = hash(0x84222325cbf29ce4n) ^ BigInt(bytes.length);
  const hex = high.toString(16).padStart(16, '0') + low.toString(16).padStart(16, '0');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`.toUpperCase();
}

/** The edges a drag on an item's border moves (JDocuElement: LEFT_SIZING, RIGHT_SIZING, UPPER_SIZING, LOWER_SIZING). */
export interface DocumentationEdges {
  readonly left?: boolean;
  readonly right?: boolean;
  readonly top?: boolean;
  readonly bottom?: boolean;
}

/**
 * JDocuElement's drag on its border: a moved edge follows the pointer, the
 * opposite one stays; below the kind's smallest size the moved edge stops
 * there. `pointer` is where the pointer is, in the drawing's coordinates.
 */
export function resizedFrame(frame: Rect, kind: DocumentationItemKind, edges: DocumentationEdges, pointer: { readonly x: number; readonly y: number }): Rect {
  const minimum = documentationMinimumSize(kind);
  let { x, y, width, height } = frame;
  if (edges.left === true) {
    const right = frame.x + frame.width;
    width = Math.max(right - pointer.x, minimum.width);
    x = right - width;
  } else if (edges.right === true) {
    width = Math.max(pointer.x - frame.x, minimum.width);
  }
  if (edges.top === true) {
    const bottom = frame.y + frame.height;
    height = Math.max(bottom - pointer.y, minimum.height);
    y = bottom - height;
  } else if (edges.bottom === true) {
    height = Math.max(pointer.y - frame.y, minimum.height);
  }
  return { x, y, width, height };
}
