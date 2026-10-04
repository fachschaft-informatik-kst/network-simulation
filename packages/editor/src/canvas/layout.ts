// Where Java draws a device and a cable (filius.gui.netzwerksicht), so that a
// project looks as on the school's PCs and worksheets fit.
//
// A device is a JSidebarButton: its icon above, its label below, centred. The
// position a file stores is the button's top left corner. Its width is the
// wider of label and icon plus 5 and twice the border of 8, its height the
// font's height plus the icon's plus 5 (JSidebarButton.getWidth/getHeight);
// the icon sits at the top. A cable runs between the middles of the two
// buttons — a little below the icons' middles — as a quadratic curve whose
// control point lies a quarter, or for a falling line three quarters, across
// the rectangle the two ends span (JCablePanel.paintComponent, Java's
// default icons; integer arithmetic as Java's).

import type { NodeKind } from '@mdg-filius/core';
import type { Point, Rect } from './viewport.js';

/**
 * The label's font. Java takes the system's look and feel (Main: the system
 * look and feel), so its labels are as large as the saving machine's: in the
 * bounds of the files Java 2.5 and later saved, mostly a font 17 high whose
 * widths are Arial's at 14 px ("Vermittlungsrechner" 126 wide in Java, 125
 * here). Arial is what most of them ran on (Windows) and what the editor
 * mostly runs on (Helvetica on an iPad has its widths).
 */
export const JAVA_LABEL_FONT = '14px Arial, Helvetica, "Liberation Sans", "DejaVu Sans", sans-serif';
/** Its FontMetrics.getHeight, as most of the files' bounds have it. */
export const JAVA_LABEL_FONT_HEIGHT = 17;
export const JAVA_LABEL_ASCENT = 14;
const BORDER = 8;

/** Java's default icons (IconMode.DEFAULT) and their sizes. */
export const ICONS = {
  server: { width: 64, height: 94 },
  laptop: { width: 84, height: 80 },
  switch: { width: 70, height: 52 },
  cloud: { width: 70, height: 52 },
  router: { width: 77, height: 58 },
  gateway: { width: 77, height: 58 },
  modem: { width: 80, height: 56 },
} as const;

export type IconName = keyof typeof ICONS;

export function iconOf(kind: NodeKind, cloud: boolean): IconName {
  switch (kind) {
    case 'pc':
      return 'server';
    case 'notebook':
      return 'laptop';
    case 'networkSwitch':
      return cloud ? 'cloud' : 'switch';
    case 'router':
      return 'router';
    case 'gateway':
      return 'gateway';
    case 'remoteLink':
      return 'modem';
    case 'unsupported':
      // As the iPad app draws a device it does not know.
      return 'cloud';
  }
}

export interface DeviceBox extends Rect {
  readonly icon: IconName;
  readonly iconRect: Rect;
  /** The label's baseline, centred at x. */
  readonly label: Point;
  /** Where cables meet the device. */
  readonly center: Point;
}

/** A device's button, as JSidebarButton lays it out, with the label's width as the browser measures it. */
export function deviceBox(node: { readonly kind: NodeKind; readonly cloud: boolean; readonly x: number; readonly y: number }, labelWidth: number): DeviceBox {
  const icon = iconOf(node.kind, node.cloud);
  const size = ICONS[icon];
  const width = Math.max(Math.round(labelWidth), size.width) + 5 + 2 * BORDER;
  const height = JAVA_LABEL_FONT_HEIGHT + size.height + 5;
  return {
    x: node.x,
    y: node.y,
    width,
    height,
    icon,
    iconRect: { x: node.x + (width - size.width) / 2, y: node.y, width: size.width, height: size.height },
    label: { x: node.x + width / 2, y: node.y + size.height + JAVA_LABEL_ASCENT },
    center: { x: Math.trunc(node.x + 0.5 * width), y: Math.trunc(node.y + 0.5 * height) },
  };
}

/** JCablePanel's bounds: the rectangle the two ends span, with 2 to spare (updateBounds). */
export function cableFrame(first: Point, second: Point): Rect {
  const left = Math.min(first.x, second.x) - 2;
  const top = Math.min(first.y, second.y) - 2;
  return { x: left, y: top, width: Math.abs(first.x - second.x) + 4, height: Math.abs(first.y - second.y) + 4 };
}

/** JCablePanel's quadratic curve between two devices' middles: its control point. */
export function cableControl(first: Point, second: Point): Point {
  const [x1, y1, x2, y2] = [first.x, first.y, second.x, second.y];
  // The control point is relative to the panel's bounds.
  const { x: left, y: top } = cableFrame(first, second);
  let controlX = Math.trunc((x1 - left + x2 - left) / 4);
  if ((x1 > x2 && y1 > y2) || (x1 < x2 && y1 < y2)) controlX = 3 * controlX;
  const controlY = Math.trunc((y1 - top + y2 - top) / 4);
  return { x: left + controlX, y: top + controlY };
}

/** JCablePanel's curve, as an SVG path. */
export function cablePath(first: Point, second: Point): string {
  const control = cableControl(first, second);
  return `M ${first.x} ${first.y} Q ${control.x} ${control.y} ${second.x} ${second.y}`;
}

/** The rectangle around all of them. */
export function bounds(rects: readonly Rect[]): Rect {
  if (rects.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  const left = Math.min(...rects.map((rect) => rect.x));
  const top = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.width));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}
