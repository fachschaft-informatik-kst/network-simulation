// Server F's front door (plan §8.2): one HTTP server — /healthz for the
// proxy, /__auth for the editor's frame (ticket in, cookie out), /svc/* for
// the dashboard (with the service key), the WebSocket /sync for the shared
// documents; anything else is not found. A WebSocket from a page of another
// origin is refused (a page elsewhere under the same domain would bring the
// person's cookie along: SameSite only tells sites apart). Closed, it first
// takes no one new (a client lets go and comes back at once, which would
// keep its document open), then lets everyone go, waits until every
// document is stored and unloaded, and stops.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { WebSocketServer } from 'ws';
import { exchangeTicket } from './auth.js';
import { errorText, type Log } from './log.js';
import { handleService } from './service.js';
import { createSync, type Sync, type SyncOptions } from './sync.js';

export interface FiliusServer {
  readonly port: number;
  readonly sync: Sync;
  close(): Promise<void>;
}

export interface ServerOptions extends SyncOptions {
  readonly port?: number;
  readonly host?: string;
  readonly log: Log;
  readonly ticketSecret: string;
  readonly serviceKey: string;
  /** The origins the editor is served from (FILIUS_ORIGINS): a WebSocket from another is refused. */
  readonly origins: readonly string[];
  readonly secureCookie: boolean;
}

function refuse(socket: Socket, status: string): void {
  socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
}

function json(response: ServerResponse, status: number, value: object): void {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(value));
}

export async function startServer(options: ServerOptions): Promise<FiliusServer> {
  const sync = createSync(options);
  const { hocuspocus } = sync;
  const sockets = new WebSocketServer({ noServer: true });
  let closing = false;
  const handle = async (request: IncomingMessage, response: ServerResponse, path: string) => {
    if (request.method === 'GET' && path === '/healthz') json(response, 200, { status: 'ok', documents: hocuspocus.getDocumentsCount(), connections: hocuspocus.getConnectionsCount() });
    else if (request.method === 'GET' && path === '/__auth') await exchangeTicket(request, response, options);
    else if (path.startsWith('/svc/')) await handleService(request, response, path, { ...options, sync });
    else json(response, 404, { error: 'notFound' });
  };
  const http: Server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://filius').pathname;
    handle(request, response, path).catch((error: unknown) => {
      options.log.error('http.failed', { path, error: errorText(error) });
      if (!response.headersSent) json(response, 500, { error: 'internal' });
      else response.end();
    });
  });
  http.on('upgrade', (request, socket, head) => {
    const path = new URL(request.url ?? '/', 'http://filius').pathname;
    if (path !== '/sync') {
      refuse(socket as Socket, '404 Not Found');
      return;
    }
    const origin = request.headers.origin;
    if (origin !== undefined && !options.origins.includes(origin)) {
      options.log.warn('sync.foreignOrigin', { origin });
      refuse(socket as Socket, '403 Forbidden');
      return;
    }
    if (closing) {
      refuse(socket as Socket, '503 Service Unavailable');
      return;
    }
    sockets.handleUpgrade(request, socket, head, (ws) => hocuspocus.handleConnection(ws, request));
  });
  await new Promise<void>((resolve) => http.listen(options.port ?? 0, options.host ?? '0.0.0.0', resolve));
  const port = (http.address() as AddressInfo).port;
  options.log.info('server.listening', { port });
  return {
    port,
    sync,
    async close() {
      closing = true;
      hocuspocus.closeConnections();
      // Hocuspocus' close is a message on the socket, after which a client signs in again on it: the sockets go too.
      for (const socket of sockets.clients) socket.close(1001, 'service stopping');
      // Each document is stored and unloaded once its last person has gone.
      for (let waited = 0; hocuspocus.getDocumentsCount() > 0 && waited < 10_000; waited += 50) await new Promise((resolve) => setTimeout(resolve, 50));
      sockets.close();
      await new Promise<void>((resolve) => http.close(() => resolve()));
      options.log.info('server.closed', { documents: hocuspocus.getDocumentsCount() });
    },
  };
}
