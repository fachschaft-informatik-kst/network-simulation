// What the Gnutella window shows, as the room keeps it and every client shows
// it (plan §7.3), after GUIApplicationPeerToPeerAnwendungWindow (measured
// with tools/java-oracle's GnutellaWindowRun): its known peers, its search
// results, the files of /peer2peer, and how many peers it keeps at most.

export interface GnutellaView {
  /** The known peers' addresses, in the order they came. */
  readonly peers: readonly string[];
  /** Each result as the table shows it: the address, the file's name, its size (" 8 B", with Java's space). */
  readonly results: readonly (readonly [string, string, string])[];
  /** The files of /peer2peer: name and type. */
  readonly files: readonly (readonly [string, string])[];
  readonly maximumKnownPeers: number;
}
