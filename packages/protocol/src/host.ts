// The editor's side of a simulation room: LocalSimHost (a web worker) and
// RemoteSimHost (F, from F5) look alike to it.

import type { ClientMessage, HostMessage } from './sim.js';

export interface SimHost {
  /** Sends a message to the room. */
  send(message: ClientMessage): void;
  /** Hears the room's messages; returns how to stop hearing them. */
  onMessage(listener: (message: HostMessage) => void): () => void;
  /** Leaves the room. */
  close(): void;
}
