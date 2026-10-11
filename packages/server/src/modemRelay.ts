// The relay between modems of different projects on server F
// (FILIUS_MODEM_PLAN, E1–E4): the rooms' threads name their modems of other
// projects when a simulation starts and none when it stops; the relay pairs
// a modem that joins a code with the modem that offers it (the code derived
// from that modem's project and itself, modemCode), and hands each frame to
// the partner's room. One offering modem takes one joining modem, as Java's
// server modem takes one client: the one that came first; another that joins
// the same code stands `taken` until the first leaves.
//
// Each room hears how its modems stand when that changes. Nothing is kept
// beyond the running simulations; a room that ends takes its modems along.

import { modemCode, type EthernetFrame, type RemoteLinkRelay } from '@mdg-filius/core';
import type { RelayState } from '@mdg-filius/sim';

/** A modem in a project's room. */
export interface ModemAddress {
  readonly project: string;
  readonly node: string;
}

export interface ModemRelayOptions {
  /** Tells a room how its modems stand (those that changed). */
  readonly states: (project: string, states: Readonly<Record<string, RelayState>>) => void;
  /** Hands a frame to a modem in its room. */
  readonly frame: (to: ModemAddress, frame: EthernetFrame) => void;
  /** Two modems paired, or parted (for the log). */
  readonly paired?: (offer: ModemAddress, join: ModemAddress, paired: boolean) => void;
}

const keyOf = ({ project, node }: ModemAddress) => `${project}\n${node}`;

interface Registered {
  readonly address: ModemAddress;
  readonly relay: RemoteLinkRelay;
}

export class ModemRelay {
  /** Every registered modem, in the order they came (the first to join a code gets it). */
  private readonly modems = new Map<string, Registered>();
  /** The pairs: an offering modem's key → the joining modem's. */
  private pairs = new Map<string, string>();
  /** Each modem's partner, both ways. */
  private partners = new Map<string, ModemAddress>();
  /** What each room was last told, by modem. */
  private readonly told = new Map<string, RelayState>();

  constructor(private readonly options: ModemRelayOptions) {}

  /** A project's modems of other projects now (none: its simulation stopped or its room ended). */
  setModems(project: string, modems: readonly { readonly node: string; readonly relay: RemoteLinkRelay }[]): void {
    for (const [key, registered] of this.modems) if (registered.address.project === project) this.modems.delete(key);
    for (const { node, relay } of modems) this.modems.set(keyOf({ project, node }), { address: { project, node }, relay });
    for (const key of this.told.keys()) if (!this.modems.has(key)) this.told.delete(key);
    this.pair();
  }

  /** A frame a modem passed on, to its partner; lost when it has none. */
  frame(from: ModemAddress, frame: EthernetFrame): void {
    const partner = this.partners.get(keyOf(from));
    if (partner !== undefined) this.options.frame(partner, frame);
  }

  /** How many modems are registered and how many pairs they make. */
  stats(): { readonly modems: number; readonly pairs: number } {
    return { modems: this.modems.size, pairs: this.pairs.size };
  }

  /**
   * Pairs the modems anew: each offer takes the first modem that joins its
   * code. The map holds them in the order they came (a simulation started
   * anew comes last), so a pair that stands stays: its joining modem came
   * before any other that waits for the code.
   */
  private pair(): void {
    const offers = new Map<string, string>();
    for (const [key, { address, relay }] of this.modems) if (relay.role === 'offer') offers.set(modemCode(address.project, address.node), key);
    const before = this.pairs;
    const pairs = new Map<string, string>();
    for (const [key, { relay }] of this.modems) {
      const offer = relay.role === 'join' ? offers.get(relay.code) : undefined;
      if (offer !== undefined && !pairs.has(offer)) pairs.set(offer, key);
    }
    this.pairs = pairs;
    this.partners = new Map(
      [...pairs].flatMap(([offer, join]) => [
        [offer, addressOf(join)],
        [join, addressOf(offer)],
      ]),
    );
    for (const [offer, join] of before) if (pairs.get(offer) !== join) this.options.paired?.(addressOf(offer), addressOf(join), false);
    for (const [offer, join] of pairs) if (before.get(offer) !== join) this.options.paired?.(addressOf(offer), addressOf(join), true);
    this.tell(offers);
  }

  /** Each room the states of its modems that changed. */
  private tell(offers: ReadonlyMap<string, string>): void {
    const byProject = new Map<string, Record<string, RelayState>>();
    for (const [key, { address, relay }] of this.modems) {
      const state: RelayState = this.partners.has(key) ? 'connected' : relay.role === 'join' && offers.has(relay.code) ? 'taken' : 'waiting';
      if (this.told.get(key) === state) continue;
      this.told.set(key, state);
      const states = byProject.get(address.project) ?? {};
      states[address.node] = state;
      byProject.set(address.project, states);
    }
    for (const [project, states] of byProject) this.options.states(project, states);
  }
}

function addressOf(key: string): ModemAddress {
  const [project, node] = key.split('\n') as [string, string];
  return { project, node };
}
