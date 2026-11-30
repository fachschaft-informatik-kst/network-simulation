// The packet capture's table as Java FILIUS shows it
// (filius.rahmenprogramm.nachrichten.Lauscher.datenVorbereiten): per frame a
// row for each layer it carries — Ethernet; then ARP, ICMP or IP; for IP the
// TCP or UDP segment; and its data, when there are any. Seven columns: number,
// time, source, destination, protocol, layer, comment.
//
// The comment stays structured, so that the editor can say it in the
// viewer's language and format its numbers (Java: the words of its message
// bundle, the numbers with the locale's grouping); captureCommentText says it
// with given words, as Java does. The time is the frame's simulation time;
// Java shows its wall clock.
//
// Departures from Java: "ICMP Time Exceeded (poof)", where Java misspells
// "Exeeded"; an IP packet carries only TCP, UDP or ICMP here, so Java's row
// for an unknown transport protocol (all empty) does not occur.

import type { CapturedFrame } from './capture.js';
import { IPV4_PROTOCOL, TCP_FLAG, type ArpPacket, type EthernetFrame, type IcmpMessage, type IPv4Packet } from './packets.js';

/** Java's four layers (Lauscher.PROTOKOLL_SCHICHTEN): network access, internet, transport, application. */
export type CaptureLayer = 'networkAccess' | 'internet' | 'transport' | 'application';

export type CaptureComment =
  /** The Ethernet frame's type (EthernetFrame.IP, .ARP). */
  | { readonly kind: 'ethernetType'; readonly type: '0x800' | '0x806' }
  /** "Protocol: 17, TTL: 64". */
  | { readonly kind: 'ipProtocol'; readonly protocol: number; readonly timeToLive: number }
  /** "Search for MAC <target IP>" or "MAC is <sender MAC>", then the packet. */
  | { readonly kind: 'arp'; readonly operation: 'request' | 'reply'; readonly address: string; readonly packet: string }
  /** "SYN" or "FIN", then "SEQ: …" and, with the ACK flag, "ACK: …". */
  | { readonly kind: 'tcp'; readonly flag: 'SYN' | 'FIN' | undefined; readonly sequence: number; readonly acknowledgement: number | undefined }
  | { readonly kind: 'udp' }
  /** The ICMP message, its TTL, identifier, sequence number and the packet it carries. */
  | {
      readonly kind: 'icmp';
      readonly message: string;
      readonly timeToLive: number;
      readonly identifier: number;
      readonly sequenceNumber: number;
      readonly payload: string | undefined;
    }
  /** A segment's data, as text. */
  | { readonly kind: 'data'; readonly text: string };

export interface CaptureRow {
  readonly number: number;
  readonly timeMilliseconds: number;
  /** Null where Java leaves the cell empty (the data row without addresses). */
  readonly source: string | null;
  readonly destination: string | null;
  /** "" for Ethernet (Lauscher.ETHERNET) and data Java does not recognise. */
  readonly protocol: string;
  readonly layer: CaptureLayer;
  readonly comment: CaptureComment;
}

/**
 * The rows of a card's frames. `withAddresses`: a segment's ends as
 * address:port, also on its data row (the data exchange window); else ports
 * only, and the data row without ends (the layered view).
 */
export function captureRows(frames: readonly CapturedFrame[], options: { withAddresses: boolean }): CaptureRow[] {
  const rows: CaptureRow[] = [];
  for (const { number, timeMilliseconds, frame } of frames) {
    const row = (source: string | null, destination: string | null, protocol: string, layer: CaptureLayer, comment: CaptureComment) =>
      rows.push({ number, timeMilliseconds, source, destination, protocol, layer, comment });
    const payload = frame.payload;
    row(frame.sourceMacAddress, frame.destinationMacAddress, '', 'networkAccess', { kind: 'ethernetType', type: payload.kind === 'arp' ? '0x806' : '0x800' });
    if (payload.kind === 'arp') {
      const arp = payload.packet;
      row(arp.senderIPAddress, arp.targetIPAddress, 'ARP', 'internet', {
        kind: 'arp',
        operation: arp.operation,
        address: arp.operation === 'request' ? arp.targetIPAddress : arp.senderMacAddress,
        packet: arpText(arp),
      });
      continue;
    }
    const packet = payload.packet;
    if (packet.payload.kind === 'icmp') {
      const message = packet.payload.message;
      row(packet.senderIPAddress, packet.receiverIPAddress, 'ICMP', 'internet', {
        kind: 'icmp',
        message: ICMP_MESSAGES[message.kind],
        timeToLive: packet.timeToLive,
        identifier: message.identifier,
        sequenceNumber: message.sequenceNumber,
        payload: message.embeddedOriginalPacket === undefined ? undefined : packetText(message.embeddedOriginalPacket),
      });
      continue;
    }
    row(packet.senderIPAddress, packet.receiverIPAddress, 'IP', 'internet', { kind: 'ipProtocol', protocol: IPV4_PROTOCOL[packet.protocol], timeToLive: packet.timeToLive });
    const segment = packet.payload.kind === 'tcp' ? packet.payload.segment : packet.payload.datagram;
    const end = (address: string, port: number) => (options.withAddresses ? `${address}:${port}` : String(port));
    const source = end(packet.senderIPAddress, segment.sourcePort);
    const destination = end(packet.receiverIPAddress, segment.destinationPort);
    if (packet.payload.kind === 'tcp') {
      const tcp = packet.payload.segment;
      const flag = (tcp.flags & TCP_FLAG.synchronize) !== 0 ? 'SYN' : (tcp.flags & TCP_FLAG.finish) !== 0 ? 'FIN' : undefined;
      const acknowledgement = (tcp.flags & TCP_FLAG.acknowledgement) !== 0 ? tcp.acknowledgementNumber : undefined;
      row(source, destination, 'TCP', 'transport', { kind: 'tcp', flag, sequence: tcp.sequenceNumber, acknowledgement });
    } else {
      row(source, destination, 'UDP', 'transport', { kind: 'udp' });
    }
    const text = new TextDecoder().decode(segment.payload);
    if (javaTrim(text) === '') continue;
    const protocol = applicationProtocol(text, segment.sourcePort, segment.destinationPort);
    row(options.withAddresses ? source : null, options.withAddresses ? destination : null, protocol, 'application', { kind: 'data', text });
  }
  return rows;
}

/** The words Java's message bundle has for the comments (rp_lauscher_msg12–14). */
export interface CaptureCommentWords {
  /** rp_lauscher_msg12 (English bundle: "Protocol") */
  readonly protocol: string;
  /** rp_lauscher_msg13 (English bundle: "Search for MAC") */
  readonly searchForMac: string;
  /** rp_lauscher_msg14 (English bundle: "MAC is") */
  readonly macIs: string;
}

/** The comment as Java writes it, with these words and this number format (Java: the locale's grouping). */
export function captureCommentText(comment: CaptureComment, words: CaptureCommentWords, formatNumber: (value: number) => string): string {
  switch (comment.kind) {
    case 'ethernetType':
      return comment.type;
    case 'ipProtocol':
      return `${words.protocol}: ${comment.protocol}, TTL: ${comment.timeToLive}`;
    case 'arp':
      return `${comment.operation === 'request' ? words.searchForMac : words.macIs} ${comment.address} ${comment.packet}`;
    case 'tcp': {
      const sequence = `SEQ: ${formatNumber(comment.sequence)}`;
      const acknowledgement = comment.acknowledgement === undefined ? '' : `, ACK: ${formatNumber(comment.acknowledgement)}`;
      return `${comment.flag === undefined ? '' : `${comment.flag}, `}${sequence}${acknowledgement}`;
    }
    case 'udp':
      return '';
    case 'icmp':
      return (
        `${comment.message}, TTL: ${comment.timeToLive}, Identifier: ${comment.identifier}, Seq.-No.: ${comment.sequenceNumber}` +
        (comment.payload === undefined ? '' : `, Payload: ${comment.payload}`)
      );
    case 'data':
      return comment.text;
  }
}

const ICMP_MESSAGES: Record<IcmpMessage['kind'], string> = {
  echoReply: 'ICMP Echo Reply (pong)',
  destinationNetworkUnreachable: 'ICMP Network Unreachable',
  destinationHostUnreachable: 'ICMP Host Unreachable',
  echoRequest: 'ICMP Echo Request (ping)',
  timeExceeded: 'ICMP Time Exceeded (poof)',
};

/** An ICMP message's type and code. */
export const ICMP_TYPE_CODE: Readonly<Record<IcmpMessage['kind'], readonly [number, number]>> = {
  echoReply: [0, 0],
  destinationNetworkUnreachable: [3, 0],
  destinationHostUnreachable: [3, 1],
  echoRequest: [8, 0],
  timeExceeded: [11, 0],
};

/** ArpPaket.toString. */
function arpText(arp: ArpPacket): string {
  return `[op=${arp.operation === 'request' ? 'REQUEST' : 'REPLY'}, sender=${arp.senderMacAddress}|${arp.senderIPAddress}, target=${arp.targetMacAddress}|${arp.targetIPAddress}]`;
}

/** IpPaket.toString, IcmpPaket.toString for an ICMP packet: the packet an ICMP error carries. */
function packetText(packet: IPv4Packet): string {
  if (packet.payload.kind !== 'icmp') {
    return `[id=${packet.identity}, ttl=${packet.timeToLive}, protocol=${IPV4_PROTOCOL[packet.protocol]}, dest=${packet.receiverIPAddress}, src=${packet.senderIPAddress}]`;
  }
  const message = packet.payload.message;
  const [type, code] = ICMP_TYPE_CODE[message.kind];
  const carried = message.embeddedOriginalPacket === undefined ? '' : `, payload:${packetText(message.embeddedOriginalPacket)}`;
  return (
    `[id=${packet.identity}; ttl=${packet.timeToLive}; protocol=1; sender=${packet.senderIPAddress}; target=${packet.receiverIPAddress}; ` +
    `icmpType=${type}; icmpCode=${code}; identifier=${message.identifier}; seqNr=${message.sequenceNumber}${carried}]`
  );
}

/**
 * EthernetFrame.toString: addresses, Java's type (0x800 for IP, 0x806 for
 * ARP) and what the frame carries — an IP packet without its segment, an
 * ICMP packet whole, an ARP packet. SimulationControl lists dropped frames so.
 */
export function javaFrameText(frame: EthernetFrame): string {
  const payload = frame.payload;
  const data = payload.kind === 'arp' ? arpText(payload.packet) : packetText(payload.packet);
  return `[src=${frame.sourceMacAddress}, dest=${frame.destinationMacAddress}, type=${payload.kind === 'arp' ? '0x806' : '0x800'} | ${data}]`;
}

/** Java's String.trim: cuts characters up to U+0020 at both ends. */
function javaTrim(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && text.charCodeAt(start) <= 0x20) start += 1;
  while (end > start && text.charCodeAt(end - 1) <= 0x20) end -= 1;
  return text.slice(start, end);
}

function startsWithIgnoringCase(text: string, prefix: string): boolean {
  return text.slice(0, prefix.length).toLowerCase() === prefix.toLowerCase();
}

const POP3_COMMANDS = ['USER ', 'PASS ', 'STAT ', 'LIST ', 'RETR ', 'DELE ', 'NOOP', 'RSET', 'QUIT', 'TOP'];

/** Lauscher.classifyApplicationLayerProtocol: the protocol a segment's data belong to, "" when Java does not know. */
function applicationProtocol(text: string, sourcePort: number, destinationPort: number): string {
  if (['//0x00//', '//0x01//', '//0x80//', '//0x81//', '//0x40//'].some((marker) => text.includes(marker))) return 'GNT';
  if (
    (sourcePort === 110 && (startsWithIgnoringCase(text, '+OK') || startsWithIgnoringCase(text, '-ERR'))) ||
    (destinationPort === 110 && POP3_COMMANDS.some((command) => startsWithIgnoringCase(text, command)))
  ) {
    return 'POP3';
  }
  if ((sourcePort === 25 && ['1', '2', '3', '4', '5'].some((digit) => text.startsWith(digit))) || destinationPort === 25) return 'SMTP';
  if (text.includes('ID=') && text.includes('QR=') && text.includes('RCODE=')) return 'DNS';
  if (text.includes('DHCP')) return 'DHCP';
  if ((sourcePort === 521 && destinationPort === 520) || (sourcePort === 520 && destinationPort === 521)) return 'RIP';
  if ((destinationPort === 80 && text.toLowerCase().includes('http/')) || sourcePort === 80) return 'HTTP';
  return '';
}
