// The messages between the editor and a simulation room (plan §6.4) — the
// one list both sides import, so that a kind one side sends and the other
// does not know is a reported error, never silently dropped (Scratch's trap
// 6.1). The room runs on F (RemoteSimHost, F5) or in a web worker
// (LocalSimHost); the messages are the same.

import type { CaptureLayer, CaptureRow, PageLanguage, TraceEvent } from '@mdg-filius/core';

export const SIM_PROTOCOL_VERSION = 1;

/** The programs whose windows a client can watch and act in; and a switch's and a home router's viewers (sat, nat). */
export const APP_KINDS = ['terminal', 'webBrowser', 'webServer', 'emailClient', 'emailServer', 'echoServer', 'simpleClient', 'gnutella', 'dnsServer', 'firewall', 'sat', 'nat'] as const;
export type AppKind = (typeof APP_KINDS)[number];

/**
 * What a client subscribes to: which cables carry frames (`activity`), a
 * card's capture (`trace:<portId>`), a program's window
 * (`app:<nodeId>/<app>`), a computer's network settings as it runs with them
 * (`node:<nodeId>`: its desktop's title and network info), the frames
 * "Pakete verwerfen" dropped (`dropped`).
 */
export type Topic = 'activity' | 'traffic' | 'dropped' | 'events' | `trace:${string}` | `app:${string}/${AppKind}` | `node:${string}`;

export const CLIENT_MESSAGE_KINDS = ['sub', 'unsub', 'start', 'stop', 'restart', 'speed', 'drop', 'clearCapture', 'input'] as const;
export type ClientMessageKind = (typeof CLIENT_MESSAGE_KINDS)[number];

export type ClientMessage =
  | { readonly v: 1; readonly kind: 'sub'; readonly topics: readonly Topic[] }
  | { readonly v: 1; readonly kind: 'unsub'; readonly topics: readonly Topic[] }
  /**
   * Starts the simulation with the document as it is now; the pages the
   * devices write themselves (a router's) come in the language FILIUS runs in
   * for the person who starts it, as Java's come in its locale (German
   * without one).
   */
  | { readonly v: 1; readonly kind: 'start'; readonly language?: PageLanguage }
  | { readonly v: 1; readonly kind: 'stop' }
  /**
   * Starts the simulation anew (not Java's: there one stops and starts, and
   * the data exchange tables and the desktops' windows outlive it): a running
   * one is stopped as by `stop` — what the devices wrote stays in the
   * document — then every card's capture, the dropped frames and every
   * program window are emptied, and it starts as by `start`. From the design
   * it only starts, emptied as well.
   */
  | { readonly v: 1; readonly kind: 'restart'; readonly language?: PageLanguage }
  /** Java's speed slider, 1 to 100 per cent: how long a frame takes over a cable. */
  | { readonly v: 1; readonly kind: 'speed'; readonly value: number }
  /** Java's "Pakete verwerfen" pressed (on) or let go: every cable drops what it carries while any client holds it. */
  | { readonly v: 1; readonly kind: 'drop'; readonly on: boolean }
  /** Java's "Tabellen löschen" in the data exchange window: every card's capture and the dropped frames are emptied, the numbers begin anew. */
  | { readonly v: 1; readonly kind: 'clearCapture' }
  /** An action in a program's window, answered by `ack` or `error` with the same reqId. */
  | {
      readonly v: 1;
      readonly kind: 'input';
      readonly node: string;
      readonly app: AppKind;
      readonly action: string;
      readonly args: Readonly<Record<string, unknown>>;
      readonly reqId: string;
    };

export const HOST_MESSAGE_KINDS = ['state', 'activity', 'traffic', 'trace', 'events', 'dropped', 'app', 'view', 'node', 'modems', 'ack', 'error'] as const;
export type HostMessageKind = (typeof HOST_MESSAGE_KINDS)[number];

export type SimMode = 'design' | 'simulation';

/** A frame's rows as the capture window shows them: with addresses (data exchange) and layered. */
export interface LinkTraffic {
  readonly link: string;
  readonly layer: CaptureLayer;
  readonly protocol: string;
}

export interface TraceFrame {
  readonly number: number;
  readonly rows: readonly CaptureRow[];
  readonly layeredRows: readonly CaptureRow[];
}

/** A frame "Pakete verwerfen" dropped: its number among them, when, and what it was (EthernetFrame.toString). */
export interface DroppedUnit {
  readonly number: number;
  readonly timeMilliseconds: number;
  readonly text: string;
}

/**
 * engineFailed: the core threw (a part it has not got yet, such as remote
 * links); the room is back in design mode. readOnly: the person may only
 * watch (a read grant on F). frozen: the project is frozen (its deadline
 * passed); its simulation does not start.
 */
export const ERROR_CODES = ['badMessage', 'badVersion', 'unknownKind', 'badTopic', 'notRunning', 'unknownNode', 'unknownApp', 'unknownAction', 'badArgs', 'engineFailed', 'readOnly', 'frozen'] as const;

/** What a client sends that changes the room: only with a write grant (plan §6.4); a reader subscribes. */
export const WRITING_KINDS: readonly ClientMessageKind[] = ['start', 'stop', 'restart', 'speed', 'drop', 'clearCapture', 'input'];
export type ErrorCode = (typeof ERROR_CODES)[number];

export type HostMessage =
  /**
   * The room's mode, speed and time; sent to every client on a change and
   * when it connects. `clock`: the time of day, in milliseconds since 1970,
   * that the simulation's time 0 stands for (a viewer writes its times of day
   * from it, as Java's write the wall clock's). `startedBy`: who started the
   * simulation that runs, by name, on F (plan §6.2: „Simulation gestartet von
   * Mia“); a room of one's own page names no one.
   */
  | { readonly v: 1; readonly kind: 'state'; readonly mode: SimMode; readonly speed: number; readonly t: number; readonly clock: number; readonly startedBy?: string }
  /** The cables that carried a frame since the last tick. */
  | { readonly v: 1; readonly kind: 'activity'; readonly links: readonly string[] }
  /** Highest observed layer of frames departing each cable in this update. */
  | { readonly v: 1; readonly kind: 'traffic'; readonly packets: readonly LinkTraffic[] }
  /** A card's new frames; on subscribing, all it holds (`reset`). */
  | { readonly v: 1; readonly kind: 'trace'; readonly portId: string; readonly frames: readonly TraceFrame[]; readonly reset: boolean; readonly firstRetained?: number }
  /** Runtime trace events in the current run; identifiers are not stable across runs. */
  | { readonly v: 1; readonly kind: 'events'; readonly events: readonly TraceEvent[]; readonly reset: boolean; readonly firstRetained?: number; readonly discarded: number }
  /** The frames "Pakete verwerfen" dropped since the start, new ones; on subscribing, all (`reset`): each its number, time and Java's text. */
  | { readonly v: 1; readonly kind: 'dropped'; readonly units: readonly DroppedUnit[]; readonly reset: boolean }
  /** A program's new window lines from line `from` on; on subscribing, all (from 0). */
  | { readonly v: 1; readonly kind: 'app'; readonly node: string; readonly app: AppKind; readonly from: number; readonly lines: readonly unknown[] }
  /**
   * What a program's window shows besides its lines (plan §7.3), whole: on
   * subscribing and when it changes; null while it has nothing (its program
   * does not run, a browser that never ran): the browser's (BrowserView), the
   * web server's (WebServerView), the e-mail program's and server's
   * (EmailClientView, EmailServerView), the echo server's and the generic
   * client's (EchoServerView, SimpleClientView), the DNS server's
   * (DnsServerView), the firewall's (FirewallView), Gnutella's
   * (GnutellaView), a switch's and a home router's tables (SatView, NatView).
   */
  | { readonly v: 1; readonly kind: 'view'; readonly node: string; readonly app: AppKind; readonly view: unknown }
  /**
   * A computer's first card as the simulation runs it (DHCP may change it):
   * on subscribing, when it changes, and none while the simulation never ran.
   */
  | { readonly v: 1; readonly kind: 'node'; readonly node: string; readonly settings: NodeSettings }
  /** How each modem stands, by node: to every client when it changes and when it connects; none while the simulation does not run. */
  | { readonly v: 1; readonly kind: 'modems'; readonly modems: Readonly<Record<string, ModemStatus>> }
  | { readonly v: 1; readonly kind: 'ack'; readonly reqId: string }
  | { readonly v: 1; readonly kind: 'error'; readonly code: ErrorCode; readonly reqId?: string; readonly detail?: string };

/**
 * How a modem stands while the simulation runs (shown under it):
 * `connected` to its partner (in the project, or another project's);
 * `unpaired`: no other modem on its port in the project; `ambiguous`: more
 * than two there; `detached`: its cable or its partner's missing; for a
 * modem of another project `waiting` (no partner: the other simulation does
 * not run, or no modem has the code), `taken` (the modem with the code is
 * connected with another) or `unavailable` (no server F: a room of one's own
 * page cannot reach another project).
 */
export type ModemStatus = 'connected' | 'unpaired' | 'ambiguous' | 'detached' | 'waiting' | 'taken' | 'unavailable';

/** What Java's desktop shows of a computer's network (NetworkInfoPanel, the window's title). */
export interface NodeSettings {
  readonly ipAddress: string;
  readonly subnetMask: string;
  readonly defaultGateway: string;
  readonly dnsServer: string;
  readonly macAddress: string;
}

export type Parsed<T> = { readonly message: T } | { readonly error: { readonly code: ErrorCode; readonly detail: string } };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const bad = (code: ErrorCode, detail: string) => ({ error: { code, detail } });

/** Whether a topic is one the room knows. */
export function isTopic(value: unknown): value is Topic {
  if (value === 'activity' || value === 'traffic' || value === 'dropped' || value === 'events') return true;
  if (typeof value !== 'string') return false;
  if (value.startsWith('trace:')) return value.length > 'trace:'.length;
  if (value.startsWith('node:')) return /^node:[^/]+$/.test(value);
  const app = /^app:([^/]+)\/(.+)$/.exec(value);
  return app !== null && (APP_KINDS as readonly string[]).includes(app[2]!);
}

/** A client's message as the room reads it: every field checked, an unknown kind named. */
export function parseClientMessage(value: unknown): Parsed<ClientMessage> {
  if (!isRecord(value)) return bad('badMessage', 'not an object');
  if (value.v !== SIM_PROTOCOL_VERSION) return bad('badVersion', `version ${String(value.v)}`);
  const kind = value.kind;
  if (!(CLIENT_MESSAGE_KINDS as readonly unknown[]).includes(kind)) return bad('unknownKind', `kind ${String(kind)}`);
  switch (kind as ClientMessageKind) {
    case 'sub':
    case 'unsub': {
      const topics = value.topics;
      if (!Array.isArray(topics)) return bad('badMessage', 'topics is no list');
      const unknown = topics.find((topic) => !isTopic(topic));
      if (unknown !== undefined) return bad('badTopic', `topic ${String(unknown)}`);
      return { message: { v: 1, kind: kind as 'sub' | 'unsub', topics: topics as Topic[] } };
    }
    case 'start':
    case 'restart': {
      const starting = kind as 'start' | 'restart';
      if (value.language === undefined) return { message: { v: 1, kind: starting } };
      if (value.language !== 'de' && value.language !== 'en') return bad('badMessage', `language ${String(value.language)}`);
      return { message: { v: 1, kind: starting, language: value.language } };
    }
    case 'stop':
      return { message: { v: 1, kind: 'stop' } };
    case 'clearCapture':
      return { message: { v: 1, kind: 'clearCapture' } };
    case 'speed':
      if (typeof value.value !== 'number' || !Number.isFinite(value.value)) return bad('badMessage', 'speed is no number');
      return { message: { v: 1, kind: 'speed', value: value.value } };
    case 'drop':
      if (typeof value.on !== 'boolean') return bad('badMessage', 'on is no boolean');
      return { message: { v: 1, kind: 'drop', on: value.on } };
    case 'input': {
      const { node, app, action, args, reqId } = value;
      if (typeof reqId !== 'string') return bad('badMessage', 'reqId is no string');
      if (typeof node !== 'string' || typeof action !== 'string' || !isRecord(args)) return bad('badMessage', 'input needs node, action and args');
      if (!(APP_KINDS as readonly unknown[]).includes(app)) return bad('unknownApp', `app ${String(app)}`);
      return { message: { v: 1, kind: 'input', node, app: app as AppKind, action, args, reqId } };
    }
  }
}

/** A host's message as the editor reads it: the kind known, else an error the editor shows. */
export function parseHostMessage(value: unknown): Parsed<HostMessage> {
  if (!isRecord(value)) return bad('badMessage', 'not an object');
  if (value.v !== SIM_PROTOCOL_VERSION) return bad('badVersion', `version ${String(value.v)}`);
  if (!(HOST_MESSAGE_KINDS as readonly unknown[]).includes(value.kind)) return bad('unknownKind', `kind ${String(value.kind)}`);
  return { message: value as unknown as HostMessage };
}
