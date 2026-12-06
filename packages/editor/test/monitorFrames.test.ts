// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import type { TraceFrame } from '@mdg-filius/protocol';
import { filterObservations, protocolObservation, type MonitorFilter } from '../src/simulation/monitorFrames.js';
import { mergeTraceFrames } from '../src/simulation/traceFrames.js';

function frame(number: number, time: number, protocol: string, text = '', source = '10.0.0.1:53', destination = '10.0.0.2:50000'): TraceFrame {
  const rows = [
    { number, timeMilliseconds: time, source: 'AA:BB', destination: 'CC:DD', protocol: '', layer: 'networkAccess' as const, comment: { kind: 'ethernetType' as const, type: '0x800' as const } },
    { number, timeMilliseconds: time, source, destination, protocol, layer: 'application' as const, comment: { kind: 'data' as const, text } },
  ];
  return { number, rows, layeredRows: rows };
}

describe('monitor observations', () => {
  const dns = frame(1, 1000, 'DNS');
  const http = frame(2, 2000, 'HTTP');
  const traces = new Map([['a', [dns, http]], ['b', [frame(1, 1500, 'DNS')]]]);
  const all: MonitorFilter = { port: '', protocol: '', address: '', from: undefined, to: undefined };

  it('filters card, any layer protocol, address and inclusive simulation-time bounds together', () => {
    expect(filterObservations(traces, ['a', 'b'], all).map(item => [item.port, item.time])).toEqual([['a', 1000], ['b', 1500], ['a', 2000]]);
    expect(filterObservations(traces, ['a', 'b'], { ...all, port: 'a', protocol: 'Ethernet', address: 'aa:bb', from: 1000, to: 1000 })).toEqual([{ port: 'a', frame: dns, time: 1000 }]);
    expect(filterObservations(traces, ['a', 'b'], { ...all, protocol: 'DNS', address: '10.0.0.2', from: 1500 }).map(item => item.port)).toEqual(['b']);
    expect(filterObservations(traces, ['a', 'b'], { ...all, port: 'b', protocol: 'HTTP' })).toEqual([]);
    expect(filterObservations(traces, ['a'], { ...all, from: 2001 })).toEqual([]);
  });

  it('describes individual DHCP messages without assuming a complete DORA exchange', () => {
    const observed = frame(3, 5, 'DHCP', 'DHCPNAK\nchaddr=02:00:00:00:00:01\nyiaddr=0.0.0.0\nserverident=10.0.0.1');
    expect(protocolObservation(observed)).toEqual({ kind: 'dhcp', type: 'DHCPNAK', client: '02:00:00:00:00:01', address: '0.0.0.0', server: '10.0.0.1' });
    expect(protocolObservation(frame(3, 5, 'DHCP', 'not a DHCP message'))).toBeUndefined();
  });

  it('distinguishes DNS queries, responses and failure codes without joining clients', () => {
    const query = 'ID=7 QR=0 RCODE=0 QDCOUNT=1 ANCOUNT=0 NSCOUNT=0 ARCOUNT=0 \nexample.test. A IN\n';
    const response = 'ID=7 QR=1 RCODE=3 QDCOUNT=1 ANCOUNT=0 NSCOUNT=0 ARCOUNT=0 \nexample.test. A IN\n';
    expect(protocolObservation(frame(1, 10, 'DNS', query))).toEqual({ kind: 'dns', response: false, id: 7, questions: 'example.test. A', code: 0, answers: '' });
    expect(protocolObservation(frame(2, 20, 'DNS', response))).toMatchObject({ kind: 'dns', response: true, code: 3 });
    expect(protocolObservation(frame(3, 30, 'DNS', response.replace('ANCOUNT=0', 'ANCOUNT=1')))).toBeUndefined();
    expect(protocolObservation(frame(4, 40, 'DNS', 'ID=7 QR=1 RCODE=3'))).toBeUndefined();
  });

  it('discards evicted frames when a live host reports its oldest retained number', () => {
    expect(mergeTraceFrames([dns, http], [frame(3, 3, 'TCP')], false, 2).map(item => item.number)).toEqual([2, 3]);
    expect(mergeTraceFrames([dns, http], [], true)).toEqual([]);
    expect(mergeTraceFrames([dns], [http], false).map(item => item.number)).toEqual([1, 2]);
  });
});
