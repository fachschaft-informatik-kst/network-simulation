// The editor's side of the simulation room (plan §6): its mode and speed,
// the cables that carry frames, a computer's network as it runs, the lines
// and views of the programs' windows and the actions taken in them, the
// cards' frames for the data exchange window, how each modem stands. The room
// runs behind a SimHost — on F for everyone in the project (RemoteSimHost),
// or in a worker of this page (LocalSimHost) on the development page; the
// editor keeps no simulation of its own.

import { useCallback, useEffect, useRef, useState } from 'react';
import type * as Y from 'yjs';
import type { TraceEvent } from '@mdg-filius/core';
import type { AppKind, DroppedUnit, LinkTraffic, ModemStatus, NodeSettings, SimHost, SimMode, Topic, TraceFrame } from '@mdg-filius/protocol';
import { LocalSimHost } from '@mdg-filius/sim';
import SimWorker from '@mdg-filius/sim/worker?worker';
import type { Language } from '../i18n/i18n.js';
import { mergeTraceFrames } from './traceFrames.js';

/** Makes the room of a document. */
export type SimHostFactory = (doc: Y.Doc) => SimHost;

/** The room in a worker of this page. */
export const localSimHost: SimHostFactory = (doc) => {
  const worker = new SimWorker();
  return new LocalSimHost(doc, worker, () => worker.terminate());
};

/** A program window's lines as the room sent them; those before `live` came with the subscription, the rest as they happened. */
export interface AppLines {
  readonly lines: readonly unknown[];
  readonly live: number;
}

export interface Simulation {
  readonly mode: SimMode;
  /** Java's slider, 1 to 100 per cent. */
  readonly speed: number;
  /** The cables that carried a frame at the last tick. */
  readonly activeLinks: ReadonlySet<string>;
  readonly traffic?: ReadonlyMap<string, LinkTraffic>;
  /** Each watched computer's network as the simulation runs it. */
  readonly nodes: ReadonlyMap<string, NodeSettings>;
  /** Each watched program window's lines, by its topic. */
  readonly apps: ReadonlyMap<string, AppLines>;
  /** Each watched program window's view (a browser's page, a server's button and table), by its topic; null while it has none. */
  readonly views: ReadonlyMap<string, unknown>;
  /** Whether the core failed and the room went back to design mode, since the last start. */
  readonly failed: boolean;
  /** Who started the simulation that runs, on F. */
  readonly startedBy: string | undefined;
  /** The room's last no to this person — it only reads, the project is frozen — counted, so that each is told. */
  readonly refusal: { readonly code: 'readOnly' | 'frozen'; readonly count: number } | null;
  /** The time of day (milliseconds since 1970) the simulation's time 0 stands for: a viewer's times of day are written from it. */
  readonly clock: number;
  /** The frames "Pakete verwerfen" dropped in this simulation, while `dropped` is watched. */
  readonly dropped: readonly DroppedUnit[];
  /** Each watched card's frames as the data exchange window shows them, by its port. */
  readonly traces: ReadonlyMap<string, readonly TraceFrame[]>;
  readonly events: readonly TraceEvent[];
  readonly discardedEvents: number;
  readonly eventsRevision: number;
  /** How each modem stands while the simulation runs, by node; empty in the design. */
  readonly modems: ReadonlyMap<string, ModemStatus>;
  /** Starts in the language the person runs FILIUS in: the routers' pages come in it, as Java's in its locale. */
  start(language?: Language): void;
  stop(): void;
  /** Starts anew for everyone: every window, list and capture emptied, what the devices wrote kept (not Java's). */
  restart(language?: Language): void;
  setSpeed(value: number): void;
  /** Java's "Pakete verwerfen": held (true) or let go (false). */
  drop(on: boolean): void;
  /** Java's "Tabellen löschen": every card's frames and the dropped ones are forgotten. */
  clearCapture(): void;
  /** Watches these topics until the returned function is called; a topic two parts watch is sent for once. */
  watch(topics: readonly Topic[]): () => void;
  /** Every frame of these cards so far, as the room has them now (for the report); rejected if the room does not answer within 10 s. */
  captures(portIds: readonly string[]): Promise<ReadonlyMap<string, readonly TraceFrame[]>>;
  /** An action in a program's window (the room answers with its new lines). */
  act(node: string, app: AppKind, action: string, args?: Readonly<Record<string, unknown>>): void;
}

const NO_LINKS: ReadonlySet<string> = new Set();
const NO_MODEMS: ReadonlyMap<string, ModemStatus> = new Map();

export function useSimulation(doc: Y.Doc, createHost: SimHostFactory = localSimHost): Simulation {
  const host = useRef<SimHost | null>(null);
  const watched = useRef(new Map<Topic, number>());
  /** The cards a report waits for: each answered with all its frames once subscribed anew. */
  const awaiting = useRef(new Set<{ readonly wanted: ReadonlySet<string>; readonly got: Map<string, readonly TraceFrame[]>; readonly done: () => void }>());
  const [mode, setMode] = useState<SimMode>('design');
  const [speed, setSpeedState] = useState(100);
  const [activeLinks, setActiveLinks] = useState<ReadonlySet<string>>(NO_LINKS);
  const [traffic, setTraffic] = useState<ReadonlyMap<string, LinkTraffic>>(new Map());
  const trafficTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const [nodes, setNodes] = useState<ReadonlyMap<string, NodeSettings>>(new Map());
  const [failed, setFailed] = useState(false);
  const [startedBy, setStartedBy] = useState<string | undefined>(undefined);
  const [refusal, setRefusal] = useState<Simulation['refusal']>(null);
  const [apps, setApps] = useState<ReadonlyMap<string, AppLines>>(new Map());
  const [views, setViews] = useState<ReadonlyMap<string, unknown>>(new Map());
  const [clock, setClock] = useState(0);
  const [dropped, setDropped] = useState<readonly DroppedUnit[]>([]);
  const [traces, setTraces] = useState<ReadonlyMap<string, readonly TraceFrame[]>>(new Map());
  const [events, setEvents] = useState<readonly TraceEvent[]>([]);
  const [discardedEvents, setDiscardedEvents] = useState(0);
  const [eventsRevision, setEventsRevision] = useState(0);
  const [modems, setModems] = useState<ReadonlyMap<string, ModemStatus>>(NO_MODEMS);

  useEffect(() => {
    const made = createHost(doc);
    host.current = made;
    const stop = made.onMessage((message) => {
      switch (message.kind) {
        case 'state':
          setMode(message.mode);
          setSpeedState(message.speed);
          setClock(message.clock);
          setStartedBy(message.startedBy);
          if (message.mode === 'design') {
            setActiveLinks(NO_LINKS);
            for (const timer of trafficTimers.current.values()) clearTimeout(timer);
            trafficTimers.current.clear();
            setTraffic(new Map());
          }
          return;
        case 'activity':
          setActiveLinks(new Set(message.links));
          return;
        case 'traffic':
          setTraffic(before => { const next = new Map(before); for (const packet of message.packets) next.set(packet.link, packet); return next; });
          for (const packet of message.packets) {
            clearTimeout(trafficTimers.current.get(packet.link));
            trafficTimers.current.set(packet.link, setTimeout(() => {
              trafficTimers.current.delete(packet.link);
              setTraffic(before => { const next = new Map(before); next.delete(packet.link); return next; });
            }, 1100));
          }
          return;
        case 'node':
          setNodes((before) => new Map(before).set(message.node, message.settings));
          return;
        case 'app':
          setApps((before) => {
            const topic = `app:${message.node}/${message.app}`;
            const known = before.get(topic)?.lines ?? [];
            // From 0 the room sends a window anew (a subscription): all of it is what was before.
            const lines = message.from === 0 ? message.lines : [...known.slice(0, message.from), ...message.lines];
            return new Map(before).set(topic, { lines, live: message.from === 0 ? lines.length : (before.get(topic)?.live ?? 0) });
          });
          return;
        case 'trace':
          if (message.reset) {
            for (const each of awaiting.current) {
              if (!each.wanted.has(message.portId)) continue;
              each.got.set(message.portId, message.frames);
              if (each.got.size === each.wanted.size) each.done();
            }
          }
          setTraces((before) => new Map(before).set(message.portId, mergeTraceFrames(before.get(message.portId) ?? [], message.frames, message.reset, message.firstRetained)));
          return;
        case 'dropped':
          setDropped((before) => (message.reset ? message.units : [...before, ...message.units]));
          return;
        case 'events':
          if (message.reset) setEventsRevision(revision => revision + 1);
          setEvents(before => {
            const combined = message.reset ? message.events : [...before, ...message.events];
            const first = message.firstRetained;
            return first === undefined ? combined : combined.filter(event => event.id >= first);
          });
          setDiscardedEvents(message.discarded);
          return;
        case 'view':
          setViews((before) => new Map(before).set(`app:${message.node}/${message.app}`, message.view));
          return;
        case 'modems':
          setModems(new Map(Object.entries(message.modems)));
          return;
        case 'error':
          if (message.code === 'engineFailed') setFailed(true);
          if (message.code === 'readOnly' || message.code === 'frozen') {
            const code = message.code;
            setRefusal((before) => ({ code, count: (before?.count ?? 0) + 1 }));
          }
          return;
        default:
          return;
      }
    });
    made.send({ v: 1, kind: 'sub', topics: ['activity', 'traffic', ...watched.current.keys()] });
    return () => {
      stop();
      for (const timer of trafficTimers.current.values()) clearTimeout(timer);
      trafficTimers.current.clear();
      made.close();
      host.current = null;
    };
  }, [doc, createHost]);

  const start = useCallback((language?: Language) => {
    setFailed(false);
    host.current?.send(language === undefined ? { v: 1, kind: 'start' } : { v: 1, kind: 'start', language });
  }, []);
  const stop = useCallback(() => host.current?.send({ v: 1, kind: 'stop' }), []);
  const restart = useCallback((language?: Language) => {
    setFailed(false);
    host.current?.send(language === undefined ? { v: 1, kind: 'restart' } : { v: 1, kind: 'restart', language });
  }, []);
  const setSpeed = useCallback((value: number) => host.current?.send({ v: 1, kind: 'speed', value }), []);
  const drop = useCallback((on: boolean) => host.current?.send({ v: 1, kind: 'drop', on }), []);
  const clearCapture = useCallback(() => host.current?.send({ v: 1, kind: 'clearCapture' }), []);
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

  const captures = useCallback((portIds: readonly string[]) => {
    const made = host.current;
    const wanted = new Set(portIds);
    if (made === null || wanted.size === 0) return Promise.resolve(new Map<string, readonly TraceFrame[]>());
    return new Promise<ReadonlyMap<string, readonly TraceFrame[]>>((resolve, reject) => {
      const topics = [...wanted].map((portId): Topic => `trace:${portId}`);
      const finish = () => {
        clearTimeout(timer);
        awaiting.current.delete(request);
        // What no window watches is let go again; what one does stays.
        const unwatched = topics.filter((topic) => !watched.current.has(topic));
        if (unwatched.length > 0) host.current?.send({ v: 1, kind: 'unsub', topics: unwatched });
      };
      const request = {
        wanted,
        got: new Map<string, readonly TraceFrame[]>(),
        done: () => {
          finish();
          resolve(request.got);
        },
      };
      const timer = setTimeout(() => {
        finish();
        reject(new Error('the room sent no frames'));
      }, 10_000);
      awaiting.current.add(request);
      // Subscribed anew, even where a window watches: the room answers each with all its frames.
      made.send({ v: 1, kind: 'sub', topics });
    });
  }, []);

  const act = useCallback((node: string, app: AppKind, action: string, args: Readonly<Record<string, unknown>> = {}) => {
    host.current?.send({ v: 1, kind: 'input', node, app, action, args, reqId: crypto.randomUUID() });
  }, []);

  return { mode, speed, activeLinks, traffic, nodes, apps, views, failed, startedBy, refusal, clock, dropped, traces, events, discardedEvents, eventsRevision, modems, start, stop, restart, setSpeed, drop, clearCapture, watch, captures, act };
}
