// SPDX-License-Identifier: GPL-3.0-only
import { decodeDhcpMessage } from '@mdg-filius/core';
import type { TerminalLine, TraceFrame } from '@mdg-filius/protocol';

/** Output belonging to the most recent exact command, never to a later command. */
export function commandOutput(lines: readonly TerminalLine[], command: string): string {
  let active = false;
  let output = '';
  for (const line of lines) {
    if (line.kind === 'clear') {
      active = false;
      output = '';
    } else if (line.kind === 'input') {
      if (line.line.trim() === command) {
        active = true;
        output = '';
      } else {
        active = false;
      }
    } else if (active && line.kind === 'text') {
      output += line.text;
    }
  }
  return output;
}

/** A complete exchange observed on one client's own interface, ending in its current lease. */
export function hasDhcpExchange(frames: readonly TraceFrame[], address: string, macAddress: string): boolean {
  const expected = ['DHCPDISCOVER', 'DHCPOFFER', 'DHCPREQUEST', 'DHCPACK'] as const;
  let step = 0;
  let server: string | undefined;
  let offeredAddress: string | undefined;
  for (const frame of frames) {
    for (const row of frame.layeredRows) {
      if (row.protocol !== 'DHCP' || row.comment.kind !== 'data') continue;
      const message = decodeDhcpMessage(new TextEncoder().encode(row.comment.text));
      if (!message) continue;
      if (message.clientMacAddress?.toUpperCase() !== macAddress.toUpperCase()) continue;
      if (message.type === 'DHCPDISCOVER') {
        step = 1;
        server = undefined;
        offeredAddress = undefined;
      } else if (message.type === 'DHCPNAK' || message.type === 'DHCPDECLINE') {
        step = 0;
      } else if (step > 0 && message.type === expected[step]) {
        if (message.type === 'DHCPOFFER') {
          if (!message.serverIdentifier || !message.yourIPAddress || message.yourIPAddress === '0.0.0.0') continue;
          server = message.serverIdentifier;
          offeredAddress = message.yourIPAddress;
        }
        if (message.type === 'DHCPREQUEST' && (message.serverIdentifier !== server || message.requestedIPAddress !== offeredAddress)) continue;
        if (message.type === 'DHCPACK' && (message.serverIdentifier !== server || message.yourIPAddress !== offeredAddress || message.yourIPAddress !== address)) continue;
        step++;
        if (step === expected.length) return true;
      }
    }
  }
  return false;
}
