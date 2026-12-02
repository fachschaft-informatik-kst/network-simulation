// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import type { TerminalLine, TraceFrame } from '@mdg-filius/protocol';
import { commandOutput, hasDhcpExchange } from '../src/design/tutorialEvidence.js';

const input = (line: string): TerminalLine => ({ kind: 'input', prompt: '>', line, command: true });
const text = (value: string): TerminalLine => ({ kind: 'text', text: value });

describe('tutorial command evidence', () => {
  it('associates output with the exact command, not a later or similar command', () => {
    const lines = [input('ping 192.168.1.20'), text('timeout'), input('ping 192.168.1.201'), text('4 empfangen')];
    expect(commandOutput(lines, 'ping 192.168.1.20')).toBe('timeout');
  });

  it('uses the latest attempt and respects terminal clearing', () => {
    const lines: TerminalLine[] = [input('ping host'), text('success'), input('ping host'), text('failed')];
    expect(commandOutput(lines, 'ping host')).toBe('failed');
    expect(commandOutput([...lines, { kind: 'clear' }], 'ping host')).toBe('');
  });
});

function dhcp(type: string, mac = '02:00:00:00:00:01', address = '10.0.0.5'): TraceFrame {
  const row = {
    number: 1, timeMilliseconds: 0, source: null, destination: null,
    protocol: 'DHCP', layer: 'application' as const,
    comment: { kind: 'data' as const, text: `${type}\nchaddr=${mac}\nyiaddr=${address}\nrequested=${address}\nserverident=10.0.0.1` },
  };
  return { number: 1, rows: [row], layeredRows: [row] };
}

describe('DHCP tutorial evidence', () => {
  const exchange = ['DHCPDISCOVER', 'DHCPOFFER', 'DHCPREQUEST', 'DHCPACK'].map(type => dhcp(type));
  const mac = '02:00:00:00:00:01';
  it('requires all four messages in order for one client and its current address', () => {
    expect(hasDhcpExchange(exchange, '10.0.0.5', mac)).toBe(true);
    expect(hasDhcpExchange(exchange.slice(0, 3), '10.0.0.5', mac)).toBe(false);
    expect(hasDhcpExchange([exchange[0]!, exchange[2]!, exchange[1]!, exchange[3]!], '10.0.0.5', mac)).toBe(false);
    expect(hasDhcpExchange(exchange, '10.0.0.6', mac)).toBe(false);
    expect(hasDhcpExchange(exchange, '10.0.0.5', '02:00:00:00:00:02')).toBe(false);
    expect(hasDhcpExchange([exchange[0]!, dhcp('DHCPOFFER', '02:00:00:00:00:02'), exchange[2]!, exchange[3]!], '10.0.0.5', mac)).toBe(false);
    expect(hasDhcpExchange([...exchange.slice(0, 3), dhcp('DHCPNAK'), exchange[3]!], '10.0.0.5', mac)).toBe(false);
  });
});
