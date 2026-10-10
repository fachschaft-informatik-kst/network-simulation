// Java's tabs (JTabbedPane) in the device sheet: chips that wrap in a narrow
// sheet — or, where a page has two or three tabs of equal rank (a DHCP
// server's base settings and static assignments), the dashboard's segmented
// control: one frame, equal segments, the chosen one in the accent.
//
// The width is the hard part. Java's words stay (M11), and "Grundeinstellungen"
// is one word of 138 px at 14 px — measured on 10.10.2026, while a half of the
// 340 px sheet holds 139. So a segment's words may wrap at their spaces
// ("Statische / Adresszuweisung"), the chosen one is not set bold (157 px; the
// width would jump on every choice), and where even the longest word of a
// segment no longer fits its share — a phone, another system font, English —
// the segments stand under one another, still one control. That is decided by
// measuring the words in the segments' own font, not by a breakpoint: a
// breakpoint would hold for one font only.

import { useLayoutEffect, useRef, useState } from 'react';

export interface Tab {
  readonly key: string;
  readonly label: string;
  readonly disabled?: boolean;
}

/** Whether every segment's longest word fits its equal share of the row (a 1 px line between two). */
function wordsFit(list: HTMLElement, measure: CanvasRenderingContext2D): boolean {
  const segments = [...list.querySelectorAll<HTMLElement>('[role="tab"]')];
  if (segments.length === 0) return true;
  const style = getComputedStyle(segments[0]!);
  measure.font = style.font;
  const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
  // The width inside the frame, to the fraction (clientWidth would round it).
  const frame = getComputedStyle(list);
  const inner = list.getBoundingClientRect().width - parseFloat(frame.borderLeftWidth) - parseFloat(frame.borderRightWidth);
  const share = (inner - (segments.length - 1)) / segments.length;
  return segments.every((segment) => Math.max(...(segment.textContent ?? '').split(/\s+/).map((word) => measure.measureText(word).width)) + padding <= share);
}

/** Side by side while the words fit, else stacked; measured again when the sheet's width or the words change. */
function useStacked(labels: string) {
  const list = useRef<HTMLDivElement>(null);
  const [stacked, setStacked] = useState(false);
  useLayoutEffect(() => {
    const element = list.current;
    const measure = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
    // Without a canvas (a test's document) the row stays as it is.
    if (element === null || measure === null || typeof ResizeObserver === 'undefined') return undefined;
    const decide = () => setStacked(!wordsFit(element, measure));
    decide();
    const observer = new ResizeObserver(decide);
    observer.observe(element);
    return () => observer.disconnect();
  }, [labels]);
  return { list, stacked };
}

export function SheetTabs({
  tabs,
  selected,
  onSelect,
  variant = 'chips',
}: {
  readonly tabs: readonly Tab[];
  readonly selected: string;
  readonly onSelect: (key: string) => void;
  /** `segmented`: the dashboard's segmented control, for a few tabs of equal rank. */
  readonly variant?: 'chips' | 'segmented';
}) {
  const { list, stacked } = useStacked(tabs.map((tab) => tab.label).join('\n'));
  const segmented = variant === 'segmented';
  return (
    <div
      ref={segmented ? list : undefined}
      role="tablist"
      className={segmented ? 'sheet-segments' : 'sheet-tabs'}
      data-stacked={segmented && stacked ? 'true' : undefined}
      aria-orientation={segmented && stacked ? 'vertical' : undefined}
    >
      {tabs.map((tab) => (
        <button key={tab.key} type="button" role="tab" data-tab={tab.key} aria-selected={tab.key === selected} disabled={tab.disabled === true} onClick={() => onSelect(tab.key)}>
          {tab.label}
        </button>
      ))}
    </div>
  );
}
