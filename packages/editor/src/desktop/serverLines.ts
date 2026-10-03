// A server's lines as Java's server windows write them (ServerAnwendung,
// ServerMitarbeiter, TCPSocket's failures), in the person's language: one
// line each, as Java appends them to its window's text area.

import type { ServerLogEntry } from '@mdg-filius/core';
import type { Translate } from '../i18n/i18n.js';

export function serverLine(entry: ServerLogEntry, t: Translate): string {
  switch (entry.kind) {
    case 'acceptingStarted':
    case 'acceptingStopped':
    case 'serverSocketClosed':
    case 'serverSocketFailed':
      return t(`server.${entry.kind}`);
    case 'connectionAccepted':
    case 'connectionClosed':
      return t(`server.${entry.kind}`, { address: `${entry.address}:${entry.port}` });
    case 'received':
      return `>>${entry.text}`;
    case 'sent':
      return `<<${entry.text}`;
    case 'sendFailed':
      return t(`server.sendFailed.${entry.failure}`);
  }
}
