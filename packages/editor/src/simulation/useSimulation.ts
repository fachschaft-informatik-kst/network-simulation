// The editor's side of the simulation room (plan §6): its mode and speed,
// the cables that carry frames, a computer's network as it runs. The room
// runs behind a SimHost — in a worker of this page (LocalSimHost) until F
// holds it (RemoteSimHost, F5); the editor keeps no simulation of its own.

import { useCallback, useEffect, useRef, useState } from 'react';
import type * as Y from 'yjs';
import type { NodeSettings, SimHost, SimMode, Topic } from '@mdg-filius/protocol';
import { LocalSimHost } from '@mdg-filius/sim';
import SimWorker from '@mdg-filius/sim/worker?worker';

/** Makes the room of a document. */
export type SimHostFactory = (doc: Y.Doc) => SimHost;

/** The room in a worker of this page. */
export const localSimHost: SimHostFactory = (doc) => {
  const worker = new SimWorker();
  return new LocalSimHost(doc, worker, () => worker.terminate());
};

export interface Simulation {
  readonly mode: SimMode;
  /** Java's slider, 1 to 100 per cent. */
  readonly speed: number;
  /** The cables that carried a frame at the last tick. */
  readonly activeLinks: ReadonlySet<string>;
  /** Each watched computer's network as the simulation runs it. */
  readonly nodes: ReadonlyMap<string, NodeSettings>;
  /** Whether the core failed and the room went back to design mode, since the last start. */
  readonly failed: boolean;
  start(): void;
  stop(): void;
  setSpeed(value: number): void;
  /** Watches these topics until the returned function is called; a topic two parts watch is sent for once. */
  watch(topics: readonly Topic[]): () => void;
}

const NO_LINKS: ReadonlySet<string> = new Set();

export function useSimulation(doc: Y.Doc, createHost: SimHostFactory = localSimHost): Simulation {
  const host = useRef<SimHost | null>(null);
  const watched = useRef(new Map<Topic, number>());
  const [mode, setMode] = useState<SimMode>('design');
  const [speed, setSpeedState] = useState(100);
  const [activeLinks, setActiveLinks] = useState<ReadonlySet<string>>(NO_LINKS);
  const [nodes, setNodes] = useState<ReadonlyMap<string, NodeSettings>>(new Map());
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const made = createHost(doc);
    host.current = made;
    const stop = made.onMessage((message) => {
      switch (message.kind) {
        case 'state':
          setMode(message.mode);
          setSpeedState(message.speed);
          if (message.mode === 'design') setActiveLinks(NO_LINKS);
          return;
        case 'activity':
          setActiveLinks(new Set(message.links));
          return;
        case 'node':
          setNodes((before) => new Map(before).set(message.node, message.settings));
          return;
        case 'error':
          if (message.code === 'engineFailed') setFailed(true);
          return;
        default:
          return;
      }
    });
    made.send({ v: 1, kind: 'sub', topics: ['activity', ...watched.current.keys()] });
    return () => {
      stop();
      made.close();
      host.current = null;
    };
  }, [doc, createHost]);

  const start = useCallback(() => {
    setFailed(false);
    host.current?.send({ v: 1, kind: 'start' });
  }, []);
  const stop = useCallback(() => host.current?.send({ v: 1, kind: 'stop' }), []);
  const setSpeed = useCallback((value: number) => host.current?.send({ v: 1, kind: 'speed', value }), []);
  const watch = useCallback((topics: readonly Topic[]) => {
    const fresh = topics.filter((topic) => {
      const count = watched.current.get(topic) ?? 0;
      watched.current.set(topic, count + 1);
      return count === 0;
    });
    if (fresh.length > 0) host.current?.send({ v: 1, kind: 'sub', topics: fresh });
    return () => {
      const gone = topics.filter((topic) => {
        const count = (watched.current.get(topic) ?? 1) - 1;
        if (count > 0) watched.current.set(topic, count);
        else watched.current.delete(topic);
        return count <= 0;
      });
      if (gone.length > 0) host.current?.send({ v: 1, kind: 'unsub', topics: gone });
    };
  }, []);

  return { mode, speed, activeLinks, nodes, failed, start, stop, setSpeed, watch };
}
