// A thread of server F that holds simulation rooms (simChannel.ts): each
// room a replica of its project's document and the room that reads it, all
// ticking together every TICK_MILLISECONDS. Bundled on its own
// (dist/simWorker.mjs), started by the main thread. The blobs a room's
// document names are asked of the main thread as they come into it; a start
// waits until the ones asked for have come (or F said it has not got them),
// so that the simulation starts with the files' bytes. One F has not got —
// yet: the editor that made it may still be taking it there — is asked for
// again a few times; when it comes, the running simulation reads it. A
// room's modems of other projects talk through the main thread's relay.

import { parentPort } from 'node:worker_threads';
import * as Y from 'yjs';
import { attachBlobs, memoryBlobSide, missingBlobs } from '@mdg-filius/doc';
import { SimulationRoom, TICK_MILLISECONDS } from '@mdg-filius/sim';
import { BLOB_ASK_AGAIN_MILLISECONDS, BLOB_ASKS, type FromRoomThread, type ToRoomThread } from './simChannel.js';

/** The origin of what came from the main thread: not sent back. */
const MAIN_ORIGIN = 'main';

interface HeldRoom {
  readonly doc: Y.Doc;
  readonly room: SimulationRoom;
  /** The main thread's number of a person → the room's. */
  readonly clients: Map<number, number>;
  readonly blobs: ReturnType<typeof memoryBlobSide>;
  /** Blobs asked for and not answered yet. */
  readonly asked: Set<string>;
  /** Blobs F said it has not got: asked again a while later, a few times (`misses` counts). */
  readonly unavailable: Set<string>;
  readonly misses: Map<string, number>;
  /** Starts waiting for the blobs asked for. */
  readonly waiting: { readonly client: number; readonly message: unknown }[];
}

const port = parentPort!;
const rooms = new Map<string, HeldRoom>();
const post = (message: FromRoomThread) => port.postMessage(message);

/** Asks the main thread for the blobs the room's document names and the room has not got. */
function askForBlobs(name: string, held: HeldRoom): void {
  const shas = missingBlobs(held.doc).filter((sha) => !held.asked.has(sha) && !held.unavailable.has(sha));
  if (shas.length === 0) return;
  for (const sha of shas) held.asked.add(sha);
  post({ type: 'needBlobs', room: name, shas });
}

/** A start, or a start anew: it waits for the files' bytes the room still asked for. */
const isStart = (message: unknown) => typeof message === 'object' && message !== null && ['start', 'restart'].includes((message as { kind?: unknown }).kind as string);

port.on('message', (message: ToRoomThread) => {
  if (message.type === 'open') {
    const doc = new Y.Doc();
    const blobs = memoryBlobSide((_sha, bytes) => post({ type: 'blob', room: message.room, bytes }));
    attachBlobs(doc, blobs);
    Y.applyUpdate(doc, message.state, MAIN_ORIGIN);
    doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin !== MAIN_ORIGIN && rooms.get(message.room)?.doc === doc) post({ type: 'doc', room: message.room, update });
    });
    const room = new SimulationRoom(doc, {
      now: () => performance.now(),
      seed: () => Math.floor(Math.random() * 2 ** 31),
      relay: {
        modems: (modems) => post({ type: 'relayModems', room: message.room, modems }),
        frame: (node, frame) => post({ type: 'relayFrame', room: message.room, node, frame }),
      },
    });
    const held: HeldRoom = { doc, room, clients: new Map(), blobs, asked: new Set(), unavailable: new Set(), misses: new Map(), waiting: [] };
    rooms.set(message.room, held);
    askForBlobs(message.room, held);
    return;
  }
  const held = rooms.get(message.room);
  if (held === undefined) return;
  switch (message.type) {
    case 'doc':
      Y.applyUpdate(held.doc, message.update, MAIN_ORIGIN);
      askForBlobs(message.room, held);
      return;
    case 'blobs': {
      held.blobs.arrived(new Map(message.blobs.map(({ sha, bytes }) => [sha, bytes])));
      for (const { sha } of message.blobs) held.asked.delete(sha);
      if (message.blobs.length > 0) held.room.blobsArrived();
      for (const sha of message.missing) {
        held.asked.delete(sha);
        const asks = (held.misses.get(sha) ?? 0) + 1;
        held.misses.set(sha, asks);
        held.unavailable.add(sha);
        if (asks < BLOB_ASKS)
          setTimeout(() => {
            if (rooms.get(message.room) !== held) return;
            held.unavailable.delete(sha);
            askForBlobs(message.room, held);
          }, BLOB_ASK_AGAIN_MILLISECONDS);
      }
      if (held.asked.size === 0) {
        for (const { client, message: waiting } of held.waiting.splice(0)) {
          const roomClient = held.clients.get(client);
          if (roomClient !== undefined) held.room.receive(roomClient, waiting);
        }
      }
      return;
    }
    case 'connect':
      held.clients.set(
        message.client,
        held.room.connect((output) => post({ type: 'host', room: message.room, client: message.client, message: output }), message.name),
      );
      return;
    case 'client': {
      const client = held.clients.get(message.client);
      if (client === undefined) return;
      if (isStart(message.message) && held.asked.size > 0) held.waiting.push({ client: message.client, message: message.message });
      else held.room.receive(client, message.message);
      return;
    }
    case 'disconnect': {
      const client = held.clients.get(message.client);
      held.clients.delete(message.client);
      if (client !== undefined) held.room.disconnect(client);
      return;
    }
    case 'relayFrame':
      held.room.relayed(message.node, message.frame);
      return;
    case 'relayStates':
      held.room.relayStatesChanged(message.states);
      return;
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
