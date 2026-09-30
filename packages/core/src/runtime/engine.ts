// Ported from filius-ipad (GPLv2/GPLv3):
//   State/TopologyNetworkRuntimeEngine.swift
//     "Runtime snapshots and transient state"         (lines ~313–938)
//     "Deterministic runtime engine"                   (lines ~984–1284)
//     "Ethernet, ARP, IPv4, and ICMP packet runtime"   (lines ~1284–3585,
//       without remote link, wireless and gateway NAT; with the firewall)
//     processScheduledRuntimeEvent, dropForGlobalPacketLoss (lines ~4753–4850)
// Java counterparts: filius.hardware.Verbindung, filius.software.netzzugangsschicht,
//   filius.software.vermittlungsschicht (ARP, IP, ICMP), system.SwitchFirmware.
//
// The Swift engine is a value type driven by a reducer; here it is a class
// with the same inputs and outputs. Time is virtual: nothing sleeps, every
// delay is an event in the queue, ordered by deadline and then by insertion.
// Calls that block in Java (resolving an address, waiting for an echo reply)
// advance the virtual clock inside the call, exactly as the Swift port does.
//
//   "UDP sockets and Router RIP"                    (lines ~4472–5187, the
//       UDP sockets; RIP not yet)
//
// Not ported yet — each place throws NotPortedError instead of guessing:
// gateway NAT, TCP delivery, RIP routing, remote links. DHCP is not in the
// snapshot yet, so Swift's DHCP handling of a datagram has nothing to do.

import { compareIds, type Id } from '../ids.js';
import { isPcClassEndpoint, stableGeneratedMacAddress } from '../model/node.js';
import type {
  DeviceConfiguration,
  FirewallConfiguration,
  FirewallRule,
  InterfaceConfiguration,
  ManualRoute,
} from './config.js';
import {
  ALL_PORTS,
  DEFAULT_SWITCH_RETENTION_MILLISECONDS,
  DIRECTLY_CONNECTED_SOURCE_MARKER,
  FIREWALL_PROTOCOL,
  firewallConfiguration,
  interfaceKey,
} from './config.js';
import { deepEqual } from '../util/equal.js';
import { maskAddress, parseIPv4, sameSubnet } from './ipv4.js';
import {
  forwardingClone,
  icmpMessage,
  IPV4_PROTOCOL,
  packetIdentityInFrame,
  TCP_FLAG,
  type ArpPacket,
  type EthernetFrame,
  type IcmpMessage,
  type IcmpMessageKind,
  type IPv4Packet,
  type UdpDatagram,
} from './packets.js';
import { JavaCompatibleRandom } from './random.js';
import { routeTableRows, type RouteRow } from './routeTable.js';
import { EMPTY_TOPOLOGY_SNAPSHOT, withSnapshot, type NodeSnapshot, type TopologySnapshot } from './snapshot.js';
import { RuntimeSpeed } from './speed.js';
import {
  PRODUCTION_TRACE_RETENTION,
  type HeaderField,
  type TraceDirection,
  type TraceEvent,
  type TraceLayer,
  type TraceOperation,
  type TraceRetentionPolicy,
} from './trace.js';

export const ETHERNET_BROADCAST_MAC_ADDRESS = 'FF:FF:FF:FF:FF:FF';
export const UNSPECIFIED_MAC_ADDRESS = '00:00:00:00:00:00';
export const LIMITED_BROADCAST_IP_ADDRESS = '255.255.255.255';
export const UNSPECIFIED_IP_ADDRESS = '0.0.0.0';
export const LOCALHOST_IP_ADDRESS = '127.0.0.1';

/** The seed a simulation uses unless told otherwise. */
export const DEFAULT_SEED = 0xf11a5n;

/** A part of the Swift engine that has not been carried over yet. */
export class NotPortedError extends Error {
  constructor(feature: string) {
    super(`Not ported yet: ${feature}`);
    this.name = 'NotPortedError';
  }
}

// ── Events, inputs, outputs ────────────────────────────────────────────────

export type ScheduledEventKind =
  | { readonly kind: 'parityMarker'; readonly label: string }
  | { readonly kind: 'ripBeacon'; readonly nodeId: Id }
  | { readonly kind: 'dhcpClientStart'; readonly nodeId: Id }
  | { readonly kind: 'dhcpTimeout'; readonly nodeId: Id }
  | { readonly kind: 'tcpTimeout'; readonly sessionId: Id }
  | {
      readonly kind: 'ethernetLinkDelivery';
      readonly sourceNodeId: Id;
      readonly targetNodeId: Id;
      readonly targetPortId: Id;
      readonly latencyMilliseconds: number;
      readonly frame: EthernetFrame;
    }
  | {
      readonly kind: 'remoteLinkDelivery';
      readonly sourceNodeId: Id;
      readonly partnerNodeId: Id;
      readonly partnerPortId: Id;
      readonly pairIdentifier: string;
      readonly latencyMilliseconds: number;
      readonly frame: EthernetFrame;
    }
  | {
      readonly kind: 'lanRemoteLinkTransmission';
      readonly nodeId: Id;
      readonly pairIdentifier: string;
      readonly latencyMilliseconds: number;
      readonly frame: EthernetFrame;
    }
  | { readonly kind: 'natExpirySweep' };

export interface ScheduledEvent {
  readonly id: number;
  readonly deadlineMilliseconds: number;
  readonly sequenceNumber: number;
  readonly kind: ScheduledEventKind;
}

export type CompatibilityOperationKind = 'terminalCommand' | 'applicationOperation' | 'socketOperation';

export interface CompatibilityOperation {
  readonly kind: CompatibilityOperationKind;
  readonly nodeId: Id;
  readonly interfaceId?: Id;
  readonly detail: string;
}

export type RuntimeInput =
  | {
      readonly type: 'start';
      readonly snapshot: TopologySnapshot;
      readonly seed: bigint | number;
      readonly initialTimeMilliseconds: number;
    }
  | { readonly type: 'stop' }
  | { readonly type: 'advance'; readonly toMilliseconds: number }
  | { readonly type: 'schedule'; readonly deadlineMilliseconds: number; readonly kind: ScheduledEventKind }
  | { readonly type: 'compatibilityOperation'; readonly operation: CompatibilityOperation };

export type RuntimeOutputKind =
  | { readonly type: 'started' }
  | { readonly type: 'startIgnoredAlreadyRunning' }
  | { readonly type: 'stopped' }
  | { readonly type: 'stopIgnoredAlreadyStopped' }
  | { readonly type: 'advanced'; readonly fromMilliseconds: number; readonly toMilliseconds: number }
  | { readonly type: 'advanceIgnoredWhileStopped' }
  | { readonly type: 'advanceRejectedPastTime' }
  | { readonly type: 'scheduleRejectedPastTime'; readonly deadlineMilliseconds: number }
  | { readonly type: 'scheduled'; readonly event: ScheduledEvent }
  | { readonly type: 'fired'; readonly event: ScheduledEvent }
  | { readonly type: 'compatibilityOperationRecorded'; readonly operation: CompatibilityOperation };

export interface RuntimeOutput {
  readonly timeMilliseconds: number;
  readonly kind: RuntimeOutputKind;
}

/** A named, seeded list of events to replay without any user interface. */
export interface RuntimeScenario {
  readonly name: string;
  readonly seed: bigint | number;
  readonly advanceToMilliseconds: number;
  readonly scheduledEvents: readonly { deadlineMilliseconds: number; kind: ScheduledEventKind }[];
}

// ── Runtime state ──────────────────────────────────────────────────────────

export interface ArpCacheEntry {
  readonly ipAddress: string;
  readonly macAddress: string;
  readonly updatedAtMilliseconds: number;
}

export interface SwitchSatEntry {
  readonly macAddress: string;
  readonly portId: Id;
  readonly portLabel: string;
  readonly updatedAtMilliseconds: number;
}

/** An interface of a node that has an IP configuration. */
export interface NetworkInterface {
  readonly nodeId: Id;
  readonly portId: Id;
  readonly index: number;
  readonly ipAddress: string;
  readonly subnetMask: string;
  readonly defaultGateway: string;
  readonly macAddress: string;
}

export interface DeliveredIPv4Packet {
  readonly nodeId: Id;
  readonly interfaceId: Id;
  readonly packet: IPv4Packet;
}

export interface IcmpObservation {
  readonly nodeId: Id;
  readonly interfaceId?: Id;
  readonly packet: IPv4Packet;
  readonly message: IcmpMessage;
}

export type IPv4DeliveryResult =
  | { readonly type: 'delivered'; readonly packetIdentity: number; readonly nodeId: Id }
  | {
      readonly type: 'icmpError';
      readonly packetIdentity: number;
      readonly nodeId: Id;
      readonly kind: IcmpMessageKind;
    }
  | { readonly type: 'dropped'; readonly packetIdentity: number; readonly nodeId?: Id };

export interface FirewallDecision {
  readonly packetIdentity: number;
  readonly nodeId: Id;
  readonly accepted: boolean;
  readonly ruleIndex?: number;
}

export type RuntimePhase = 'stopped' | 'running';

export type SocketProtocol = 'udp' | 'tcp';

/** Swift's TopologyRuntimeSocketRecord (UDP so far). */
export interface SocketRecord {
  readonly id: Id;
  readonly nodeId: Id;
  readonly protocol: SocketProtocol;
  readonly localIPAddress: string | undefined;
  /** 0…65535 */
  readonly localPort: number;
  remoteIPAddress: string | undefined;
  remotePort: number | undefined;
}

/** A datagram waiting in a UDP socket's queue. */
export interface UdpReceivedDatagram {
  readonly senderIPAddress: string;
  readonly receiverIPAddress: string;
  readonly datagram: UdpDatagram;
  readonly receivedAtMilliseconds: number;
}

export const UDP_EPHEMERAL_PORT_LOWER_BOUND = 49_152;
export const UDP_EPHEMERAL_PORT_UPPER_BOUND_EXCLUSIVE = 65_535;
export const RIP_DESTINATION_PORT = 520;
export const RIP_SOURCE_PORT = 521;

/** Swift's deterministicSocketID: the sequence number as the UUID's last twelve hex digits. */
export function deterministicSocketId(sequence: number): Id {
  return `00000000-0000-0000-0000-${sequence.toString(16).toUpperCase().padStart(12, '0')}`;
}

export interface RuntimeState {
  phase: RuntimePhase;
  currentTimeMilliseconds: number;
  simulationSpeedPercent: number;
  globalPacketLossEnabled: boolean;
  seed: bigint;
  topologySnapshot: TopologySnapshot;
  pendingEvents: ScheduledEvent[];
  packetTraces: TraceEvent[];
  discardedPacketTraceCount: number;
  arpCachesByNodeId: Map<Id, Map<string, ArpCacheEntry>>;
  switchForwardingTablesByNodeId: Map<Id, Map<string, Id>>;
  switchForwardingUpdatedAtMillisecondsByNodeId: Map<Id, Map<string, number>>;
  switchSeenFrameIdentitiesByNodeId: Map<Id, Set<number>>;
  deliveredIPv4PacketsByNodeId: Map<Id, DeliveredIPv4Packet[]>;
  icmpObservationsByNodeId: Map<Id, IcmpObservation[]>;
  firewallDecisions: FirewallDecision[];
  socketsById: Map<Id, SocketRecord>;
  udpReceiveQueuesBySocketId: Map<Id, UdpReceivedDatagram[]>;
  nextSocketSequenceNumber: number;
  nextEventSequenceNumber: number;
  nextFrameIdentity: number;
  nextPacketIdentity: number;
  nextTraceIdentity: number;
}

function initialState(seed: bigint): RuntimeState {
  return {
    phase: 'stopped',
    currentTimeMilliseconds: 0,
    simulationSpeedPercent: new RuntimeSpeed().percent,
    globalPacketLossEnabled: false,
    seed,
    topologySnapshot: EMPTY_TOPOLOGY_SNAPSHOT,
    pendingEvents: [],
    packetTraces: [],
    discardedPacketTraceCount: 0,
    arpCachesByNodeId: new Map(),
    switchForwardingTablesByNodeId: new Map(),
    switchForwardingUpdatedAtMillisecondsByNodeId: new Map(),
    switchSeenFrameIdentitiesByNodeId: new Map(),
    deliveredIPv4PacketsByNodeId: new Map(),
    icmpObservationsByNodeId: new Map(),
    firewallDecisions: [],
    socketsById: new Map(),
    udpReceiveQueuesBySocketId: new Map(),
    nextSocketSequenceNumber: 1,
    nextEventSequenceNumber: 0,
    nextFrameIdentity: 1,
    nextPacketIdentity: 1,
    nextTraceIdentity: 1,
  };
}

export interface TraceInput {
  frameIdentity?: number | undefined;
  packetIdentity?: number | undefined;
  nodeId: Id;
  interfaceId?: Id | undefined;
  direction: TraceDirection;
  layer: TraceLayer;
  operation: TraceOperation;
  beforeHeaders?: readonly HeaderField[];
  afterHeaders?: readonly HeaderField[];
  detail?: string | undefined;
}

type PacketRoute =
  | { readonly type: 'local'; readonly interface: NetworkInterface | undefined }
  | { readonly type: 'broadcast' }
  | { readonly type: 'egress'; readonly interface: NetworkInterface; readonly nextHop: string }
  | { readonly type: 'unavailable' };

interface PendingIPv4Transmission {
  readonly packet: IPv4Packet;
  readonly interface: NetworkInterface;
  readonly operation: TraceOperation;
}

function toSeed(seed: bigint | number): bigint {
  return BigInt.asUintN(64, BigInt(seed));
}

function isNetworkDeliveryEvent(kind: ScheduledEventKind): boolean {
  return kind.kind === 'ethernetLinkDelivery' || kind.kind === 'remoteLinkDelivery';
}

function isRemoteLinkWaitEvent(kind: ScheduledEventKind): boolean {
  return isNetworkDeliveryEvent(kind) || kind.kind === 'lanRemoteLinkTransmission';
}

function getOrCreate<K, V>(map: Map<K, V>, key: K, create: () => V): V {
  let value = map.get(key);
  if (value === undefined) {
    value = create();
    map.set(key, value);
  }
  return value;
}

// ── Engine ─────────────────────────────────────────────────────────────────

export class NetworkRuntimeEngine {
  private stateValue: RuntimeState;
  private random: JavaCompatibleRandom;
  private udpPortRandom: JavaCompatibleRandom;
  private tcpPortRandom: JavaCompatibleRandom;
  private runtimeSpeed: RuntimeSpeed;
  private readonly packetTraceRetentionPolicy: TraceRetentionPolicy;
  private isProcessingScheduledEvents = false;
  private pendingIPv4TransmissionsByArpKey = new Map<string, PendingIPv4Transmission[]>();

  constructor(
    seed: bigint | number = DEFAULT_SEED,
    packetTraceRetentionPolicy: TraceRetentionPolicy = PRODUCTION_TRACE_RETENTION,
  ) {
    const normalizedSeed = toSeed(seed);
    this.stateValue = initialState(normalizedSeed);
    this.random = new JavaCompatibleRandom(normalizedSeed);
    this.udpPortRandom = new JavaCompatibleRandom(normalizedSeed ^ 0x5544_5050n);
    this.tcpPortRandom = new JavaCompatibleRandom(normalizedSeed ^ 0x5443_5050n);
    this.runtimeSpeed = new RuntimeSpeed();
    this.packetTraceRetentionPolicy = packetTraceRetentionPolicy;
    this.stateValue.simulationSpeedPercent = this.runtimeSpeed.percent;
  }

  /** The runtime state. Read it; change it only through the engine's methods. */
  get state(): RuntimeState {
    return this.stateValue;
  }

  get simulationSpeed(): RuntimeSpeed {
    return this.runtimeSpeed;
  }

  setSimulationSpeed(percent: number): void {
    this.runtimeSpeed = new RuntimeSpeed(percent);
    this.stateValue.simulationSpeedPercent = this.runtimeSpeed.percent;
  }

  setGlobalPacketLossEnabled(enabled: boolean): void {
    this.stateValue.globalPacketLossEnabled = this.stateValue.phase === 'running' && enabled;
  }

  handle(input: RuntimeInput): RuntimeOutput[] {
    switch (input.type) {
      case 'start': {
        if (this.stateValue.phase !== 'stopped') return [this.output({ type: 'startIgnoredAlreadyRunning' })];
        const seed = toSeed(input.seed);
        this.stateValue = initialState(seed);
        this.stateValue.phase = 'running';
        this.stateValue.currentTimeMilliseconds = input.initialTimeMilliseconds;
        this.stateValue.simulationSpeedPercent = this.runtimeSpeed.percent;
        this.stateValue.topologySnapshot = input.snapshot;
        this.random = new JavaCompatibleRandom(seed);
        this.udpPortRandom = new JavaCompatibleRandom(seed ^ 0x5544_5050n);
        this.tcpPortRandom = new JavaCompatibleRandom(seed ^ 0x5443_5050n);
        this.isProcessingScheduledEvents = false;
        this.pendingIPv4TransmissionsByArpKey.clear();
        this.initializeRipState();
        this.initializeDhcpState();
        this.initializeNatState();
        return [this.output({ type: 'started' })];
      }

      case 'stop': {
        if (this.stateValue.phase !== 'running') return [this.output({ type: 'stopIgnoredAlreadyStopped' })];
        const state = this.stateValue;
        state.phase = 'stopped';
        state.globalPacketLossEnabled = false;
        this.isProcessingScheduledEvents = false;
        this.pendingIPv4TransmissionsByArpKey.clear();
        state.pendingEvents = [];
        state.arpCachesByNodeId.clear();
        state.switchForwardingTablesByNodeId.clear();
        state.switchForwardingUpdatedAtMillisecondsByNodeId.clear();
        state.switchSeenFrameIdentitiesByNodeId.clear();
        state.deliveredIPv4PacketsByNodeId.clear();
        state.icmpObservationsByNodeId.clear();
        state.socketsById.clear();
        state.udpReceiveQueuesBySocketId.clear();
        state.firewallDecisions = [];
        return [this.output({ type: 'stopped' })];
      }

      case 'advance':
        return this.advance(input.toMilliseconds);

      case 'schedule': {
        if (this.stateValue.phase !== 'running') return [this.output({ type: 'advanceIgnoredWhileStopped' })];
        if (input.deadlineMilliseconds < this.stateValue.currentTimeMilliseconds) {
          return [
            this.output({ type: 'scheduleRejectedPastTime', deadlineMilliseconds: input.deadlineMilliseconds }),
          ];
        }
        const event = this.schedule(input.deadlineMilliseconds, input.kind);
        return [this.output({ type: 'scheduled', event })];
      }

      case 'compatibilityOperation':
        if (this.stateValue.phase !== 'running') return [this.output({ type: 'advanceIgnoredWhileStopped' })];
        this.recordCompatibilityTrace(input.operation);
        return [this.output({ type: 'compatibilityOperationRecorded', operation: input.operation })];
    }
  }

  nextRipJitterMilliseconds(): number {
    return this.random.nextRipJitterMilliseconds();
  }

  allocateFrameIdentity(): number {
    return this.stateValue.nextFrameIdentity++;
  }

  allocatePacketIdentity(): number {
    return this.stateValue.nextPacketIdentity++;
  }

  recordTrace(input: TraceInput): void {
    const state = this.stateValue;
    const trace: TraceEvent = {
      id: state.nextTraceIdentity,
      timeMilliseconds: state.currentTimeMilliseconds,
      ...(input.frameIdentity === undefined ? {} : { frameIdentity: input.frameIdentity }),
      ...(input.packetIdentity === undefined ? {} : { packetIdentity: input.packetIdentity }),
      nodeId: input.nodeId,
      ...(input.interfaceId === undefined ? {} : { interfaceId: input.interfaceId }),
      direction: input.direction,
      layer: input.layer,
      operation: input.operation,
      beforeHeaders: input.beforeHeaders ?? [],
      afterHeaders: input.afterHeaders ?? [],
      ...(input.detail === undefined ? {} : { detail: input.detail }),
    };
    state.nextTraceIdentity += 1;
    if (state.packetTraces.length >= this.packetTraceRetentionPolicy.maximumEventCount) {
      const evictionCount = Math.min(this.packetTraceRetentionPolicy.evictionBatchSize, state.packetTraces.length);
      state.packetTraces.splice(0, evictionCount);
      state.discardedPacketTraceCount += evictionCount;
    }
    state.packetTraces.push(trace);
  }

  static run(scenario: RuntimeScenario, snapshot: TopologySnapshot = EMPTY_TOPOLOGY_SNAPSHOT): RuntimeState {
    const engine = new NetworkRuntimeEngine(scenario.seed);
    engine.handle({ type: 'start', snapshot, seed: scenario.seed, initialTimeMilliseconds: 0 });
    for (const scheduled of scenario.scheduledEvents) {
      engine.handle({ type: 'schedule', deadlineMilliseconds: scheduled.deadlineMilliseconds, kind: scheduled.kind });
    }
    engine.handle({ type: 'advance', toMilliseconds: scenario.advanceToMilliseconds });
    return engine.state;
  }

  private schedule(deadlineMilliseconds: number, kind: ScheduledEventKind): ScheduledEvent {
    const state = this.stateValue;
    const event: ScheduledEvent = {
      id: state.nextEventSequenceNumber,
      deadlineMilliseconds,
      sequenceNumber: state.nextEventSequenceNumber,
      kind,
    };
    state.nextEventSequenceNumber += 1;
    state.pendingEvents.push(event);
    return event;
  }

  private advance(targetTimeMilliseconds: number): RuntimeOutput[] {
    const state = this.stateValue;
    if (state.phase !== 'running') return [this.output({ type: 'advanceIgnoredWhileStopped' })];
    if (targetTimeMilliseconds < state.currentTimeMilliseconds) {
      return [this.output({ type: 'advanceRejectedPastTime' })];
    }

    const startTime = state.currentTimeMilliseconds;
    const outputs: RuntimeOutput[] = [];
    const wasProcessingScheduledEvents = this.isProcessingScheduledEvents;
    this.isProcessingScheduledEvents = true;
    try {
      for (;;) {
        const nextEventIndex = this.nextDueEventIndex(targetTimeMilliseconds);
        if (nextEventIndex === undefined) break;
        const [event] = this.stateValue.pendingEvents.splice(nextEventIndex, 1) as [ScheduledEvent];
        this.stateValue.currentTimeMilliseconds = event.deadlineMilliseconds;
        this.ageAllSwitchSatEntries();
        this.expireRipRoutes();
        this.processScheduledRuntimeEvent(event.kind);
        outputs.push(this.output({ type: 'fired', event }));
      }

      this.stateValue.currentTimeMilliseconds = targetTimeMilliseconds;
      this.ageAllSwitchSatEntries();
      this.expireRipRoutes();
      outputs.push(
        this.output({ type: 'advanced', fromMilliseconds: startTime, toMilliseconds: targetTimeMilliseconds }),
      );
      return outputs;
    } finally {
      this.isProcessingScheduledEvents = wasProcessingScheduledEvents;
    }
  }

  private nextDueEventIndex(targetTimeMilliseconds: number): number | undefined {
    let best: number | undefined;
    const events = this.stateValue.pendingEvents;
    for (let index = 0; index < events.length; index += 1) {
      const candidate = events[index]!;
      if (candidate.deadlineMilliseconds > targetTimeMilliseconds) continue;
      if (best === undefined) {
        best = index;
        continue;
      }
      const current = events[best]!;
      if (
        candidate.deadlineMilliseconds < current.deadlineMilliseconds ||
        (candidate.deadlineMilliseconds === current.deadlineMilliseconds &&
          candidate.sequenceNumber < current.sequenceNumber)
      ) {
        best = index;
      }
    }
    return best;
  }

  private recordCompatibilityTrace(operation: CompatibilityOperation): void {
    this.recordTrace({
      nodeId: operation.nodeId,
      interfaceId: operation.interfaceId,
      direction: 'local',
      layer: 'application',
      operation: 'compatibilityAdapter',
      afterHeaders: [{ name: 'kind', value: operation.kind }],
      detail: operation.detail,
    });
  }

  private output(kind: RuntimeOutputKind): RuntimeOutput {
    return { timeMilliseconds: this.stateValue.currentTimeMilliseconds, kind };
  }

  private processScheduledRuntimeEvent(kind: ScheduledEventKind): void {
    switch (kind.kind) {
      case 'ethernetLinkDelivery':
        if (this.dropForGlobalPacketLoss(kind.frame, kind.targetNodeId, kind.targetPortId, 'inbound', 'physical')) {
          return;
        }
        this.receiveEthernetFrame(kind.frame, kind.targetNodeId, kind.targetPortId);
        return;
      case 'parityMarker':
        return;
      case 'ripBeacon':
        throw new NotPortedError('RIP beacons');
      case 'dhcpClientStart':
      case 'dhcpTimeout':
        throw new NotPortedError('DHCP client');
      case 'tcpTimeout':
        throw new NotPortedError('TCP timeouts');
      case 'remoteLinkDelivery':
      case 'lanRemoteLinkTransmission':
        throw new NotPortedError('remote links');
      case 'natExpirySweep':
        throw new NotPortedError('gateway NAT');
    }
  }

  private dropForGlobalPacketLoss(
    frame: EthernetFrame,
    nodeId: Id,
    interfaceId: Id | undefined,
    direction: TraceDirection,
    layer: TraceLayer,
  ): boolean {
    if (!this.stateValue.globalPacketLossEnabled) return false;
    this.recordTrace({
      frameIdentity: frame.identity,
      packetIdentity: packetIdentityInFrame(frame),
      nodeId,
      interfaceId,
      direction,
      layer,
      operation: 'dropped',
      afterHeaders: ethernetHeaders(frame),
      detail: 'global packet-loss simulation',
    });
    return true;
  }

  // ── UDP sockets ──────────────────────────────────────────────────────────

  /**
   * A UDP socket on `nodeId`: on `localPort`, else on a free port drawn at
   * random from the ephemeral range; undefined while stopped, when the port
   * is taken or the node has no interface with `localIPAddress`.
   */
  bindUdpSocket(
    nodeId: Id,
    options: { localPort?: number; localIPAddress?: string; remoteIPAddress?: string; remotePort?: number } = {},
  ): Id | undefined {
    const state = this.stateValue;
    if (state.phase !== 'running') return undefined;
    let reservedPort: number;
    if (options.localPort !== undefined) {
      if (this.isUdpPortReserved(nodeId, options.localPort)) return undefined;
      reservedPort = options.localPort;
    } else {
      const port = this.reserveFreeUdpPort(nodeId);
      if (port === undefined) return undefined;
      reservedPort = port;
    }
    if (
      options.localIPAddress !== undefined &&
      !this.networkInterfaces(nodeId).some((networkInterface) => networkInterface.ipAddress === options.localIPAddress)
    ) {
      return undefined;
    }
    const id = deterministicSocketId(state.nextSocketSequenceNumber);
    state.nextSocketSequenceNumber += 1;
    state.socketsById.set(id, {
      id,
      nodeId,
      protocol: 'udp',
      localIPAddress: options.localIPAddress,
      localPort: reservedPort,
      remoteIPAddress: options.remoteIPAddress,
      remotePort: options.remotePort,
    });
    state.udpReceiveQueuesBySocketId.set(id, []);
    return id;
  }

  private isUdpPortReserved(nodeId: Id, port: number): boolean {
    // Swift also counts a gateway's NAT mappings; gateways do not run here yet.
    for (const socket of this.stateValue.socketsById.values()) {
      if (socket.nodeId === nodeId && socket.protocol === 'udp' && socket.localPort === port) return true;
    }
    return false;
  }

  private reserveFreeUdpPort(nodeId: Id): number | undefined {
    const span = UDP_EPHEMERAL_PORT_UPPER_BOUND_EXCLUSIVE - UDP_EPHEMERAL_PORT_LOWER_BOUND;
    for (let attempt = 0; attempt < span; attempt++) {
      const port = UDP_EPHEMERAL_PORT_LOWER_BOUND + this.udpPortRandom.nextInt(span);
      if (!this.isUdpPortReserved(nodeId, port)) return port;
    }
    return undefined;
  }

  closeSocket(socketId: Id): void {
    if (this.stateValue.socketsById.get(socketId)?.protocol === 'tcp') throw new NotPortedError('TCP sockets');
    this.stateValue.socketsById.delete(socketId);
    this.stateValue.udpReceiveQueuesBySocketId.delete(socketId);
  }

  /** Forgets a socket without closing it (Swift's discardSocket; TCP children once TCP is ported). */
  discardSocket(socketId: Id): void {
    this.stateValue.socketsById.delete(socketId);
    this.stateValue.udpReceiveQueuesBySocketId.delete(socketId);
  }

  /**
   * The oldest datagram in the socket's queue; with a timeout, the clock
   * advances up to it when the queue is empty, as a blocking receive in Java.
   */
  receiveUdp(socketId: Id, timeoutMilliseconds = 0): UdpReceivedDatagram | undefined {
    const next = () => this.stateValue.udpReceiveQueuesBySocketId.get(socketId)?.shift();
    const datagram = next();
    if (datagram !== undefined) return datagram;
    if (timeoutMilliseconds <= 0 || this.stateValue.phase !== 'running') return undefined;
    const deadline = this.stateValue.currentTimeMilliseconds + timeoutMilliseconds;
    if (!Number.isSafeInteger(deadline)) return undefined;
    this.advance(deadline);
    return next();
  }

  /** Sends from a UDP socket to its remote end, or to the given one. */
  sendUdp(
    socketId: Id,
    payload: Uint8Array,
    destination: { ipAddress?: string; port?: number } = {},
  ): IPv4DeliveryResult | undefined {
    const socket = this.stateValue.socketsById.get(socketId);
    if (socket === undefined || socket.protocol !== 'udp') return undefined;
    const destinationIPAddress = destination.ipAddress ?? socket.remoteIPAddress;
    const destinationPort = destination.port ?? socket.remotePort;
    if (destinationIPAddress === undefined || destinationPort === undefined) return undefined;
    const interfaces = this.networkInterfaces(socket.nodeId);
    if (interfaces.length === 0) return undefined;
    const boundInterface =
      socket.localIPAddress === undefined
        ? undefined
        : interfaces.find((networkInterface) => networkInterface.ipAddress === socket.localIPAddress);
    const packetIdentity = this.allocatePacketIdentity();
    const datagram: UdpDatagram = { sourcePort: socket.localPort, destinationPort, payload };
    const traceSent = (networkInterface: NetworkInterface, identity: number) =>
      this.recordTrace({
        packetIdentity: identity,
        nodeId: socket.nodeId,
        interfaceId: networkInterface.portId,
        direction: 'outbound',
        layer: 'transport',
        operation: 'sent',
        afterHeaders: udpHeaders(datagram),
      });

    if (destinationIPAddress === LIMITED_BROADCAST_IP_ADDRESS) {
      for (const networkInterface of boundInterface === undefined ? interfaces : [boundInterface]) {
        const packet: IPv4Packet = {
          identity: packetIdentity,
          senderIPAddress: networkInterface.ipAddress,
          receiverIPAddress: destinationIPAddress,
          timeToLive: 1,
          protocol: 'udp',
          payload: { kind: 'udp', datagram },
        };
        traceSent(networkInterface, packet.identity);
        this.sendLimitedBroadcastPacket(socket.nodeId, networkInterface, packet);
      }
      return { type: 'delivered', packetIdentity, nodeId: socket.nodeId };
    }

    let networkInterface: NetworkInterface;
    if (boundInterface !== undefined) {
      networkInterface = boundInterface;
    } else {
      const route = this.routeForPacket(socket.nodeId, destinationIPAddress);
      networkInterface = route.type === 'egress' ? route.interface : interfaces[0]!;
    }
    const packet: IPv4Packet = {
      identity: packetIdentity,
      senderIPAddress: networkInterface.ipAddress,
      receiverIPAddress: destinationIPAddress,
      timeToLive: 64,
      protocol: 'udp',
      payload: { kind: 'udp', datagram },
    };
    traceSent(networkInterface, packet.identity);
    return this.sendIPv4Packet(socket.nodeId, packet, networkInterface.portId);
  }

  private sendLimitedBroadcastPacket(fromNodeId: Id, networkInterface: NetworkInterface, packet: IPv4Packet): void {
    const broadcastPacket: IPv4Packet = {
      ...packet,
      senderIPAddress: networkInterface.ipAddress,
      receiverIPAddress: LIMITED_BROADCAST_IP_ADDRESS,
      timeToLive: 1,
    };
    const frame: EthernetFrame = {
      identity: this.allocateFrameIdentity(),
      sourceMacAddress: networkInterface.macAddress,
      destinationMacAddress: ETHERNET_BROADCAST_MAC_ADDRESS,
      payload: { kind: 'ipv4', packet: broadcastPacket },
    };
    this.recordIPv4Send(broadcastPacket, frame, fromNodeId, networkInterface.portId, 'sent');
    this.sendEthernetFrame(fromNodeId, networkInterface.portId, frame);
  }

  /** Into the queue of every UDP socket on the destination port, which then answers to the sender. */
  private deliverUdp(packet: IPv4Packet, datagram: UdpDatagram, nodeId: Id, networkInterface: NetworkInterface): void {
    if (
      datagram.destinationPort === RIP_DESTINATION_PORT &&
      datagram.sourcePort === RIP_SOURCE_PORT &&
      this.isRipEnabledRouter(nodeId)
    ) {
      throw new NotPortedError('RIP advertisements');
    }
    const state = this.stateValue;
    const matching = [...state.socketsById.values()]
      .filter((socket) => socket.nodeId === nodeId && socket.protocol === 'udp' && socket.localPort === datagram.destinationPort)
      .sort((lhs, rhs) => compareIds(lhs.id, rhs.id));
    for (const socket of matching) {
      getOrCreate(state.udpReceiveQueuesBySocketId, socket.id, () => []).push({
        senderIPAddress: packet.senderIPAddress,
        receiverIPAddress: packet.receiverIPAddress,
        datagram,
        receivedAtMilliseconds: state.currentTimeMilliseconds,
      });
      state.socketsById.set(socket.id, { ...socket, remoteIPAddress: packet.senderIPAddress, remotePort: datagram.sourcePort });
    }
    this.recordTrace({
      packetIdentity: packet.identity,
      nodeId,
      interfaceId: networkInterface.portId,
      direction: 'local',
      layer: 'transport',
      operation: matching.length === 0 ? 'dropped' : 'accepted',
      beforeHeaders: udpHeaders(datagram),
      detail: matching.length === 0 ? 'UDP destination port unbound' : 'UDP queued',
    });
  }

  // ── Later slices hook in here ────────────────────────────────────────────

  private initializeRipState(): void {
    // RIP (F2): builds the per-router tables and schedules the first beacons.
    for (const node of this.stateValue.topologySnapshot.nodes) {
      if (this.isRipEnabledRouter(node.id)) throw new NotPortedError('RIP');
    }
  }

  private initializeDhcpState(): void {
    // DHCP (F2): no DHCP configuration exists in the snapshot yet.
  }

  private initializeNatState(): void {
    // Gateway NAT (F2): schedules the expiry sweep when a gateway exists.
    if (this.stateValue.topologySnapshot.nodes.some((node) => node.kind === 'gateway')) {
      throw new NotPortedError('gateway NAT');
    }
  }

  private expireRipRoutes(): void {
    // RIP (F2): marks timed-out learned routes with metric infinity.
  }

  private isRipEnabledRouter(nodeId: Id): boolean {
    return (
      this.nodeSnapshot(nodeId)?.kind === 'router' &&
      this.stateValue.topologySnapshot.ripEnabledByNodeId.get(nodeId) === true
    );
  }

  // ── Interfaces and addresses ─────────────────────────────────────────────

  networkInterfaces(nodeId: Id): NetworkInterface[] {
    const snapshot = this.stateValue.topologySnapshot;
    const node = snapshot.nodes.find((candidate) => candidate.id === nodeId);
    if (node === undefined) return [];
    const deviceConfiguration = snapshot.deviceConfigurations.get(nodeId);
    const result: NetworkInterface[] = [];
    node.ports.forEach((port, index) => {
      let configuration: InterfaceConfiguration | undefined;
      switch (node.kind) {
        case 'pc':
        case 'notebook':
          if (index !== 0 || deviceConfiguration === undefined) return;
          configuration = { ipAddress: deviceConfiguration.ipAddress, subnetMask: deviceConfiguration.subnetMask };
          break;
        case 'router':
        case 'gateway':
          configuration = snapshot.interfaceConfigurations.get(interfaceKey(nodeId, port.id));
          break;
        case 'networkSwitch':
        case 'remoteLink':
        case 'unsupported':
          configuration = undefined;
          break;
      }
      if (configuration === undefined) return;
      result.push({
        nodeId,
        portId: port.id,
        index,
        ipAddress: configuration.ipAddress,
        subnetMask: configuration.subnetMask,
        defaultGateway: deviceConfiguration?.defaultGateway ?? '',
        macAddress: port.macAddress ?? stableMacAddress(port.id),
      });
    });
    return result;
  }

  clearArpCache(nodeId?: Id): void {
    if (nodeId === undefined) {
      this.stateValue.arpCachesByNodeId.clear();
    } else {
      this.stateValue.arpCachesByNodeId.set(nodeId, new Map());
    }
  }

  /**
   * The MAC address for `targetIPAddress`, asking by ARP broadcast when it is
   * not cached. Blocks like Java: the frames travel (virtual time passes)
   * before the call returns.
   */
  resolveMacAddress(
    nodeId: Id,
    targetIPAddress: string,
    options: { preferredInterfaceId?: Id | undefined; maxRetries?: number; selectInterfaceByAddress?: boolean } = {},
  ): string | undefined {
    const maxRetries = options.maxRetries ?? 2;
    const selectInterfaceByAddress = options.selectInterfaceByAddress ?? true;
    const interfaces = this.networkInterfaces(nodeId);
    const primaryInterface = interfaces[0];
    if (primaryInterface === undefined) return undefined;
    if (targetIPAddress === LOCALHOST_IP_ADDRESS) return primaryInterface.macAddress;
    const localInterface = interfaces.find((candidate) => candidate.ipAddress === targetIPAddress);
    if (localInterface !== undefined) return localInterface.macAddress;
    const cached = this.stateValue.arpCachesByNodeId.get(nodeId)?.get(targetIPAddress);
    if (cached !== undefined) return cached.macAddress;

    let selectedInterface: NetworkInterface | undefined;
    if (options.preferredInterfaceId !== undefined) {
      selectedInterface = interfaces.find((candidate) => candidate.portId === options.preferredInterfaceId);
    } else if (selectInterfaceByAddress) {
      selectedInterface = bestInterface(targetIPAddress, interfaces);
    } else {
      selectedInterface = interfaces[0];
    }
    if (selectedInterface === undefined) return undefined;

    for (let attempt = 0; attempt < Math.max(0, maxRetries); attempt += 1) {
      const request: ArpPacket = {
        operation: 'request',
        senderMacAddress: selectedInterface.macAddress,
        senderIPAddress: selectedInterface.ipAddress,
        targetMacAddress: UNSPECIFIED_MAC_ADDRESS,
        targetIPAddress,
      };
      const frame: EthernetFrame = {
        identity: this.allocateFrameIdentity(),
        sourceMacAddress: selectedInterface.macAddress,
        destinationMacAddress: ETHERNET_BROADCAST_MAC_ADDRESS,
        payload: { kind: 'arp', packet: request },
      };
      this.recordTrace({
        frameIdentity: frame.identity,
        nodeId,
        interfaceId: selectedInterface.portId,
        direction: 'outbound',
        layer: 'dataLink',
        operation: 'created',
        afterHeaders: ethernetHeaders(frame),
        detail: `ARP request for ${targetIPAddress}`,
      });
      this.sendEthernetFrame(nodeId, selectedInterface.portId, frame);
      this.advanceRemoteLinkEventsUntilArpCacheResolves(nodeId, targetIPAddress);
      const resolved = this.stateValue.arpCachesByNodeId.get(nodeId)?.get(targetIPAddress);
      if (resolved !== undefined) return resolved.macAddress;
    }
    return undefined;
  }

  private advanceRemoteLinkEventsUntilArpCacheResolves(nodeId: Id, targetIPAddress: string): void {
    if (this.isProcessingScheduledEvents) return;
    this.advancePendingRemoteLinkEvents(
      () => this.stateValue.arpCachesByNodeId.get(nodeId)?.get(targetIPAddress) !== undefined,
    );
  }

  private advanceRemoteLinkEventsUntilIcmpObservation(
    nodeId: Id,
    observationCount: number,
    identifier: number,
    sequenceNumber: number,
  ): void {
    if (this.isProcessingScheduledEvents) return;
    this.advancePendingRemoteLinkEvents(() => {
      const newObservations = (this.stateValue.icmpObservationsByNodeId.get(nodeId) ?? []).slice(observationCount);
      return newObservations.some(
        (observation) =>
          observation.message.identifier === identifier && observation.message.sequenceNumber === sequenceNumber,
      );
    });
  }

  private advancePendingRemoteLinkEvents(condition: () => boolean): void {
    const maximumEvents = 1_024;
    let processedEventCount = 0;
    while (!condition() && processedEventCount < maximumEvents) {
      const nextDeadline = this.earliestDeadline(isRemoteLinkWaitEvent);
      if (nextDeadline === undefined) return;
      this.advance(nextDeadline);
      processedEventCount += 1;
    }
  }

  private earliestDeadline(filter: (kind: ScheduledEventKind) => boolean): number | undefined {
    let earliest: number | undefined;
    for (const event of this.stateValue.pendingEvents) {
      if (!filter(event.kind)) continue;
      if (earliest === undefined || event.deadlineMilliseconds < earliest) earliest = event.deadlineMilliseconds;
    }
    return earliest;
  }

  // ── Ethernet ─────────────────────────────────────────────────────────────

  sendEthernetFrame(fromNodeId: Id, outgoingPortId: Id, frame: EthernetFrame): void {
    this.recordTrace({
      frameIdentity: frame.identity,
      packetIdentity: packetIdentityInFrame(frame),
      nodeId: fromNodeId,
      interfaceId: outgoingPortId,
      direction: 'outbound',
      layer: 'physical',
      operation: 'sent',
      afterHeaders: ethernetHeaders(frame),
    });
    const endpoint = this.attachedEndpoint(fromNodeId, outgoingPortId);
    if (endpoint === undefined) return;
    const latencyMilliseconds = this.runtimeSpeed.linkTransmissionDelayMilliseconds;
    const deadlineMilliseconds = this.stateValue.currentTimeMilliseconds + latencyMilliseconds;
    if (!Number.isSafeInteger(deadlineMilliseconds)) {
      this.recordTrace({
        frameIdentity: frame.identity,
        packetIdentity: packetIdentityInFrame(frame),
        nodeId: fromNodeId,
        interfaceId: outgoingPortId,
        direction: 'outbound',
        layer: 'physical',
        operation: 'dropped',
        afterHeaders: ethernetHeaders(frame),
        detail: 'link transmission deadline overflow',
      });
      return;
    }

    this.schedule(deadlineMilliseconds, {
      kind: 'ethernetLinkDelivery',
      sourceNodeId: fromNodeId,
      targetNodeId: endpoint.nodeId,
      targetPortId: endpoint.portId,
      latencyMilliseconds,
      frame,
    });
    this.drainPendingNetworkDeliveryEventsIfNeeded();
  }

  private drainPendingNetworkDeliveryEventsIfNeeded(): void {
    if (this.isProcessingScheduledEvents) return;
    const maximumEvents = 16_384;
    let processedEventCount = 0;
    while (processedEventCount < maximumEvents) {
      const nextDeadline = this.earliestDeadline(isNetworkDeliveryEvent);
      if (nextDeadline === undefined) return;
      this.advance(nextDeadline);
      processedEventCount += 1;
    }
  }

  private attachedEndpoint(nodeId: Id, portId: Id): { nodeId: Id; portId: Id } | undefined {
    for (const link of this.stateValue.topologySnapshot.links) {
      if (link.sourceNodeId === nodeId && link.sourcePortId === portId) {
        return { nodeId: link.targetNodeId, portId: link.targetPortId };
      }
      if (link.targetNodeId === nodeId && link.targetPortId === portId) {
        return { nodeId: link.sourceNodeId, portId: link.sourcePortId };
      }
    }
    return undefined;
  }

  private nodeSnapshot(nodeId: Id): NodeSnapshot | undefined {
    return this.stateValue.topologySnapshot.nodes.find((node) => node.id === nodeId);
  }

  private receiveEthernetFrame(frame: EthernetFrame, nodeId: Id, incomingPortId: Id): void {
    this.recordTrace({
      frameIdentity: frame.identity,
      packetIdentity: packetIdentityInFrame(frame),
      nodeId,
      interfaceId: incomingPortId,
      direction: 'inbound',
      layer: 'physical',
      operation: 'received',
      beforeHeaders: ethernetHeaders(frame),
    });
    const node = this.nodeSnapshot(nodeId);
    if (node === undefined) return;
    if (node.kind === 'networkSwitch') {
      this.forwardFrameThroughSwitch(frame, node, incomingPortId);
      return;
    }
    if (node.kind === 'remoteLink') throw new NotPortedError('remote links');

    this.recordTrace({
      frameIdentity: frame.identity,
      packetIdentity: packetIdentityInFrame(frame),
      nodeId,
      interfaceId: incomingPortId,
      direction: 'inbound',
      layer: 'dataLink',
      operation: 'received',
      beforeHeaders: ethernetHeaders(frame),
    });
    const networkInterface = this.networkInterfaces(nodeId).find((candidate) => candidate.portId === incomingPortId);
    if (networkInterface === undefined) return;
    const destination = frame.destinationMacAddress.toUpperCase();
    if (destination !== networkInterface.macAddress.toUpperCase() && destination !== ETHERNET_BROADCAST_MAC_ADDRESS) {
      this.recordTrace({
        frameIdentity: frame.identity,
        packetIdentity: packetIdentityInFrame(frame),
        nodeId,
        interfaceId: incomingPortId,
        direction: 'inbound',
        layer: 'dataLink',
        operation: 'dropped',
        beforeHeaders: ethernetHeaders(frame),
        detail: 'destination MAC does not match interface',
      });
      return;
    }
    switch (frame.payload.kind) {
      case 'arp':
        this.receiveArpPacket(frame.payload.packet, frame.identity, nodeId, networkInterface);
        return;
      case 'ipv4':
        this.receiveIPv4Packet(frame.payload.packet, frame.identity, nodeId, networkInterface);
        return;
    }
  }

  // ── Switch ───────────────────────────────────────────────────────────────

  private forwardFrameThroughSwitch(frame: EthernetFrame, switchNode: NodeSnapshot, incomingPortId: Id): void {
    const state = this.stateValue;
    const seen = state.switchSeenFrameIdentitiesByNodeId.get(switchNode.id);
    if (seen?.has(frame.identity) === true) {
      this.recordTrace({
        frameIdentity: frame.identity,
        packetIdentity: packetIdentityInFrame(frame),
        nodeId: switchNode.id,
        interfaceId: incomingPortId,
        direction: 'inbound',
        layer: 'dataLink',
        operation: 'dropped',
        beforeHeaders: ethernetHeaders(frame),
        detail: 'switch cycle suppression',
      });
      return;
    }
    getOrCreate(state.switchSeenFrameIdentitiesByNodeId, switchNode.id, () => new Set()).add(frame.identity);
    this.ageSwitchSatEntries(switchNode.id);

    const source = frame.sourceMacAddress.toUpperCase();
    getOrCreate(state.switchForwardingTablesByNodeId, switchNode.id, () => new Map()).set(source, incomingPortId);
    getOrCreate(state.switchForwardingUpdatedAtMillisecondsByNodeId, switchNode.id, () => new Map()).set(
      source,
      state.currentTimeMilliseconds,
    );
    this.recordTrace({
      frameIdentity: frame.identity,
      packetIdentity: packetIdentityInFrame(frame),
      nodeId: switchNode.id,
      interfaceId: incomingPortId,
      direction: 'inbound',
      layer: 'dataLink',
      operation: 'accepted',
      beforeHeaders: ethernetHeaders(frame),
      detail: 'switch learned source MAC',
    });

    const destination = frame.destinationMacAddress.toUpperCase();
    const connectedPorts = switchNode.ports
      .filter((port) => port.id !== incomingPortId && this.attachedEndpoint(switchNode.id, port.id) !== undefined)
      .map((port) => port.id);

    let outgoingPorts: Id[];
    let forwardingDetail: string;
    const learnedPort = state.switchForwardingTablesByNodeId.get(switchNode.id)?.get(destination);
    if (destination === ETHERNET_BROADCAST_MAC_ADDRESS) {
      outgoingPorts = connectedPorts;
      forwardingDetail = 'switch broadcast flooding';
    } else if (learnedPort !== undefined) {
      if (learnedPort === incomingPortId) {
        this.recordTrace({
          frameIdentity: frame.identity,
          packetIdentity: packetIdentityInFrame(frame),
          nodeId: switchNode.id,
          interfaceId: incomingPortId,
          direction: 'inbound',
          layer: 'dataLink',
          operation: 'dropped',
          beforeHeaders: ethernetHeaders(frame),
          detail: 'switch filtered destination on incoming port',
        });
        return;
      }
      if (this.attachedEndpoint(switchNode.id, learnedPort) !== undefined) {
        outgoingPorts = [learnedPort];
        forwardingDetail = 'switch learned unicast forwarding';
      } else {
        state.switchForwardingTablesByNodeId.get(switchNode.id)?.delete(destination);
        state.switchForwardingUpdatedAtMillisecondsByNodeId.get(switchNode.id)?.delete(destination);
        outgoingPorts = connectedPorts;
        forwardingDetail = 'switch unknown unicast flooding';
      }
    } else {
      outgoingPorts = connectedPorts;
      forwardingDetail = 'switch unknown unicast flooding';
    }

    for (const portId of outgoingPorts) {
      this.recordTrace({
        frameIdentity: frame.identity,
        packetIdentity: packetIdentityInFrame(frame),
        nodeId: switchNode.id,
        interfaceId: portId,
        direction: 'outbound',
        layer: 'dataLink',
        operation: 'forwarded',
        afterHeaders: ethernetHeaders(frame),
        detail: forwardingDetail,
      });
      this.sendEthernetFrame(switchNode.id, portId, frame);
    }
  }

  clearSwitchSat(nodeId: Id): void {
    this.stateValue.switchForwardingTablesByNodeId.delete(nodeId);
    this.stateValue.switchForwardingUpdatedAtMillisecondsByNodeId.delete(nodeId);
  }

  /** The switch's source address table (Java "SAT"), sorted by MAC address. */
  switchSatEntries(nodeId: Id): SwitchSatEntry[] {
    const node = this.nodeSnapshot(nodeId);
    if (node === undefined || node.kind !== 'networkSwitch') return [];
    const labelsByPortId = new Map(node.ports.map((port) => [port.id, port.label]));
    const updatedAtByMac = this.stateValue.switchForwardingUpdatedAtMillisecondsByNodeId.get(nodeId) ?? new Map();
    const table = this.stateValue.switchForwardingTablesByNodeId.get(nodeId) ?? new Map<string, Id>();
    return [...table]
      .map(([macAddress, portId]) => ({
        macAddress,
        portId,
        portLabel: labelsByPortId.get(portId) ?? '?',
        updatedAtMilliseconds: updatedAtByMac.get(macAddress) ?? 0,
      }))
      .sort((lhs, rhs) =>
        lhs.macAddress === rhs.macAddress
          ? compareIds(lhs.portId, rhs.portId)
          : lhs.macAddress < rhs.macAddress
            ? -1
            : 1,
      );
  }

  private ageAllSwitchSatEntries(): void {
    for (const nodeId of [...this.stateValue.switchForwardingTablesByNodeId.keys()]) {
      this.ageSwitchSatEntries(nodeId);
    }
  }

  private ageSwitchSatEntries(nodeId: Id): void {
    const state = this.stateValue;
    const retention =
      state.topologySnapshot.switchConfigurationsByNodeId.get(nodeId)?.retentionTimeMilliseconds ??
      DEFAULT_SWITCH_RETENTION_MILLISECONDS;
    const updatedAtByMac = state.switchForwardingUpdatedAtMillisecondsByNodeId.get(nodeId);
    if (updatedAtByMac === undefined) return;
    const expired: string[] = [];
    for (const [macAddress, updatedAt] of updatedAtByMac) {
      if (state.currentTimeMilliseconds >= updatedAt && state.currentTimeMilliseconds - updatedAt >= retention) {
        expired.push(macAddress);
      }
    }
    if (expired.length === 0) return;
    for (const macAddress of expired) {
      state.switchForwardingTablesByNodeId.get(nodeId)?.delete(macAddress);
      state.switchForwardingUpdatedAtMillisecondsByNodeId.get(nodeId)?.delete(macAddress);
    }
    if (state.switchForwardingTablesByNodeId.get(nodeId)?.size === 0) {
      state.switchForwardingTablesByNodeId.delete(nodeId);
    }
    if (state.switchForwardingUpdatedAtMillisecondsByNodeId.get(nodeId)?.size === 0) {
      state.switchForwardingUpdatedAtMillisecondsByNodeId.delete(nodeId);
    }
  }

  // ── ARP ──────────────────────────────────────────────────────────────────

  private receiveArpPacket(
    packet: ArpPacket,
    frameIdentity: number,
    nodeId: Id,
    networkInterface: NetworkInterface,
  ): void {
    if (packet.senderIPAddress !== UNSPECIFIED_IP_ADDRESS) {
      getOrCreate(this.stateValue.arpCachesByNodeId, nodeId, () => new Map()).set(packet.senderIPAddress, {
        ipAddress: packet.senderIPAddress,
        macAddress: packet.senderMacAddress,
        updatedAtMilliseconds: this.stateValue.currentTimeMilliseconds,
      });
      this.flushIPv4TransmissionsAwaitingArp(nodeId, packet.senderIPAddress, packet.senderMacAddress);
    }
    this.recordTrace({
      frameIdentity,
      nodeId,
      interfaceId: networkInterface.portId,
      direction: 'inbound',
      layer: 'network',
      operation: 'accepted',
      beforeHeaders: arpHeaders(packet),
    });
    if (packet.operation !== 'request' || packet.targetIPAddress !== networkInterface.ipAddress) return;

    const unspecifiedSender = packet.senderIPAddress === UNSPECIFIED_IP_ADDRESS;
    const replyTargetIPAddress = unspecifiedSender ? LIMITED_BROADCAST_IP_ADDRESS : packet.senderIPAddress;
    const replyTargetMacAddress = unspecifiedSender ? ETHERNET_BROADCAST_MAC_ADDRESS : packet.senderMacAddress;
    const reply: ArpPacket = {
      operation: 'reply',
      senderMacAddress: networkInterface.macAddress,
      senderIPAddress: networkInterface.ipAddress,
      targetMacAddress: replyTargetMacAddress,
      targetIPAddress: replyTargetIPAddress,
    };
    const replyFrame: EthernetFrame = {
      identity: this.allocateFrameIdentity(),
      sourceMacAddress: networkInterface.macAddress,
      destinationMacAddress: replyTargetMacAddress,
      payload: { kind: 'arp', packet: reply },
    };
    this.recordTrace({
      frameIdentity: replyFrame.identity,
      nodeId,
      interfaceId: networkInterface.portId,
      direction: 'outbound',
      layer: 'dataLink',
      operation: 'created',
      afterHeaders: ethernetHeaders(replyFrame),
      detail: `ARP reply for ${networkInterface.ipAddress}`,
    });
    this.sendEthernetFrame(nodeId, networkInterface.portId, replyFrame);
  }

  // ── IPv4 ─────────────────────────────────────────────────────────────────

  sendIPv4Packet(fromNodeId: Id, packet: IPv4Packet, preferredInterfaceId?: Id): IPv4DeliveryResult {
    return this.sendIPv4PacketWithOptions(fromNodeId, packet, preferredInterfaceId, true, 'sent');
  }

  updateDeviceConfiguration(nodeId: Id, configuration: DeviceConfiguration): void {
    const state = this.stateValue;
    if (state.phase !== 'running' || !state.topologySnapshot.nodes.some((node) => node.id === nodeId)) return;
    const deviceConfigurations = new Map(state.topologySnapshot.deviceConfigurations);
    deviceConfigurations.set(nodeId, configuration);
    state.topologySnapshot = withSnapshot(state.topologySnapshot, { deviceConfigurations });
  }

  /** Send one ICMP echo request and wait (virtually) for its answer. */
  sendIcmpEcho(
    fromNodeId: Id,
    targetIPAddress: string,
    options: { timeToLive?: number; identifier?: number; sequenceNumber?: number; data?: Uint8Array } = {},
  ): IPv4DeliveryResult {
    const timeToLive = options.timeToLive ?? 64;
    const identifier = options.identifier ?? 1;
    const sequenceNumber = options.sequenceNumber ?? 1;
    const interfaces = this.networkInterfaces(fromNodeId);
    const firstInterface = interfaces[0];
    if (firstInterface === undefined) return { type: 'dropped', packetIdentity: 0, nodeId: fromNodeId };
    const route = this.routeForPacket(fromNodeId, targetIPAddress);
    let sourceInterface: NetworkInterface;
    switch (route.type) {
      case 'local':
        sourceInterface = route.interface ?? firstInterface;
        break;
      case 'egress':
        sourceInterface = route.interface;
        break;
      case 'broadcast':
      case 'unavailable':
        sourceInterface = firstInterface;
        break;
    }
    const packet: IPv4Packet = {
      identity: this.allocatePacketIdentity(),
      senderIPAddress: sourceInterface.ipAddress,
      receiverIPAddress: targetIPAddress,
      timeToLive,
      protocol: 'icmp',
      payload: {
        kind: 'icmp',
        message: icmpMessage('echoRequest', { identifier, sequenceNumber, data: options.data ?? new Uint8Array() }),
      },
    };
    this.recordTrace({
      packetIdentity: packet.identity,
      nodeId: fromNodeId,
      interfaceId: sourceInterface.portId,
      direction: 'outbound',
      layer: 'network',
      operation: 'created',
      afterHeaders: ipv4Headers(packet),
      detail: 'ICMP echo request',
    });
    const observationCount = this.stateValue.icmpObservationsByNodeId.get(fromNodeId)?.length ?? 0;
    const result = this.sendIPv4Packet(fromNodeId, packet, sourceInterface.portId);
    this.advanceRemoteLinkEventsUntilIcmpObservation(fromNodeId, observationCount, identifier, sequenceNumber);
    const newObservations = (this.stateValue.icmpObservationsByNodeId.get(fromNodeId) ?? []).slice(observationCount);
    const observation = newObservations.findLast(
      (candidate) => candidate.message.identifier === identifier && candidate.message.sequenceNumber === sequenceNumber,
    );
    if (observation !== undefined) {
      switch (observation.message.kind) {
        case 'echoReply':
          return { type: 'delivered', packetIdentity: packet.identity, nodeId: observation.nodeId };
        case 'destinationNetworkUnreachable':
        case 'destinationHostUnreachable':
        case 'timeExceeded':
          return {
            type: 'icmpError',
            packetIdentity: packet.identity,
            nodeId: observation.nodeId,
            kind: observation.message.kind,
          };
        case 'echoRequest':
          break;
      }
    }
    return result;
  }

  /** `traceroute`: echoes with TTL 1, 2, … until one is answered. */
  traceIcmpEcho(
    fromNodeId: Id,
    targetIPAddress: string,
    options: { maximumTimeToLive?: number; identifier?: number } = {},
  ): IcmpObservation[] {
    const maximumTimeToLive = options.maximumTimeToLive ?? 64;
    const identifier = options.identifier ?? 1;
    const observations: IcmpObservation[] = [];
    for (let ttl = 1; ttl <= maximumTimeToLive; ttl += 1) {
      const previousCount = this.stateValue.icmpObservationsByNodeId.get(fromNodeId)?.length ?? 0;
      this.sendIcmpEcho(fromNodeId, targetIPAddress, { timeToLive: ttl, identifier, sequenceNumber: ttl });
      const newItems = (this.stateValue.icmpObservationsByNodeId.get(fromNodeId) ?? []).slice(previousCount);
      const observation = newItems.at(-1);
      if (observation === undefined) continue;
      observations.push(observation);
      if (observation.message.kind === 'echoReply') break;
    }
    return observations;
  }

  /** The nodes a packet passed, in the order it first reached them. */
  tracedNodePath(packetIdentity: number): Id[] {
    const result: Id[] = [];
    for (const trace of this.stateValue.packetTraces) {
      if (trace.packetIdentity !== packetIdentity || result.includes(trace.nodeId)) continue;
      result.push(trace.nodeId);
    }
    return result;
  }

  private sendIPv4PacketWithOptions(
    fromNodeId: Id,
    packet: IPv4Packet,
    preferredInterfaceId: Id | undefined,
    allowIcmpErrorGeneration: boolean,
    operation: TraceOperation,
  ): IPv4DeliveryResult {
    const route = this.routeForPacket(fromNodeId, packet.receiverIPAddress, preferredInterfaceId);
    switch (route.type) {
      case 'local': {
        const networkInterface = route.interface ?? this.networkInterfaces(fromNodeId)[0];
        if (networkInterface === undefined) return { type: 'dropped', packetIdentity: packet.identity, nodeId: fromNodeId };
        this.receiveIPv4Packet(packet, undefined, fromNodeId, networkInterface);
        return { type: 'delivered', packetIdentity: packet.identity, nodeId: fromNodeId };
      }

      case 'broadcast': {
        const interfaces = this.networkInterfaces(fromNodeId);
        if (interfaces.length === 0) return { type: 'dropped', packetIdentity: packet.identity, nodeId: fromNodeId };
        const broadcastPacket: IPv4Packet = { ...packet, timeToLive: 1 };
        for (const networkInterface of interfaces) {
          const frame: EthernetFrame = {
            identity: this.allocateFrameIdentity(),
            sourceMacAddress: networkInterface.macAddress,
            destinationMacAddress: ETHERNET_BROADCAST_MAC_ADDRESS,
            payload: { kind: 'ipv4', packet: broadcastPacket },
          };
          this.recordIPv4Send(broadcastPacket, frame, fromNodeId, networkInterface.portId, operation);
          this.sendEthernetFrame(fromNodeId, networkInterface.portId, frame);
        }
        return { type: 'delivered', packetIdentity: packet.identity, nodeId: fromNodeId };
      }

      case 'egress': {
        const destinationMacAddress = this.resolveMacAddress(fromNodeId, route.nextHop, {
          preferredInterfaceId: route.interface.portId,
          maxRetries: 2,
        });
        if (destinationMacAddress === undefined) {
          if (this.isProcessingScheduledEvents && this.hasConfiguredInterface(route.nextHop)) {
            this.enqueueIPv4TransmissionAwaitingArp(fromNodeId, route.nextHop, packet, route.interface, operation);
            return { type: 'delivered', packetIdentity: packet.identity, nodeId: fromNodeId };
          }
          if (allowIcmpErrorGeneration) {
            this.observeLocalIcmpError(fromNodeId, route.interface.portId, 'destinationHostUnreachable', packet);
            return {
              type: 'icmpError',
              packetIdentity: packet.identity,
              nodeId: fromNodeId,
              kind: 'destinationHostUnreachable',
            };
          }
          return { type: 'dropped', packetIdentity: packet.identity, nodeId: fromNodeId };
        }
        this.transmitIPv4Packet(fromNodeId, packet, route.interface, destinationMacAddress, operation);
        return { type: 'delivered', packetIdentity: packet.identity, nodeId: fromNodeId };
      }

      case 'unavailable':
        if (allowIcmpErrorGeneration) {
          this.observeLocalIcmpError(fromNodeId, preferredInterfaceId, 'destinationNetworkUnreachable', packet);
          return {
            type: 'icmpError',
            packetIdentity: packet.identity,
            nodeId: fromNodeId,
            kind: 'destinationNetworkUnreachable',
          };
        }
        return { type: 'dropped', packetIdentity: packet.identity, nodeId: fromNodeId };
    }
  }

  private hasConfiguredInterface(ipAddress: string): boolean {
    return this.stateValue.topologySnapshot.nodes.some((node) =>
      this.networkInterfaces(node.id).some((candidate) => candidate.ipAddress === ipAddress),
    );
  }

  private enqueueIPv4TransmissionAwaitingArp(
    fromNodeId: Id,
    nextHop: string,
    packet: IPv4Packet,
    networkInterface: NetworkInterface,
    operation: TraceOperation,
  ): void {
    const key = arpKey(fromNodeId, nextHop);
    const transmission: PendingIPv4Transmission = { packet, interface: networkInterface, operation };
    const pending = this.pendingIPv4TransmissionsByArpKey.get(key);
    if (pending?.some((candidate) => deepEqual(candidate, transmission)) === true) return;
    getOrCreate(this.pendingIPv4TransmissionsByArpKey, key, () => []).push(transmission);
    this.recordTrace({
      packetIdentity: packet.identity,
      nodeId: fromNodeId,
      interfaceId: networkInterface.portId,
      direction: 'outbound',
      layer: 'network',
      operation: 'created',
      beforeHeaders: ipv4Headers(packet),
      detail: `waiting for ARP resolution of ${nextHop}`,
    });
  }

  private flushIPv4TransmissionsAwaitingArp(nodeId: Id, ipAddress: string, macAddress: string): void {
    const key = arpKey(nodeId, ipAddress);
    const transmissions = this.pendingIPv4TransmissionsByArpKey.get(key);
    if (transmissions === undefined) return;
    this.pendingIPv4TransmissionsByArpKey.delete(key);
    for (const transmission of transmissions) {
      this.transmitIPv4Packet(nodeId, transmission.packet, transmission.interface, macAddress, transmission.operation);
    }
  }

  private transmitIPv4Packet(
    fromNodeId: Id,
    packet: IPv4Packet,
    networkInterface: NetworkInterface,
    destinationMacAddress: string,
    operation: TraceOperation,
  ): void {
    const frame: EthernetFrame = {
      identity: this.allocateFrameIdentity(),
      sourceMacAddress: networkInterface.macAddress,
      destinationMacAddress,
      payload: { kind: 'ipv4', packet },
    };
    this.recordIPv4Send(packet, frame, fromNodeId, networkInterface.portId, operation);
    this.sendEthernetFrame(fromNodeId, networkInterface.portId, frame);
  }

  private receiveIPv4Packet(
    packet: IPv4Packet,
    frameIdentity: number | undefined,
    nodeId: Id,
    networkInterface: NetworkInterface,
  ): void {
    this.recordTrace({
      frameIdentity,
      packetIdentity: packet.identity,
      nodeId,
      interfaceId: networkInterface.portId,
      direction: 'inbound',
      layer: 'network',
      operation: 'received',
      beforeHeaders: ipv4Headers(packet),
    });
    const node = this.nodeSnapshot(nodeId);
    if (node === undefined) return;

    // Swift: the gateway branch (WAN/LAN, firewall, NAT rewrite) comes here.
    if (node.kind === 'gateway') throw new NotPortedError('gateway NAT');
    if (node.kind === 'router') {
      const decision = this.evaluateFirewall(packet, nodeId, networkInterface.portId, frameIdentity);
      if (!decision.accepted) return;
    }
    const packetForProcessing = packet;

    const localAddresses = new Set(this.networkInterfaces(nodeId).map((candidate) => candidate.ipAddress));
    if (
      localAddresses.has(packetForProcessing.receiverIPAddress) ||
      packetForProcessing.receiverIPAddress === LIMITED_BROADCAST_IP_ADDRESS
    ) {
      if (
        isPcClassEndpoint(node.kind) &&
        this.stateValue.topologySnapshot.firewallConfigurationsByNodeId.has(nodeId)
      ) {
        const decision = this.evaluateFirewall(packetForProcessing, nodeId, networkInterface.portId, frameIdentity);
        if (!decision.accepted) return;
      }
      this.deliverIPv4Locally(packetForProcessing, nodeId, networkInterface);
      return;
    }
    if (node.kind !== 'router') {
      this.recordTrace({
        frameIdentity,
        packetIdentity: packetForProcessing.identity,
        nodeId,
        interfaceId: networkInterface.portId,
        direction: 'inbound',
        layer: 'network',
        operation: 'dropped',
        beforeHeaders: ipv4Headers(packetForProcessing),
        detail: 'IPv4 forwarding disabled',
      });
      return;
    }
    if (packetForProcessing.timeToLive <= 1) {
      this.emitIcmpError(nodeId, networkInterface, 'timeExceeded', packet);
      return;
    }

    const forwarded = forwardingClone(packetForProcessing);
    this.recordTrace({
      frameIdentity,
      packetIdentity: forwarded.identity,
      nodeId,
      interfaceId: networkInterface.portId,
      direction: 'outbound',
      layer: 'network',
      operation: 'forwarded',
      beforeHeaders: ipv4Headers(packetForProcessing),
      afterHeaders: ipv4Headers(forwarded),
      detail: 'TTL decremented',
    });
    const result = this.sendIPv4PacketWithOptions(nodeId, forwarded, undefined, false, 'forwarded');
    if (result.type === 'dropped') {
      const route = this.routeForPacket(nodeId, packetForProcessing.receiverIPAddress);
      this.emitIcmpError(
        nodeId,
        networkInterface,
        route.type === 'unavailable' ? 'destinationNetworkUnreachable' : 'destinationHostUnreachable',
        packet,
      );
    }
  }

  private deliverIPv4Locally(packet: IPv4Packet, nodeId: Id, networkInterface: NetworkInterface): void {
    const payload = packet.payload;
    switch (payload.kind) {
      case 'icmp': {
        const message = payload.message;
        switch (message.kind) {
          case 'echoRequest': {
            if (packet.receiverIPAddress === LIMITED_BROADCAST_IP_ADDRESS && packet.timeToLive !== 1) return;
            const reply: IPv4Packet = {
              identity: this.allocatePacketIdentity(),
              senderIPAddress: networkInterface.ipAddress,
              receiverIPAddress: packet.senderIPAddress,
              timeToLive: 64,
              protocol: 'icmp',
              payload: {
                kind: 'icmp',
                message: icmpMessage('echoReply', {
                  identifier: message.identifier,
                  sequenceNumber: message.sequenceNumber,
                  data: message.data,
                }),
              },
            };
            this.recordTrace({
              packetIdentity: reply.identity,
              nodeId,
              interfaceId: networkInterface.portId,
              direction: 'outbound',
              layer: 'network',
              operation: 'created',
              afterHeaders: ipv4Headers(reply),
              detail: 'ICMP echo reply',
            });
            this.sendIPv4PacketWithOptions(nodeId, reply, undefined, false, 'sent');
            return;
          }
          case 'echoReply':
          case 'destinationNetworkUnreachable':
          case 'destinationHostUnreachable':
          case 'timeExceeded':
            getOrCreate(this.stateValue.icmpObservationsByNodeId, nodeId, () => []).push({
              nodeId,
              interfaceId: networkInterface.portId,
              packet,
              message,
            });
            this.recordTrace({
              packetIdentity: packet.identity,
              nodeId,
              interfaceId: networkInterface.portId,
              direction: 'local',
              layer: 'transport',
              operation: 'accepted',
              beforeHeaders: icmpHeaders(message),
              detail: 'ICMP observation queued',
            });
            return;
        }
        return;
      }
      case 'udp':
        getOrCreate(this.stateValue.deliveredIPv4PacketsByNodeId, nodeId, () => []).push({
          nodeId,
          interfaceId: networkInterface.portId,
          packet,
        });
        this.deliverUdp(packet, payload.datagram, nodeId, networkInterface);
        return;
      case 'tcp':
        getOrCreate(this.stateValue.deliveredIPv4PacketsByNodeId, nodeId, () => []).push({
          nodeId,
          interfaceId: networkInterface.portId,
          packet,
        });
        throw new NotPortedError('TCP delivery');
    }
  }

  private emitIcmpError(
    fromNodeId: Id,
    incomingInterface: NetworkInterface,
    kind: IcmpMessageKind,
    originalPacket: IPv4Packet,
  ): void {
    if (
      originalPacket.senderIPAddress === UNSPECIFIED_IP_ADDRESS ||
      originalPacket.senderIPAddress === LIMITED_BROADCAST_IP_ADDRESS
    ) {
      return;
    }
    const errorPacket: IPv4Packet = {
      identity: this.allocatePacketIdentity(),
      senderIPAddress: incomingInterface.ipAddress,
      receiverIPAddress: originalPacket.senderIPAddress,
      timeToLive: 64,
      protocol: 'icmp',
      payload: {
        kind: 'icmp',
        message: icmpMessage(kind, {
          identifier: icmpIdentifier(originalPacket),
          sequenceNumber: icmpSequenceNumber(originalPacket),
          embeddedOriginalPacket: embeddedOriginal(originalPacket),
        }),
      },
    };
    this.recordTrace({
      packetIdentity: errorPacket.identity,
      nodeId: fromNodeId,
      interfaceId: incomingInterface.portId,
      direction: 'outbound',
      layer: 'network',
      operation: 'created',
      afterHeaders: ipv4Headers(errorPacket),
      detail: `ICMP ${kind}`,
    });
    this.sendIPv4PacketWithOptions(fromNodeId, errorPacket, undefined, false, 'sent');
  }

  private observeLocalIcmpError(
    nodeId: Id,
    interfaceId: Id | undefined,
    kind: IcmpMessageKind,
    originalPacket: IPv4Packet,
  ): void {
    const message = icmpMessage(kind, {
      identifier: icmpIdentifier(originalPacket),
      sequenceNumber: icmpSequenceNumber(originalPacket),
      embeddedOriginalPacket: embeddedOriginal(originalPacket),
    });
    const packet: IPv4Packet = {
      identity: this.allocatePacketIdentity(),
      senderIPAddress: this.networkInterfaces(nodeId)[0]?.ipAddress ?? UNSPECIFIED_IP_ADDRESS,
      receiverIPAddress: originalPacket.senderIPAddress,
      timeToLive: 64,
      protocol: 'icmp',
      payload: { kind: 'icmp', message },
    };
    getOrCreate(this.stateValue.icmpObservationsByNodeId, nodeId, () => []).push({
      nodeId,
      ...(interfaceId === undefined ? {} : { interfaceId }),
      packet,
      message,
    });
    this.recordTrace({
      packetIdentity: packet.identity,
      nodeId,
      interfaceId,
      direction: 'local',
      layer: 'network',
      operation: 'created',
      afterHeaders: ipv4Headers(packet),
      detail: `ICMP ${kind}`,
    });
  }

  // ── Routing ──────────────────────────────────────────────────────────────

  private routeForPacket(nodeId: Id, targetIPAddress: string, preferredInterfaceId?: Id): PacketRoute {
    const interfaces = this.networkInterfaces(nodeId);
    if (targetIPAddress === LIMITED_BROADCAST_IP_ADDRESS) return { type: 'broadcast' };
    if (targetIPAddress === LOCALHOST_IP_ADDRESS) return { type: 'local', interface: interfaces[0] };
    const local = interfaces.find((candidate) => candidate.ipAddress === targetIPAddress);
    if (local !== undefined) return { type: 'local', interface: local };
    if (this.isRipEnabledRouter(nodeId)) throw new NotPortedError('RIP routing');
    if (preferredInterfaceId !== undefined) {
      const preferred = interfaces.find((candidate) => candidate.portId === preferredInterfaceId);
      if (preferred !== undefined && sameSubnet(preferred.ipAddress, targetIPAddress, preferred.subnetMask)) {
        return { type: 'egress', interface: preferred, nextHop: targetIPAddress };
      }
    }

    const snapshot = this.stateValue.topologySnapshot;
    const rows = routeTableRows(
      interfaces.map((candidate) => ({ ipAddress: candidate.ipAddress, subnetMask: candidate.subnetMask })),
      snapshot.manualRoutesByNodeId.get(nodeId) ?? [],
      snapshot.deviceConfigurations.get(nodeId)?.defaultGateway,
    );
    const target = parseIPv4(targetIPAddress);
    if (target === undefined) return { type: 'unavailable' };
    let selected: RouteRow | undefined;
    let selectedMask: number | undefined;
    for (const row of rows) {
      const destination = parseIPv4(row.destinationNetwork);
      const mask = parseIPv4(row.subnetMask);
      if (destination === undefined || mask === undefined || destination !== maskAddress(target, mask)) continue;
      if (selectedMask !== undefined && mask <= selectedMask) continue;
      selected = row;
      selectedMask = mask;
    }
    if (selected === undefined) return { type: 'unavailable' };
    if (selected.interfaceIPAddress === LOCALHOST_IP_ADDRESS) {
      return {
        type: 'local',
        interface: interfaces.find((candidate) => candidate.ipAddress === targetIPAddress) ?? interfaces[0],
      };
    }
    const egress = interfaces.find((candidate) => candidate.ipAddress === selected.interfaceIPAddress);
    if (egress === undefined) return { type: 'unavailable' };
    const nextHop = sameSubnet(egress.ipAddress, targetIPAddress, egress.subnetMask)
      ? targetIPAddress
      : selected.nextHop;
    return { type: 'egress', interface: egress, nextHop };
  }

  private recordIPv4Send(
    packet: IPv4Packet,
    frame: EthernetFrame,
    nodeId: Id,
    interfaceId: Id,
    operation: TraceOperation,
  ): void {
    this.recordTrace({
      frameIdentity: frame.identity,
      packetIdentity: packet.identity,
      nodeId,
      interfaceId,
      direction: 'outbound',
      layer: 'network',
      operation,
      afterHeaders: ipv4Headers(packet),
    });
    this.recordTrace({
      frameIdentity: frame.identity,
      packetIdentity: packet.identity,
      nodeId,
      interfaceId,
      direction: 'outbound',
      layer: 'dataLink',
      operation: 'created',
      afterHeaders: ethernetHeaders(frame),
    });
  }

  // ── Firewall ─────────────────────────────────────────────────────────────

  setFirewallConfiguration(nodeId: Id, configuration: FirewallConfiguration): void {
    const configurations = new Map(this.stateValue.topologySnapshot.firewallConfigurationsByNodeId);
    configurations.set(nodeId, configuration);
    this.stateValue.topologySnapshot = withSnapshot(this.stateValue.topologySnapshot, {
      firewallConfigurationsByNodeId: configurations,
    });
  }

  /**
   * Java Firewall: inactive accepts; ICMP obeys only the general setting;
   * TCP (optionally only opening SYNs) and UDP go through the ordered rules,
   * first match wins; otherwise the default policy. Every decision is
   * recorded, including "firewall inactive".
   */
  evaluateFirewall(packet: IPv4Packet, nodeId: Id, incomingInterfaceId?: Id, frameIdentity?: number): FirewallDecision {
    const configuration =
      this.stateValue.topologySnapshot.firewallConfigurationsByNodeId.get(nodeId) ?? firewallConfiguration();
    const decide = (accepted: boolean, ruleIndex: number | undefined, detail: string): FirewallDecision =>
      this.recordFirewallDecision(packet, frameIdentity, nodeId, incomingInterfaceId, accepted, ruleIndex, detail);

    if (!configuration.isActive) return decide(true, undefined, 'firewall inactive');

    if (packet.protocol === 'icmp') {
      return decide(
        !configuration.dropIcmp,
        undefined,
        configuration.dropIcmp ? 'ICMP blocked by general setting' : 'ICMP bypasses ordered rules',
      );
    }

    const payload = packet.payload;
    switch (payload.kind) {
      case 'tcp': {
        const flags = payload.segment.flags;
        const isOpeningSyn = (flags & TCP_FLAG.synchronize) !== 0 && (flags & TCP_FLAG.acknowledgement) === 0;
        if (configuration.filterSynSegmentsOnly && !isOpeningSyn) {
          return decide(true, undefined, 'established TCP traffic bypasses SYN-only filtering');
        }
        for (const [index, rule] of configuration.rules.entries()) {
          if (!firewallProtocolMatches(packet.protocol, rule)) continue;
          if (
            !this.firewallEndpointsMatch(
              packet.senderIPAddress,
              packet.receiverIPAddress,
              payload.segment.destinationPort,
              rule,
              nodeId,
            )
          ) {
            continue;
          }
          return decide(rule.action === 'accept', index, `TCP matched rule #${index + 1}`);
        }
        break;
      }
      case 'udp': {
        if (!configuration.filterUdp) return decide(true, undefined, 'UDP filtering disabled');
        const datagram = payload.datagram;
        for (const [index, rule] of configuration.rules.entries()) {
          if (!firewallProtocolMatches(packet.protocol, rule)) continue;
          const requestMatches = this.firewallEndpointsMatch(
            packet.senderIPAddress,
            packet.receiverIPAddress,
            datagram.destinationPort,
            rule,
            nodeId,
          );
          const responseMatches =
            rule.port !== ALL_PORTS &&
            this.firewallEndpointsMatch(
              packet.receiverIPAddress,
              packet.senderIPAddress,
              datagram.sourcePort,
              rule,
              nodeId,
            );
          if (!requestMatches && !responseMatches) continue;
          return decide(rule.action === 'accept', index, `UDP matched rule #${index + 1}`);
        }
        break;
      }
      case 'icmp':
        break;
    }

    return decide(configuration.defaultPolicy === 'accept', undefined, 'firewall default policy');
  }

  private recordFirewallDecision(
    packet: IPv4Packet,
    frameIdentity: number | undefined,
    nodeId: Id,
    interfaceId: Id | undefined,
    accepted: boolean,
    ruleIndex: number | undefined,
    detail: string,
  ): FirewallDecision {
    const decision: FirewallDecision = {
      packetIdentity: packet.identity,
      nodeId,
      accepted,
      ...(ruleIndex === undefined ? {} : { ruleIndex }),
    };
    this.stateValue.firewallDecisions.push(decision);
    this.recordTrace({
      frameIdentity,
      packetIdentity: packet.identity,
      nodeId,
      interfaceId,
      direction: 'inbound',
      layer: 'network',
      operation: accepted ? 'accepted' : 'dropped',
      beforeHeaders: ipv4Headers(packet),
      detail,
    });
    return decision;
  }

  private firewallEndpointsMatch(
    sourceIPAddress: string,
    destinationIPAddress: string,
    port: number,
    rule: FirewallRule,
    nodeId: Id,
  ): boolean {
    return (
      this.firewallSourceMatches(sourceIPAddress, rule, nodeId) &&
      firewallAddressMatches(destinationIPAddress, rule.destinationIPAddress, rule.destinationSubnetMask) &&
      (rule.port === ALL_PORTS || rule.port === port)
    );
  }

  private firewallSourceMatches(sourceIPAddress: string, rule: FirewallRule, nodeId: Id): boolean {
    if (rule.sourceIPAddress.length === 0) return true;
    if (rule.sourceIPAddress === DIRECTLY_CONNECTED_SOURCE_MARKER) {
      return this.networkInterfaces(nodeId).some((candidate) =>
        sameSubnet(sourceIPAddress, candidate.ipAddress, candidate.subnetMask),
      );
    }
    return firewallAddressMatches(sourceIPAddress, rule.sourceIPAddress, rule.sourceSubnetMask);
  }

  /** Replace the manual routes of a router (or gateway) while the simulation runs. */
  replaceManualRoutes(nodeId: Id, routes: readonly ManualRoute[]): boolean {
    const state = this.stateValue;
    const node = state.topologySnapshot.nodes.find((candidate) => candidate.id === nodeId);
    if (state.phase !== 'running' || node === undefined || (node.kind !== 'router' && node.kind !== 'gateway')) {
      return false;
    }
    const routesByNodeId = new Map(state.topologySnapshot.manualRoutesByNodeId);
    if (routes.length === 0) {
      routesByNodeId.delete(nodeId);
    } else {
      routesByNodeId.set(nodeId, [...routes]);
    }
    state.topologySnapshot = withSnapshot(state.topologySnapshot, { manualRoutesByNodeId: routesByNodeId });
    return true;
  }
}

// ── Helpers ────────────────────────────────────────────────────────────────

export function stableMacAddress(portId: Id): string {
  return stableGeneratedMacAddress(portId);
}

function firewallProtocolMatches(protocol: IPv4Packet['protocol'], rule: FirewallRule): boolean {
  return rule.protocol === 'all' || FIREWALL_PROTOCOL[rule.protocol] === IPV4_PROTOCOL[protocol];
}

function firewallAddressMatches(packetIPAddress: string, configuredIPAddress: string, subnetMask: string): boolean {
  if (configuredIPAddress.length === 0) return true;
  if (subnetMask.length === 0) return false;
  return sameSubnet(packetIPAddress, configuredIPAddress, subnetMask);
}

function arpKey(nodeId: Id, ipAddress: string): string {
  return `${nodeId}|${ipAddress}`;
}

function bestInterface(targetIPAddress: string, interfaces: readonly NetworkInterface[]): NetworkInterface | undefined {
  let selected: NetworkInterface | undefined;
  let selectedMask: number | undefined;
  for (const candidate of interfaces) {
    const mask = parseIPv4(candidate.subnetMask);
    if (!sameSubnet(candidate.ipAddress, targetIPAddress, candidate.subnetMask) || mask === undefined) continue;
    if (selectedMask !== undefined && mask <= selectedMask) continue;
    selected = candidate;
    selectedMask = mask;
  }
  return selected;
}

/** An ICMP error about an ICMP error carries the packet the first one was about. */
function embeddedOriginal(packet: IPv4Packet): IPv4Packet {
  if (packet.payload.kind === 'icmp' && packet.payload.message.embeddedOriginalPacket !== undefined) {
    return packet.payload.message.embeddedOriginalPacket;
  }
  return packet;
}

function icmpIdentifier(packet: IPv4Packet): number {
  return packet.payload.kind === 'icmp' ? packet.payload.message.identifier : 0;
}

function icmpSequenceNumber(packet: IPv4Packet): number {
  return packet.payload.kind === 'icmp' ? packet.payload.message.sequenceNumber : 0;
}

export function ethernetHeaders(frame: EthernetFrame): HeaderField[] {
  return [
    { name: 'sourceMAC', value: frame.sourceMacAddress },
    { name: 'destinationMAC', value: frame.destinationMacAddress },
  ];
}

export function arpHeaders(packet: ArpPacket): HeaderField[] {
  return [
    { name: 'operation', value: packet.operation },
    { name: 'senderMAC', value: packet.senderMacAddress },
    { name: 'senderIP', value: packet.senderIPAddress },
    { name: 'targetMAC', value: packet.targetMacAddress },
    { name: 'targetIP', value: packet.targetIPAddress },
  ];
}

export function ipv4Headers(packet: IPv4Packet): HeaderField[] {
  return [
    { name: 'senderIP', value: packet.senderIPAddress },
    { name: 'receiverIP', value: packet.receiverIPAddress },
    { name: 'ttl', value: String(packet.timeToLive) },
    { name: 'protocol', value: String(IPV4_PROTOCOL[packet.protocol]) },
  ];
}

export function udpHeaders(datagram: UdpDatagram): HeaderField[] {
  return [
    { name: 'sourcePort', value: String(datagram.sourcePort) },
    { name: 'destinationPort', value: String(datagram.destinationPort) },
    { name: 'payloadLength', value: String(datagram.payload.length) },
  ];
}

export function icmpHeaders(message: IcmpMessage): HeaderField[] {
  return [
    { name: 'kind', value: message.kind },
    { name: 'identifier', value: String(message.identifier) },
    { name: 'sequence', value: String(message.sequenceNumber) },
  ];
}
