// The simulation in a web worker of the editor's own page (plan §6.1): for
// development, tests and a preview without F. The worker gets the document
// as it is and every change after; what the room changes in it comes back.

import * as Y from 'yjs';
import { parseHostMessage, SIM_PROTOCOL_VERSION, type ClientMessage, type HostMessage, type SimHost } from '@mdg-filius/protocol';
import { CHANNEL_ORIGIN, type ChannelMessage, type Port } from './channel.js';

export class LocalSimHost implements SimHost {
  private readonly listeners = new Set<(message: HostMessage) => void>();
  private readonly forward = (update: Uint8Array, origin: unknown) => {
    if (origin !== CHANNEL_ORIGIN) this.port.postMessage({ type: 'doc', update });
  };

  constructor(
    private readonly doc: Y.Doc,
    private readonly port: Port,
    private readonly end: () => void = () => {},
  ) {
    port.addEventListener('message', (event) => {
      const data = event.data as ChannelMessage;
      if (data?.type === 'doc') {
        Y.applyUpdate(doc, data.update, CHANNEL_ORIGIN);
      } else if (data?.type === 'host') {
        const parsed = parseHostMessage(data.message);
        const message: HostMessage = 'message' in parsed ? parsed.message : { v: SIM_PROTOCOL_VERSION, kind: 'error', code: parsed.error.code, detail: parsed.error.detail };
        for (const listener of this.listeners) listener(message);
      }
    });
    port.start?.();
    port.postMessage({ type: 'doc', update: Y.encodeStateAsUpdate(doc) });
    doc.on('update', this.forward);
  }

  send(message: ClientMessage): void {
    this.port.postMessage({ type: 'client', message });
  }

  onMessage(listener: (message: HostMessage) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  close(): void {
    this.doc.off('update', this.forward);
    this.listeners.clear();
    this.end();
  }
}
