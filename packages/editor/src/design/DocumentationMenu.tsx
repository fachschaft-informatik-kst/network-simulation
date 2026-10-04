// The menu of a documentation item (Java's JDocuElement.showPopupMenu): on a
// text „Schriftgröße“ („Normal“, „Groß“, „Sehr Groß“), „Schriftstil“
// („Normal“, „Kursiv“, „Fett“) and „Farbe“ (Java's fifteen), on a
// rectangle „Farbe“ (Java's twelve), then „Löschen“; what the item has is
// marked. Opened by a long press or the three-dot button of the focused
// item.
//
// Better than Java: the sizes, styles and colours are all in view at once
// (Java's are submenus), each a target a finger meets.

import { useEffect, useRef, type CSSProperties } from 'react';
import { DOCUMENTATION_FONT_SIZES, DOCUMENTATION_RECTANGLE_COLORS, DOCUMENTATION_TEXT_COLORS, type DocumentationColor, type DocumentationFontStyle } from '@mdg-filius/core';
import type { DocumentationView } from '@mdg-filius/doc';
import type { Point } from '../canvas/viewport.js';
import { useTranslate } from '../i18n/i18n.js';

export interface DocumentationMenuProps {
  readonly item: DocumentationView;
  readonly at: Point;
  readonly onSize: (size: number) => void;
  readonly onStyle: (style: DocumentationFontStyle) => void;
  readonly onColor: (color: DocumentationColor) => void;
  readonly onDelete: () => void;
  readonly onClose: () => void;
}

const SIZE_LABELS = ['docu.sizeNormal', 'docu.sizeLarge', 'docu.sizeVeryLarge'] as const;
const STYLES: readonly { readonly style: DocumentationFontStyle; readonly label: string }[] = [
  { style: 'plain', label: 'docu.stylePlain' },
  { style: 'italic', label: 'docu.styleItalic' },
  { style: 'bold', label: 'docu.styleBold' },
];

const byte = (unit: number) => Math.round(unit * 255);
const sameColor = (lhs: DocumentationColor, rhs: DocumentationColor) => byte(lhs.red) === byte(rhs.red) && byte(lhs.green) === byte(rhs.green) && byte(lhs.blue) === byte(rhs.blue);

const entry: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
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
const heading: CSSProperties = { padding: '6px 16px 2px', fontSize: 12, color: 'var(--text-secondary)' };

export function DocumentationMenu({ item, at, onSize, onStyle, onColor, onDelete, onClose }: DocumentationMenuProps) {
  const t = useTranslate();
  const menu = useRef<HTMLDivElement>(null);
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
  const choose = (action: () => void) => () => {
    onClose();
    action();
  };
  const style: DocumentationFontStyle | null = item.bold && item.italic ? null : item.bold ? 'bold' : item.italic ? 'italic' : 'plain';
  const colors = item.kind === 'text' ? DOCUMENTATION_TEXT_COLORS : DOCUMENTATION_RECTANGLE_COLORS;
  return (
    <div
      ref={menu}
      role="menu"
      aria-label={item.kind === 'text' ? t('docu.text') : t('docu.rectangle')}
      style={{
        position: 'absolute',
        left: at.x,
        top: at.y,
        width: 240,
        maxHeight: 'calc(100% - 16px)',
        overflowY: 'auto',
        padding: '4px 0',
        borderRadius: 8,
        background: 'var(--surface-raised)',
        border: '1px solid var(--border-default)',
        boxShadow: '0 4px 12px color-mix(in srgb, var(--shadow-color) 25%, transparent)',
        zIndex: 5,
      }}
    >
      {item.kind === 'text' ? (
        <>
          <div role="group" aria-label={t('docu.fontSize')}>
            <div style={heading}>{t('docu.fontSize')}</div>
            {DOCUMENTATION_FONT_SIZES.map((size, index) => (
              <button key={size} type="button" role="menuitemradio" aria-checked={item.size === size} style={entry} onClick={choose(() => onSize(size))}>
                <span aria-hidden="true" style={{ width: 12 }}>
                  {item.size === size ? '●' : ''}
                </span>
                {t(SIZE_LABELS[index]!)}
              </button>
            ))}
          </div>
          <div role="group" aria-label={t('docu.fontStyle')}>
            <div style={heading}>{t('docu.fontStyle')}</div>
            {STYLES.map((each) => (
              <button key={each.style} type="button" role="menuitemradio" aria-checked={style === each.style} style={entry} onClick={choose(() => onStyle(each.style))}>
                <span aria-hidden="true" style={{ width: 12 }}>
                  {style === each.style ? '●' : ''}
                </span>
                {t(each.label)}
              </button>
            ))}
          </div>
        </>
      ) : null}
      <div role="group" aria-label={t('docu.color')}>
        <div style={heading}>{t('docu.color')}</div>
        {/* Java's rows: three, as many columns as that makes. */}
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${colors.length / 3}, 36px)`, gap: 4, padding: '4px 16px 8px' }}>
          {colors.map((color, index) => {
            const chosen = sameColor(color, item.color);
            return (
              <button
                key={index}
                type="button"
                role="menuitemradio"
                aria-checked={chosen}
                aria-label={t('docu.swatch', { index: index + 1 })}
                title={t('docu.swatch', { index: index + 1 })}
                onClick={choose(() => onColor(color))}
                style={{
                  width: 36,
                  height: 36,
                  padding: 0,
                  borderRadius: 4,
                  border: chosen ? '3px solid rgb(122, 186, 250)' : '1px solid rgb(64, 64, 64)',
                  background: `rgb(${byte(color.red)}, ${byte(color.green)}, ${byte(color.blue)})`,
                  cursor: 'pointer',
                }}
              />
            );
          })}
        </div>
      </div>
      <div role="separator" style={{ height: 1, margin: '4px 0', background: 'var(--border-default)' }} />
      <button type="button" role="menuitem" style={{ ...entry, color: 'var(--danger)' }} onClick={choose(onDelete)}>
        {t('menu.delete')}
      </button>
    </div>
  );
}
