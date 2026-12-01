// The surface (plan §7.1, §7.2): the devices with Java's icons and labels,
// the cables, the documentation items, in an SVG; and what a finger or the
// mouse does on it.
//
// - On the empty surface: a drag moves it, two fingers zoom, a tap clears
//   the selection. The wheel moves it, with Ctrl (a trackpad's pinch) zooms.
// - On a device: a tap selects it, a drag moves it, a long press (or the
//   three-dot button of the selected one) opens its menu. With the cable
//   tool a drag from one device to another plugs a cable, and so do two
//   taps, one on each (Java's way).
// - On a cable: a tap selects it, a long press opens its menu.
// - In the simulation a tap on a device chooses it and opens its menu at
//   once (Java's click opens a desktop or a table; its menu holds both), and
//   nothing moves; there is no three-dot button.
// - In the documentation mode the documentation items lie over the network
//   and take the pointer (Java's documentation panel moves to the top): a
//   tap gives one the focus, a drag on a rectangle (on a text: on the band
//   around it while it has the focus) moves it, on its edge resizes it,
//   a long press opens its menu. The devices take nothing. For a finger
//   (Java has none) the focused item shows handles of 44 px: its corners and
//   the middles of its long enough sides resize it, and a text has one above
//   its top left corner that moves it — its middle is the field typed into.
//   Its three-dot button stands above its top right corner, clear of them
//   (each moves aside where the surface ends). A tap on a handle is one on
//   what lies under it, a long press opens the item's menu; on an item too
//   small for handles on its edge the one left stands outside its corner.
//
// The pointer is captured only once it has moved: captured at once, it would
// take the click from whatever lies under it (pointer-capture trap; jsdom
// never shows it, Playwright does). The surface sets touch-action: none, so
// that the browser's own zoom and scroll stay out of a gesture on it (M7).

import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { resizedFrame, type NodeKind } from '@mdg-filius/core';
import type { LinkTraffic } from '@mdg-filius/protocol';
import type { DocumentationView, NodeView, TopologyView } from '@mdg-filius/doc';
import { useTranslate } from '../i18n/i18n.js';
import { ICON_URLS } from './icons.js';
import { bounds, cableControl, cablePath, deviceBox, ICONS, iconOf, JAVA_LABEL_FONT, type DeviceBox } from './layout.js';
import { fitted, middle, shifted, spread, toScreen, toSurface, zoomedAt, zoomIn, zoomOut, type Point, type Size, type Viewport } from './viewport.js';
import { ZoomBar } from './ZoomBar.js';
import { gripPlace, handlePlace, HANDLES, menuPlace, NO_EDGE, shownHandles, TARGET, type Edges } from './handles.js';
import { darkRectangleBorder, darkRectangleFill, darkTextColor, EDGE_BAND, edgesAt, FOCUS_BAND, FOCUS_BORDER, fontFamily, holdFrame, rectangleBorder, rectangleFill, textColor, type Frame } from './documentationPaint.js';

/** How far a pointer moves before a press becomes a drag. */
export const DRAG_THRESHOLD = 4;
/** How long a press lasts before it opens the menu. */
export const LONG_PRESS_MILLISECONDS = 500;
export type Selection = { readonly kind: 'device'; readonly id: string } | { readonly kind: 'link'; readonly id: string } | { readonly kind: 'doc'; readonly id: string };
export type Tool = 'select' | 'cable';
/** Where on a home router's button a cable meets it: Java takes the left half for WAN, the right for LAN. */
export type Side = 'left' | 'right';

export interface CanvasHandle {
  /** The top left corner for a new device whose icon's middle is at a point of the screen; null outside the surface. */
  placeAt(kind: NodeKind, name: string, clientX: number, clientY: number): Point | null;
  /** The same, in the middle of what is in view. */
  placeInView(kind: NodeKind, name: string): Point;
  /** The drawing's point under a point of the screen; null outside the surface. */
  surfacePointAt(clientX: number, clientY: number): Point | null;
  /** The drawing's point in the middle of what is in view. */
  surfaceCentre(): Point;
}

/** Where a focused text is typed into: its frame on the screen and the scale it is drawn at. */
export interface ScreenFrame {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly scale: number;
}

export interface CanvasProps {
  readonly classroom?: boolean;
  readonly view: TopologyView;
  readonly tool?: Tool;
  readonly selection?: Selection | null;
  /** The device a cable starts at, after a first tap with the cable tool. */
  readonly cableFrom?: { readonly id: string; readonly side: Side } | null;
  readonly onSelect?: (selection: Selection | null) => void;
  /** A device dragged: its button's new top left corner. */
  readonly onMoveDevice?: (id: string, x: number, y: number) => void;
  /** A drag of a device or an item over: let go, taken by the browser, or turned into a pinch by a second finger. */
  readonly onMoveEnd?: () => void;
  readonly onCableStart?: (from: { readonly id: string; readonly side: Side } | null) => void;
  readonly onCable?: (from: { readonly id: string; readonly side: Side }, to: { readonly id: string; readonly side: Side }) => void;
  readonly onMenu?: (target: Selection, at: Point) => void;
  /** A cable drawn active, as Java draws the cable of the card whose tab is open (Kabel.setAktiv). */
  readonly highlightedLink?: string | null;
  /**
   * The simulation: a tap on a device chooses it and opens its menu (Java's
   * click opens a desktop or a table; here the menu holds them), as a long
   * press does; nothing moves, as in Java's simulation mode. The
   * documentation mode: see above.
   */
  readonly mode?: 'design' | 'simulation' | 'documentation';
  /**
   * Who only reads (on F): a tap still chooses a device (its sheet shows
   * what it holds), but nothing moves, no cable is begun or chosen, no
   * documentation item is chosen or changed, and nothing has a menu.
   */
  readonly locked?: boolean;
  /** The devices others in the project have chosen, with their colours (plan §7.4): a frame each. */
  readonly chosenBy?: ReadonlyMap<string, readonly string[]>;
  /** A documentation item moved or resized: its new frame. */
  readonly onDocFrame?: (id: string, frame: Frame) => void;
  /** The field a focused text is typed into, over the surface at its frame. */
  readonly renderDocText?: (item: DocumentationView, frame: ScreenFrame) => React.ReactNode;
  /** The cables that carry a frame now, drawn as Java draws them then (JCablePanel.farbeBlinken). */
  readonly activeLinks?: ReadonlySet<string>;
  readonly traffic?: ReadonlyMap<string, LinkTraffic>;
  /** A line under a device's label, by node (how a modem stands while the simulation runs). */
  readonly notes?: ReadonlyMap<string, DeviceNote>;
}

/** A line under a device's label: its text, and whether it is good news, a wait or trouble. */
export interface DeviceNote {
  readonly text: string;
  readonly tone: 'good' | 'waiting' | 'trouble';
}

const NOTE_COLORS: Readonly<Record<DeviceNote['tone'], string>> = { good: 'var(--accent)', waiting: 'var(--text-secondary)', trouble: 'var(--danger)' };
/** How far the note sits below the label's baseline. */
const NOTE_LINE = 14;

const NO_LINKS: ReadonlySet<string> = new Set();
const NO_NOTES: ReadonlyMap<string, DeviceNote> = new Map();
const NO_CHOICES: ReadonlyMap<string, readonly string[]> = new Map();
const NO_COLORS: readonly string[] = [];

/** The label's width in Java's font, measured once per text. */
function useTextWidth(): (text: string) => number {
  const cache = useRef(new Map<string, number>());
  const context = useMemo(() => document.createElement('canvas').getContext('2d'), []);
  return useCallback(
    (text: string) => {
      const known = cache.current.get(text);
      if (known !== undefined) return known;
      if (context === null) return text.length * 7;
      context.font = JAVA_LABEL_FONT;
      const width = context.measureText(text).width;
      cache.current.set(text, width);
      return width;
    },
    [context],
  );
}


function Documentation({ item, documenting, focused }: { readonly item: DocumentationView; readonly documenting: boolean; readonly focused: boolean }) {
  const hold = holdFrame(item, focused);
  // The focus (documentation mode): a translucent blue band with a blue border, around a text, inside a rectangle.
  const focus = !focused ? null : (
    <rect className="doc-focus" x={hold.x + 1} y={hold.y + 1} width={hold.width - 2} height={hold.height - 2} rx={5} fill={FOCUS_BAND} stroke={FOCUS_BORDER} strokeWidth={2} />
  );
  if (item.kind === 'rectangle') {
    const inset = focused ? EDGE_BAND : 1;
    return (
      <g data-doc={item.id} data-focused={focused ? 'true' : undefined}>
        {focus}
        <rect
          className="doc-rectangle"
          x={item.x + inset}
          y={item.y + inset}
          width={Math.max(0, item.width - 2 * inset)}
          height={Math.max(0, item.height - 2 * inset)}
          rx={5}
          fill={rectangleFill(item.color, documenting)}
          stroke={focused ? 'none' : rectangleBorder(item.color)}
          strokeWidth={1}
          // The dark scheme's paint (sheet.css takes it): Java's is for a white surface.
          style={{ '--doc-fill-dark': darkRectangleFill(item.color, documenting), '--doc-stroke-dark': focused ? 'none' : darkRectangleBorder(item.color) } as CSSProperties}
        />
      </g>
    );
  }
  return (
    <g data-doc={item.id} data-focused={focused ? 'true' : undefined}>
      {focus}
      {/* While it has the focus, the field typed into draws its words. */}
      <foreignObject x={item.x} y={item.y} width={item.width} height={item.height}>
        <div
          className="doc-text"
          style={{
            boxSizing: 'border-box',
            padding: 1,
            // The words' colour, in the dark scheme drawn towards light (sheet.css).
            ...({ '--doc-ink': textColor(item.color), '--doc-ink-dark': darkTextColor(item.color) } as CSSProperties),
            font: `${item.italic ? 'italic ' : ''}${item.bold ? 'bold ' : ''}${item.size}px ${fontFamily(item.font)}`,
            whiteSpace: 'pre-wrap',
            overflowWrap: 'break-word',
            overflow: 'hidden',
            width: '100%',
            height: '100%',
            border: documenting && !focused ? '1px solid var(--doc-text-border)' : undefined,
            visibility: focused ? 'hidden' : undefined,
          }}
        >
          {item.text}
        </div>
      </foreignObject>
    </g>
  );
}

function Device({
  node,
  box,
  kindName,
  selected,
  pending,
  chosenBy,
  note,
}: {
  readonly node: NodeView;
  readonly box: DeviceBox;
  readonly kindName: string;
  readonly selected: boolean;
  readonly pending: boolean;
  /** The colours of the others who have chosen it, each a frame further out. */
  readonly chosenBy: readonly string[];
  readonly note: DeviceNote | undefined;
}) {
  return (
    <g
      className="device"
      data-node={node.id}
      data-box={`${box.x} ${box.y} ${box.width} ${box.height}`}
      data-selected={selected ? 'true' : undefined}
      role="img"
      aria-label={note === undefined ? `${kindName}: ${node.label}` : `${kindName}: ${node.label} – ${note.text}`}
      style={{ cursor: 'pointer' }}
    >
      {/* The whole button takes the pointer, as Java's label does. */}
      <rect x={box.x} y={box.y} width={box.width} height={box.height} fill="transparent" />
      {chosenBy.map((color, index) => (
        <rect
          key={color}
          className="chosen-by"
          data-color={color}
          x={box.x - 5 - 3 * index}
          y={box.y - 5 - 3 * index}
          width={box.width + 10 + 6 * index}
          height={box.height + 10 + 6 * index}
          rx={8}
          fill="none"
          stroke={color}
          strokeWidth={2}
          pointerEvents="none"
        />
      ))}
      {selected || pending ? (
        <rect
          x={box.x - 2}
          y={box.y - 2}
          width={box.width + 4}
          height={box.height + 4}
          rx={6}
          fill="color-mix(in srgb, var(--accent) 12%, transparent)"
          stroke="var(--accent)"
          strokeWidth={2}
          strokeDasharray={pending ? '6 4' : undefined}
        />
      ) : null}
      <image href={ICON_URLS[box.icon]} x={box.iconRect.x} y={box.iconRect.y} width={box.iconRect.width} height={box.iconRect.height} />
      <text x={box.label.x} y={box.label.y} textAnchor="middle" style={{ font: JAVA_LABEL_FONT, fill: 'var(--canvas-label)' }}>
        {node.label}
      </text>
      {note === undefined ? null : (
        <text data-note={note.tone} x={box.label.x} y={box.label.y + NOTE_LINE} textAnchor="middle" style={{ font: JAVA_LABEL_FONT, fill: NOTE_COLORS[note.tone] }}>
          {note.text}
        </text>
      )}
    </g>
  );
}

type Gesture =
  | { readonly kind: 'background'; readonly start: Point; moved: boolean; last: Point }
  | { readonly kind: 'pinch'; spread: number; middle: Point }
  | { readonly kind: 'device'; readonly id: string; readonly start: Point; readonly origin: Point; readonly side: Side; moved: boolean; longPressed: boolean }
  | { readonly kind: 'link'; readonly id: string; readonly start: Point; moved: boolean; longPressed: boolean }
  | {
      readonly kind: 'doc';
      readonly id: string;
      readonly start: Point;
      readonly origin: Frame;
      /** The edges a drag moves; none: it moves the item; null: it does nothing (a text without the focus). */
      readonly edges: { left: boolean; right: boolean; top: boolean; bottom: boolean } | null;
      /** Begun on a handle: a tap without a drag is one on what lies under it. */
      readonly handle?: boolean;
      moved: boolean;
      longPressed: boolean;
    };

export const Canvas = forwardRef<CanvasHandle, CanvasProps>(function Canvas(
  {
    view,
    classroom = false,
    tool = 'select',
    selection = null,
    cableFrom = null,
    onSelect,
    onMoveDevice,
    onMoveEnd,
    onCableStart,
    onCable,
    onMenu,
    highlightedLink = null,
    mode = 'design',
    locked = false,
    chosenBy = NO_CHOICES,
    activeLinks = NO_LINKS,
    traffic,
    notes = NO_NOTES,
    onDocFrame,
    renderDocText,
  },
  handle,
) {
  const t = useTranslate();
  const surface = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const [viewport, setViewport] = useState<Viewport | null>(null);
  const [band, setBand] = useState<{ readonly from: Point; readonly to: Point; readonly hint: string | null } | null>(null);
  const textWidth = useTextWidth();

  const boxes = useMemo(() => new Map(view.nodes.map((node) => [node.id, deviceBox(node, textWidth(node.label))])), [view.nodes, textWidth]);
  const content = useMemo(() => bounds([...boxes.values(), ...view.docs.map((item) => ({ x: item.x, y: item.y, width: item.width, height: item.height }))]), [boxes, view.docs]);
  const kinds = useMemo(() => new Map(view.nodes.map((node) => [node.id, node.kind])), [view.nodes]);

  useLayoutEffect(() => {
    const element = surface.current;
    if (element === null) return undefined;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry!.contentRect.width, height: entry!.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // The first view shows all; after that the view is the user's.
  useEffect(() => {
    if (viewport === null && size.width > 0 && size.height > 0) setViewport(fitted(content, size));
  }, [viewport, size, content]);

  // Docking/undocking the virtual desktop changes the available canvas width.
  // Refit once on this change, not on every packet or document update.
  const lastCanvasWidth = useRef(0);
  useEffect(() => {
    const before = lastCanvasWidth.current;
    lastCanvasWidth.current = size.width;
    if (classroom && mode === 'simulation' && before > 0 && size.width > 0 && size.height > 0 && before !== size.width) setViewport(fitted(content, size));
  }, [classroom, mode, size, content]);

  const current = viewport ?? { scale: 1, x: 0, y: 0 };
  const currentRef = useRef(current);
  currentRef.current = current;
  const local = useCallback((clientX: number, clientY: number): Point => {
    const rect = surface.current!.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  }, []);

  /** A new device's top left corner, its icon's middle at a point of the surface. */
  const cornerFor = useCallback(
    (kind: NodeKind, name: string, point: Point): Point => {
      const box = deviceBox({ kind, cloud: false, x: 0, y: 0 }, textWidth(name));
      return { x: point.x - box.width / 2, y: point.y - ICONS[iconOf(kind, false)].height / 2 };
    },
    [textWidth],
  );

  useImperativeHandle(
    handle,
    () => ({
      placeAt(kind, name, clientX, clientY) {
        const rect = surface.current?.getBoundingClientRect();
        if (rect === undefined || clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return null;
        return cornerFor(kind, name, toSurface(currentRef.current, local(clientX, clientY)));
      },
      placeInView(kind, name) {
        const rect = surface.current?.getBoundingClientRect();
        const width = rect?.width ?? 0, height = rect?.height ?? 0;
        if (classroom && width > 0 && height > 0) {
          // Click-to-add searches visible free space instead of stacking every device
          // in the centre. Preserve the original geometry for existing projects.
          const candidates = [0.25, 0.5, 0.75].flatMap(x => [0.38, 0.65, 0.85].map(y => ({ x: width * x, y: height * y })));
          for (const point of candidates) {
            const corner = cornerFor(kind, name, toSurface(currentRef.current, point));
            const next = deviceBox({ kind, cloud: false, ...corner }, textWidth(name));
            if ([...boxes.values()].every(box => next.x + next.width + 12 <= box.x || box.x + box.width + 12 <= next.x || next.y + next.height + 12 <= box.y || box.y + box.height + 12 <= next.y)) return corner;
          }
        }
        return cornerFor(kind, name, toSurface(currentRef.current, { x: width / 2, y: height / 2 }));
      },
      surfacePointAt(clientX, clientY) {
        const rect = surface.current?.getBoundingClientRect();
        if (rect === undefined || clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return null;
        return toSurface(currentRef.current, local(clientX, clientY));
      },
      surfaceCentre() {
        const rect = surface.current?.getBoundingClientRect();
        return toSurface(currentRef.current, { x: (rect?.width ?? 0) / 2, y: (rect?.height ?? 0) / 2 });
      },
    }),
    [cornerFor, local, classroom, boxes, textWidth],
  );

  /** The device under a screen point, and which half of its button. */
  const deviceAt = useCallback(
    (point: Point): { id: string; side: Side } | null => {
      const surfacePoint = toSurface(currentRef.current, point);
      // The topmost (drawn last) first.
      for (const node of [...view.nodes].reverse()) {
        const box = boxes.get(node.id)!;
        if (surfacePoint.x >= box.x && surfacePoint.x <= box.x + box.width && surfacePoint.y >= box.y && surfacePoint.y <= box.y + box.height) {
          return { id: node.id, side: surfacePoint.x - box.x < box.width / 2 ? 'left' : 'right' };
        }
      }
      return null;
    },
    [view.nodes, boxes],
  );

  const hintAt = useCallback(
    (target: { id: string; side: Side } | null) => (target !== null && kinds.get(target.id) === 'gateway' ? t(target.side === 'left' ? 'cable.wan' : 'cable.lan') : null),
    [kinds, t],
  );

  const simulating = mode === 'simulation';
  const documenting = mode === 'documentation';
  const focusedDoc = documenting && selection?.kind === 'doc' ? selection.id : null;

  /** The documentation item under a screen point, the topmost first (drawn last), with the focused text's band. */
  const docAt = useCallback(
    (point: Point): { item: DocumentationView; hold: Frame } | null => {
      const surfacePoint = toSurface(currentRef.current, point);
      for (const item of [...view.docs].reverse()) {
        const hold = holdFrame(item, item.id === focusedDoc);
        if (surfacePoint.x >= hold.x && surfacePoint.x <= hold.x + hold.width && surfacePoint.y >= hold.y && surfacePoint.y <= hold.y + hold.height) return { item, hold };
      }
      return null;
    },
    [view.docs, focusedDoc],
  );
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<Gesture | null>(null);
  const longPress = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearLongPress = () => {
    if (longPress.current !== null) clearTimeout(longPress.current);
    longPress.current = null;
  };
  const capture = (pointerId: number) => {
    if (surface.current !== null && !surface.current.hasPointerCapture(pointerId)) surface.current.setPointerCapture(pointerId);
  };

  /** Whether a gesture was on a device or an item: its end lets the editor write what it was dragging, if anything (a tap, a long press, the cable tool drag nothing). */
  const draggedSomething = (now: Gesture | null) => now?.kind === 'device' || now?.kind === 'doc';

  const onPointerDown = (event: React.PointerEvent<Element>) => {
    const point = local(event.clientX, event.clientY);
    pointers.current.set(event.pointerId, point);
    // A press that takes the place of a drag ends it where it is: a second finger (a pinch), or WebKit's
    // second pointerdown for a finger that is already down, which it sends when another one comes.
    if (draggedSomething(gesture.current)) onMoveEnd?.();
    if (pointers.current.size === 2) {
      // A second finger: a pinch, whatever the first one did.
      clearLongPress();
      setBand(null);
      const [first, second] = [...pointers.current.values()] as [Point, Point];
      gesture.current = { kind: 'pinch', spread: spread(first, second), middle: middle(first, second) };
      for (const id of pointers.current.keys()) capture(id);
      return;
    }
    if (pointers.current.size > 2) return;
    const target = event.target as Element;
    const linkId = target.closest('[data-link-hit]')?.getAttribute('data-link-hit');
    if (documenting && locked) {
      gesture.current = { kind: 'background', start: point, moved: false, last: point };
      return;
    }
    if (documenting) {
      const found = docAt(point);
      if (found === null) {
        gesture.current = { kind: 'background', start: point, moved: false, last: point };
        return;
      }
      const { item, hold } = found;
      // An edge's band: Java's, wider for a finger at a small zoom, but never more than a third of the item (its middle moves it);
      // a text without the focus is only chosen (Java moves it in its band).
      const band = Math.max(EDGE_BAND, Math.min(10 / currentRef.current.scale, Math.min(hold.width, hold.height) / 3));
      const movable = item.kind === 'rectangle' || item.id === focusedDoc;
      const edges = movable ? edgesAt(hold, toSurface(currentRef.current, point), band) : null;
      gesture.current = { kind: 'doc', id: item.id, start: point, origin: { x: item.x, y: item.y, width: item.width, height: item.height }, edges, moved: false, longPressed: false };
      longPress.current = setTimeout(() => {
        const now = gesture.current;
        if (now?.kind !== 'doc' || now.moved) return;
        now.longPressed = true;
        onMenu?.({ kind: 'doc', id: now.id }, now.start);
      }, LONG_PRESS_MILLISECONDS);
      return;
    }
    const device = deviceAt(point);
    if (device !== null) {
      const box = boxes.get(device.id)!;
      gesture.current = { kind: 'device', id: device.id, start: point, origin: { x: box.x, y: box.y }, side: device.side, moved: false, longPressed: false };
      longPress.current = setTimeout(() => {
        const now = gesture.current;
        if (now?.kind !== 'device' || now.moved || (locked && !simulating)) return;
        now.longPressed = true;
        onMenu?.({ kind: 'device', id: now.id }, now.start);
      }, LONG_PRESS_MILLISECONDS);
    } else if (linkId !== undefined && linkId !== null && !simulating && !locked) {
      gesture.current = { kind: 'link', id: linkId, start: point, moved: false, longPressed: false };
      longPress.current = setTimeout(() => {
        const now = gesture.current;
        if (now?.kind !== 'link' || now.moved) return;
        now.longPressed = true;
        onMenu?.({ kind: 'link', id: now.id }, now.start);
      }, LONG_PRESS_MILLISECONDS);
    } else {
      gesture.current = { kind: 'background', start: point, moved: false, last: point };
    }
  };

  /** A finger on a handle of the focused item: the drag resizes it by those edges, or (none) moves it. */
  const onHandleDown = (id: string, edges: Edges) => (event: React.PointerEvent<HTMLDivElement>) => {
    // A second finger: a pinch, as on the surface.
    if (pointers.current.size > 0) {
      onPointerDown(event);
      return;
    }
    const item = view.docs.find((each) => each.id === id);
    if (item === undefined) return;
    const point = local(event.clientX, event.clientY);
    pointers.current.set(event.pointerId, point);
    gesture.current = { kind: 'doc', id, start: point, origin: { x: item.x, y: item.y, width: item.width, height: item.height }, edges: { ...edges }, handle: true, moved: false, longPressed: false };
    // A long press opens the item's menu, as on the item.
    longPress.current = setTimeout(() => {
      const now = gesture.current;
      if (now?.kind !== 'doc' || now.moved) return;
      now.longPressed = true;
      onMenu?.({ kind: 'doc', id: now.id }, now.start);
    }, LONG_PRESS_MILLISECONDS);
    // Captured at once: a handle is no button, there is no click to take; the surface follows the drag from here.
    // WebKit still gives a tap's end to the handle (measured: pointerup on the handle, with the capture on the
    // surface), so the handle hands its events on too — else the finger would stay down, and the next one pinch.
    capture(event.pointerId);
  };


  const onPointerMove = (event: React.PointerEvent<Element>) => {
    if (!pointers.current.has(event.pointerId)) return;
    const point = local(event.clientX, event.clientY);
    pointers.current.set(event.pointerId, point);
    const now = gesture.current;
    if (now === null) return;
    if (now.kind === 'pinch') {
      if (pointers.current.size !== 2) return;
      const [first, second] = [...pointers.current.values()] as [Point, Point];
      const nextSpread = spread(first, second);
      const nextMiddle = middle(first, second);
      setViewport((before) => {
        const base = before ?? currentRef.current;
        const zoomed = zoomedAt(base, base.scale * (nextSpread / Math.max(1, now.spread)), now.middle);
        return shifted(zoomed, { x: nextMiddle.x - now.middle.x, y: nextMiddle.y - now.middle.y });
      });
      gesture.current = { kind: 'pinch', spread: nextSpread, middle: nextMiddle };
      return;
    }
    if (!now.moved) {
      if (Math.hypot(point.x - now.start.x, point.y - now.start.y) < DRAG_THRESHOLD) return;
      // A drag from now on: captured only now (see above).
      now.moved = true;
      clearLongPress();
      capture(event.pointerId);
    }
    if (now.kind === 'doc') {
      if (now.longPressed || now.edges === null) return;
      const scale = currentRef.current.scale;
      const delta = { x: (point.x - now.start.x) / scale, y: (point.y - now.start.y) / scale };
      const { left, right, top, bottom } = now.edges;
      const kind = view.docs.find((item) => item.id === now.id)?.kind ?? 'rectangle';
      if (!left && !right && !top && !bottom) {
        onDocFrame?.(now.id, { ...now.origin, x: now.origin.x + delta.x, y: now.origin.y + delta.y });
      } else {
        // The moved edge follows the pointer from where it was (JDocuElement.mouseDragged).
        const edge = { x: (left ? now.origin.x : now.origin.x + now.origin.width) + delta.x, y: (top ? now.origin.y : now.origin.y + now.origin.height) + delta.y };
        onDocFrame?.(now.id, resizedFrame(now.origin, kind, now.edges, edge));
      }
      return;
    }
    if (now.kind === 'background') {
      // The step taken now: the updater runs later, when `last` has moved on.
      const step = { x: point.x - now.last.x, y: point.y - now.last.y };
      now.last = point;
      setViewport((before) => shifted(before ?? currentRef.current, step));
    } else if (now.kind === 'device' && !now.longPressed && !simulating && !locked) {
      if (tool === 'cable') {
        const from = boxes.get(now.id)!.center;
        const target = deviceAt(point);
        setBand({ from, to: toSurface(currentRef.current, point), hint: target?.id === now.id ? null : hintAt(target) });
      } else {
        const scale = currentRef.current.scale;
        onMoveDevice?.(now.id, now.origin.x + (point.x - now.start.x) / scale, now.origin.y + (point.y - now.start.y) / scale);
      }
    }
  };

  const onPointerUp = (event: React.PointerEvent<Element>) => {
    const point = pointers.current.get(event.pointerId) ?? local(event.clientX, event.clientY);
    pointers.current.delete(event.pointerId);
    if (surface.current?.hasPointerCapture(event.pointerId) === true) surface.current.releasePointerCapture(event.pointerId);
    clearLongPress();
    const now = gesture.current;
    const [remaining] = [...pointers.current.values()];
    // A pinch that loses a finger goes on as a move of the surface with the other.
    gesture.current = remaining === undefined ? null : { kind: 'background', start: remaining, moved: true, last: remaining };
    if (now === null || now.kind === 'pinch' || event.type === 'pointercancel') {
      setBand(null);
      // The browser took the pointer: a drag ends where it is, as it would have stood in the document.
      if (draggedSomething(now)) onMoveEnd?.();
      return;
    }
    if (now.kind === 'doc') {
      if (now.longPressed) return;
      if (now.moved) onMoveEnd?.();
      else if (now.handle === true) {
        // A handle lies over what is near the item's edge (a text in a rectangle's corner): a tap is meant for that.
        const under = docAt(now.start);
        onSelect?.(under === null ? null : { kind: 'doc', id: under.item.id });
      } else onSelect?.({ kind: 'doc', id: now.id });
      return;
    }
    if (now.kind === 'background') {
      if (!now.moved) {
        onSelect?.(null);
        if (cableFrom !== null) onCableStart?.(null);
      }
      return;
    }
    if (now.kind === 'link') {
      if (!now.moved && !now.longPressed) onSelect?.({ kind: 'link', id: now.id });
      return;
    }
    if (now.longPressed) return;
    if (simulating) {
      if (now.moved) return;
      const target = { kind: 'device', id: now.id } as const;
      onSelect?.(target);
      onMenu?.(target, now.start);
      return;
    }
    if (locked) {
      if (!now.moved) onSelect?.({ kind: 'device', id: now.id });
      return;
    }
    if (tool === 'cable') {
      setBand(null);
      const from = { id: now.id, side: now.side };
      if (now.moved) {
        const target = deviceAt(point);
        if (target !== null && target.id !== now.id) onCable?.(from, target);
      } else if (cableFrom === null) {
        onCableStart?.(from);
      } else if (cableFrom.id === now.id) {
        onCableStart?.(null);
      } else {
        onCable?.(cableFrom, from);
      }
      return;
    }
    if (now.moved) onMoveEnd?.();
    else onSelect?.({ kind: 'device', id: now.id });
  };

  // The wheel: with Ctrl (and a trackpad's pinch, which comes as Ctrl and the wheel) it zooms, else it moves.
  // Registered by hand: React's wheel listener is passive and could not keep the page from zooming.
  useEffect(() => {
    const element = surface.current;
    if (element === null) return undefined;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const point = local(event.clientX, event.clientY);
      setViewport((before) => {
        const base = before ?? { scale: 1, x: 0, y: 0 };
        if (event.ctrlKey || event.metaKey) return zoomedAt(base, base.scale * Math.exp(-event.deltaY * 0.01), point);
        return shifted(base, { x: -event.deltaX, y: -event.deltaY });
      });
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [local]);

  /** A handle's own moves and ends, handed on (see onHandleDown). */
  const handleEvents = { onPointerMove, onPointerUp, onPointerCancel: onPointerUp };

  // The three-dot button of what is selected — at a device's top right corner, in a cable's middle — in screen pixels (44 px for a finger).
  const menuAnchor = ((): Point | null => {
    if (selection?.kind === 'device') {
      const box = boxes.get(selection.id);
      return box === undefined ? null : { x: box.x + box.width, y: box.y };
    }
    if (selection?.kind === 'doc') {
      const item = view.docs.find((each) => each.id === selection.id);
      if (item === undefined) return null;
      const hold = holdFrame(item, item.id === focusedDoc);
      return { x: hold.x + hold.width, y: hold.y };
    }
    if (selection?.kind === 'link') {
      const link = view.links.find((each) => each.id === selection.id);
      const [source, target] = [boxes.get(link?.sourceNode ?? ''), boxes.get(link?.targetNode ?? '')];
      return source === undefined || target === undefined ? null : middle(source.center, target.center);
    }
    return null;
  })();
  // The focused item's handles and, for a text, its grip, in screen pixels; none for who only reads.
  const handled = ((): { readonly item: DocumentationView; readonly frame: { x: number; y: number; width: number; height: number } } | null => {
    const item = focusedDoc === null || locked ? undefined : view.docs.find((each) => each.id === focusedDoc);
    if (item === undefined) return null;
    const hold = holdFrame(item, true);
    const corner = toScreen(current, { x: hold.x, y: hold.y });
    return { item, frame: { x: corner.x, y: corner.y, width: hold.width * current.scale, height: hold.height * current.scale } };
  })();
  // A text's grip and the three-dot button, clear of the handles and of the surface's edge (handles.ts).
  const grip = handled === null || handled.item.kind !== 'text' ? null : gripPlace(handled.frame, size);
  const anchored = menuAnchor === null ? null : toScreen(current, menuAnchor);
  const menuButton = anchored === null || selection?.kind !== 'doc' || handled === null ? anchored : menuPlace(handled.frame, size, grip);

  const centre = { x: size.width / 2, y: size.height / 2 };
  const style: CSSProperties = { width: '100%', height: '100%', display: 'block', background: 'var(--canvas-bg)', touchAction: 'none', userSelect: 'none' };
  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}>
      <svg
        ref={surface}
        className="filius-canvas"
        data-tool={tool}
        data-mode={mode}
        role="application"
        aria-label={t('canvas.label')}
        style={{ ...style, cursor: tool === 'cable' ? 'crosshair' : 'default' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onContextMenu={(event) => event.preventDefault()}
      >
        <g className="surface" transform={`translate(${current.x} ${current.y}) scale(${current.scale})`}>
          {documenting ? null : (
            <g className="docs">
              {view.docs.map((item) => (
                <Documentation key={item.id} item={item} documenting={false} focused={false} />
              ))}
            </g>
          )}
          <g className="cables" fill="none">
            {view.links.map((link) => {
              const [source, target] = [boxes.get(link.sourceNode), boxes.get(link.targetNode)];
              // Drawn tolerantly: a cable whose device is gone (before the janitor) is left out.
              if (source === undefined || target === undefined) return null;
              const d = cablePath(source.center, target.center);
              const selected = selection?.kind === 'link' && selection.id === link.id;
              const active = simulating ? activeLinks.has(link.id) : highlightedLink === link.id;
              const packet = simulating && classroom ? traffic?.get(link.id) : undefined;
              const control = cableControl(source.center, target.center);
              const midpoint = { x: (source.center.x + 2*control.x + target.center.x)/4, y: (source.center.y + 2*control.y + target.center.y)/4 };
              const label = packet?.protocol.slice(0, 18) ?? '';
              return (
                <g key={link.id}>
                  <path
                    data-link={link.id}
                    data-selected={selected ? 'true' : undefined}
                    data-active={active || packet ? 'true' : undefined}
                    data-traffic-layer={packet?.layer}
                    d={d}
                    strokeWidth={selected || packet ? 4 : 2}
                    stroke={packet ? `var(--kst-layer-${packet.layer})` : selected ? 'var(--accent)' : active ? 'var(--canvas-cable-active)' : link.wireless ? 'var(--canvas-cable-wireless)' : 'var(--canvas-cable)'}
                    strokeDasharray={link.wireless ? '10' : undefined}
                  />
                  {packet && <g className="kst-packet-label" data-traffic-protocol={packet.protocol} data-layer={packet.layer} pointerEvents="none" transform={`translate(${midpoint.x} ${midpoint.y}) scale(${1/current.scale})`}>
                    <title>{packet.protocol}</title>
                    <rect x={-Math.max(32,label.length*3.8+14)} y={-12} width={Math.max(64,label.length*7.6+28)} height={24} rx={8} fill={`var(--kst-layer-${packet.layer})`} stroke="var(--surface-card)" strokeWidth={1.5}/>
                    <g transform={`translate(${-Math.max(32,label.length*3.8+14)+7} -6)`} stroke="white" strokeWidth={1.4} strokeLinecap="round" fill="none"><rect width={12} height={12} rx={2}/><path d="M3 4h6M3 8h4"/></g>
                    <text x={8} y={4} textAnchor="middle" fill="white" fontSize={11} fontWeight={650}>{label}</text>
                  </g>}
                  {/* A wide, invisible line to tap: 2 px is no target for a finger. */}
                  <path data-link-hit={link.id} d={d} stroke="transparent" strokeWidth={16 / current.scale} style={{ cursor: 'pointer' }} />
                </g>
              );
            })}
          </g>
          <g className="devices">
            {view.nodes.map((node) => (
              <Device
                key={node.id}
                node={node}
                box={boxes.get(node.id)!}
                kindName={t(`device.${node.kind}`)}
                selected={selection?.kind === 'device' && selection.id === node.id}
                chosenBy={chosenBy.get(node.id) ?? NO_COLORS}
                pending={cableFrom?.id === node.id}
                note={notes.get(node.id)}
              />
            ))}
          </g>
          {documenting ? (
            <g className="docs">
              {view.docs.map((item) => (
                <Documentation key={item.id} item={item} documenting focused={item.id === focusedDoc} />
              ))}
            </g>
          ) : null}
          {band === null ? null : (
            <g className="cable-preview" pointerEvents="none">
              <line x1={band.from.x} y1={band.from.y} x2={band.to.x} y2={band.to.y} stroke="var(--accent)" strokeWidth={2 / current.scale} strokeDasharray="6 4" />
              {band.hint === null ? null : (
                <text x={band.to.x + 12 / current.scale} y={band.to.y - 12 / current.scale} style={{ font: JAVA_LABEL_FONT, fill: 'var(--accent)' }} data-hint>
                  {band.hint}
                </text>
              )}
            </g>
          )}
        </g>
      </svg>
      {(() => {
        const item = focusedDoc === null ? undefined : view.docs.find((each) => each.id === focusedDoc && each.kind === 'text');
        if (item === undefined || renderDocText === undefined) return null;
        const corner = toScreen(current, { x: item.x, y: item.y });
        return renderDocText(item, { left: corner.x, top: corner.y, width: item.width * current.scale, height: item.height * current.scale, scale: current.scale });
      })()}
      {handled === null ? null : (
        <div className="doc-handles" data-handles={handled.item.id}>
          {HANDLES.filter(({ name }) => shownHandles(handled.frame).includes(name)).map(({ name, edges, cursor }) => {
            const { centre, dot } = handlePlace(name, handled.frame);
            return (
              <div
                key={name}
                className="doc-handle"
                data-handle={name}
                title={t('docu.resize')}
                onPointerDown={onHandleDown(handled.item.id, edges)}
                {...handleEvents}
                style={{ left: centre.x - TARGET / 2, top: centre.y - TARGET / 2, cursor }}
              >
                <span style={{ borderColor: FOCUS_BORDER, transform: `translate(${dot.x}px, ${dot.y}px)` }} />
              </div>
            );
          })}
          {grip === null ? null : (
            <div className="doc-handle doc-grip" data-handle="move" title={t('docu.move')} onPointerDown={onHandleDown(handled.item.id, NO_EDGE)} {...handleEvents} style={{ left: grip.x - TARGET / 2, top: grip.y - TARGET / 2 }}>
              <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3" />
              </svg>
            </div>
          )}
        </div>
      )}
      {menuButton === null || selection === null || simulating || locked ? null : (
        <button
          type="button"
          className="device-menu-button"
          aria-label={t('design.actions')}
          title={t('design.actions')}
          onClick={(event) => onMenu?.(selection, local(event.clientX, event.clientY))}
          style={{
            position: 'absolute',
            left: Math.min(Math.max(0, menuButton.x - 22), Math.max(0, size.width - 44)),
            top: Math.min(Math.max(0, menuButton.y - 22), Math.max(0, size.height - 44)),
            width: 44,
            height: 44,
            borderRadius: 22,
            border: '1px solid var(--border-default)',
            background: 'var(--surface-raised)',
            color: 'var(--text-primary)',
            fontSize: 20,
            lineHeight: 1,
            cursor: 'pointer',
            boxShadow: '0 1px 3px color-mix(in srgb, var(--shadow-color) 20%, transparent)',
          }}
        >
          ⋯
        </button>
      )}
      <ZoomBar
        scale={current.scale}
        onZoomIn={() => setViewport(zoomedAt(current, zoomIn(current.scale), centre))}
        onZoomOut={() => setViewport(zoomedAt(current, zoomOut(current.scale), centre))}
        onFit={() => setViewport(fitted(content, size))}
      />
    </div>
  );
});
