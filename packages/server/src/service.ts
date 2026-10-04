// The dashboard's way into F (plan §8.5): /svc/*, with the service key and
// without a person — the dashboard has decided who may, F does it. Make a
// project (an empty FILIUS project), delete one (whoever is in it or in its
// room is let go, the room ends without writing back), freeze or thaw one
// (whoever is in it reads from then on, or writes again with a write grant;
// a running simulation stops, what it left written back), end a person's
// grant to a project or all their sessions (whoever is connected, to the
// document or the room, is let go), and list who is signed in to what (the
// dashboard checks it against its shares). Snapshots, restoring,
// copying and the .fls come with the commits (F6).

import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import * as Y from 'yjs';
import { emptyProject, writeProject } from '@mdg-filius/doc';
import type { SyncClosing } from '@mdg-filius/protocol';
import type { Log } from './log.js';
import type { SessionStore } from './sessions.js';
import type { SimRooms } from './simRooms.js';
import type { DocStore } from './store.js';
import { accessMessage, type ConnectionContext, type Sync } from './sync.js';
import { isUuid } from './ticket.js';

export const SERVICE_KEY_HEADER = 'x-filius-service-key';
/** A request's body at most (the service sends small JSON). */
export const SERVICE_BODY_BYTES = 64 * 1024;
/** Hocuspocus' code for a connection ended for want of rights. */
const FORBIDDEN = 4403;

export interface ServiceOptions {
  readonly store: DocStore;
  readonly sessions: SessionStore;
  readonly sync: Sync;
  readonly sims: SimRooms;
  readonly log: Log;
  readonly serviceKey: string;
}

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

async function body(request: IncomingMessage): Promise<Record<string, unknown>> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of request as AsyncIterable<Buffer>) {
    size += part.length;
    if (size > SERVICE_BODY_BYTES) throw new HttpError(413, 'tooLarge');
    parts.push(part);
  }
  let value: unknown;
  try {
    value = JSON.parse(Buffer.concat(parts).toString('utf8'));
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
    const [status, value] = await route(request, path, options);
    send(status, value);
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    send(error.status, { error: error.code });
  }
}

async function route(request: IncomingMessage, path: string, { store, sessions, sync, sims, log }: ServiceOptions): Promise<[number, object]> {
  const close = (connections: ReturnType<Sync['connections']>, reason: SyncClosing) => {
    for (const connection of connections) connection.close({ code: FORBIDDEN, reason });
    return connections.length;
  };
  const project = /^\/svc\/projects\/([^/]+)(\/freeze)?$/.exec(path);
  if (request.method === 'POST' && path === '/svc/projects') {
    const id = uuid((await body(request)).project, 'notAProject');
    const doc = new Y.Doc();
    writeProject(doc, emptyProject());
    if (!(await store.create(id, Y.encodeStateAsUpdate(doc)))) throw new HttpError(409, 'exists');
    log.info('svc.created', { project: id });
    return [201, { project: id }];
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
  if (request.method === 'GET' && path === '/svc/sessions') return [200, await sessions.active()];
  throw new HttpError(404, 'notFound');
}
