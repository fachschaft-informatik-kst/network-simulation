// A server's lines as Java's server windows write them (ServerAnwendung,
// ServerMitarbeiter, TCPSocket's failures), and the generic client's as its
// window writes them (ClientBaustein, Socket, TCPSocket), in the person's
// language: one line each (a failed connection two), as Java appends them to
// its window's text area.

import type { ServerLogEntry, SimpleClientLogEntry } from '@mdg-filius/core';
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

export function simpleClientLine(entry: SimpleClientLogEntry, t: Translate): string {
  switch (entry.kind) {
    case 'connected':
    case 'disconnected':
    case 'notConnected':
    case 'receiveFailed':
      return t(`simpleClient.${entry.kind}`);
    case 'connectFailed':
      return `${t('simpleClient.notConnected')}\n${t(`simpleClient.failure.${entry.failure}`)}`;
    case 'connectionClosed':
      return t('simpleClient.connectionClosed', { address: `${entry.address}:${entry.port}` });
    case 'received':
      return `>>${entry.text}`;
    case 'sent':
      return `<<${entry.text}`;
    case 'sendFailed':
      return t(`server.sendFailed.${entry.failure}`);
  }
}
