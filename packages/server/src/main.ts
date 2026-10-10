// Server F started from its environment: FILIUS_PORT (8080), DATABASE_URL,
// FILIUS_TICKET_SECRET (shared with the dashboard, which signs the tickets),
// FILIUS_SERVICE_KEY (the dashboard's key to /svc/*), FILIUS_ORIGINS (the
// origins the editor is served from, separated by commas). Without one of
// them F does not start: an empty secret would let anyone sign. The cookie
// goes over HTTPS only, unless FILIUS_INSECURE_COOKIE=1 (a developer's
// machine without HTTPS). The rooms' thread is the bundle beside this one
// (dist/simWorker.mjs), the editor's page and bundle the folder editor/
// beside it (FILIUS_EDITOR_DIR elsewhere); without that folder F answers
// only its own routes and says so in the log. FILIUS' examples lie in the
// folder examples/ beside it (FILIUS_EXAMPLES_DIR elsewhere).

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PostgresBlobs } from './blobs.js';
import { editorFiles } from './editorFiles.js';
import { jsonLog } from './log.js';
import { startServer } from './server.js';
import { PostgresSessions } from './sessions.js';
import { PostgresStore } from './store.js';

const log = jsonLog();
const config = Object.fromEntries(['DATABASE_URL', 'FILIUS_TICKET_SECRET', 'FILIUS_SERVICE_KEY', 'FILIUS_ORIGINS'].map((name) => [name, process.env[name] ?? '']));
const missing = Object.keys(config).filter((name) => config[name] === '');
if (missing.length > 0) {
  log.error('config.missing', { variables: missing });
  process.exit(1);
}
const secureCookie = process.env.FILIUS_INSECURE_COOKIE !== '1';
if (!secureCookie) log.warn('auth.insecureCookie', { note: 'the session cookie goes over plain HTTP' });
const store = PostgresStore.connect(config.DATABASE_URL!);
const sessions = new PostgresSessions(store.pool);
const blobs = new PostgresBlobs(store.pool);
await store.migrate();
await sessions.migrate();
await blobs.migrate();
const editorFolder = process.env.FILIUS_EDITOR_DIR ?? fileURLToPath(new URL('./editor/', import.meta.url));
const editor = existsSync(join(editorFolder, 'index.html')) ? editorFiles(editorFolder) : undefined;
if (editor === undefined) log.warn('editor.missing', { folder: editorFolder });
const examplesFolder = process.env.FILIUS_EXAMPLES_DIR ?? fileURLToPath(new URL('./examples/', import.meta.url));
if (!existsSync(examplesFolder)) log.warn('examples.missing', { folder: examplesFolder });
const server = await startServer({
  port: Number(process.env.FILIUS_PORT ?? 8080),
  store,
  sessions,
  blobs,
  log,
  ticketSecret: config.FILIUS_TICKET_SECRET!,
  serviceKey: config.FILIUS_SERVICE_KEY!,
  origins: config.FILIUS_ORIGINS!.split(',').map((origin) => origin.trim()),
  secureCookie,
  workerUrl: new URL('./simWorker.mjs', import.meta.url),
  ...(editor === undefined ? {} : { editor }),
  examplesFolder,
});
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    void server
      .close()
      .then(() => store.close())
      .then(() => process.exit(0));
  });
}
