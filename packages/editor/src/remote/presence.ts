// Who else is in the project (plan §7.4), over Yjs awareness: each editor
// says who it is (F told it, `access.you`), the device it has chosen and the
// windows it has open — nothing else: no pointer (a tablet has none, and on
// a desktop it distracts in class) and nothing that changes without a
// cause, such as a time (Scratch's lesson 1: else a few events a minute
// become a stream). What another editor says is read with care: a state of
// another shape is left out.
//
// A person's name and colour are what their editor says. A pupil who
// changes their own editor could show another name to the others in the
// project; F does not check the awareness (it passes it on as Hocuspocus
// does). They see no more than before by it.

export const PRESENCE_VERSION = 1;

/** Who a person is, as F told their editor. */
export interface PresenceUser {
  readonly id: string;
  readonly name: string;
  /** The dashboard's colour of the person; empty when it has none (colorOf gives one). */
  readonly color: string;
}

/** What an editor tells the others. */
export interface PresenceState {
  readonly v: 1;
  readonly user: PresenceUser;
  /** The device it has chosen. */
  readonly selection: string | null;
  /** The windows it has open (windowKey). */
  readonly windows: readonly string[];
}

export interface Peer {
  readonly clientId: number;
  readonly state: PresenceState;
}

/** A window's key, the same in every editor: a computer's desktop, a switch's or home router's table, the data exchange window. */
export const windowKey = (kind: 'desktop' | 'sat' | 'nat' | 'capture', id = ''): string => (kind === 'capture' ? 'capture' : `${kind}:${id}`);

/** The colours a person without one of the dashboard's gets, by their id (the same in every editor). */
export const PRESENCE_COLORS = ['#d9480f', '#2b8a3e', '#1971c2', '#9c36b5', '#e67700', '#0c8599', '#c2255c', '#5f3dc4'] as const;

export function colorOf(user: PresenceUser): string {
  if (/^#[0-9a-f]{6}$/i.test(user.color)) return user.color;
  let hash = 0;
  for (const character of user.id) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return PRESENCE_COLORS[hash % PRESENCE_COLORS.length]!;
}

const isText = (value: unknown, most = 200): value is string => typeof value === 'string' && value.length <= most;

/** Another editor's state, if it has the shape this one writes. */
export function readPresence(value: unknown): PresenceState | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { v, user, selection, windows } = value as Record<string, unknown>;
  if (v !== PRESENCE_VERSION || typeof user !== 'object' || user === null) return undefined;
  const { id, name, color } = user as Record<string, unknown>;
  if (!isText(id) || id === '' || !isText(name) || !isText(color, 32)) return undefined;
  if (selection !== null && !isText(selection)) return undefined;
  if (!Array.isArray(windows) || windows.length > 100 || !windows.every((each) => isText(each))) return undefined;
  return { v: 1, user: { id, name, color }, selection, windows: windows as string[] };
}

/** The other editors in the project (this one left out), by name. */
export function peersOf(states: ReadonlyMap<number, unknown>, self: number): Peer[] {
  const peers: Peer[] = [];
  for (const [clientId, value] of states) {
    if (clientId === self) continue;
    const state = readPresence(value);
    if (state !== undefined) peers.push({ clientId, state });
  }
  return peers.sort((left, right) => left.state.user.name.localeCompare(right.state.user.name) || left.clientId - right.clientId);
}

/** The people behind the editors, each once (a person with two tabs is one), leaving out `self` (this person in another tab). */
export function peopleOf(peers: readonly Peer[], self?: string): PresenceUser[] {
  const seen = new Map<string, PresenceUser>();
  for (const { state } of peers) if (state.user.id !== self && !seen.has(state.user.id)) seen.set(state.user.id, state.user);
  return [...seen.values()];
}

/** Each device chosen by others: their colours, each person once. */
export function selectionsOf(peers: readonly Peer[]): Map<string, string[]> {
  const chosen = new Map<string, Map<string, string>>();
  for (const { state } of peers) {
    if (state.selection === null) continue;
    const people = chosen.get(state.selection) ?? new Map<string, string>();
    people.set(state.user.id, colorOf(state.user));
    chosen.set(state.selection, people);
  }
  return new Map([...chosen].map(([device, people]) => [device, [...people.values()]]));
}

/** Each window open in other editors: who has it open, each person once. */
export function watchersOf(peers: readonly Peer[]): Map<string, PresenceUser[]> {
  const open = new Map<string, Map<string, PresenceUser>>();
  for (const { state } of peers) {
    for (const key of state.windows) {
      const people = open.get(key) ?? new Map<string, PresenceUser>();
      people.set(state.user.id, state.user);
      open.set(key, people);
    }
  }
  return new Map([...open].map(([key, people]) => [key, [...people.values()]]));
}
