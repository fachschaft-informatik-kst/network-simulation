// The dashboard's entry ticket (plan §8.5), checked: itsdangerous'
// URLSafeTimedSerializer as the dashboard signs it — the payload as compact
// JSON, zlib-packed when that is shorter (then a leading "."), base64url;
// the moment of signing as the shortest big-endian bytes, base64url; an
// HMAC-SHA1 over both under the key sha1(salt + "signer" + secret)
// ("django-concat"), base64url. Valid for TICKET_SECONDS after signing, as
// itsdangerous counts (whole seconds), and — unlike itsdangerous, which
// refuses a ticket a second ahead — from TICKET_AHEAD_SECONDS before it:
// the dashboard's machine and F's each have their clock, and a ticket
// carries whole seconds. F's clock 8 ms behind refused one ticket in 125,
// 886 ms behind nearly nine in ten (measured on test-filius, 04.10.2026);
// a person then sees "invalid ticket" for nothing they did. What lies under a
// matching signature the dashboard made: its base64 is read as Node reads
// it (leniently, as Python does). Python's own tickets are the oracle
// (tools/ticket-oracle).
//
// What the ticket says: who (`u`, the login `n`, the name `d`, the colour
// `c`, the language `lang`), which project (`p`) and what for (`lvl`, read
// or write). The keys are a contract with the dashboard.

import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { inflateSync } from 'node:zlib';

export const TICKET_SECONDS = 60;
/** How far ahead of F's clock a ticket may be signed: two machines' clocks, never quite one. */
export const TICKET_AHEAD_SECONDS = 5;
export const TICKET_SALT = 'mdg-filius-ticket';
export const LEVELS = ['read', 'write'] as const;
export type Level = (typeof LEVELS)[number];

export interface TicketClaims {
  readonly user: string;
  readonly login: string;
  readonly name: string;
  readonly color: string;
  readonly language: string;
  readonly project: string;
  readonly level: Level;
}

/** Why a ticket is no good: for the log, never for the answer. */
export class TicketError extends Error {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A UUID, as the dashboard makes them (lower case). */
export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

/** The signing key itsdangerous derives (django-concat over SHA-1). */
function signingKey(secret: string, salt: string): Buffer {
  return createHash('sha1').update(salt).update('signer').update(secret).digest();
}

export function signature(value: string, secret: string, salt = TICKET_SALT): string {
  return createHmac('sha1', signingKey(secret, salt)).update(value).digest('base64url');
}

/** The payload a ticket carries, signature and age checked; `now` in seconds since 1970. */
export function readSigned(ticket: string, secret: string, now: number, salt = TICKET_SALT): unknown {
  if (secret === '') throw new TicketError('no secret');
  const cut = ticket.lastIndexOf('.');
  if (cut < 0) throw new TicketError('no signature');
  const value = ticket.slice(0, cut);
  const expected = Buffer.from(signature(value, secret, salt));
  const given = Buffer.from(ticket.slice(cut + 1));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new TicketError('signature does not match');
  const stamp = value.lastIndexOf('.');
  if (stamp < 0) throw new TicketError('no timestamp');
  const age = now - Buffer.from(value.slice(stamp + 1), 'base64url').reduce((sum, byte) => sum * 256 + byte, 0);
  if (age > TICKET_SECONDS) throw new TicketError(`ticket ${age} s old`);
  if (age < -TICKET_AHEAD_SECONDS) throw new TicketError('ticket from the future');
  const payload = value.slice(0, stamp);
  const packed = payload.startsWith('.');
  try {
    const bytes = Buffer.from(packed ? payload.slice(1) : payload, 'base64url');
    return JSON.parse((packed ? inflateSync(bytes) : bytes).toString('utf8')) as unknown;
  } catch {
    throw new TicketError('payload unreadable');
  }
}

const text = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined);

/** A ticket's claims, or a TicketError. */
export function verifyTicket(ticket: string, secret: string, now = Math.floor(Date.now() / 1000)): TicketClaims {
  const payload = readSigned(ticket, secret, now);
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) throw new TicketError('payload is not an object');
  const fields = payload as Record<string, unknown>;
  if (!isUuid(fields.u)) throw new TicketError('no person');
  const login = text(fields.n);
  if (login === undefined) throw new TicketError('no login');
  if (!isUuid(fields.p)) throw new TicketError('no project');
  // Without a level nothing is granted: read is not the fallback, nothing is.
  if (!LEVELS.includes(fields.lvl as Level)) throw new TicketError('no level');
  return {
    user: fields.u,
    login,
    name: text(fields.d) ?? login,
    color: text(fields.c) ?? '',
    language: text(fields.lang) ?? 'de',
    project: fields.p,
    level: fields.lvl as Level,
  };
}
