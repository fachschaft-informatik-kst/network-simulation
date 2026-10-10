// The bar at the left of the surface — the design's palette, the
// documentation's sidebar — that folds away to make room for the surface on a
// small screen (Java has no such button; it has the room). As the dashboard's
// own bar does („Leiste einklappen“, AppShell): folded, it is a slim column
// with the one button that brings it back, and that button stands at the top
// in the same place either way. One state for both bars, kept in this
// browser: whoever folds it on a phone wants it folded next time too.

import { useCallback, useState, type ReactNode } from "react";
import { useTranslate } from "../i18n/i18n.js";

const FOLDED_KEY = "filius.barFolded";

/** Whether the bar is folded, and the change, kept in this browser (where it can be). */
export function useBarFolded(): [boolean, (folded: boolean) => void] {
  const [folded, setFolded] = useState(() => {
    try {
      return window.localStorage.getItem(FOLDED_KEY) === "true";
    } catch {
      return false;
    }
  });
  const change = useCallback((next: boolean) => {
    setFolded(next);
    try {
      window.localStorage.setItem(FOLDED_KEY, String(next));
    } catch {
      // Not kept; it still holds for this page.
    }
  }, []);
  return [folded, change];
}

/** A panel with its left column, the arrow saying which way it goes — the dashboard's sign. */
function BarIcon({ folded }: { readonly folded: boolean }) {
  return (
    <svg
      width={20}
      height={20}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x={3} y={4} width={18} height={16} rx={2} />
      <path d="M9 4v16" />
      <path d={folded ? "m13 10 2 2-2 2" : "m16 10-2 2 2 2"} />
    </svg>
  );
}

export function SideBar({
  label,
  folded,
  onFold,
  children,
}: {
  readonly label: string;
  readonly folded: boolean;
  readonly onFold: (folded: boolean) => void;
  readonly children: ReactNode;
}) {
  const t = useTranslate();
  const word = t(folded ? "design.unfoldBar" : "design.foldBar");
  return (
    <nav
      aria-label={label}
      className="side-bar"
      data-folded={folded ? "true" : undefined}
    >
      <button
        type="button"
        className="side-bar__fold"
        aria-expanded={!folded}
        aria-label={word}
        title={word}
        onClick={() => onFold(!folded)}
      >
        <BarIcon folded={folded} />
      </button>
      {folded ? null : <div className="side-bar__items">{children}</div>}
    </nav>
  );
}
