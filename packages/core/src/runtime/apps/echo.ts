// FILIUS' echo server and generic client (filius.software.clientserver:
// ServerAnwendung, ServerMitarbeiter, ServerBaustein, ServerBausteinMitarbeiter;
// ClientAnwendung, ClientBaustein). The server takes connections on its port
// while it is switched on and sends each message back; the client connects
// to a server, sends what it is given and shows what comes back.
//
// Better than Java: the server notices at once that it was switched off, and
// the client at once that it is connected (Java looks every 100 ms); a
// connection to an address without a route fails (Java's client waits for
// ever, without a word).

import type { Id } from '../../ids.js';
import type { NetworkRuntimeEngine, TcpSendResult } from '../engine.js';
import { pause, waitUntil, type Steps } from '../threads.js';
import { CommandThread, ProgramLog } from './program.js';

/** Why a send failed (TCPSocket.senden's exceptions). */
export type SendFailure = Exclude<TcpSendResult, 'sent'>;

export type EchoServerLogEntry =
  /** sw_serveranwendung_msg2: switched on. */
  | { readonly kind: 'acceptingStarted' }
  /** sw_serveranwendung_msg1: switched off. */
  | { readonly kind: 'acceptingStopped' }
  /** sw_serveranwendung_msg3: the listening socket closed after the server was switched off. */
  | { readonly kind: 'serverSocketClosed' }
  /** sw_serveranwendung_msg6: the port is taken; the server switches itself off. */
  | { readonly kind: 'serverSocketFailed' }
  /** sw_serveranwendung_msg4, msg5: connected to the client at its address and port. */
  | { readonly kind: 'connectionAccepted'; readonly address: string; readonly port: number }
  /** ">>" and the message. */
  | { readonly kind: 'received'; readonly text: string }
  /** "<<" and the message, once it was acknowledged. */
  | { readonly kind: 'sent'; readonly text: string }
  | { readonly kind: 'sendFailed'; readonly failure: SendFailure }
  /** sw_servermitarbeiter_msg1, msg2: the connection to the client at its address and port closed. */
  | { readonly kind: 'connectionClosed'; readonly address: string; readonly port: number };

/** Why a connection could not be made (shown after sw_clientbaustein_msg1). */
export type ConnectFailure =
  /** sw_socket_msg1: the name has no address. */
  | 'unresolved'
  /** sw_tcpsocket_msg2: the server did not answer. */
  | 'timedOut'
  /** sw_tcpsocket_msg3: no route, or no free port. */
  | 'failed';

export type SimpleClientLogEntry =
  /** sw_clientbaustein_msg2. */
  | { readonly kind: 'connected' }
  /** sw_clientbaustein_msg1 and the reason. */
  | { readonly kind: 'connectFailed'; readonly failure: ConnectFailure }
  /** sw_clientbaustein_msg3: the user disconnected. */
  | { readonly kind: 'disconnected' }
  /** sw_clientbaustein_msg4: a send without a connection. */
  | { readonly kind: 'notConnected' }
  | { readonly kind: 'sent'; readonly text: string }
  | { readonly kind: 'received'; readonly text: string }
  | { readonly kind: 'sendFailed'; readonly failure: SendFailure }
  /** sw_clientbaustein_msg5, msg6: the connection to the server at its address and port ended. */
  | { readonly kind: 'connectionClosed'; readonly address: string; readonly port: number }
  /** sw_tcpsocket_msg9: the receive found no connection. */
  | { readonly kind: 'receiveFailed' };

const encode = (text: string) => new TextEncoder().encode(text);
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

export class EchoServer {
  readonly log: ProgramLog<EchoServerLogEntry>;
  private active: boolean;
  private portValue: number;
  private listenerId: Id | undefined;
  private readonly connections = new Set<Id>();

  constructor(
    private readonly engine: NetworkRuntimeEngine,
    private readonly nodeId: Id,
    configuration: { readonly port: number; readonly isActive: boolean },
  ) {
    this.log = new ProgramLog(engine);
    this.portValue = configuration.port;
    this.active = configuration.isActive;
    engine.startThread(this.acceptConnections());
  }

  get isActive(): boolean {
    return this.active;
  }

  get port(): number {
    return this.portValue;
  }

  /** Takes effect when the server next opens its socket, as in Java. */
  setPort(port: number): void {
    this.portValue = port;
  }

  /** ServerAnwendung.setAktiv: switched off, it closes its socket and every connection. */
  setActive(active: boolean): void {
    this.active = active;
    if (!active) {
      if (this.listenerId !== undefined) this.engine.closeTcpSocket(this.listenerId);
      for (const socketId of this.connections) this.engine.closeTcpSocket(socketId);
      this.connections.clear();
      this.log.write({ kind: 'acceptingStopped' });
    } else {
      this.log.write({ kind: 'acceptingStarted' });
    }
    this.engine.resumeThreads();
  }

  /** ServerAnwendung.annehmenVerbindungen. */
  private *acceptConnections(): Steps<never> {
    for (;;) {
      if (this.active) {
        if (this.listenerId === undefined) {
          this.listenerId = this.engine.openTcpServerSocket(this.nodeId, this.portValue);
          if (this.listenerId === undefined) {
            this.log.write({ kind: 'serverSocketFailed' });
            this.setActive(false);
            continue;
          }
        }
        const accepted = yield* this.engine.acceptTcpSteps(this.listenerId);
        const socket = accepted === undefined ? undefined : this.engine.state.socketsById.get(accepted);
        if (accepted !== undefined && socket?.remoteIPAddress !== undefined && socket.remotePort !== undefined) {
          this.connections.add(accepted);
          this.engine.startThread(this.serve(accepted, socket.remoteIPAddress, socket.remotePort));
          this.log.write({ kind: 'connectionAccepted', address: socket.remoteIPAddress, port: socket.remotePort });
        }
      } else {
        if (this.listenerId !== undefined) {
          // After the connections' threads have seen theirs close (Java's loop looks later than they do).
          yield pause(this.engine.state.currentTimeMilliseconds);
          this.engine.closeTcpSocket(this.listenerId);
          this.log.write({ kind: 'serverSocketClosed' });
        }
        this.listenerId = undefined;
        yield* waitUntil(() => this.active);
      }
    }
  }

  /** ServerMitarbeiter.run with ServerBausteinMitarbeiter: each message back to where it came from. */
  private *serve(socketId: Id, address: string, port: number): Steps {
    for (;;) {
      const received = yield* this.engine.receiveTcpSteps(socketId);
      if (received.type !== 'message') break;
      const text = decode(received.payload);
      this.log.write({ kind: 'received', text });
      const result = yield* this.engine.sendTcpSteps(socketId, encode(text));
      this.log.write(result === 'sent' ? { kind: 'sent', text } : { kind: 'sendFailed', failure: result });
    }
    this.engine.closeTcpSocket(socketId);
    this.connections.delete(socketId);
    this.log.write({ kind: 'connectionClosed', address, port });
  }
}

export class SimpleClient {
  readonly log: ProgramLog<SimpleClientLogEntry>;
  private targetAddressValue: string;
  private targetPortValue: number;
  private socketId: Id | undefined;
  /** The program's thread (Anwendung): connects, then receives until the connection ends. */
  private readonly commands: CommandThread;
  /** The window's: its sends, one after the other (Java's senden blocks the window). */
  private readonly sends: CommandThread;

  constructor(
    private readonly engine: NetworkRuntimeEngine,
    private readonly nodeId: Id,
    configuration: { readonly targetAddress: string; readonly targetPort: number },
  ) {
    this.log = new ProgramLog(engine);
    this.targetAddressValue = configuration.targetAddress;
    this.targetPortValue = configuration.targetPort;
    this.commands = new CommandThread(engine);
    this.sends = new CommandThread(engine);
  }

  get targetAddress(): string {
    return this.targetAddressValue;
  }

  get targetPort(): number {
    return this.targetPortValue;
  }

  get isConnected(): boolean {
    return this.socketId !== undefined && this.engine.state.socketsById.get(this.socketId)?.tcpState === 'ESTABLISHED';
  }

  /** ClientBaustein.verbinden: to the server at the address (or name) and port. */
  connect(address: string, port: number): void {
    this.targetAddressValue = address;
    this.targetPortValue = port;
    this.commands.hand(() => this.openConnection(address, port));
    this.commands.hand(() => this.receiveMessages());
    this.engine.resumeThreads();
  }

  /** ClientBaustein.trennen. */
  disconnect(): void {
    if (this.socketId !== undefined) {
      this.engine.closeTcpSocket(this.socketId);
      this.log.write({ kind: 'disconnected' });
    }
    this.engine.resumeThreads();
  }

  /** ClientBaustein.senden. */
  send(text: string): void {
    this.sends.hand(() => this.sendMessage(text));
    this.engine.resumeThreads();
  }

  /**
   * ClientBaustein.initialisiereSocket. Java does nothing while connected;
   * it never is here: the command runs after the last connection's receive
   * loop, which ends only with the connection.
   */
  private *openConnection(address: string, port: number): Steps {
    const ipAddress = yield* this.engine.resolveHostSteps(this.nodeId, address);
    if (ipAddress === undefined) {
      this.socketId = undefined;
      this.log.write({ kind: 'connectFailed', failure: 'unresolved' });
      return;
    }
    const socketId = this.engine.openTcpClientSocket(this.nodeId, ipAddress, port);
    const result = socketId === undefined ? 'invalidSocket' : yield* this.engine.connectTcpSteps(socketId);
    if (result === 'connected') {
      this.socketId = socketId;
      this.log.write({ kind: 'connected' });
      return;
    }
    this.socketId = undefined;
    this.log.write({ kind: 'connectFailed', failure: result === 'timedOut' ? 'timedOut' : 'failed' });
  }

  /** ClientBaustein.empfangeNachricht: until the connection ends. */
  private *receiveMessages(): Steps {
    while (this.isConnected) {
      const socketId = this.socketId!;
      const received = yield* this.engine.receiveTcpSteps(socketId);
      if (received.type === 'message') {
        this.log.write({ kind: 'received', text: decode(received.payload) });
      } else if (received.type === 'closed') {
        this.engine.closeTcpSocket(socketId);
        const socket = this.engine.state.socketsById.get(socketId);
        this.log.write({ kind: 'connectionClosed', address: socket?.remoteIPAddress ?? '', port: socket?.remotePort ?? 0 });
      } else {
        this.log.write({ kind: 'receiveFailed' });
        this.socketId = undefined;
      }
    }
  }

  private *sendMessage(text: string): Steps {
    if (!this.isConnected) {
      this.log.write({ kind: 'notConnected' });
      return;
    }
    const result = yield* this.engine.sendTcpSteps(this.socketId!, encode(text));
    this.log.write(result === 'sent' ? { kind: 'sent', text } : { kind: 'sendFailed', failure: result });
  }
}
