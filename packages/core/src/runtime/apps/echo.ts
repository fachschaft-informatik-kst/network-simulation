// FILIUS' echo server and generic client (filius.software.clientserver:
// ServerBaustein, ServerBausteinMitarbeiter; ClientAnwendung, ClientBaustein).
// The server (server.ts) sends each message back; the client connects to a
// server, sends what it is given and shows what comes back.
//
// Better than Java: the client notices at once that it is connected (Java
// looks every 100 ms); a connection to an address without a route fails
// (Java's client waits for ever, without a word).

import type { Id } from '../../ids.js';
import type { NetworkRuntimeEngine } from '../engine.js';
import type { Steps } from '../threads.js';
import { CommandThread, ProgramLog } from './program.js';
import { TcpServerProgram, type SendFailure, type ServerLogEntry } from './server.js';

/** The echo server's lines are those of every server (ServerAnwendung, ServerMitarbeiter). */
export type EchoServerLogEntry = ServerLogEntry;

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

/** ServerBaustein with ServerBausteinMitarbeiter: each message back to where it came from. */
export class EchoServer extends TcpServerProgram {
  protected answer(message: string): string {
    return message;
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
      this.engine.requestTcpClose(this.socketId);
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
        this.engine.requestTcpClose(socketId);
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
