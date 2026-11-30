// What the viewers of a running simulation show, as the room keeps them and
// every client shows them (plan §7.3), after Java's SatViewer and NatViewer
// (measured with tools/java-oracle's ViewersRun): a switch's source address
// table and a home router's NAT table. A time is the simulation's; the
// viewer writes it as a time of day (the `state` message's `clock`).

/** A switch's learned addresses: the address (in capitals: the switch learns it so, as holeSAT writes it), the port's number (from 1), its last update. */
export interface SatView {
  readonly rows: readonly { readonly macAddress: string; readonly port: number; readonly updatedAtMilliseconds: number }[];
}

/** A home router's NAT entries: protocol, WAN port, remote address, LAN address, LAN port in Java's words; the last update, none for the port forwarding's. */
export interface NatView {
  readonly rows: readonly { readonly cells: readonly [string, string, string, string, string]; readonly updatedAtMilliseconds?: number }[];
}
