// The editor's side of the awareness (presence.ts): the others as they come,
// change and go, and this editor's own state told — only when it changed,
// for setting the same state again would send it again. A drag is told at
// most every MOVING_MILLISECONDS (the place it has then; a pointer moves 60
// times a second, and every state goes to everyone in the project); its end,
// and any other change, at once.

import { useEffect, useMemo, useState } from 'react';
import type { Moving } from '../moving.js';
import { peersOf, type Peer, type PresenceUser } from './presence.js';
import type { Awareness } from './sharedDoc.js';

export interface Presence {
  /** This person. */
  readonly you: PresenceUser;
  /** The other editors in the project. */
  readonly peers: readonly Peer[];
  /** Tells the others the device chosen, the windows open and what is being dragged (sent only when it changed, a drag at most every MOVING_MILLISECONDS). */
  publish(selection: string | null, windows: readonly string[], moving: Moving | null): void;
}

export const MOVING_MILLISECONDS = 50;

export interface PublisherClock {
  now(): number;
  later(run: () => void, milliseconds: number): unknown;
  cancel(timer: unknown): void;
}

const realClock: PublisherClock = {
  now: () => performance.now(),
  later: (run, milliseconds) => setTimeout(run, milliseconds),
  cancel: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
};

/** Tells the others this editor's state, only when it changed (setting the same state again would send it again), a drag at most every MOVING_MILLISECONDS. */
export function presencePublisher(awareness: Pick<Awareness, 'setLocalState'>, you: PresenceUser, clock: PublisherClock = realClock): Presence['publish'] {
  let told: string | undefined;
  let toldAt = -Infinity;
  let waiting: { readonly timer: unknown; state: object; key: string } | undefined;
  const send = (state: object, key: string) => {
    if (waiting !== undefined) clock.cancel(waiting.timer);
    waiting = undefined;
    told = key;
    toldAt = clock.now();
    awareness.setLocalState(state);
  };
  return (selection, windows, moving) => {
    const state = { v: 1, user: you, selection, windows, moving };
    const key = JSON.stringify(state);
    if (key === told) {
      if (waiting !== undefined) clock.cancel(waiting.timer);
      waiting = undefined;
      return;
    }
    const due = toldAt + MOVING_MILLISECONDS - clock.now();
    if (moving === null || due <= 0) return send(state, key);
    // A drag told a moment ago: its latest place goes when the interval is over.
    if (waiting !== undefined) Object.assign(waiting, { state, key });
    else {
      const timer = clock.later(() => waiting !== undefined && send(waiting.state, waiting.key), due);
      waiting = { timer, state, key };
    }
  };
}

export function usePresence(awareness: Awareness, you: PresenceUser): Presence {
  const [peers, setPeers] = useState<readonly Peer[]>([]);
  useEffect(() => {
    const changed = () => setPeers(peersOf(awareness.getStates(), awareness.clientID));
    changed();
    awareness.on('change', changed);
    return () => awareness.off('change', changed);
  }, [awareness]);
  const publish = useMemo(() => presencePublisher(awareness, you), [awareness, you]);
  return { you, peers, publish };
}
