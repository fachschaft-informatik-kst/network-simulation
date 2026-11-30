// The project's shared document on server F (plan §5): Hocuspocus' client
// on /sync, signed in by the cookie F set at /__auth. What it says is the
// editor's state: still connecting; ready — with the document, whether this
// person only reads, and whether because the project is frozen, who it is
// and the awareness the editors tell each other through (plan §7.4); refused
// (no session, no grant, no such project); or let go (revoked, deleted).
//
// A person who read and may write again (a frozen project thawed) gets the
// document anew: a change made while reading stayed in the page's copy and
// F did not take it, and Yjs on F would hold back every later change that
// builds on it (measured in F5.2). The editor locks editing while it reads,
// so that nothing gets there; the fresh copy is for what got there anyway.

import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import * as Y from 'yjs';
import { SYNC_CLOSINGS, type AccessMessage } from '@mdg-filius/protocol';
import type { PresenceUser } from './presence.js';

/** Hocuspocus' awareness of a document (y-protocols'). */
export type Awareness = NonNullable<HocuspocusProvider['awareness']>;

export type SharedDocState =
  | { readonly kind: 'connecting' }
  | { readonly kind: 'ready'; readonly doc: Y.Doc; readonly readOnly: boolean; readonly frozen: boolean; readonly awareness: Awareness; readonly you: PresenceUser }
  /** F refused the connection; the reason is one of SYNC_REFUSALS (or Hocuspocus' own word). */
  | { readonly kind: 'refused'; readonly reason: string }
  /** F let the connection go; the reason is one of SYNC_CLOSINGS. */
  | { readonly kind: 'closed'; readonly reason: string };

export interface SharedDocOptions {
  /** F's address (http or https). */
  readonly server: string;
  readonly project: string;
  readonly onState: (state: SharedDocState) => void;
  /** A WebSocket other than the page's (tests in Node). */
  readonly WebSocketPolyfill?: unknown;
}

/** The address of F's shared documents, from F's address. */
export function syncUrl(server: string): string {
  const url = new URL('/sync', server);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.href;
}

/** Connects to the project's document; returns how to let it go. */
export function connectSharedDoc({ server, project, onState, WebSocketPolyfill }: SharedDocOptions): () => void {
  let current: { readonly provider: HocuspocusProvider; readonly socket: HocuspocusProviderWebsocket } | undefined;
  const letGo = () => {
    current?.provider.destroy();
    current?.socket.destroy();
    current = undefined;
  };
  const end = (state: SharedDocState) => {
    letGo();
    onState(state);
  };
  const open = () => {
    const doc = new Y.Doc();
    const socket = new HocuspocusProviderWebsocket({ url: syncUrl(server), ...(WebSocketPolyfill === undefined ? {} : { WebSocketPolyfill }) });
    let readOnly = false;
    let frozen = false;
    let synced = false;
    /** F tells the access at once (`access`, with who this is): ready only with it, so that a reader never sees a writable editor. */
    let you: PresenceUser | undefined;
    const tell = () => {
      if (synced && you !== undefined) onState({ kind: 'ready', doc, readOnly, frozen, awareness: provider.awareness!, you });
    };
    const provider = new HocuspocusProvider({
      websocketProvider: socket,
      name: project,
      document: doc,
      // Who comes in is told by the cookie; the token is not looked at.
      token: 'cookie',
      onSynced: () => {
        if (synced) return;
        synced = true;
        tell();
      },
      onAuthenticationFailed: ({ reason }) => end({ kind: 'refused', reason }),
      onStateless: ({ payload }) => {
        let message: Partial<AccessMessage>;
        try {
          message = JSON.parse(payload) as Partial<AccessMessage>;
        } catch {
          return;
        }
        if (message.kind !== 'access' || typeof message.readOnly !== 'boolean') return;
        if (readOnly && !message.readOnly && synced) {
          letGo();
          onState({ kind: 'connecting' });
          open();
          return;
        }
        readOnly = message.readOnly;
        frozen = message.frozen === true;
        if (message.you !== undefined) you = { id: message.you.user, name: message.you.name, color: message.you.color };
        tell();
      },
      onClose: ({ event }) => {
        if ((SYNC_CLOSINGS as readonly string[]).includes(event.reason)) end({ kind: 'closed', reason: event.reason });
      },
    });
    provider.attach();
    current = { provider, socket };
  };
  onState({ kind: 'connecting' });
  open();
  return letGo;
}
