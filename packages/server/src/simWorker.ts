// A thread of server F that holds simulation rooms (simChannel.ts): each
// room a replica of its project's document and the room that reads it, all
// ticking together every TICK_MILLISECONDS. Bundled on its own
// (dist/simWorker.mjs), started by the main thread.

import { parentPort } from 'node:worker_threads';
import * as Y from 'yjs';
import { SimulationRoom, TICK_MILLISECONDS } from '@mdg-filius/sim';
import type { FromRoomThread, ToRoomThread } from './simChannel.js';

/** The origin of what came from the main thread: not sent back. */
const MAIN_ORIGIN = 'main';

interface HeldRoom {
  readonly doc: Y.Doc;
  readonly room: SimulationRoom;
  /** The main thread's number of a person → the room's. */
  readonly clients: Map<number, number>;
}

const port = parentPort!;
const rooms = new Map<string, HeldRoom>();
const post = (message: FromRoomThread) => port.postMessage(message);

port.on('message', (message: ToRoomThread) => {
  if (message.type === 'open') {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, message.state, MAIN_ORIGIN);
    doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin !== MAIN_ORIGIN && rooms.get(message.room)?.doc === doc) post({ type: 'doc', room: message.room, update });
    });
    const room = new SimulationRoom(doc, { now: () => performance.now(), seed: () => Math.floor(Math.random() * 2 ** 31) });
    rooms.set(message.room, { doc, room, clients: new Map() });
    return;
  }
  const held = rooms.get(message.room);
  if (held === undefined) return;
  switch (message.type) {
    case 'doc':
      Y.applyUpdate(held.doc, message.update, MAIN_ORIGIN);
      return;
    case 'connect':
      held.clients.set(
        message.client,
        held.room.connect((output) => post({ type: 'host', room: message.room, client: message.client, message: output }), message.name),
      );
      return;
    case 'client': {
      const client = held.clients.get(message.client);
      if (client !== undefined) held.room.receive(client, message.message);
      return;
    }
    case 'disconnect': {
      const client = held.clients.get(message.client);
      held.clients.delete(message.client);
      if (client !== undefined) held.room.disconnect(client);
      return;
    }
    case 'stop':
      held.room.stop();
      post({ type: 'stopped', room: message.room });
      return;
    case 'close':
      if (message.writeBack) held.room.stop();
      rooms.delete(message.room);
      post({ type: 'closed', room: message.room });
      return;
  }
});

setInterval(() => {
  for (const held of rooms.values()) held.room.tick();
}, TICK_MILLISECONDS);
