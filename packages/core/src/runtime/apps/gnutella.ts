// FILIUS' Gnutella program (filius.software.dateiaustausch: PeerToPeerAnwendung
// with its PeerToPeerServer on port 6346 and PeerToPeerClient): a host joins
// the network by a ping to one peer, which answers with a pong, takes the
// host as a peer and sends the ping on to its own peers, whose pongs come
// back the same way; each knows at most its number of peers. A search goes
// to the peers as a query, each sends it on and answers with a hit for each
// of its files in /peer2peer whose name holds the words; hits come back the
// way the query came. A hit's file is fetched from its host by HTTP on the
// same port. The messages are Java's text packets (PeerToPeerPaket
// .toString), each on a connection of its own that stays open, as Java's do.
//
// Departures from Java (gnutellaJava.test.ts names each):
// - a ping that comes a second time gets no pong, and its connection stays
//   (Java means so, but its worker throws on the missing pong and closes the
//   connection);
// - a peer that answered a query with hits keeps its connection, so that the
//   hits of the peers it sent the query on to come back too (Java closes it
//   after its own hits, and theirs are lost);
// - a hit names a text file's size in characters (Java decodes the text as
//   Base64: "Hallo Welt" is 6 B).

import type { Id } from '../../ids.js';
import { fileContentOfJavaType, javaFileTypeName, type VirtualFileContent } from '../../model/virtualFileSystem.js';
import type { GnutellaConfiguration } from '../config.js';
import { formatHttpRequest, formatHttpResponse, HTTP_GET, httpPath, parseHttpRequest, parseHttpResponse } from '../http.js';
import type { NetworkRuntimeEngine } from '../engine.js';
import type { Steps } from '../threads.js';
import { ProgramLog } from './program.js';
import { TcpServerProgram } from './server.js';
import { javaBase64 } from '../../util/javaBase64.js';

/** PeerToPeerServer, PeerToPeerClientMitarbeiter: Gnutella's port. */
export const GNUTELLA_PORT = 6346;

/** Where the program keeps its files to share (PeerToPeerAnwendung.setSystemSoftware). */
export const GNUTELLA_FOLDER = '/peer2peer';

/** A packet's head (PeerToPeerPaket): its id, kind, hops, time to live and payload length in bits. */
interface GnutellaHead {
  readonly guid: number;
  readonly hops: number;
  readonly ttl: number;
  readonly payloadLength: number;
}

/** PingPaket: from the host with this address. */
export interface PingPacket extends GnutellaHead {
  readonly kind: 'ping';
  readonly ipAddress: string;
}

/** PongPaket: the answering host, its port, its files and their bytes (Java calls them KBs). */
export interface PongPacket extends GnutellaHead {
  readonly kind: 'pong';
  readonly ipAddress: string;
  readonly port: number;
  readonly files: number;
  readonly bytes: number;
}

/** QueryPaket: the least speed asked for (Java's search asks "1") and the words searched for. */
export interface QueryPacket extends GnutellaHead {
  readonly kind: 'query';
  readonly minimumSpeed: string;
  readonly criteria: string;
}

/** QueryHitPaket: how many hits its host has, its port and address, its speed, the hit ("name: size B"), its servent id. */
export interface QueryHitPacket extends GnutellaHead {
  readonly kind: 'queryHit';
  readonly hits: number;
  readonly port: number;
  readonly ipAddress: string;
  readonly speed: string;
  readonly result: string;
  readonly servent: string;
}

export type GnutellaPacket = PingPacket | PongPacket | QueryPacket | QueryHitPacket;

const PAYLOAD_KIND = { ping: '0x00', pong: '0x01', query: '0x80', queryHit: '0x81' } as const;

/** PeerToPeerPaket.anzahlBenoetigterBits: the least exponent whose power of two is at least the number. */
function bitsFor(value: number): number {
  let exponent = 0;
  while (2 ** exponent < value) exponent += 1;
  return exponent;
}

/** PongPaket.payloadLengthBerechnen. */
export function pongPayloadLength(ipAddress: string, port: number, files: number, bytes: number): number {
  return ipAddress.length * 8 + bitsFor(port) + bitsFor(files) + bitsFor(bytes);
}

/** QueryPaket.payloadLengthBerechnen. */
export function queryPayloadLength(minimumSpeed: string, criteria: string): number {
  return (minimumSpeed.length + criteria.length) * 8;
}

/** QueryHitPaket.payloadLengthBerechnen, as Java's worker leaves it: counted before the hit is put in (an empty one). */
export function queryHitPayloadLength(hits: number, port: number, ipAddress: string, speed: string, servent: string): number {
  return bitsFor(hits) + bitsFor(port) + ipAddress.length * 8 + speed.length * 8 + servent.length * 8;
}

/** PeerToPeerPaket.toString and its subclasses': the fields joined by "//"; an empty text written as one blank. */
export function gnutellaText(packet: GnutellaPacket): string {
  const head = [packet.guid, PAYLOAD_KIND[packet.kind], packet.hops, packet.ttl, packet.payloadLength];
  const blankForEmpty = (text: string) => (text === '' ? ' ' : text);
  let body: (string | number)[];
  switch (packet.kind) {
    case 'ping':
      body = [packet.ipAddress];
      break;
    case 'pong':
      body = [packet.ipAddress, packet.port, packet.files, packet.bytes];
      break;
    case 'query':
      body = [blankForEmpty(packet.minimumSpeed), blankForEmpty(packet.criteria)];
      break;
    case 'queryHit':
      body = [packet.hits, packet.port, packet.ipAddress, packet.speed, blankForEmpty(packet.result), blankForEmpty(packet.servent)];
      break;
  }
  return [...head, ...body].join('//');
}

/** A packet's fields, as Java's constructors read them: a StringTokenizer on "/", empty fields skipped. */
const fieldsOf = (text: string) => text.split('/').filter((field) => field !== '');

const numberAt = (fields: readonly string[], index: number) => (/^-?\d+$/.test(fields[index] ?? '') ? Number(fields[index]) : undefined);

/** PeerToPeerPaket(String): whether the text has a packet's head (its id, kind, hops, time to live, payload length). */
export function hasGnutellaHead(text: string): boolean {
  const fields = fieldsOf(text);
  return fields[1] !== undefined && [0, 2, 3, 4].every((index) => numberAt(fields, index) !== undefined);
}

/** A packet from its text; undefined for any other kind or a text that is no packet. */
export function gnutellaPacket(text: string): GnutellaPacket | undefined {
  const fields = fieldsOf(text);
  const number = (index: number) => numberAt(fields, index);
  const [guid, hops, ttl, payloadLength] = [number(0), number(2), number(3), number(4)];
  if (guid === undefined || hops === undefined || ttl === undefined || payloadLength === undefined) return undefined;
  const head = { guid, hops, ttl, payloadLength };
  if (fields[1] === PAYLOAD_KIND.ping && fields[5] !== undefined) return { kind: 'ping', ...head, ipAddress: fields[5] };
  const [port, files, bytes] = [number(6), number(7), number(8)];
  if (fields[1] === PAYLOAD_KIND.pong && fields[5] !== undefined && port !== undefined && files !== undefined && bytes !== undefined) {
    return { kind: 'pong', ...head, ipAddress: fields[5], port, files, bytes };
  }
  if (fields[1] === PAYLOAD_KIND.query && fields[5] !== undefined && fields[6] !== undefined) return { kind: 'query', ...head, minimumSpeed: fields[5], criteria: fields[6] };
  const [hits, hitPort] = [number(5), number(6)];
  if (fields[1] === PAYLOAD_KIND.queryHit && hits !== undefined && hitPort !== undefined && fields.length >= 11) {
    return { kind: 'queryHit', ...head, hits, port: hitPort, ipAddress: fields[7]!, speed: fields[8]!, result: fields[9]!, servent: fields[10]! };
  }
  return undefined;
}

/**
 * A search result as the window's table shows it (updateErgebnisTabelle):
 * the address before its first "/", the name up to the last ":" of what
 * follows, the size after it (" 8 B", with Java's space).
 */
export function gnutellaResultRow(result: string): readonly [string, string, string] {
  const [address = '', rest = ''] = result.split('/').filter((part) => part !== '');
  const colon = rest.lastIndexOf(':');
  return [address, colon < 0 ? rest : rest.slice(0, colon), colon < 0 ? '' : rest.slice(colon + 1)];
}

/**
 * The number of peers typed into the window's settings, as it takes it: a
 * whole number of Java's int; undefined for anything else. Java takes a
 * single digit only (its pattern musterNurZahl is "\d"): 12 is refused.
 */
export function gnutellaPeerCountOfText(text: string): number | undefined {
  if (!/^[0-9]+$/.test(text)) return undefined;
  const count = Number(text);
  return count <= 2_147_483_647 ? count : undefined;
}

/** What the program tells its window: its known peers, or its search results ("address/name: size B"), whenever they change. */
export type GnutellaLogEntry = { readonly kind: 'peers'; readonly peers: readonly string[] } | { readonly kind: 'results'; readonly results: readonly string[] };

/** PeerToPeerServer: answers pings on 6346; a connection's worker remembers the id of its last packet. */
class GnutellaServer extends TcpServerProgram {
  /** Each connection's last packet id (PeerToPeerServerMitarbeiter.guid), to send answers back on. */
  private readonly lastGuidBySocket = new Map<Id, number>();

  constructor(
    engine: NetworkRuntimeEngine,
    nodeId: Id,
    private readonly peer: GnutellaPeer,
  ) {
    super(engine, nodeId, { port: GNUTELLA_PORT, isActive: true });
  }

  /** Never asked: each connection runs its own dialogue (converse). */
  protected answer(): string {
    return '';
  }

  protected override *converse(socketId: Id, address: string): Steps {
    for (;;) {
      const received = yield* this.engine.receiveTcpSteps(socketId);
      if (received.type !== 'message') {
        this.lastGuidBySocket.delete(socketId);
        return;
      }
      const text = new TextDecoder().decode(received.payload);
      const send = (answer: string) => this.engine.sendTcpSteps(socketId, new TextEncoder().encode(answer));
      // PeerToPeerServerMitarbeiter.verarbeiteNachricht: a request for a file; else a text without a packet's head
      // throws, and the worker closes the connection; a packet of another kind is left.
      if (text.startsWith(HTTP_GET)) {
        yield* send(this.peer.fileResponse(text));
        continue;
      }
      if (!hasGnutellaHead(text)) {
        this.lastGuidBySocket.delete(socketId);
        return;
      }
      const packet = gnutellaPacket(text);
      if (packet === undefined) continue;
      this.lastGuidBySocket.set(socketId, packet.guid);
      if (packet.kind === 'ping') yield* this.peer.answerPing(packet, address, send);
      else if (packet.kind === 'query') yield* this.peer.answerQuery(packet, address, send);
    }
  }

  /** PeerToPeerServer.sendePaket: on every connection whose last packet had this id. */
  sendBack(packet: GnutellaPacket): void {
    for (const [socketId, guid] of this.lastGuidBySocket) {
      if (guid !== packet.guid) continue;
      const engine = this.engine;
      engine.startThread(
        (function* (): Steps {
          yield* engine.sendTcpSteps(socketId, new TextEncoder().encode(gnutellaText(packet)));
        })(),
      );
    }
  }
}

export class GnutellaPeer {
  readonly log: ProgramLog<GnutellaLogEntry>;
  private peersValue: string[] = [];
  private resultsValue: string[] = [];
  private maximumKnownPeersValue: number;
  /** The connections of the program's own pings, queries and downloads (mitarbeiterEigeneAnfragen) while they are open. */
  private readonly ownSockets = new Set<Id>();
  /**
   * The ids of the program's own pings and queries (eigeneAnfragen), and of
   * those it sent on (schonmalVerschicktListe). Java also keeps others'
   * (fremdeAnfragen) and sends back only their hits; a hit goes back only on
   * a connection whose last packet had its id, which comes to the same.
   */
  private readonly ownRequests = new Set<number>();
  private readonly alreadySent = new Set<number>();
  private readonly server: GnutellaServer;

  constructor(
    private readonly engine: NetworkRuntimeEngine,
    private readonly nodeId: Id,
    configuration: GnutellaConfiguration,
  ) {
    this.log = new ProgramLog(engine);
    this.maximumKnownPeersValue = configuration.maximumKnownPeers;
    this.server = new GnutellaServer(engine, nodeId, this);
  }

  /** The known peers (holeBekanntePeerToPeerTeilnehmer), in the order they came. */
  get peers(): readonly string[] {
    return this.peersValue;
  }

  /** The search results (holeErgebnisse): each hit's host address and its hit, "address/name: size B". */
  get results(): readonly string[] {
    return this.resultsValue;
  }

  /** How many peers the program keeps at most (getMaxTeilnehmerZahl). */
  get maximumKnownPeers(): number {
    return this.maximumKnownPeersValue;
  }

  /** setMaxTeilnehmerZahl: for the peers to come; those known stay. */
  setMaximumKnownPeers(count: number): void {
    this.maximumKnownPeersValue = count;
  }

  /**
   * abbrechenSuche: every connection of the program's own requests closed —
   * its searches' (hits still on their way are lost), its joins', its
   * downloads' — as Java ends each worker and closes its socket.
   */
  cancelSearch(): void {
    // Each leaves the set when its thread ends.
    for (const socketId of this.ownSockets) this.engine.requestTcpClose(socketId);
  }

  /** The node's first address (Betriebssystem.primaryIPAdresse). */
  private get ownAddress(): string {
    return this.engine.networkInterfaces(this.nodeId)[0]?.ipAddress ?? '';
  }

  /** beitretenNetzwerk: a ping to the peer at the address, not to the host itself. */
  join(address: string): void {
    if (address === this.ownAddress) return;
    const ping: PingPacket = { kind: 'ping', guid: this.engine.drawGnutellaGuid(), hops: 0, ttl: 8, payloadLength: 0, ipAddress: this.ownAddress };
    this.ownRequests.add(ping.guid);
    this.engine.startThread(this.sendTo(address, ping));
  }

  /** resetNetwork: no known peers. */
  reset(): void {
    this.peersValue = [];
    this.log.write({ kind: 'peers', peers: [] });
  }

  /** sucheDatei: no results, a query for the words to every peer. */
  search(criteria: string): void {
    this.setResults([]);
    const query: QueryPacket = {
      kind: 'query',
      guid: this.engine.drawGnutellaGuid(),
      hops: 0,
      ttl: 8,
      payloadLength: queryPayloadLength('1', criteria),
      minimumSpeed: '1',
      criteria,
    };
    this.ownRequests.add(query.guid);
    this.sendQueryOn(query, this.ownAddress);
  }

  /** loescheSuchergebnisse. */
  clearResults(): void {
    this.setResults([]);
  }

  /**
   * herunterladenDatei: the result's file asked for by HTTP from its host
   * (the result's address, and its name up to the ":"), and kept in
   * /peer2peer when the host has it.
   */
  download(index: number): void {
    const result = this.resultsValue[index];
    if (result === undefined) return;
    const [owner, rest] = result.split('/').filter((part) => part !== '');
    const name = rest?.split(':').find((part) => part !== '');
    if (owner === undefined || name === undefined) return;
    this.engine.startThread(this.fetchFile(owner, name));
  }

  private setResults(results: string[]): void {
    this.resultsValue = results;
    this.log.write({ kind: 'results', results });
  }

  /** hinzuTeilnehmer: a new peer while there is room. */
  private addPeer(address: string): void {
    if (this.peersValue.includes(address) || this.peersValue.length >= this.maximumKnownPeersValue) return;
    this.peersValue = [...this.peersValue, address];
    this.log.write({ kind: 'peers', peers: this.peersValue });
  }

  /**
   * PeerToPeerServerMitarbeiter.verarbeitePing: the sender's host taken as a
   * peer, a pong unless the ping was here already, and the ping sent on to
   * the other peers.
   */
  *answerPing(ping: PingPacket, from: string, send: (text: string) => Steps<unknown>): Steps {
    this.addPeer(ping.ipAddress);
    // erstellePong: none for a ping sent on before.
    if (!this.alreadySent.has(ping.guid)) {
      const files = this.sharedFiles();
      const bytes = files.reduce((sum, file) => sum + file.size, 0);
      const address = this.ownAddress;
      const pong: PongPacket = {
        kind: 'pong',
        guid: ping.guid,
        hops: 0,
        ttl: 8,
        payloadLength: pongPayloadLength(address, GNUTELLA_PORT, files.length, bytes),
        ipAddress: address,
        port: GNUTELLA_PORT,
        files: files.length,
        bytes,
      };
      yield* send(gnutellaText(pong));
    }
    this.sendPingOn({ ...ping, hops: ping.hops + 1, ttl: ping.ttl - 1 }, from);
  }

  /** PeerToPeerAnwendung.sendePing: once per id, while it lives, to each peer but the sender and the ping's host. */
  private sendPingOn(ping: PingPacket, from: string): void {
    if (ping.ttl <= 0 || this.alreadySent.has(ping.guid)) return;
    this.alreadySent.add(ping.guid);
    for (const peer of this.peersValue) {
      if (peer !== from && peer !== ping.ipAddress) this.engine.startThread(this.sendTo(peer, ping));
    }
  }

  /**
   * PeerToPeerServerMitarbeiter.verarbeiteQuery, PeerToPeerAnwendung
   * .verarbeiteAnfrage: a query not seen before sent on to the other peers
   * while it lives, and answered with a hit for each file of /peer2peer
   * whose name holds the words (in any case).
   */
  *answerQuery(query: QueryPacket, from: string, send: (text: string) => Steps<unknown>): Steps {
    if (this.alreadySent.has(query.guid)) return;
    this.alreadySent.add(query.guid);
    const wanted = query.criteria.toLowerCase();
    const hits = this.sharedFiles().filter((file) => file.name.toLowerCase().includes(wanted));
    if (query.ttl > 0) this.sendQueryOn({ ...query, ttl: query.ttl - 1, hops: query.hops + 1 }, from);
    const address = this.ownAddress;
    for (const hit of hits) {
      const packet: QueryHitPacket = {
        kind: 'queryHit',
        guid: query.guid,
        hops: 0,
        ttl: 8,
        payloadLength: queryHitPayloadLength(hits.length, GNUTELLA_PORT, address, '2', ' '),
        hits: hits.length,
        port: GNUTELLA_PORT,
        ipAddress: address,
        speed: '2',
        result: `${hit.name}: ${hit.size} B`,
        servent: ' ',
      };
      yield* send(gnutellaText(packet));
    }
  }

  /** PeerToPeerClient.sendeAnfrage: to every peer but the sender. */
  private sendQueryOn(query: QueryPacket, from: string): void {
    for (const peer of this.peersValue) if (peer !== from) this.engine.startThread(this.sendTo(peer, query));
  }

  /** verarbeiteQueryHit: a hit for the program's own search (a result, once), else sent back the way its query came while it lives. */
  private takeQueryHit(hit: QueryHitPacket): void {
    if (this.ownRequests.has(hit.guid)) {
      const result = `${hit.ipAddress}/${hit.result}`;
      if (!this.resultsValue.includes(result)) this.setResults([...this.resultsValue, result]);
    } else if (hit.ttl > 0) {
      this.server.sendBack({ ...hit, ttl: hit.ttl - 1, hops: hit.hops + 1 });
    }
  }

  /** httpAnfrageVerarbeiten: the asked file of /peer2peer with its type, or 404. */
  fileResponse(text: string): string {
    const request = parseHttpRequest(text);
    const path = request.type === 'request' ? `${GNUTELLA_FOLDER}/${httpPath(request.request.path)}` : undefined;
    const file = path === undefined ? undefined : this.sharedFile(path);
    if (file === undefined) return formatHttpResponse({ protocolVersion: 'HTTP/1.1', statusCode: 404, contentType: undefined, body: undefined });
    const content = file.content;
    return formatHttpResponse({
      protocolVersion: 'HTTP/1.1',
      statusCode: 200,
      contentType: javaFileTypeName(file.name, content),
      body: content.kind === 'text' ? content.text : javaBase64(content.data),
    });
  }

  /** PeerToPeerClientMitarbeiter.run for HTTP: the request, the answer, the file kept when it came. */
  private *fetchFile(owner: string, name: string): Steps {
    const engine = this.engine;
    const socketId = engine.openTcpClientSocket(this.nodeId, owner, GNUTELLA_PORT);
    if (socketId === undefined) return;
    this.ownSockets.add(socketId);
    if ((yield* engine.connectTcpSteps(socketId)) !== 'connected') {
      this.closeOwn(socketId);
      return;
    }
    yield* engine.sendTcpSteps(socketId, new TextEncoder().encode(formatHttpRequest({ method: HTTP_GET, path: name, host: owner })));
    const received = yield* engine.receiveTcpSteps(socketId);
    const response = received.type === 'message' ? parseHttpResponse(new TextDecoder().decode(received.payload)) : undefined;
    if (response?.statusCode === 200) {
      const path = `${GNUTELLA_FOLDER}/${name}`;
      this.keepFile(path, fileContentOfJavaType(response.contentType ?? '', response.body ?? '', path));
    }
    this.closeOwn(socketId);
  }

  /** A connection closed, and no longer one of the program's own (it may be so already). */
  private closeOwn(socketId: Id): void {
    this.engine.requestTcpClose(socketId);
    this.ownSockets.delete(socketId);
  }

  /** speicherDatei: over a file of that name in any case, keeping its name (as the file system does). */
  private keepFile(path: string, content: VirtualFileContent): void {
    const files = this.engine.state.topologySnapshot.fileSystemsByNodeId.get(this.nodeId);
    if (files === undefined || content.kind === 'directory') return;
    if (content.kind === 'text') files.writeTextFile(path, content.text);
    else if (content.kind === 'image') files.writeImageFile(path, content.data, content.mediaType);
    else if (content.mediaType === undefined) files.writeBinaryFile(path, content.data);
    else files.writeBinaryFile(path, content.data, content.mediaType);
  }

  /** verarbeitePong: the program's own ping answered (a new peer), else the pong sent back the way its ping came. */
  private takePong(pong: PongPacket): void {
    if (this.ownRequests.has(pong.guid)) this.addPeer(pong.ipAddress);
    else this.server.sendBack({ ...pong, ttl: pong.ttl - 1, hops: pong.hops + 1 });
  }

  /** The files in /peer2peer (Dateisystem.holeDateien), their names and sizes (Datei.holeGroesse, a text in characters). */
  private sharedFiles(): { readonly name: string; readonly size: number }[] {
    const files = this.engine.state.topologySnapshot.fileSystemsByNodeId.get(this.nodeId);
    if (files === undefined || !files.contains(GNUTELLA_FOLDER)) return [];
    return files.entriesInCreationOrder(GNUTELLA_FOLDER).flatMap((entry) => {
      const content = entry.content;
      const name = entry.path.slice(entry.path.lastIndexOf('/') + 1);
      return content.kind === 'directory' ? [] : [{ name, size: content.kind === 'text' ? content.text.length : content.data.length }];
    });
  }

  /** The files of /peer2peer as the window's table shows them (updateDateiTabelle): name and type. */
  fileRows(): readonly (readonly [string, string])[] {
    const files = this.engine.state.topologySnapshot.fileSystemsByNodeId.get(this.nodeId);
    if (files === undefined || !files.contains(GNUTELLA_FOLDER)) return [];
    return files.entriesInCreationOrder(GNUTELLA_FOLDER).flatMap((entry) => {
      const content = entry.content;
      const name = entry.path.slice(entry.path.lastIndexOf('/') + 1);
      return content.kind === 'directory' ? [] : [[name, javaFileTypeName(name, content)] as const];
    });
  }

  /** A file at the path, found in any case (Dateisystem.holeDatei); none for a folder or nothing. */
  private sharedFile(path: string): { readonly path: string; readonly name: string; readonly content: Exclude<VirtualFileContent, { kind: 'directory' }> } | undefined {
    const files = this.engine.state.topologySnapshot.fileSystemsByNodeId.get(this.nodeId);
    try {
      const entry = files?.entry(path);
      if (entry === undefined || entry.content.kind === 'directory') return undefined;
      return { path: entry.path, name: entry.path.slice(entry.path.lastIndexOf('/') + 1), content: entry.content };
    } catch {
      return undefined;
    }
  }

  /**
   * PeerToPeerClientMitarbeiter.run: a connection to the peer's port 6346, the
   * packet sent, then each answer taken until the connection ends.
   */
  private *sendTo(address: string, packet: GnutellaPacket): Steps {
    const engine = this.engine;
    const socketId = engine.openTcpClientSocket(this.nodeId, address, GNUTELLA_PORT);
    if (socketId === undefined) return;
    if (this.ownRequests.has(packet.guid)) this.ownSockets.add(socketId);
    if ((yield* engine.connectTcpSteps(socketId)) !== 'connected') {
      this.closeOwn(socketId);
      return;
    }
    yield* engine.sendTcpSteps(socketId, new TextEncoder().encode(gnutellaText(packet)));
    for (;;) {
      const received = yield* engine.receiveTcpSteps(socketId);
      if (received.type !== 'message') break;
      const answer = gnutellaPacket(new TextDecoder().decode(received.payload));
      if (answer?.kind === 'pong') this.takePong(answer);
      else if (answer?.kind === 'queryHit') this.takeQueryHit(answer);
    }
    this.closeOwn(socketId);
  }
}
