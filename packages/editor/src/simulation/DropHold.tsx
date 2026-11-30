// Java's "Pakete verwerfen" (SimulationControl): while the button is held,
// every cable drops what it carries. The button is held with a finger, the
// mouse, or Space or Enter; letting go (it lets the captured pointer go), a
// cancel or leaving the button by keyboard ends it, and so does the button
// going (the sheet closed, the simulation stopped). It stands in the
// simulation's „Eigenschaften“ (PropertiesSheet), the frames it dropped below it.

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslate } from '../i18n/i18n.js';
import type { Simulation } from './useSimulation.js';

export function DropHold({ drop }: { readonly drop: Simulation['drop'] }) {
  const t = useTranslate();
  const [held, setHeld] = useState(false);
  const holding = useRef(false);
  const hold = (on: boolean) => {
    if (holding.current === on) return;
    holding.current = on;
    setHeld(on);
    drop(on);
  };
  // Let go when the button goes (the sheet closed, the simulation stopped) while it was held.
  useEffect(
    () => () => {
      if (holding.current) drop(false);
    },
    [drop],
  );
  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    hold(true);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
      event.preventDefault();
      hold(true);
    }
  };
  const onKeyUp = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === ' ' || event.key === 'Enter') hold(false);
  };

  return (
    <button
      type="button"
      className="drop-hold"
      aria-pressed={held}
      onPointerDown={onPointerDown}
      onPointerCancel={() => hold(false)}
      onLostPointerCapture={() => hold(false)}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onBlur={() => hold(false)}
      onContextMenu={(event) => event.preventDefault()}
    >
      {t('drop.hold')}
    </button>
  );
}
