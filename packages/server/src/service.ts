// The dashboard's way into F (plan §8.5): /svc/*, with the service key and
// without a person — the dashboard has decided who may, F does it. Make a
// project (an empty FILIUS project), delete one (whoever is in it or in its
// room is let go, the room ends without writing back), freeze or thaw one
// (whoever is in it reads from then on, or writes again with a write grant;
// a running simulation stops, what it left written back), end a person's
// grant to a project or all their sessions (whoever is connected, to the
// document or the room, is let go), and list who is signed in to what (the
// dashboard checks it against its shares, and ends a teacher's share for one
// session when no tab of theirs has the project open). FILIUS files (F6.1,
// transfer.ts): make a project from one of FILIUS' examples or from a .fls
// the dashboard sends, copy a project (as it is now, also while people work
// in it), and give a project as a .fls (with what it could not hold, as
// warnings in X-Filius-Warnings, base64url JSON). Snapshots and restoring come
// with the commits (F7). And how F is doing (/svc/status, F9): for the
// dashboard's monitoring.

import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import * as Y from 'yjs';
import { emptyProject, writeProject } from '@mdg-filius/doc';
import type { SyncClosing } from '@mdg-filius/protocol';
import type { BlobStore } from './blobs.js';
import type { Log } from './log.js';
import type { SessionStore } from './sessions.js';
import type { SimRooms } from './simRooms.js';
import type { DocStore } from './store.js';
import { accessMessage, type ConnectionContext, type Sync } from './sync.js';
import { isUuid } from './ticket.js';
import { archiveOf, exampleArchive, exampleNames, stateOfArchive } from './transfer.js';

export const SERVICE_KEY_HEADER = 'x-filius-service-key';
/** A request's body at most (the service sends small JSON). */
export const SERVICE_BODY_BYTES = 64 * 1024;
/** A FILIUS file to import at most: pictures of up to 16 MiB each (BLOB_MAX_BYTES) may be in it. */
export const IMPORT_BYTES = 64 * 1024 * 1024;
export const WARNINGS_HEADER = 'x-filius-warnings';
/** Hocuspocus' code for a connection ended for want of rights. */
const FORBIDDEN = 4403;

export interface ServiceOptions {
  readonly store: DocStore;
  readonly sessions: SessionStore;
  readonly sync: Sync;
  readonly sims: SimRooms;
  readonly log: Log;
  readonly serviceKey: string;
  readonly blobs: BlobStore;
  /** The folder of FILIUS' examples (beside main.mjs in the image); none: there are none. */
  readonly examplesFolder?: string;
}

/** What a route answers: JSON, or a FILIUS file with its warnings. */
type Answer = readonly [number, object] | { readonly file: Uint8Array; readonly warnings: readonly string[] };

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

const digest = (value: string) => createHash('sha256').update(value).digest();

/** The service key compared in constant time (the time an answer takes tells nothing of how much was right). */
export function serviceKeyMatches(given: string | string[] | undefined, expected: string): boolean {
  return expected !== '' && typeof given === 'string' && timingSafeEqual(digest(given), digest(expected));
}

async function bytes(request: IncomingMessage, most: number): Promise<Buffer> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of request as AsyncIterable<Buffer>) {
    size += part.length;
    if (size > most) throw new HttpError(413, 'tooLarge');
    parts.push(part);
  }
  return Buffer.concat(parts);
}

async function body(request: IncomingMessage): Promise<Record<string, unknown>> {
  const given = await bytes(request, SERVICE_BODY_BYTES);
  let value: unknown;
  try {
    value = JSON.parse(given.toString('utf8'));
  } catch {
    throw new HttpError(400, 'notJson');
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new HttpError(400, 'notAnObject');
  return value as Record<string, unknown>;
}

function uuid(value: unknown, code: string): string {
  if (!isUuid(value)) throw new HttpError(400, code);
  return value;
}

const contextOf = (connection: { context: unknown }) => connection.context as ConnectionContext;

/**
 * Who has which project open right now — connected to its document, not only
 * granted: a grant lasts the session's school day, a connection ends with the
 * tab. The dashboard ends a teacher's write share for one session by it.
 * Once per person and project, sorted.
 */
function openDocuments(sync: Sync): { readonly user: string; readonly project: string }[] {
  const seen = new Map<string, { readonly user: string; readonly project: string }>();
  for (const [project, document] of sync.hocuspocus.documents) {
    for (const connection of document.getConnections()) {
      const user = contextOf(connection)?.person?.user;
      if (typeof user === 'string') seen.set(`${user} ${project}`, { user, project });
    }
  }
  return [...seen.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([, open]) => open);
}

/**
 * How F is doing, for the dashboard's monitoring (plan F9): what /healthz
 * says — documents, connections, rooms — and what it keeps to itself: the
 * people in the rooms, the rooms each thread holds, the process's memory
 * and how long it has run. Behind the service key: none of it is anybody
 * else's business.
 */
function statusOf(sync: Sync, sims: SimRooms) {
  const memory = process.memoryUsage();
  const megabytes = (bytes: number) => Math.round(bytes / 1048576);
  return {
    documents: sync.hocuspocus.getDocumentsCount(),
    connections: sync.hocuspocus.getConnectionsCount(),
    ...sims.stats(),
    memory: { rssMb: megabytes(memory.rss), heapUsedMb: megabytes(memory.heapUsed) },
    uptimeSeconds: Math.round(process.uptime()),
    node: process.version,
  };
}

export async function handleService(request: IncomingMessage, response: ServerResponse, path: string, options: ServiceOptions): Promise<void> {
  const send = (status: number, value: object) => {
    response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    response.end(JSON.stringify(value));
  };
  if (!serviceKeyMatches(request.headers[SERVICE_KEY_HEADER], options.serviceKey)) {
    options.log.warn('svc.forbidden', { path });
    send(403, { error: 'forbidden' });
    return;
  }
  try {
    const answer = await route(request, path, options);
    if (!('file' in answer)) send(...answer);
    else {
      response.writeHead(200, {
        'content-type': 'application/octet-stream',
        'content-length': String(answer.file.length),
        'cache-control': 'no-store',
        [WARNINGS_HEADER]: Buffer.from(JSON.stringify(answer.warnings)).toString('base64url'),
      });
      response.end(answer.file);
    }
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    send(error.status, { error: error.code });
  }
}

/** A FILIUS file as a new project's first state; refused when it is none. */
async function readArchive(archive: Uint8Array, blobs: BlobStore, log: Log, project: string) {
  try {
    return await stateOfArchive(archive, blobs);
  } catch (error) {
    log.warn('svc.notAFiliusFile', { project, bytes: archive.length, error: error instanceof Error ? error.message : String(error) });
    throw new HttpError(422, 'notAFiliusFile');
  }
}

async function route(request: IncomingMessage, path: string, { store, sessions, sync, sims, log, blobs, examplesFolder }: ServiceOptions): Promise<Answer> {
  const close = (connections: ReturnType<Sync['connections']>, reason: SyncClosing) => {
    for (const connection of connections) connection.close({ code: FORBIDDEN, reason });
    return connections.length;
  };
  /** A project's document as it is now, held while `use` runs (a project no one has open is loaded for it). */
  const withDocument = async <T>(id: string, use: (doc: Y.Doc) => Promise<T>): Promise<T> => {
    const direct = await sync.hocuspocus.openDirectConnection(id, { service: true }).catch(() => undefined);
    if (direct === undefined) throw new HttpError(404, 'unknownProject');
    try {
      return await use(direct.document!);
    } finally {
      await direct.disconnect();
    }
  };
  const project = /^\/svc\/projects\/([^/]+)(\/freeze|\/import|\/copy|\/export)?$/.exec(path);
  if (request.method === 'GET' && path === '/svc/examples') return [200, { examples: await exampleNames(examplesFolder) }];
  if (request.method === 'POST' && path === '/svc/projects') {
    const given = await body(request);
    const id = uuid(given.project, 'notAProject');
    let made: { readonly state: Uint8Array; readonly warnings: readonly string[] };
    if (given.example === undefined) {
      const doc = new Y.Doc();
      writeProject(doc, emptyProject());
      made = { state: Y.encodeStateAsUpdate(doc), warnings: [] };
    } else {
      const archive = await exampleArchive(examplesFolder, given.example);
      if (archive === undefined) throw new HttpError(404, 'unknownExample');
      made = await readArchive(archive, blobs, log, id);
    }
    if (!(await store.create(id, made.state))) throw new HttpError(409, 'exists');
    log.info('svc.created', { project: id, ...(given.example === undefined ? {} : { example: given.example }) });
    return [201, { project: id, warnings: made.warnings }];
  }
  if (request.method === 'POST' && project !== null && project[2] === '/import') {
    const id = uuid(project[1], 'notAProject');
    const archive = await bytes(request, IMPORT_BYTES);
    const made = await readArchive(archive, blobs, log, id);
    if (!(await store.create(id, made.state))) throw new HttpError(409, 'exists');
    log.info('svc.imported', { project: id, bytes: archive.length, warnings: made.warnings.length });
    return [201, { project: id, warnings: made.warnings }];
  }
  if (request.method === 'POST' && project !== null && project[2] === '/copy') {
    const id = uuid(project[1], 'notAProject');
    const to = uuid((await body(request)).to, 'notAProject');
    const state = await withDocument(id, async (doc) => Y.encodeStateAsUpdate(doc));
    if (!(await store.create(to, state))) throw new HttpError(409, 'exists');
    log.info('svc.copied', { project: id, to });
    return [201, { project: to }];
  }
  if (request.method === 'GET' && project !== null && project[2] === '/export') {
    const id = uuid(project[1], 'notAProject');
    const made = await withDocument(id, (doc) => archiveOf(doc, blobs));
    if ('missing' in made) {
      log.error('svc.exportMissingBlobs', { project: id, missing: made.missing });
      throw new HttpError(409, 'missingBlobs');
    }
    log.info('svc.exported', { project: id, bytes: made.archive.length, warnings: made.warnings.length });
    return { file: made.archive, warnings: made.warnings };
  }
  if (request.method === 'DELETE' && project !== null && project[2] === undefined) {
    const id = uuid(project[1], 'notAProject');
    // Not stored any more, then gone (the grants with it), then everyone let go: coming back, they find no project.
    await sync.discard(id);
    if (!(await store.remove(id))) throw new HttpError(404, 'unknownProject');
    const disconnected = (await sims.drop(id)) + close(sync.connections(id), 'deleted');
    log.info('svc.deleted', { project: id, disconnected });
    return [200, { deleted: true, disconnected }];
  }
  if (request.method === 'POST' && project !== null && project[2] === '/freeze') {
    const id = uuid(project[1], 'notAProject');
    const frozen = (await body(request)).frozen;
    if (typeof frozen !== 'boolean') throw new HttpError(400, 'frozenNotABoolean');
    if (!(await store.freeze(id, frozen))) throw new HttpError(404, 'unknownProject');
    await sims.freeze(id, frozen);
    for (const connection of sync.connections(id)) {
      const readOnly = frozen || contextOf(connection).level === 'read';
      if (connection.readOnly === readOnly) continue;
      connection.readOnly = readOnly;
      connection.sendStateless(accessMessage(readOnly, frozen));
    }
    log.info('svc.frozen', { project: id, frozen });
    return [200, { frozen }];
  }
  if (request.method === 'POST' && path === '/svc/revoke') {
    const given = await body(request);
    const user = uuid(given.user, 'notAPerson');
    const only = given.project === undefined ? undefined : uuid(given.project, 'notAProject');
    // The grant first: whoever is let go and comes back at once is refused.
    const revoked = await sessions.revoke(user, only);
    const disconnected =
      sims.disconnect(user, only) +
      close(
        sync.connections(only).filter((connection) => contextOf(connection).person.user === user),
        'revoked',
      );
    log.info('svc.revoked', { user, ...(only === undefined ? {} : { project: only }), revoked, disconnected });
    return [200, { revoked, disconnected }];
  }
  if (request.method === 'GET' && path === '/svc/sessions') return [200, { ...(await sessions.active()), open: openDocuments(sync) }];
  if (request.method === 'GET' && path === '/svc/status') return [200, statusOf(sync, sims)];
  throw new HttpError(404, 'notFound');
}
