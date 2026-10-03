// Java's "Pakete verwerfen" (SimulationControl): while the button is held,
// every cable drops what it carries; below it, the frames dropped in this
// simulation, each with its time of day and Java's words for it
// (EthernetFrame.toString). The button is held with a finger, the mouse, or
// Space or Enter; letting go (it lets the captured pointer go), a cancel or
// leaving the button by keyboard ends it.
//
// Better than Java: the list folds away and shows how many it holds (Java's
// panel takes the bottom of the window).

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslate } from '../i18n/i18n.js';
import { timeOfDay } from './timeOfDay.js';
import type { Simulation } from './useSimulation.js';

export function DropControl({ simulation }: { readonly simulation: Simulation }) {
  const t = useTranslate();
  const { watch, drop, dropped, clock } = simulation;
  useEffect(() => watch(['dropped']), [watch]);
  const [held, setHeld] = useState(false);
  const [open, setOpen] = useState(false);
  const holding = useRef(false);
  const hold = (on: boolean) => {
    if (holding.current === on) return;
    holding.current = on;
    setHeld(on);
    drop(on);
  };
  // Let go when the control goes (the simulation stopped while it was held).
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
    <div className="drop-control">
      <div className="drop-control-bar">
        <button
          type="button"
          className="drop-control-hold"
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
        <button type="button" className="drop-control-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          {t('drop.list', { count: dropped.length })}
        </button>
      </div>
      {open ? (
        <pre className="drop-control-list" aria-label={t('drop.listLabel')} tabIndex={0}>
          {dropped.map((unit) => `${timeOfDay(clock, unit.timeMilliseconds, true)} : ${unit.text}\n`).join('')}
        </pre>
      ) : null}
    </div>
  );
}
