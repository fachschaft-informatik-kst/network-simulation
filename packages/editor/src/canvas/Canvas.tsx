// The surface (plan §7.1): the devices with Java's icons and labels, the
// cables, the documentation items, in an SVG that one moves with a finger or
// the mouse and zooms with two fingers, a pinch on the trackpad, Ctrl and the
// wheel or the buttons.
//
// The pointer is captured only once it has moved: captured at once, it would
// take the click from whatever lies under it (pointer-capture trap; jsdom
// never shows it, Playwright does). The surface sets touch-action: none, so
// that the browser's own zoom and scroll stay out of a gesture on it (M7).

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { DocumentationView, NodeView, TopologyView } from '@mdg-filius/doc';
import { useTranslate } from '../i18n/i18n.js';
import { ICON_URLS } from './icons.js';
import { bounds, cablePath, deviceBox, JAVA_LABEL_FONT, type DeviceBox } from './layout.js';
import { fitted, middle, shifted, spread, zoomedAt, zoomIn, zoomOut, type Point, type Size, type Viewport } from './viewport.js';
import { ZoomBar } from './ZoomBar.js';

/** How far a pointer moves before a press becomes a drag. */
const DRAG_THRESHOLD = 4;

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

const rgba = (color: DocumentationView['color']) =>
  `rgba(${Math.round(color.red * 255)}, ${Math.round(color.green * 255)}, ${Math.round(color.blue * 255)}, ${color.alpha})`;

function Documentation({ item }: { readonly item: DocumentationView }) {
  if (item.kind === 'rectangle') {
    return <rect className="doc-rectangle" x={item.x} y={item.y} width={item.width} height={item.height} fill={rgba(item.color)} data-doc={item.id} />;
  }
  return (
    <foreignObject x={item.x} y={item.y} width={item.width} height={item.height} data-doc={item.id}>
      <div
        style={{
          color: rgba(item.color),
          font: `${item.bold ? 'bold ' : ''}${item.size}px "${item.font}", Dialog, sans-serif`,
          whiteSpace: 'pre-wrap',
          overflow: 'hidden',
          width: '100%',
          height: '100%',
        }}
      >
        {item.text}
      </div>
    </foreignObject>
  );
}

function Device({ node, box, kindName }: { readonly node: NodeView; readonly box: DeviceBox; readonly kindName: string }) {
  return (
    <g className="device" data-node={node.id} data-box={`${box.x} ${box.y} ${box.width} ${box.height}`} role="img" aria-label={`${kindName}: ${node.label}`}>
      <image href={ICON_URLS[box.icon]} x={box.iconRect.x} y={box.iconRect.y} width={box.iconRect.width} height={box.iconRect.height} />
      <text x={box.label.x} y={box.label.y} textAnchor="middle" style={{ font: JAVA_LABEL_FONT, fill: 'var(--canvas-label)' }}>
        {node.label}
      </text>
    </g>
  );
}

export interface CanvasProps {
  readonly view: TopologyView;
}

export function Canvas({ view }: CanvasProps) {
  const t = useTranslate();
  const surface = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const [viewport, setViewport] = useState<Viewport | null>(null);
  const textWidth = useTextWidth();

  const boxes = useMemo(() => new Map(view.nodes.map((node) => [node.id, deviceBox(node, textWidth(node.label))])), [view.nodes, textWidth]);
  const content = useMemo(() => bounds([...boxes.values(), ...view.docs.map((item) => ({ x: item.x, y: item.y, width: item.width, height: item.height }))]), [boxes, view.docs]);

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

  const current = viewport ?? { scale: 1, x: 0, y: 0 };
  const local = useCallback((clientX: number, clientY: number): Point => {
    const rect = surface.current!.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  }, []);

  // Pointers down on the surface, and what they started.
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<{ kind: 'press'; start: Point } | { kind: 'pan'; last: Point } | { kind: 'pinch'; spread: number; middle: Point } | null>(null);

  const onPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    const point = local(event.clientX, event.clientY);
    pointers.current.set(event.pointerId, point);
    if (pointers.current.size === 2) {
      const [first, second] = [...pointers.current.values()] as [Point, Point];
      gesture.current = { kind: 'pinch', spread: spread(first, second), middle: middle(first, second) };
      for (const id of pointers.current.keys()) if (!surface.current!.hasPointerCapture(id)) surface.current!.setPointerCapture(id);
    } else if (pointers.current.size === 1) {
      gesture.current = { kind: 'press', start: point };
    }
  };

  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    const point = local(event.clientX, event.clientY);
    pointers.current.set(event.pointerId, point);
    const now = gesture.current;
    if (now === null) return;
    if (now.kind === 'press') {
      if (Math.hypot(point.x - now.start.x, point.y - now.start.y) < DRAG_THRESHOLD) return;
      // Captured only now that it is a drag.
      surface.current!.setPointerCapture(event.pointerId);
      gesture.current = { kind: 'pan', last: now.start };
    }
    const active = gesture.current!;
    if (active.kind === 'pan') {
      setViewport((before) => shifted(before ?? current, { x: point.x - active.last.x, y: point.y - active.last.y }));
      gesture.current = { kind: 'pan', last: point };
    } else if (active.kind === 'pinch' && pointers.current.size === 2) {
      const [first, second] = [...pointers.current.values()] as [Point, Point];
      const nextSpread = spread(first, second);
      const nextMiddle = middle(first, second);
      setViewport((before) => {
        const base = before ?? current;
        const zoomed = zoomedAt(base, base.scale * (nextSpread / Math.max(1, active.spread)), active.middle);
        return shifted(zoomed, { x: nextMiddle.x - active.middle.x, y: nextMiddle.y - active.middle.y });
      });
      gesture.current = { kind: 'pinch', spread: nextSpread, middle: nextMiddle };
    }
  };

  const onPointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
    pointers.current.delete(event.pointerId);
    if (surface.current?.hasPointerCapture(event.pointerId) === true) surface.current.releasePointerCapture(event.pointerId);
    // A pinch that loses a finger goes on as a pan with the other.
    const [remaining] = [...pointers.current.values()];
    gesture.current = remaining === undefined ? null : { kind: 'pan', last: remaining };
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

  const centre = { x: size.width / 2, y: size.height / 2 };
  const style: CSSProperties = { width: '100%', height: '100%', display: 'block', background: 'var(--canvas-bg)', touchAction: 'none', userSelect: 'none' };
  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <svg
        ref={surface}
        className="filius-canvas"
        role="application"
        aria-label={t('canvas.label')}
        style={style}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <g className="surface" transform={`translate(${current.x} ${current.y}) scale(${current.scale})`}>
          <g className="docs">
            {view.docs.map((item) => (
              <Documentation key={item.id} item={item} />
            ))}
          </g>
          <g className="cables" fill="none" strokeWidth={2}>
            {view.links.map((link) => {
              const [source, target] = [boxes.get(link.sourceNode), boxes.get(link.targetNode)];
              // Drawn tolerantly: a cable whose device is gone (before the janitor) is left out.
              if (source === undefined || target === undefined) return null;
              return (
                <path
                  key={link.id}
                  data-link={link.id}
                  d={cablePath(source.center, target.center)}
                  stroke={link.wireless ? 'var(--canvas-cable-wireless)' : 'var(--canvas-cable)'}
                  strokeDasharray={link.wireless ? '10' : undefined}
                />
              );
            })}
          </g>
          <g className="devices">
            {view.nodes.map((node) => (
              <Device key={node.id} node={node} box={boxes.get(node.id)!} kindName={t(`device.${node.kind}`)} />
            ))}
          </g>
        </g>
      </svg>
      <ZoomBar
        scale={current.scale}
        onZoomIn={() => setViewport(zoomedAt(current, zoomIn(current.scale), centre))}
        onZoomOut={() => setViewport(zoomedAt(current, zoomOut(current.scale), centre))}
        onFit={() => setViewport(fitted(content, size))}
      />
    </div>
  );
}
