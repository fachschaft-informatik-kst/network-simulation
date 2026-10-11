// An imported project as the simulation core runs it: its nodes with their
// ports (a port's MAC from the file, else derived from its id), its cables,
// and the configurations the core reads.
//
// Only the cables count: a host's SSID connects nothing at run time, as in
// Java (Swift joins a wireless host to the switch of its SSID; not taken).
// A DNS server runs only when it is switched on (Java: DNSServer.aktiv); an
// echo, web or e-mail server is there either way, switched on or off (it can be
// switched at run time). The programs read the nodes' files (a web server its
// pages); the command line changes them, and as they are the project's own,
// a project saved after the run holds the change, as in Java.
//
// Back the other way: what the simulation changes that Java keeps in the
// project (its objects are the project's), so a project saved after it holds
// it. That is a router's or home router's firewall, set on its page konfig,
// an e-mail server's mailboxes (Java writes them into
// /mailserver/konten.txt at once), and an e-mail program's inbox and sent
// mails.

import { portSnapshot, topologySnapshot, type DnsServerSnapshot, type EchoServerSnapshot, type EmailServerConfiguration, type EmailServerSnapshot, type Id, type WebServerSnapshot, type TopologySnapshot } from '@mdg-filius/core';
import type { ImportedProject } from './importProject.js';

export function projectSnapshot(project: ImportedProject): TopologySnapshot {
  const dnsServers = new Map<Id, DnsServerSnapshot>();
  for (const [nodeId, configuration] of project.dnsServerConfigurations) {
    dnsServers.set(nodeId, { ...configuration, isActive: project.activePrograms.get(nodeId)?.has('dnsServer') === true });
  }
  const echoServers = new Map<Id, EchoServerSnapshot>();
  for (const [nodeId, configuration] of project.echoServerConfigurations) {
    echoServers.set(nodeId, { ...configuration, isActive: project.activePrograms.get(nodeId)?.has('echoServer') === true });
  }
  const webServers = new Map<Id, WebServerSnapshot>();
  for (const [nodeId, configuration] of project.webServerConfigurations) {
    webServers.set(nodeId, { ...configuration, isActive: project.activePrograms.get(nodeId)?.has('webServer') === true });
  }
  const emailServers = new Map<Id, EmailServerSnapshot>();
  for (const [nodeId, configuration] of project.emailServerConfigurations) {
    if (project.installedPrograms.get(nodeId)?.has('emailServer') !== true) continue;
    emailServers.set(nodeId, { domain: configuration.domain, accounts: configuration.accounts, isActive: project.activePrograms.get(nodeId)?.has('emailServer') === true });
  }
  const emailClients = new Map([...project.emailClientConfigurations].filter(([nodeId]) => project.installedPrograms.get(nodeId)?.has('emailClient') === true));
  const gnutella = new Map([...project.gnutellaConfigurations].filter(([nodeId]) => project.installedPrograms.get(nodeId)?.has('gnutella') === true));
  const terminals = new Set([...project.installedPrograms].filter(([, programs]) => programs.has('commandPrompt')).map(([nodeId]) => nodeId));
  const webBrowsers = new Set([...project.installedPrograms].filter(([, programs]) => programs.has('webBrowser')).map(([nodeId]) => nodeId));
  return topologySnapshot({
    nodes: project.graph.nodes.map((node) => ({
      id: node.id,
      kind: node.kind,
      ports: node.ports.map((port) => portSnapshot(port.id, port.label, port.importedMacAddress)),
    })),
    links: project.graph.links,
    deviceConfigurations: project.deviceConfigurations,
    interfaceConfigurations: project.interfaceConfigurations,
    manualRoutesByNodeId: project.manualRoutesByNodeId,
    ripEnabledByNodeId: project.ripEnabledByNodeId,
    dhcpClientConfigurationsByNodeId: project.dhcpClientConfigurations,
    dhcpServerConfigurationsByNodeId: project.dhcpServerConfigurations,
    dnsServerConfigurationsByNodeId: dnsServers,
    firewallConfigurationsByNodeId: project.firewallConfigurationsByNodeId,
    portForwardingRowsByNodeId: project.portForwardingRowsByNodeId,
    switchConfigurationsByNodeId: project.switchConfigurations,
    remoteLinkConfigurationsByNodeId: project.remoteLinkConfigurations,
    ipForwardingByNodeId: project.ipForwardingByNodeId,
    echoServersByNodeId: echoServers,
    simpleClientsByNodeId: project.simpleClientConfigurations,
    webServersByNodeId: webServers,
    webBrowserNodeIds: webBrowsers,
    emailServersByNodeId: emailServers,
    emailClientsByNodeId: emailClients,
    terminalNodeIds: terminals,
    gnutellaByNodeId: gnutella,
    fileSystemsByNodeId: project.virtualFileSystems,
  });
}

/** An e-mail server's settings as a run left them: its domain and accounts, the next message's number after their mails. */
export function emailServerAfterRun(configuration: EmailServerConfiguration, server: EmailServerSnapshot): EmailServerConfiguration {
  const messages = server.accounts.reduce((count, account) => count + account.mailbox.length, 0);
  return { ...configuration, domain: server.domain, accounts: server.accounts, nextMessageID: messages + 1 };
}

/**
 * The project with what the simulation changed that Java keeps, as the run's
 * snapshot holds it: the firewalls, the e-mail servers' domains and
 * mailboxes, and the e-mail programs' accounts, inboxes and sent mails.
 */
export function projectWithSimulationChanges(project: ImportedProject, snapshot: TopologySnapshot): ImportedProject {
  const emailServers = new Map(project.emailServerConfigurations);
  for (const [nodeId, server] of snapshot.emailServersByNodeId) {
    const configuration = emailServers.get(nodeId);
    if (configuration === undefined) continue;
    emailServers.set(nodeId, emailServerAfterRun(configuration, server));
  }
  const emailClients = new Map(project.emailClientConfigurations);
  for (const [nodeId, client] of snapshot.emailClientsByNodeId) {
    if (emailClients.has(nodeId)) emailClients.set(nodeId, client);
  }
  return {
    ...project,
    firewallConfigurationsByNodeId: new Map(snapshot.firewallConfigurationsByNodeId),
    emailServerConfigurations: emailServers,
    emailClientConfigurations: emailClients,
  };
}
