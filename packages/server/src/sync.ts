// The shared documents (/sync, plan §5): Hocuspocus, a project a document.
// Who comes in is decided by the session the browser's cookie names (plan
// §8.5): its grant to the project, read or write; a frozen project is read
// by everyone; a refusal says why (SYNC_REFUSALS); the access a connection
// has is told to it at once (and again when it changes). A project is loaded from
// the store when its first person comes (projects are made through the
// service), every
// update stored as it comes, compacted a minute after the last change, when
// the last person leaves and after COMPACT_AFTER_UPDATES updates. The
// janitor (plan §5.3) runs only here, as a client of its own: once when the
// document is loaded, then 250 ms after the last update that was not its
// own; its repair goes to everyone like any update.

import { Hocuspocus, type Connection } from '@hocuspocus/server';
import type * as Y from 'yjs';
import { JANITOR_ORIGIN, repair } from '@mdg-filius/doc';
import type { AccessMessage, SyncRefusal } from '@mdg-filius/protocol';
import { errorText, type Log } from './log.js';
import { DocumentPersistence } from './persistence.js';
import type { SessionPerson, SessionStore } from './sessions.js';
import type { DocStore } from './store.js';
import { isUuid, type Level } from './ticket.js';

/** How long after the last change a document is compacted (Hocuspocus' debounce of onStoreDocument). */
export const COMPACT_AFTER_IDLE_MILLISECONDS = 60_000;
/** Compacted at the latest so long after the first change, even while changes keep coming. */
export const COMPACT_AT_LATEST_MILLISECONDS = 600_000;
/** The janitor's wait after an update (entprellt). */
export const JANITOR_DELAY_MILLISECONDS = 250;

/** The cookie that names a browser's session at F. */
export const SESSION_COOKIE = 'filius_session';

/** Who is behind a connection, and with which grant (Hocuspocus' context of the connection). */
export interface ConnectionContext {
  readonly person: SessionPerson;
  readonly level: Level;
  /** Whether the project was frozen when the connection came. */
  readonly frozen: boolean;
}

export interface SyncOptions {
  readonly store: DocStore;
  readonly sessions: SessionStore;
  readonly log: Log;
  readonly compactAfterIdleMilliseconds?: number;
}

export interface Sync {
  readonly hocuspocus: Hocuspocus;
  /** The connections to a project, or to every project. */
  connections(project?: string): Connection[];
  /** A project's document not stored any more, while it is open (it is being deleted). */
  discard(project: string): Promise<void>;
}

/**
 * A refusal of a connection, with the reason the person's editor is told
 * (Hocuspocus sends an error's `reason`). Without a message: Hocuspocus
 * writes a failed hook's message onto the console, outside F's JSON log,
 * which has the refusal already (`sync.refused`, `doc.unknown`).
 */
export function refusal(reason: SyncRefusal): Error & { readonly reason: SyncRefusal } {
  return Object.assign(new Error(), { reason });
}

/** A cookie's value from a Cookie header. */
export function cookieValue(header: string | undefined, name: string): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const cut = part.indexOf('=');
    if (cut > 0 && part.slice(0, cut).trim() === name) return part.slice(cut + 1).trim();
  }
  return undefined;
}

/** What a connection is told when it comes (with who it is) and when its access changes. */
export function accessMessage(readOnly: boolean, frozen: boolean, person?: SessionPerson): string {
  const message: AccessMessage = { v: 1, kind: 'access', readOnly, frozen, ...(person === undefined ? {} : { you: { user: person.user, name: person.name, color: person.color } }) };
  return JSON.stringify(message);
}

/** The janitor on a document; the function that ends it. */
function startJanitor(doc: Y.Doc, project: string, log: Log): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = () => {
    timer = undefined;
    const repairs = repair(doc);
    const count = repairs.danglingLinks.length + repairs.sharedPortLinks.length + repairs.madeFolders.length;
    if (count > 0) log.info('janitor.repaired', { project, danglingLinks: repairs.danglingLinks.length, sharedPortLinks: repairs.sharedPortLinks.length, madeFolders: repairs.madeFolders.length });
  };
  const onUpdate = (_update: Uint8Array, origin: unknown) => {
    if (origin === JANITOR_ORIGIN) return;
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(run, JANITOR_DELAY_MILLISECONDS);
  };
  run();
  doc.on('update', onUpdate);
  return () => {
    if (timer !== undefined) clearTimeout(timer);
    doc.off('update', onUpdate);
  };
}

export function createSync({ store, sessions, log, compactAfterIdleMilliseconds = COMPACT_AFTER_IDLE_MILLISECONDS }: SyncOptions): Sync {
  const open = new Map<string, { readonly persistence: DocumentPersistence; stopJanitor?: () => void }>();
  const hocuspocus = new Hocuspocus({
    quiet: true,
    debounce: compactAfterIdleMilliseconds,
    maxDebounce: COMPACT_AT_LATEST_MILLISECONDS,
    async onAuthenticate({ documentName: project, requestHeaders, connectionConfig }): Promise<ConnectionContext> {
      if (!isUuid(project)) throw refusal('notAProject');
      const key = cookieValue(requestHeaders.cookie, SESSION_COOKIE);
      const access = key === undefined ? ({ kind: 'notSignedIn' } as const) : await sessions.access(key, project);
      if (access.kind !== 'granted') {
        log.info('sync.refused', { project, reason: access.kind, ...(access.kind === 'notSignedIn' ? {} : { user: access.person.login }) });
        throw refusal(access.kind);
      }
      connectionConfig.readOnly = access.level === 'read' || access.frozen;
      log.info('sync.joined', { project, user: access.person.login, readOnly: connectionConfig.readOnly });
      return { person: access.person, level: access.level, frozen: access.frozen };
    },
    // Told at once, so that the editor knows from the start whether it reads, and why.
    async connected({ connection, context }) {
      const { frozen, person } = context as ConnectionContext;
      connection.sendStateless(accessMessage(connection.readOnly, frozen, person));
    },
    async onLoadDocument({ documentName, document }) {
      const persistence = new DocumentPersistence(store, documentName, log);
      if (!(await persistence.load(document))) {
        log.warn('doc.unknown', { project: documentName });
        throw refusal('unknownProject');
      }
      open.set(documentName, { persistence });
      log.info('doc.loaded', { project: documentName });
    },
    async afterLoadDocument({ documentName, document }) {
      const entry = open.get(documentName);
      if (entry !== undefined) entry.stopJanitor = startJanitor(document, documentName, log);
    },
    async onChange({ documentName, document, update }) {
      await open.get(documentName)?.persistence.append(update, document);
    },
    async onStoreDocument({ documentName, document }) {
      await open.get(documentName)?.persistence.compact(document);
    },
    async afterUnloadDocument({ documentName }) {
      const entry = open.get(documentName);
      if (entry === undefined) return;
      open.delete(documentName);
      entry.stopJanitor?.();
      try {
        await entry.persistence.flush();
      } catch (error) {
        log.error('doc.unloadFailed', { project: documentName, error: errorText(error) });
      }
      log.info('doc.unloaded', { project: documentName });
    },
  });
  return {
    hocuspocus,
    connections: (project) => (project === undefined ? [...hocuspocus.documents.values()] : [hocuspocus.documents.get(project)].filter((doc) => doc !== undefined)).flatMap((doc) => doc.getConnections()),
    discard: async (project) => {
      await open.get(project)?.persistence.discard();
    },
  };
}
