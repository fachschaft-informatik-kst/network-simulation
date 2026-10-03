// The rows of FILIUS' viewers of a running simulation, as Java writes them:
// a home router's NAT table (GatewayFirmware.holeNAT, createEintrag, shown by
// NatViewer). A switch's table (SwitchFirmware.holeSAT) is the engine's
// switchSatEntries with the port's number; the time of an entry is the
// viewer's to write, in its clock.

import type { NatEntry } from './engine.js';

/** A NAT entry's cells: protocol, WAN port, remote address, LAN address, LAN port; and its last update, none for the port forwarding's. */
export interface NatViewRow {
  readonly cells: readonly [string, string, string, string, string];
  readonly updatedAtMilliseconds?: number;
}

const PROTOCOL_NAMES: Readonly<Record<NatEntry['protocol'], string>> = { tcp: 'TCP', udp: 'UDP', icmp: 'ICMP' };

/** createEintrag: an ICMP entry's "port" is its identifier ("0 (Identifier: 1)"); the port forwarding's remote end is "*". */
export function natViewRow(entry: NatEntry): NatViewRow {
  const port = (value: number) => (entry.protocol === 'icmp' ? `0 (Identifier: ${value})` : String(value));
  const cells = [PROTOCOL_NAMES[entry.protocol], port(entry.port), entry.type === 'static' ? '*' : entry.remoteIPAddress, entry.lan.ipAddress, port(entry.lan.port)] as const;
  return entry.type === 'static' ? { cells } : { cells, updatedAtMilliseconds: entry.updatedAtMilliseconds };
}
