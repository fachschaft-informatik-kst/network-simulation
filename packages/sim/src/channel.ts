// The messages between the editor and the worker that holds its room: the
// document's updates both ways (the room reads the document at a start and,
// later, writes what the simulation changes back), and the protocol's
// messages. Both ends are a port as a worker and its page have them.

import type { ClientMessage, HostMessage } from '@mdg-filius/protocol';

export type ChannelMessage =
  | { readonly type: 'doc'; readonly update: Uint8Array }
  | { readonly type: 'client'; readonly message: ClientMessage }
  | { readonly type: 'host'; readonly message: HostMessage };

/** One end: a Worker, the worker's own scope, or a MessagePort. */
export interface Port {
  postMessage(message: ChannelMessage): void;
  addEventListener(type: 'message', listener: (event: { readonly data: unknown }) => void): void;
  /** A MessagePort delivers only after start (a Worker and its scope need none). */
  start?(): void;
}

/** The origin of an update that came over the channel: it is not sent back. */
export const CHANNEL_ORIGIN = 'channel';
