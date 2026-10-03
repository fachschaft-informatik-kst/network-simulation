// Java asks how many interfaces a new router gets (GUIContainer.neuerKnoten:
// 2 to 8, 2 when the dialog is closed). Here as chips, a finger's size each.

import { useEffect, useRef } from 'react';
import { ROUTER_INTERFACES } from '@mdg-filius/doc';
import { useTranslate } from '../i18n/i18n.js';

export function RouterDialog({ onChoose }: { readonly onChoose: (interfaces: number) => void }) {
  const t = useTranslate();
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    first.current?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onChoose(ROUTER_INTERFACES.standard);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onChoose]);
  const counts = Array.from({ length: ROUTER_INTERFACES.maximum - ROUTER_INTERFACES.minimum + 1 }, (_, index) => ROUTER_INTERFACES.minimum + index);
  return (
    <div role="presentation" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', background: 'color-mix(in srgb, var(--shadow-color) 30%, transparent)', zIndex: 6 }}>
      <div role="dialog" aria-modal="true" aria-label={t('router.title')} style={{ padding: 20, borderRadius: 12, background: 'var(--surface-raised)', border: '1px solid var(--border-default)', maxWidth: 420 }}>
        <h2 style={{ margin: '0 0 8px', fontSize: 18 }}>{t('router.title')}</h2>
        <p style={{ margin: '0 0 16px', color: 'var(--text-secondary)' }}>{t('router.prompt')}</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {counts.map((count) => (
            <button
              key={count}
              ref={count === ROUTER_INTERFACES.standard ? first : undefined}
              type="button"
              onClick={() => onChoose(count)}
              style={{ minWidth: 44, minHeight: 44, borderRadius: 8, border: '1px solid var(--border-strong)', background: 'var(--surface-card)', color: 'var(--text-primary)', font: 'inherit', fontSize: 16, cursor: 'pointer' }}
            >
              {count}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
          <button type="button" onClick={() => onChoose(ROUTER_INTERFACES.standard)} style={{ minHeight: 44, padding: '0 16px', borderRadius: 8, border: 'none', background: 'transparent', color: 'var(--accent)', font: 'inherit', cursor: 'pointer' }}>
            {t('router.cancel')}
          </button>
        </div>
      </div>
    </div>
  );
}
