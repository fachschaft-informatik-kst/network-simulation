// Java FILIUS' DNS messages: filius.software.dns.DNSNachricht, Query and
// ResourceRecord. Swift replaced them with a typed format of its own
// (FILIUS-DNS-TYPED/1); students read Java's in the packet log, so the core
// speaks Java's, measured with tools/java-oracle's DnsRun.
//
// A message is text: a header line of `ID=… QR=… RCODE=… QDCOUNT=… ANCOUNT=…
// NSCOUNT=… ARCOUNT=… ` (with its final space), then a line per question
// (`name. TYPE IN`) and per record (`name. TYPE ttl data`), each ending in a
// line feed.

import type { DnsResourceRecord } from './config.js';

export const DNS_PORT = 53;
export const DNS_QUERY = 0;
export const DNS_RESPONSE = 1;

export interface DnsQuestion {
  readonly name: string;
  readonly type: string;
  readonly questionClass: string;
}

/** A record as a message carries it: Java's ResourceRecord getters. */
export interface DnsMessageRecord {
  readonly name: string;
  readonly type: string;
  readonly ttl: number;
  readonly data: string;
}

export interface DnsMessage {
  readonly id: number;
  readonly queryResponse: number;
  readonly responseCode: number;
  readonly questions: readonly DnsQuestion[];
  readonly answers: readonly DnsMessageRecord[];
  readonly authority: readonly DnsMessageRecord[];
  readonly additional: readonly DnsMessageRecord[];
}

/** DNSNachricht.toString. */
export function encodeDnsMessage(message: DnsMessage): string {
  const lines = [
    `ID=${message.id} QR=${message.queryResponse} RCODE=${message.responseCode} QDCOUNT=${message.questions.length} ` +
      `ANCOUNT=${message.answers.length} NSCOUNT=${message.authority.length} ARCOUNT=${message.additional.length} `,
    ...message.questions.map((question) => `${question.name} ${question.type} ${question.questionClass}`),
    ...[...message.answers, ...message.authority, ...message.additional].map(recordText),
  ];
  return lines.map((line) => `${line}\n`).join('');
}

function recordText(record: DnsMessageRecord): string {
  return `${record.name} ${record.type} ${record.ttl} ${record.data}`;
}

/** Java's StringTokenizer: the pieces between the delimiters, empty ones left out. */
function tokens(text: string, delimiter: string): string[] {
  return text.split(delimiter).filter((token) => token !== '');
}

/** Integer.parseInt as far as the engine's own messages need it; anything else is 0. */
function parseNumber(text: string): number {
  return /^[+-]?\d+$/.test(text) ? Number.parseInt(text, 10) : 0;
}

/**
 * DNSNachricht(String): the header's fields by their names, then as many
 * question and record lines as the counts say.
 */
export function decodeDnsMessage(text: string): DnsMessage {
  const lines = tokens(text, '\n');
  const header = new Map<string, number>();
  for (const token of tokens(lines[0] ?? '', ' ').map((each) => each.trim())) {
    for (const name of ['ID', 'QR', 'RCODE', 'QDCOUNT', 'ANCOUNT', 'NSCOUNT', 'ARCOUNT']) {
      if (token.startsWith(name)) header.set(name, parseNumber(token.slice(name.length + 1)));
    }
  }
  let next = 1;
  const take = <T>(count: number, parse: (line: string) => T): T[] => {
    const items: T[] = [];
    for (let index = 0; index < count && next < lines.length; index += 1) items.push(parse(lines[next++]!));
    return items;
  };
  return {
    id: header.get('ID') ?? 0,
    queryResponse: header.get('QR') ?? DNS_QUERY,
    responseCode: header.get('RCODE') ?? 0,
    questions: take(header.get('QDCOUNT') ?? 0, decodeQuestion),
    answers: take(header.get('ANCOUNT') ?? 0, decodeRecord),
    authority: take(header.get('NSCOUNT') ?? 0, decodeRecord),
    additional: take(header.get('ARCOUNT') ?? 0, decodeRecord),
  };
}

function decodeQuestion(line: string): DnsQuestion {
  const [name = '', type = '', questionClass = 'IN'] = tokens(line, ' ').map((each) => each.trim());
  return { name, type, questionClass };
}

function decodeRecord(line: string): DnsMessageRecord {
  const [name = '', type = 'A', ttl, data = ''] = tokens(line, ' ').map((each) => each.trim());
  return { name, type, ttl: ttl === undefined ? 3600 : parseNumber(ttl), data };
}

/**
 * A record of the model as Java's server sends it: the name with its final
 * dot (the root "."), the target as it is (MX and NS carry their dot).
 * The model keeps names in lower case; Java writes them as /dns/hosts has
 * them, which is the same for a file written from the model.
 */
export function messageRecord(record: DnsResourceRecord): DnsMessageRecord {
  return { name: record.name === '.' ? '.' : `${record.name}.`, type: record.type, ttl: record.ttlSeconds, data: record.target };
}

function sameName(lhs: string, rhs: string): boolean {
  return lhs.toLowerCase() === rhs.toLowerCase();
}

/** ResourceRecord.findRecords: by name, ignoring case, and type. */
export function findDnsRecords<T extends DnsMessageRecord>(name: string, type: string, records: readonly T[]): T[] {
  return records.filter((record) => sameName(record.name, name) && record.type === type);
}

/**
 * ResourceRecord.findApplicableNSRecord: the NS record of the longest zone
 * that `name` lies in, looked for label by label, else one of the root.
 */
export function findApplicableNameServerRecord<T extends DnsMessageRecord>(name: string, records: readonly T[]): T | undefined {
  // Java's split drops the empty pieces at the end.
  const parts = name.split('.');
  while (parts.length > 0 && parts[parts.length - 1] === '') parts.pop();
  for (let start = 0; start < parts.length; start += 1) {
    const zone = parts
      .slice(start)
      .map((part) => `${part}.`)
      .join('');
    const found = records.find((record) => sameName(record.name, zone) && record.type === 'NS');
    if (found !== undefined) return found;
  }
  return records.find((record) => record.name === '.' && record.type === 'NS');
}

