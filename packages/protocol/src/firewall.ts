// What a computer's firewall window shows besides its log, as the room keeps
// it and every client shows it (plan §7.3), after
// GUIApplicationFirewallWindow (measured with tools/java-oracle's
// FirewallWindowRun): its three boxes and the rules of its table. Its log
// comes as the window's lines: the firewall's log entries.

/** A rule as the window's table shows it. */
export interface FirewallViewRule {
  readonly protocol: 'all' | 'tcp' | 'udp' | 'icmp';
  /** The port, or -1 for every port. */
  readonly port: number;
  /** Java's sender column; null for a rule the window cannot make (one from a file that drops, or names an address). */
  readonly sender: 'all' | 'sameNetwork' | null;
  /** The rule whole, as the log names it (FirewallRule.toString). */
  readonly text: string;
}

export interface FirewallView {
  readonly active: boolean;
  /** "Internet Control Message Protocol (Ping etc.) erlauben": the firewall does not drop ICMP. */
  readonly icmpAllowed: boolean;
  readonly filterUdp: boolean;
  readonly rules: readonly FirewallViewRule[];
}
