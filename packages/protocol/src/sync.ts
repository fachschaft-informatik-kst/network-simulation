// What F tells an editor about its place in a shared document (/sync, plan
// §5, §8.5) and in its simulation room (/sim, §6.4) besides what they carry
// — the one list both sides import: why a connection is refused, why F lets
// it go, and the message that its access changed while it is connected (a
// project frozen or thawed). /sim says both as a WebSocket's closing: the
// code tells which, the reason is the word.

/** Why F refuses a connection to a project (Hocuspocus' permission-denied, with this as its reason). */
export const SYNC_REFUSALS = [
  /** The name is not a project's id. */
  'notAProject',
  /** No session (no cookie, or it ran out): the dashboard issues a new ticket. */
  'notSignedIn',
  /** A session, but no access to this project (never had one, or it was revoked). */
  'noAccess',
  /** F does not know the project (deleted). */
  'unknownProject',
] as const;
export type SyncRefusal = (typeof SYNC_REFUSALS)[number];

/** Why F closes a connection (Hocuspocus' close, with this as its reason). */
export const SYNC_CLOSINGS = [
  /** The person's access to the project was taken away. */
  'revoked',
  /** The project was deleted. */
  'deleted',
] as const;
export type SyncClosing = (typeof SYNC_CLOSINGS)[number];

/** /sim closed with one of SYNC_REFUSALS as its reason. */
export const SIM_REFUSED_CODE = 4403;
/** /sim closed with one of SYNC_CLOSINGS as its reason. */
export const SIM_CLOSED_CODE = 4410;
/** /sim closed because the room's thread failed: whoever comes back finds a new room, in design mode. */
export const SIM_ROOM_FAILED_CODE = 4500;

export const SYNC_PROTOCOL_VERSION = 1;

/** A stateless message from F: the connection's access now (sent when it changes on a connection that stays). */
export interface AccessMessage {
  readonly v: 1;
  readonly kind: 'access';
  readonly readOnly: boolean;
  /** The project is frozen (its deadline passed): no one writes, whatever their level. */
  readonly frozen: boolean;
  /** Who this is (from the dashboard's ticket), told when the connection comes: the editor shows it to the others (plan §7.4). */
  readonly you?: { readonly user: string; readonly name: string; readonly color: string };
}
