// SPDX-License-Identifier: GPL-3.0-only
import { decodeDhcpMessage, decodeDnsMessage } from '@mdg-filius/core';
import type { TraceFrame } from '@mdg-filius/protocol';

export interface ObservedFrame {
  readonly port: string;
  readonly frame: TraceFrame;
  readonly time: number;
}

export interface MonitorFilter {
  readonly port: string;
  readonly protocol: string;
  readonly address: string;
  readonly from: number | undefined;
  readonly to: number | undefined;
}

/** Filters individual card observations, not reconstructed exchanges. Times are simulation milliseconds. */
export function filterObservations(traces: ReadonlyMap<string, readonly TraceFrame[]>, ports: readonly string[], filter: MonitorFilter): ObservedFrame[] {
  const address = filter.address.trim().toLowerCase();
  const result: ObservedFrame[] = [];
  for (const port of ports) {
    if (filter.port && port !== filter.port) continue;
    for (const frame of traces.get(port) ?? []) {
      const time = frame.rows[0]?.timeMilliseconds;
      if (time === undefined || (filter.from !== undefined && time < filter.from) || (filter.to !== undefined && time > filter.to)) continue;
      if (filter.protocol && !frame.rows.some(row => (row.protocol || (row.layer === 'networkAccess' ? 'Ethernet' : '')) === filter.protocol)) continue;
      if (address && !frame.rows.some(row => [row.source, row.destination].some(value => value?.toLowerCase().includes(address)))) continue;
      result.push({ port, frame, time });
    }
  }
  return result.sort((a, b) => a.time - b.time || a.port.localeCompare(b.port) || a.frame.number - b.frame.number);
}

export type ProtocolObservation =
  | { readonly kind: 'dhcp'; readonly type: string; readonly client: string | undefined; readonly address: string; readonly server: string | undefined }
  | { readonly kind: 'dns'; readonly response: boolean; readonly id: number; readonly questions: string; readonly code: number; readonly answers: string };

/** Interpret only a message carried by this frame. No pairing by ID or timing. */
export function protocolObservation(frame: TraceFrame): ProtocolObservation | undefined {
  for (const row of frame.rows) {
    if (row.comment.kind !== 'data') continue;
    if (row.protocol === 'DHCP') {
      const message = decodeDhcpMessage(new TextEncoder().encode(row.comment.text));
      if (message) return { kind: 'dhcp', type: message.type, client: message.clientMacAddress, address: message.yourIPAddress, server: message.serverIdentifier };
    }
    const header = /^ID=\d+ QR=[01] RCODE=\d+ QDCOUNT=(\d+) ANCOUNT=(\d+) NSCOUNT=(\d+) ARCOUNT=(\d+) ?\n/.exec(row.comment.text);
    if (row.protocol === 'DNS' && header) {
      const expected = header.slice(1).reduce((sum, count) => sum + Number(count), 0);
      if (row.comment.text.trimEnd().split('\n').length - 1 < expected) continue;
      const message = decodeDnsMessage(row.comment.text);
      return {
        kind: 'dns', response: message.queryResponse === 1, id: message.id, code: message.responseCode,
        questions: message.questions.map(question => `${question.name} ${question.type}`).join(', '),
        answers: message.answers.map(answer => `${answer.name} ${answer.type} ${answer.data}`).join(', '),
      };
    }
  }
  return undefined;
}
