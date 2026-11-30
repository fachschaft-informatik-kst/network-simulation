// The menu of a device or a cable (Java's design mode context menu,
// GUIEvents.kontextMenueEntwurfsmodus): on a device "remove cable" (a PC or
// notebook, which has one) or "remove all cables", and "delete"; on a cable
// "remove cable"; in the simulation Java's menu there (a desktop, a table, a
// data exchange). Opened by a long press or the three-dot button, in the
// simulation by a tap; every item a 44 px target. It opens at the finger and
// moves in from the surface's edge as far as it has to.

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { Point } from '../canvas/viewport.js';

export interface MenuItem {
  readonly key: string;
  readonly label: string;
  readonly danger?: boolean;
  readonly onChoose: () => void;
}

const entry: CSSProperties = {
  display: 'block',
  width: '100%',
  minHeight: 44,
  padding: '0 16px',
  border: 'none',
  background: 'transparent',
  color: 'var(--text-primary)',
  font: 'inherit',
  textAlign: 'left',
  cursor: 'pointer',
};

export function ContextMenu({ at, items, onClose }: { readonly at: Point; readonly items: readonly MenuItem[]; readonly onClose: () => void }) {
  const menu = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState(at);
  useLayoutEffect(() => {
    const element = menu.current;
    const room = element?.offsetParent;
    if (element === null || !(room instanceof HTMLElement)) return;
    const inside = (from: number, size: number, length: number) => Math.max(0, Math.min(from, length - size));
    setPlace({ x: inside(at.x, element.offsetWidth, room.clientWidth), y: inside(at.y, element.offsetHeight, room.clientHeight) });
  }, [at]);
  useEffect(() => {
    menu.current?.querySelector('button')?.focus();
    const away = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node)) onClose();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', key);
    };
  }, [onClose]);
  return (
    <div
      ref={menu}
      role="menu"
      style={{
        position: 'absolute',
        left: place.x,
        top: place.y,
        minWidth: 200,
        padding: '4px 0',
        borderRadius: 8,
        background: 'var(--surface-raised)',
        border: '1px solid var(--border-default)',
        boxShadow: '0 4px 12px color-mix(in srgb, var(--shadow-color) 25%, transparent)',
        zIndex: 5,
      }}
    >
      {items.map((each) => (
        <button
          key={each.key}
          type="button"
          role="menuitem"
          style={{ ...entry, color: each.danger === true ? 'var(--danger)' : entry.color }}
          onClick={() => {
            onClose();
            each.onChoose();
          }}
        >
          {each.label}
        </button>
      ))}
    </div>
  );
}
