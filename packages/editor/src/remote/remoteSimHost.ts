// The simulation room on server F (plan §6.1): a WebSocket to
// /sim?project=…, the same messages as the room in a worker of the page
// (LocalSimHost). The socket comes back after it is lost (the network, F
// restarting, the room's thread failing), with the topics it watched; F's
// own word ends it for good — refused (no session, no grant) or let go
// (revoked, deleted) — and is told to whoever listens (`onEnd`).

import {
  parseHostMessage,
  SIM_CLOSED_CODE,
  SIM_PROTOCOL_VERSION,
  SIM_REFUSED_CODE,
  type ClientMessage,
  type HostMessage,
  type SimHost,
  type SyncClosing,
  type SyncRefusal,
  type Topic,
} from '@mdg-filius/protocol';

/** The first wait before the socket comes back, doubled each time up to RECONNECT_MAXIMUM_MILLISECONDS. */
export const RECONNECT_FIRST_MILLISECONDS = 500;
export const RECONNECT_MAXIMUM_MILLISECONDS = 10_000;

/** Why F ended the room for this page. */
export type RoomEnd = { readonly kind: 'refused'; readonly reason: SyncRefusal } | { readonly kind: 'closed'; readonly reason: SyncClosing };

/** What RemoteSimHost needs of a WebSocket (the browser's, or ws in tests). */
export interface SocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: (() => void) | null;
  onmessage: ((event: { readonly data: unknown }) => void) | null;
  onclose: ((event: { readonly code: number; readonly reason: string }) => void) | null;
}

export type SocketFactory = (url: string) => SocketLike;

const OPEN = 1;

export class RemoteSimHost implements SimHost {
  private socket: SocketLike | undefined;
  private readonly listeners = new Set<(message: HostMessage) => void>();
  private readonly endListeners = new Set<(end: RoomEnd) => void>();
  /** What waits for the socket to open. */
  private queue: ClientMessage[] = [];
  /** What this page watches: sent again when the socket comes back. */
  private readonly topics = new Set<Topic>();
  private wait = RECONNECT_FIRST_MILLISECONDS;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private over = false;
  private openedBefore = false;

  constructor(
    private readonly url: string,
    private readonly open: SocketFactory = (address) => new WebSocket(address) as unknown as SocketLike,
  ) {
    this.connect();
  }

  private connect(): void {
    const socket = this.open(this.url);
    this.socket = socket;
    socket.onopen = () => {
      this.wait = RECONNECT_FIRST_MILLISECONDS;
      let queued = this.queue;
      this.queue = [];
      // Back after a loss, in a room that knows nothing of this page: all it watches, before anything else.
      if (this.openedBefore) {
        if (this.topics.size > 0) socket.send(JSON.stringify({ v: 1, kind: 'sub', topics: [...this.topics] }));
        queued = queued.filter((message) => message.kind !== 'sub' && message.kind !== 'unsub');
      }
      this.openedBefore = true;
      for (const message of queued) socket.send(JSON.stringify(message));
    };
    socket.onmessage = (event) => {
      let value: unknown;
      try {
        value = JSON.parse(String(event.data));
      } catch {
        value = undefined;
      }
      const parsed = parseHostMessage(value);
      const message: HostMessage = 'message' in parsed ? parsed.message : { v: SIM_PROTOCOL_VERSION, kind: 'error', code: parsed.error.code, detail: parsed.error.detail };
      for (const listener of this.listeners) listener(message);
    };
    socket.onclose = ({ code, reason }) => {
      if (this.over) return;
      if (code === SIM_REFUSED_CODE || code === SIM_CLOSED_CODE) {
        this.over = true;
        const end = (code === SIM_REFUSED_CODE ? { kind: 'refused', reason } : { kind: 'closed', reason }) as RoomEnd;
        for (const listener of this.endListeners) listener(end);
        return;
      }
      this.timer = setTimeout(() => this.connect(), this.wait);
      this.wait = Math.min(RECONNECT_MAXIMUM_MILLISECONDS, this.wait * 2);
    };
  }

  send(message: ClientMessage): void {
    if (message.kind === 'sub') for (const topic of message.topics) this.topics.add(topic);
    if (message.kind === 'unsub') for (const topic of message.topics) this.topics.delete(topic);
    if (this.over) return;
    if (this.socket?.readyState === OPEN) this.socket.send(JSON.stringify(message));
    // Sent once the socket is open (again).
    else this.queue.push(message);
  }

  onMessage(listener: (message: HostMessage) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Hears F end the room for this page; returns how to stop hearing. */
  onEnd(listener: (end: RoomEnd) => void): () => void {
    this.endListeners.add(listener);
    return () => this.endListeners.delete(listener);
  }

  close(): void {
    this.over = true;
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.listeners.clear();
    this.endListeners.clear();
    this.socket?.close();
  }
}

/** The address of a project's room on F, from F's address (http or https). */
export function simUrl(server: string, project: string): string {
  const url = new URL('/sim', server);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.searchParams.set('project', project);
  return url.href;
}
