// The shared documents (/sync, plan §5): Hocuspocus, a project a document.
// A project is loaded from the store when its first person comes (a project
// the store has not got is refused, with its reason: projects are made
// through the service, F5.2), every
// update stored as it comes, compacted a minute after the last change, when
// the last person leaves and after COMPACT_AFTER_UPDATES updates. The
// janitor (plan §5.3) runs only here, as a client of its own: once when the
// document is loaded, then 250 ms after the last update that was not its
// own; its repair goes to everyone like any update.

import { Hocuspocus, type onAuthenticatePayload } from '@hocuspocus/server';
import type * as Y from 'yjs';
import { JANITOR_ORIGIN, repair } from '@mdg-filius/doc';
import { errorText, type Log } from './log.js';
import { DocumentPersistence } from './persistence.js';
import type { DocStore } from './store.js';

/** How long after the last change a document is compacted (Hocuspocus' debounce of onStoreDocument). */
export const COMPACT_AFTER_IDLE_MILLISECONDS = 60_000;
/** Compacted at the latest so long after the first change, even while changes keep coming. */
export const COMPACT_AT_LATEST_MILLISECONDS = 600_000;
/** The janitor's wait after an update (entprellt). */
export const JANITOR_DELAY_MILLISECONDS = 250;

/** What a connection may do; thrown, it is refused. */
export interface Access {
  readonly readOnly: boolean;
  /** Who, for the log. */
  readonly user?: string;
}

export interface SyncOptions {
  readonly store: DocStore;
  readonly log: Log;
  readonly authenticate: (payload: onAuthenticatePayload) => Promise<Access>;
  readonly compactAfterIdleMilliseconds?: number;
}

/** A refusal of a connection, with the reason the person's editor is told (Hocuspocus sends an error's `reason`). */
export function refusal(reason: string): Error & { readonly reason: string } {
  return Object.assign(new Error(reason), { reason });
}

/** A project's id: a UUID, as the dashboard makes them. */
export const isProjectId = (name: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(name);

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

export function createSync({ store, log, authenticate, compactAfterIdleMilliseconds = COMPACT_AFTER_IDLE_MILLISECONDS }: SyncOptions): Hocuspocus {
  const open = new Map<string, { readonly persistence: DocumentPersistence; stopJanitor?: () => void }>();
  return new Hocuspocus({
    quiet: true,
    debounce: compactAfterIdleMilliseconds,
    maxDebounce: COMPACT_AT_LATEST_MILLISECONDS,
    async onAuthenticate(payload) {
      if (!isProjectId(payload.documentName)) throw refusal('notAProject');
      const access = await authenticate(payload);
      payload.connectionConfig.readOnly = access.readOnly;
      return access;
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
}
