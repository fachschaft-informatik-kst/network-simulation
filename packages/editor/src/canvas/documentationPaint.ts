// How Java paints a documentation item (JDocuElement.setColor, paintComponent;
// measured with tools/java-oracle's DocuRun): a rectangle in the
// documentation mode in its colour at an opacity of 200, else opaque and a
// fifth of the way to white; its border four fifths of its colour; corners
// rounded (an arc of 10). A text has a light grey border in the
// documentation mode only. What has the focus there shows a translucent
// blue band and a blue border; a text's frame then grows around it (6 to
// the left and up, 12 wider, 28 higher), the band to take hold of.

import type { DocumentationItemKind } from '@mdg-filius/core';
import type { DocumentationView } from '@mdg-filius/doc';

type Color = DocumentationView['color'];
const byte = (unit: number) => Math.round(unit * 255);

/** Java's opacity of a rectangle in the documentation mode (transparentColor). */
export const DOCUMENTATION_OPACITY = 200;
/** JDocuElement.panelFocusColor and borderFocusColor; the text's border (textPanelBorderNormalColor). */
export const FOCUS_BAND = 'rgba(56, 152, 248, 0.3)';
export const FOCUS_BORDER = 'rgb(122, 186, 250)';
export const TEXT_BORDER = 'rgb(179, 179, 179)';
/** The width of the band an edge is taken by (TEXT_BORDER_WIDTH). */
export const EDGE_BAND = 7;

/** A rectangle's fill: its colour at Java's opacity in the documentation mode, else opaque, a fifth of the way to white. */
export function rectangleFill(color: Color, documenting: boolean): string {
  const [red, green, blue] = [byte(color.red), byte(color.green), byte(color.blue)];
  if (documenting) return `rgba(${red}, ${green}, ${blue}, ${DOCUMENTATION_OPACITY / 255})`;
  const lighter = (value: number) => 255 + Math.trunc(((value - 255) * 8) / 10);
  return `rgb(${lighter(red)}, ${lighter(green)}, ${lighter(blue)})`;
}

/** A rectangle's border: four fifths of its colour. */
export function rectangleBorder(color: Color): string {
  const darker = (unit: number) => Math.trunc((byte(unit) * 4) / 5);
  return `rgb(${darker(color.red)}, ${darker(color.green)}, ${darker(color.blue)})`;
}

export function textColor(color: Color): string {
  return `rgba(${byte(color.red)}, ${byte(color.green)}, ${byte(color.blue)}, ${color.alpha})`;
}

/**
 * The editor's dark scheme (not Java's — it has none; the exported image and
 * the report keep Java's paint): a rectangle's colour as a tint of the dark
 * surface, stronger while documenting, its border the colour itself, faded.
 */
export function darkRectangleFill(color: Color, documenting: boolean): string {
  return `rgba(${byte(color.red)}, ${byte(color.green)}, ${byte(color.blue)}, ${documenting ? 0.28 : 0.2})`;
}

export function darkRectangleBorder(color: Color): string {
  return `rgba(${byte(color.red)}, ${byte(color.green)}, ${byte(color.blue)}, 0.7)`;
}

/** A text's colour on the dark surface: drawn towards the light text colour, so that Java's black reads as light and a red as a light red. */
export function darkTextColor(color: Color): string {
  return `color-mix(in oklab, ${textColor(color)} 15%, var(--canvas-label))`;
}

/** Java's logical font names as the browser has them; any other a font of that name, else sans-serif. */
export function fontFamily(name: string): string {
  switch (name.toLowerCase()) {
    case 'dialog':
    case 'sansserif':
      return 'sans-serif';
    case 'serif':
      return 'serif';
    case 'monospaced':
    case 'dialoginput':
      return 'monospace';
    default:
      return `"${name.replaceAll('"', '')}", sans-serif`;
  }
}

export interface Frame {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Where a focused item is taken hold of: a rectangle by itself, a text by its frame grown around it. */
export function holdFrame(item: Frame & { readonly kind: DocumentationItemKind }, focused: boolean): Frame {
  if (item.kind === 'rectangle' || !focused) return item;
  return { x: item.x - 6, y: item.y - 6, width: item.width + 12, height: item.height + 28 };
}

/** The edges within `band` of a point inside a frame (none: the middle, which moves it); of two opposite ones the drag takes the left or upper. */
export function edgesAt(frame: Frame, point: { readonly x: number; readonly y: number }, band: number): { left: boolean; right: boolean; top: boolean; bottom: boolean } {
  const left = point.x - frame.x <= band;
  const right = frame.x + frame.width - point.x <= band;
  const top = point.y - frame.y <= band;
  const bottom = frame.y + frame.height - point.y <= band;
  return { left, right, top, bottom };
}
