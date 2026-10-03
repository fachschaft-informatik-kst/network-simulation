// The zoom's buttons: out, the scale, in, show all. Each a target of at least
// 44 px for a finger (plan §7.2).

import type { CSSProperties } from 'react';
import { useTranslate } from '../i18n/i18n.js';
import { MAX_ZOOM, MIN_ZOOM } from './viewport.js';

const bar: CSSProperties = {
  position: 'absolute',
  right: 12,
  bottom: 12,
  display: 'flex',
  alignItems: 'center',
  gap: 2,
  padding: 2,
  borderRadius: 8,
  background: 'var(--surface-raised)',
  border: '1px solid var(--border-default)',
  boxShadow: '0 1px 3px color-mix(in srgb, var(--shadow-color) 20%, transparent)',
};

const button: CSSProperties = {
  minWidth: 44,
  height: 44,
  border: 'none',
  borderRadius: 6,
  background: 'transparent',
  color: 'var(--text-primary)',
  font: 'inherit',
  fontSize: 18,
  cursor: 'pointer',
};

export function ZoomBar({ scale, onZoomIn, onZoomOut, onFit }: { readonly scale: number; readonly onZoomIn: () => void; readonly onZoomOut: () => void; readonly onFit: () => void }) {
  const t = useTranslate();
  return (
    <div style={bar} role="toolbar">
      <button type="button" style={button} onClick={onZoomOut} disabled={scale <= MIN_ZOOM + 0.001} aria-label={t('zoom.out')} title={t('zoom.out')}>
        −
      </button>
      <span style={{ minWidth: 56, textAlign: 'center', fontSize: 14, color: 'var(--text-secondary)' }} data-zoom={scale}>
        {t('zoom.level', { percent: Math.round(scale * 100) })}
      </span>
      <button type="button" style={button} onClick={onZoomIn} disabled={scale >= MAX_ZOOM - 0.001} aria-label={t('zoom.in')} title={t('zoom.in')}>
        +
      </button>
      <button type="button" style={{ ...button, fontSize: 16 }} onClick={onFit} aria-label={t('zoom.fit')} title={t('zoom.fit')}>
        ⤢
      </button>
    </div>
  );
}
