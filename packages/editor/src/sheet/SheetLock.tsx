// The sheet of a person who only reads (on F): what it holds is shown, every
// field, box and button that changes something is disabled — a fieldset
// around a sheet's body and around each tab's panel, so that the tabs stay
// to be read through.

import { createContext, useContext, type ReactNode } from 'react';

export const SheetLocked = createContext(false);

/** A sheet's body, disabled while the sheet is locked. */
export function SheetLock({ children }: { readonly children: ReactNode }) {
  return (
    <fieldset className="sheet-lock" disabled={useContext(SheetLocked)}>
      {children}
    </fieldset>
  );
}

/** A tab's panel, disabled while the sheet is locked. */
export function SheetPanel({ children }: { readonly children: ReactNode }) {
  return (
    <fieldset className="sheet-lock" role="tabpanel" disabled={useContext(SheetLocked)}>
      {children}
    </fieldset>
  );
}
