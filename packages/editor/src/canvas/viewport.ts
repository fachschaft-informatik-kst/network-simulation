// The view onto the surface: how far it is zoomed and shifted — the
// arithmetic behind it, without a browser.
//
// Copied from the dashboard's Kanban pinboard (frontend/src/apps/kanban/
// zoom.js; the rights are ours, plan §7.1) and changed from a scrolled
// container to a transform, as an SVG surface wants it:
//
//     screen pixel = surface pixel × scale + shift
//
// Surface pixels are Java's: what the document stores and the .fls file has.
// Screen pixels are what the browser reports for a pointer.

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 2;

/** The steps of the two buttons: a fixed ladder, so that one gets back to 100 % without searching. */
export const ZOOM_STEPS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2] as const;

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Rect extends Point, Size {}

export interface Viewport {
  readonly scale: number;
  /** Where the surface's origin is on the screen. */
  readonly x: number;
  readonly y: number;
}

export const clampZoom = (zoom: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

/** The next step up, from any value in between. */
export function zoomIn(zoom: number): number {
  return ZOOM_STEPS.find((step) => step > zoom + 0.001) ?? MAX_ZOOM;
}

/** The next step down. */
export function zoomOut(zoom: number): number {
  const smaller = ZOOM_STEPS.filter((step) => step < zoom - 0.001);
  return smaller.at(-1) ?? MIN_ZOOM;
}

export function toSurface(viewport: Viewport, point: Point): Point {
  return { x: (point.x - viewport.x) / viewport.scale, y: (point.y - viewport.y) / viewport.scale };
}

export function toScreen(viewport: Viewport, point: Point): Point {
  return { x: point.x * viewport.scale + viewport.x, y: point.y * viewport.scale + viewport.y };
}

/**
 * Zoomed to a scale so that a point stays put — the pointer for the wheel,
 * the middle between two fingers, the middle of the view for the buttons.
 * Without it the content jumps away from where one zooms.
 */
export function zoomedAt(viewport: Viewport, scale: number, point: Point): Viewport {
  const to = clampZoom(scale);
  const surface = toSurface(viewport, point);
  return { scale: to, x: point.x - surface.x * to, y: point.y - surface.y * to };
}

export function shifted(viewport: Viewport, by: Point): Viewport {
  return { ...viewport, x: viewport.x + by.x, y: viewport.y + by.y };
}

/**
 * The view in which the content fits, in the middle, with a margin. Never
 * above 100 %: fitting means zooming out until all is in view; three devices
 * on a large screen at 200 % is not what anyone means by it.
 */
export function fitted(content: Rect, view: Size, margin = 24): Viewport {
  if (!(content.width > 0) || !(content.height > 0) || !(view.width > 2 * margin) || !(view.height > 2 * margin)) {
    return { scale: 1, x: margin - (content.width > 0 ? content.x : 0), y: margin - (content.height > 0 ? content.y : 0) };
  }
  const scale = clampZoom(Math.min(1, (view.width - 2 * margin) / content.width, (view.height - 2 * margin) / content.height));
  return {
    scale,
    x: (view.width - content.width * scale) / 2 - content.x * scale,
    y: (view.height - content.height * scale) / 2 - content.y * scale,
  };
}

/** The distance between two touches: the measure of the pinch. */
export function spread(first: Point, second: Point): number {
  return Math.hypot(second.x - first.x, second.y - first.y);
}

/** The middle between two touches. */
export function middle(first: Point, second: Point): Point {
  return { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 };
}
