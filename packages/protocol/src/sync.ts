// What F tells an editor about its place in a shared document (/sync, plan
// §5, §8.5) besides the document itself — the one list both sides import:
// why a connection is refused, why F lets it go, and the message that its
// access changed while it is connected (a project frozen or thawed).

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

export const SYNC_PROTOCOL_VERSION = 1;

/** A stateless message from F: the connection's access now (sent when it changes on a connection that stays). */
export interface AccessMessage {
  readonly v: 1;
  readonly kind: 'access';
  readonly readOnly: boolean;
  /** The project is frozen (its deadline passed): no one writes, whatever their level. */
  readonly frozen: boolean;
}
