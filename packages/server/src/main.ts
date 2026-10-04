// Server F started from its environment: FILIUS_PORT (8080), DATABASE_URL.
// Until the sign-in comes (F5.2) every connection is refused, unless
// FILIUS_INSECURE_DEV=1 lets everyone write — on a developer's machine only.

import { jsonLog } from './log.js';
import { startServer } from './server.js';
import { PostgresStore } from './store.js';

const log = jsonLog();
const url = process.env.DATABASE_URL;
if (url === undefined) {
  log.error('config.missing', { variable: 'DATABASE_URL' });
  process.exit(1);
}
const insecure = process.env.FILIUS_INSECURE_DEV === '1';
if (insecure) log.warn('auth.insecureDev', { note: 'every connection may write' });
const store = PostgresStore.connect(url);
await store.migrate();
const server = await startServer({
  port: Number(process.env.FILIUS_PORT ?? 8080),
  store,
  log,
  authenticate: async () => {
    if (insecure) return { readOnly: false };
    throw new Error('no sign-in yet');
  },
});
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    void server
      .close()
      .then(() => store.close())
      .then(() => process.exit(0));
  });
}
