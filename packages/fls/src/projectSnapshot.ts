// An imported project as the simulation core runs it: its nodes with their
// ports (a port's MAC from the file, else derived from its id), its cables,
// and the configurations the core reads.
//
// Only the cables count: a host's SSID connects nothing at run time, as in
// Java (Swift joins a wireless host to the switch of its SSID; not taken).
// A DNS server runs only when it is switched on (Java: DNSServer.aktiv); an
// echo or web server is there either way, switched on or off (it can be
// switched at run time). The programs read the nodes' files (a web server its
// pages).

import { portSnapshot, topologySnapshot, type DnsServerConfiguration, type EchoServerSnapshot, type Id, type WebServerSnapshot, type TopologySnapshot } from '@mdg-filius/core';
import type { ImportedProject } from './importProject.js';

export function projectSnapshot(project: ImportedProject): TopologySnapshot {
  const dnsServers = new Map<Id, DnsServerConfiguration>();
  for (const [nodeId, configuration] of project.dnsServerConfigurations) {
    if (project.activePrograms.get(nodeId)?.has('dnsServer') === true) dnsServers.set(nodeId, configuration);
  }
  const echoServers = new Map<Id, EchoServerSnapshot>();
  for (const [nodeId, configuration] of project.echoServerConfigurations) {
    echoServers.set(nodeId, { ...configuration, isActive: project.activePrograms.get(nodeId)?.has('echoServer') === true });
  }
  const webServers = new Map<Id, WebServerSnapshot>();
  for (const [nodeId, configuration] of project.webServerConfigurations) {
    webServers.set(nodeId, { ...configuration, isActive: project.activePrograms.get(nodeId)?.has('webServer') === true });
  }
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
    ipForwardingByNodeId: project.ipForwardingByNodeId,
    echoServersByNodeId: echoServers,
    simpleClientsByNodeId: project.simpleClientConfigurations,
    webServersByNodeId: webServers,
    webBrowserNodeIds: webBrowsers,
    fileSystemsByNodeId: project.virtualFileSystems,
  });
}
