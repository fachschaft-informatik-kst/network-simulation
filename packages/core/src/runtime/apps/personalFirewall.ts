// A computer's firewall as its window changes it, after Java's
// GUIApplicationFirewallWindow (measured with tools/java-oracle's
// FirewallWindowRun): a port rule added — the port opened for TCP, UDP or
// both, for all senders or only those of the computer's networks — and a
// rule removed. The three boxes are the configuration's fields; what the
// firewall does with a packet is the engine's (evaluateFirewall), as for a
// router.
//
// Departures from Java (firewallWindow.test.ts names each):
// - a port is 1 to 65535, spaces around it allowed. Java takes any int:
//   -1 opens every port of both protocols (the table shows no port), 0 or
//   70000 make a rule that never matches; and refuses " 80" without a word.

import { DIRECTLY_CONNECTED_SOURCE_MARKER, firewallRule, type FirewallConfiguration, type FirewallProtocol, type FirewallRule } from '../config.js';

/** The protocols of the window's list: TCP, UDP, "*" for both. */
export type PortRuleProtocol = Exclude<FirewallProtocol, 'icmp'>;

/** The port typed, as the window takes it: 1 to 65535; undefined for anything else. */
export function firewallPortOfText(text: string): number | undefined {
  const trimmed = text.trim();
  if (!/^[0-9]+$/.test(trimmed)) return undefined;
  const port = Number(trimmed);
  return port >= 1 && port <= 65_535 ? port : undefined;
}

/** "Hinzufügen" (hinzuRegel): a rule accepting the port, at the end; Java's FirewallRule("", "", "", "", port, protocol, ACCEPT). */
export function withPortRule(configuration: FirewallConfiguration, port: number, protocol: PortRuleProtocol, sameNetworkOnly: boolean): FirewallConfiguration {
  const rule = firewallRule({ port, protocol, action: 'accept', sourceIPAddress: sameNetworkOnly ? DIRECTLY_CONNECTED_SOURCE_MARKER : '' });
  return { ...configuration, rules: [...configuration.rules, rule] };
}

/** "Löschen" (loescheRegel): the rule chosen; undefined when there is none at that row. */
export function withoutRule(configuration: FirewallConfiguration, index: number): FirewallConfiguration | undefined {
  if (!Number.isInteger(index) || index < 0 || index >= configuration.rules.length) return undefined;
  return { ...configuration, rules: configuration.rules.filter((_, each) => each !== index) };
}

/**
 * How the window's table shows a rule: Java's sender column, or none for a
 * rule the window cannot make (one from a file that drops, or names an
 * address; a mask without its address counts for nothing). Java shows such a
 * rule as a port opened for all senders.
 */
export function portRuleSender(rule: FirewallRule): 'all' | 'sameNetwork' | undefined {
  if (rule.action !== 'accept' || rule.destinationIPAddress !== '') return undefined;
  if (rule.sourceIPAddress === '') return 'all';
  return rule.sourceIPAddress === DIRECTLY_CONNECTED_SOURCE_MARKER ? 'sameNetwork' : undefined;
}
