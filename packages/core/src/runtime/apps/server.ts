// What FILIUS' servers share (filius.software.clientserver.ServerAnwendung,
// ServerMitarbeiter): while switched on, a thread takes connections on the
// port; each connection gets a thread that reads its messages and sends the
// program's answer to each. Switched off, the server closes its socket and
// every connection.
//
// Better than Java: the server notices at once that it was switched off
// (Java looks every 100 ms); switched off, it still answers its
// connections' last FIN (Java frees the port first, and the FIN goes
// unanswered).

import type { Id } from '../../ids.js';
import type { NetworkRuntimeEngine, TcpSendResult } from '../engine.js';
import { pause, waitUntil, type Steps } from '../threads.js';
import { ProgramLog } from './program.js';

/** Why a send failed (TCPSocket.senden's exceptions). */
export type SendFailure = Exclude<TcpSendResult, 'sent'>;

/** A line of a server's window. */
export type ServerLogEntry =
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

const encode = (text: string) => new TextEncoder().encode(text);
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

export abstract class TcpServerProgram {
  readonly log: ProgramLog<ServerLogEntry>;
  private active: boolean;
  private portValue: number;
  private listenerId: Id | undefined;
  private readonly connections = new Set<Id>();

  constructor(
    protected readonly engine: NetworkRuntimeEngine,
    protected readonly nodeId: Id,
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
      if (this.listenerId !== undefined) this.engine.requestTcpClose(this.listenerId);
      for (const socketId of this.connections) this.engine.requestTcpClose(socketId);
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
          this.engine.requestTcpClose(this.listenerId);
          this.log.write({ kind: 'serverSocketClosed' });
        }
        this.listenerId = undefined;
        yield* waitUntil(() => this.active);
      }
    }
  }

  /** What the program answers to a message (the worker's verarbeiteNachricht). */
  protected abstract answer(message: string): string;

  /** ServerMitarbeiter.run: each message answered (verarbeiteNachricht, sendeNachricht), until the connection ends. */
  protected *converse(socketId: Id, _address: string): Steps {
    for (;;) {
      const received = yield* this.engine.receiveTcpSteps(socketId);
      if (received.type !== 'message') return;
      const text = decode(received.payload);
      this.log.write({ kind: 'received', text });
      const answer = this.answer(text);
      const result = yield* this.engine.sendTcpSteps(socketId, encode(answer));
      this.log.write(result === 'sent' ? { kind: 'sent', text: answer } : { kind: 'sendFailed', failure: result });
    }
  }

  /** A connection's thread: the dialogue, then the connection closed. */
  private *serve(socketId: Id, address: string, port: number): Steps {
    yield* this.converse(socketId, address);
    this.engine.requestTcpClose(socketId);
    this.connections.delete(socketId);
    this.log.write({ kind: 'connectionClosed', address, port });
  }
}
