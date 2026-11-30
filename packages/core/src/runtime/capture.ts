// The packet capture as Java FILIUS keeps it (filius.rahmenprogramm.nachrichten
// .Lauscher, the data exchange window): per network card every frame it sent
// or received, once, with the time; and the frames the packet loss dropped.
//
// Java logs a frame on a card when the card hands it to the cable
// (Ethernet.senden, after the cable is free) and when a frame arrives at the
// card (EthernetThread, or before it the firewall or NAT thread of a router
// or home router) — every frame that arrives, also one addressed to another
// card, also one a firewall then drops. Switches have no cards and log
// nothing. A frame shows on a card at most once (EthernetFrame
// .readByLauscherForMac). The log is not cleared when the simulation stops
// or starts again, only for a new or loaded project and by the user.
//
// Departures from Java: a card's list is kept under its port, not its MAC
// address (Java merges two cards with the same MAC into one list), and it
// keeps at most `maximumFrameCount` frames, dropping the oldest
// `evictionBatchSize` at once (Java keeps all); a frame keeps its number.

import type { Id } from '../ids.js';
import type { EthernetFrame } from './packets.js';

export interface CapturedFrame {
  /** Its row number in the card's list, from 1, kept when older frames are dropped (Java: "Nr."). */
  readonly number: number;
  readonly timeMilliseconds: number;
  readonly frame: EthernetFrame;
}

/** How many frames a list keeps, and how many it drops at once when full. */
export interface CaptureRetentionPolicy {
  readonly maximumFrameCount: number;
  readonly evictionBatchSize: number;
}

export function captureRetentionPolicy(maximumFrameCount: number, evictionBatchSize: number): CaptureRetentionPolicy {
  if (!(maximumFrameCount > 0)) throw new RangeError('Packet capture must keep at least one frame');
  if (!(evictionBatchSize > 0)) throw new RangeError('Packet capture eviction must remove at least one frame');
  if (evictionBatchSize > maximumFrameCount) throw new RangeError('Packet capture eviction cannot exceed the retention limit');
  return { maximumFrameCount, evictionBatchSize };
}

export const PRODUCTION_CAPTURE_RETENTION = captureRetentionPolicy(10_000, 1_000);

class CaptureList {
  readonly frames: CapturedFrame[] = [];
  private readonly identities = new Set<number>();
  private count = 0;

  /** `once`: a frame shows at most once (a card's list; a switch floods one frame onto several cables, each may drop it). */
  constructor(
    private readonly policy: CaptureRetentionPolicy,
    private readonly once: boolean,
  ) {}

  /** Adds the frame unless it shows once only and the list has it already; false then. */
  add(timeMilliseconds: number, frame: EthernetFrame): boolean {
    if (this.once && this.identities.has(frame.identity)) return false;
    if (this.frames.length >= this.policy.maximumFrameCount) {
      for (const evicted of this.frames.splice(0, this.policy.evictionBatchSize)) this.identities.delete(evicted.frame.identity);
    }
    this.count += 1;
    this.frames.push({ number: this.count, timeMilliseconds, frame });
    this.identities.add(frame.identity);
    return true;
  }

  /** A new run numbers its frames from 1 again: the identities of the last run no longer tell a frame apart. */
  forgetIdentities(): void {
    this.identities.clear();
  }

  /** Every frame forgotten, the numbers going on (the dropped frames' list, which keeps no identities). */
  clear(): void {
    this.frames.length = 0;
  }
}

export class PacketCapture {
  private readonly listsByPortId = new Map<Id, CaptureList>();
  private dropped: CaptureList;

  constructor(private readonly policy: CaptureRetentionPolicy = PRODUCTION_CAPTURE_RETENTION) {
    this.dropped = new CaptureList(policy, false);
  }

  /** Logs the frame on the card at `portId`, unless it shows there already. */
  record(portId: Id, timeMilliseconds: number, frame: EthernetFrame): void {
    let list = this.listsByPortId.get(portId);
    if (list === undefined) {
      list = new CaptureList(this.policy, true);
      this.listsByPortId.set(portId, list);
    }
    list.add(timeMilliseconds, frame);
  }

  /** Logs a frame the packet loss dropped on its cable (Lauscher.addDroppedDataUnit). */
  recordDropped(timeMilliseconds: number, frame: EthernetFrame): void {
    this.dropped.add(timeMilliseconds, frame);
  }

  /** The card's frames, oldest first. */
  frames(portId: Id): readonly CapturedFrame[] {
    return this.listsByPortId.get(portId)?.frames ?? [];
  }

  /** The cards that have frames. */
  portIds(): Id[] {
    return [...this.listsByPortId.keys()];
  }

  droppedFrames(): readonly CapturedFrame[] {
    return this.dropped.frames;
  }

  /** The dropped frames forgotten (SimulationControl begins its list anew), their numbers going on. */
  clearDropped(): void {
    this.dropped.clear();
  }

  /** The simulation starts again: the lists stay, frames of the new run are new. */
  beginRun(): void {
    for (const list of this.listsByPortId.values()) list.forgetIdentities();
  }

  /** Empties every list (Lauscher.reset). */
  clear(): void {
    this.listsByPortId.clear();
    this.dropped = new CaptureList(this.policy, false);
  }
}
