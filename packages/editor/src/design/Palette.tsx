// The palette (Java's design sidebar, GUIDesignSidebar): the cable tool
// first, then the devices in Java's order, each with Java's icon and name.
// A device is dragged onto the surface, or tapped to land in the middle of
// the view; the cable is a tool that stays on until tapped again. The bar
// folds away (SideBar).

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { PALETTE } from '@mdg-filius/doc';
import type { NodeKind } from '@mdg-filius/core';
import { useTranslate } from '../i18n/i18n.js';
import { ICON_URLS } from '../canvas/icons.js';
import { createPortal } from 'react-dom';
import { iconOf } from '../canvas/layout.js';
import cableIcon from '../assets/hardware/kabel.png';
import { DRAG_THRESHOLD } from '../canvas/Canvas.js';
import { SideBar } from './SideBar.js';

export type PaletteKind = (typeof PALETTE)[number];

export interface PaletteProps {
  readonly classroom?: boolean;
  readonly cableTool: boolean;
  readonly onCableTool: (on: boolean) => void;
  /** A device dropped at a point of the screen, or tapped (no point). */
  readonly onDevice: (kind: PaletteKind, at: { readonly clientX: number; readonly clientY: number } | null) => void;
  readonly folded: boolean;
  readonly onFold: (folded: boolean) => void;
}

const item: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 2,
  minHeight: 64,
  padding: '6px 4px',
  border: '2px solid transparent',
  borderRadius: 8,
  background: 'transparent',
  color: 'var(--text-primary)',
  font: 'inherit',
  fontSize: 12,
  textAlign: 'center',
  overflowWrap: 'anywhere',
  cursor: 'grab',
  touchAction: 'none',
};

export function Palette({ classroom = false, cableTool, onCableTool, onDevice, folded, onFold }: PaletteProps) {
  const t = useTranslate();
  const icons = ICON_URLS;
  const [ghost, setGhost] = useState<{ kind: PaletteKind; x: number; y: number } | null>(null);
  const press = useRef<{ kind: PaletteKind; pointerId: number; x: number; y: number; dragging: boolean } | null>(null);
  // A pointer gesture is handled once on pointerup, not by a later click.
  // Keyboard and assistive-technology clicks have detail 0 and remain usable.
  const cancel = () => { press.current = null; setGhost(null); };
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') cancel(); };
    window.addEventListener('keydown', key);
    window.addEventListener('blur', cancel);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('blur', cancel); };
  }, []);

  const onPointerDown = (kind: PaletteKind) => (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!event.isPrimary || event.button !== 0 || press.current !== null) return;
    press.current = { kind, pointerId: event.pointerId, x: event.clientX, y: event.clientY, dragging: false };
    // Captured at once, or a quick drag leaves the button before its first move reaches it. The button is
    // the click's own target, so capturing takes no click from anything inside it (unlike on the surface).
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const now = press.current;
    if (now === null || now.pointerId !== event.pointerId) return;
    if (!now.dragging) {
      if (Math.hypot(event.clientX - now.x, event.clientY - now.y) < DRAG_THRESHOLD) return;
      now.dragging = true;
    }
    setGhost({ kind: now.kind, x: event.clientX, y: event.clientY });
  };
  const onPointerUp = (event: React.PointerEvent<HTMLButtonElement>) => {
    const now = press.current;
    if (now === null || now.pointerId !== event.pointerId) return;
    cancel();
    const moved = now.dragging || Math.hypot(event.clientX - now.x, event.clientY - now.y) >= DRAG_THRESHOLD;
    if (moved) {
      const target = document.elementFromPoint(event.clientX, event.clientY);
      if (target?.closest('svg.filius-canvas')) onDevice(now.kind, { clientX: event.clientX, clientY: event.clientY });
    } else if (event.currentTarget.contains(document.elementFromPoint(event.clientX, event.clientY))) {
      onDevice(now.kind, null);
    }
  };

  return (
    <SideBar label={t('design.palette')} folded={folded} onFold={onFold}>
      {classroom && <div className="kst-palette-help"><strong>Geräte &amp; Kabel</strong><small>Klicken zum Hinzufügen oder auf die Fläche ziehen.</small></div>}
      <button
        type="button"
        className={classroom ? `btn ${cableTool ? 'btn-primary' : 'btn-outline-secondary'}` : undefined}
        style={{ ...item, cursor: 'pointer', borderColor: cableTool ? 'var(--accent)' : 'transparent', background: cableTool ? 'var(--accent-soft)' : 'transparent' }}
        aria-pressed={cableTool}
        onClick={() => onCableTool(!cableTool)}
        data-palette="cable"
      >
        <img src={cableIcon} alt="" width={56} height={39} draggable={false} />
        {t('device.cable')}
      </button>
      {PALETTE.map((kind) => (
        <button
          key={kind}
          type="button"
          className={classroom ? 'btn btn-outline-secondary' : undefined}
          style={item}
          data-palette={kind}
          onPointerDown={onPointerDown(kind)}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={event => { if (press.current?.pointerId === event.pointerId) cancel(); }}
          onLostPointerCapture={event => { if (press.current?.pointerId === event.pointerId) cancel(); }}
          onClick={event => { if (event.detail === 0) onDevice(kind, null); }}
        >
          <img src={icons[iconOf(kind as NodeKind, false)]} alt="" style={{ maxWidth: 56, maxHeight: 44 }} draggable={false} />
          {t(`device.${kind}`)}
        </button>
      ))}
      {ghost === null ? null : createPortal(
        <img
          src={icons[iconOf(ghost.kind as NodeKind, false)]}
          alt=""
          data-ghost
          style={{ position: 'fixed', left: ghost.x, top: ghost.y, transform: 'translate(-50%, -50%)', opacity: 0.85, width: 72, height: 72, objectFit: 'contain', pointerEvents: 'none', zIndex: 1100 }}
        />, document.body
      )}
    </SideBar>
  );
}
