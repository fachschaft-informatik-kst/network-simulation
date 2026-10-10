// A focused documentation item's handles for a finger (Java has none: its
// edges are a band of 7 for the mouse): where they stand on the screen, and
// where its grip and its three-dot button go, clear of them and of the
// surface's edge. All in screen pixels; Canvas draws them and takes the drag.

import type { Point, Size } from "./viewport.js";

/** A finger's target: a handle, the grip, the three-dot button. */
export const TARGET = 44;
/** How far the grip and the three-dot button stand from the item's corners. */
export const ABOVE = 48;

export interface Edges {
  readonly left: boolean;
  readonly right: boolean;
  readonly top: boolean;
  readonly bottom: boolean;
}

export const NO_EDGE: Edges = {
  left: false,
  right: false,
  top: false,
  bottom: false,
};

/** The item's frame on the screen. */
export interface ScreenRect extends Point, Size {}

/** Each handle: where on the frame (0 to 1 across and down), the edges a drag on it moves, the mouse's cursor. */
export const HANDLES: readonly {
  readonly name: string;
  readonly at: Point;
  readonly edges: Edges;
  readonly cursor: string;
}[] = [
  {
    name: "top-left",
    at: { x: 0, y: 0 },
    edges: { ...NO_EDGE, left: true, top: true },
    cursor: "nwse-resize",
  },
  {
    name: "top",
    at: { x: 0.5, y: 0 },
    edges: { ...NO_EDGE, top: true },
    cursor: "ns-resize",
  },
  {
    name: "top-right",
    at: { x: 1, y: 0 },
    edges: { ...NO_EDGE, right: true, top: true },
    cursor: "nesw-resize",
  },
  {
    name: "right",
    at: { x: 1, y: 0.5 },
    edges: { ...NO_EDGE, right: true },
    cursor: "ew-resize",
  },
  {
    name: "bottom-right",
    at: { x: 1, y: 1 },
    edges: { ...NO_EDGE, right: true, bottom: true },
    cursor: "nwse-resize",
  },
  {
    name: "bottom",
    at: { x: 0.5, y: 1 },
    edges: { ...NO_EDGE, bottom: true },
    cursor: "ns-resize",
  },
  {
    name: "bottom-left",
    at: { x: 0, y: 1 },
    edges: { ...NO_EDGE, left: true, bottom: true },
    cursor: "nesw-resize",
  },
  {
    name: "left",
    at: { x: 0, y: 0.5 },
    edges: { ...NO_EDGE, left: true },
    cursor: "ew-resize",
  },
];

/**
 * The handles an item shows at its size on the screen: its corners while it
 * is two targets wide and high (else the bottom right one only, so that its
 * middle still moves it), the middle of a side three targets long.
 */
export function shownHandles(size: Size): readonly string[] {
  if (size.width < 2 * TARGET || size.height < 2 * TARGET)
    return ["bottom-right"];
  return HANDLES.filter(({ at }) => {
    const corner = at.x !== 0.5 && at.y !== 0.5;
    return corner || (at.x === 0.5 ? size.width : size.height) >= 3 * TARGET;
  }).map(({ name }) => name);
}

/** How far into the item a handle's target reaches where the item is too small for targets on its edge. */
const OVERLAP = 6;

/**
 * Where a handle's target stands (its middle) and its dot, from the target's
 * middle. On its corner or edge, the dot in the middle; on an item too small
 * for that (only the bottom right one shown), the target lies outside it,
 * reaching in by OVERLAP, with the dot still on the corner — else it would
 * cover the item, and its middle would neither move it nor open its menu.
 */
export function handlePlace(
  name: string,
  frame: ScreenRect,
): { readonly centre: Point; readonly dot: Point } {
  const { at } = HANDLES.find((each) => each.name === name)!;
  const point = {
    x: frame.x + at.x * frame.width,
    y: frame.y + at.y * frame.height,
  };
  if (shownHandles(frame).length > 1)
    return { centre: point, dot: { x: 0, y: 0 } };
  const out = TARGET / 2 - OVERLAP;
  return {
    centre: { x: point.x + out, y: point.y + out },
    dot: { x: -out, y: -out },
  };
}

/** Whether a target's middle leaves the whole target on the surface. */
const fits = (surface: Size) => (at: Point) =>
  at.x >= TARGET / 2 &&
  at.x <= surface.width - TARGET / 2 &&
  at.y >= TARGET / 2 &&
  at.y <= surface.height - TARGET / 2;

/** A text's grip, its middle: above its top left corner, else left of it, else below its bottom left one — the first on the surface. */
export function gripPlace(frame: ScreenRect, surface: Size): Point {
  const places = [
    { x: frame.x, y: frame.y - ABOVE },
    { x: frame.x - ABOVE, y: frame.y },
    { x: frame.x, y: frame.y + frame.height + ABOVE },
  ];
  return places.find(fits(surface)) ?? places[0]!;
}

/**
 * The three-dot button's middle: above the top right corner (right of a
 * narrow text's grip), else right of it, else below the bottom right one —
 * the first on the surface and clear of the grip.
 */
export function menuPlace(
  frame: ScreenRect,
  surface: Size,
  grip: Point | null,
): Point {
  const right = frame.x + frame.width;
  const places = [
    {
      x: grip === null ? right : Math.max(right, grip.x + TARGET + 4),
      y: frame.y - ABOVE,
    },
    { x: right + ABOVE, y: frame.y },
    { x: right, y: frame.y + frame.height + ABOVE },
  ];
  const clear = (at: Point) =>
    grip === null ||
    Math.abs(at.x - grip.x) >= TARGET ||
    Math.abs(at.y - grip.y) >= TARGET;
  return places.find((at) => fits(surface)(at) && clear(at)) ?? places[0]!;
}
