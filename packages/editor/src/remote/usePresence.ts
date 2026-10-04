// The editor's side of the awareness (presence.ts): the others as they come,
// change and go, and this editor's own state told — only when it changed,
// for setting the same state again would send it again.

import { useEffect, useMemo, useState } from 'react';
import { peersOf, type Peer, type PresenceUser } from './presence.js';
import type { Awareness } from './sharedDoc.js';

export interface Presence {
  /** This person. */
  readonly you: PresenceUser;
  /** The other editors in the project. */
  readonly peers: readonly Peer[];
  /** Tells the others the device chosen and the windows open (sent only when it changed). */
  publish(selection: string | null, windows: readonly string[]): void;
}

/** Tells the others this editor's state, only when it changed (setting the same state again would send it again). */
export function presencePublisher(awareness: Pick<Awareness, 'setLocalState'>, you: PresenceUser): Presence['publish'] {
  let told: string | undefined;
  return (selection, windows) => {
    const state = { v: 1, user: you, selection, windows };
    const key = JSON.stringify(state);
    if (key === told) return;
    told = key;
    awareness.setLocalState(state);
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
