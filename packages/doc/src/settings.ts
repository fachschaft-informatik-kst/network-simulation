// What the device sheet does to the document: a device's settings changed as
// FILIUS' settings panels change them (JHostKonfiguration,
// JSwitchKonfiguration, JModemKonfiguration, JVermittlungsrechnerKonfiguration
// with its JWeiterleitungsTabelle, JGatewayConfiguration; measured with
// SheetRun), each a transaction with the person's origin, like the design
// tools' commands.
//
// A text field's setter takes the text only when the field's rule does
// (fields.ts) and says so; the device keeps its value otherwise. A host's
// wireless card and a switch's SSID move the wireless connections as Java
// moves them: a host joins the first switch whose SSID it names, a switch
// that changes its SSID loses its wireless hosts.
//
// Not adopted from Java: a host that shows its MAC address as its name takes
// that address as its name as soon as another field is taken (SheetRun's
// flow useMacAsNameThenOff); here the name stays what it was. And Java's
// search for the access point (updateWifiConnection) keeps the last switch
// with the SSID it passes until a device that is neither comes after the
// host — which switch depends on unrelated devices; here it is the first.
// Nor: an interface address that passes the panel's pattern but not
// IP.ipCheck (".0.0.1") becomes null in Java, and a router's panel then
// throws; a table cell Java refuses is stored as null. Here neither is taken.

import * as Y from 'yjs';
import { DEFAULT_REMOTE_LINK_LATENCY_MILLISECONDS, defaultSwitchConfiguration, forwardsIPv4ByDefault, type Id, type ManualRoute, type NodeKind } from '@mdg-filius/core';
import { modemPair } from '@mdg-filius/fls';
import { connect, type ConnectError } from './commands.js';
import { checkField, type CheckedField } from './fields.js';
import { inOrder, ROOTS } from './projectDoc.js';
import { toY } from './values.js';

const nodes = (doc: Y.Doc) => doc.getMap<Y.Map<unknown>>(ROOTS.nodes);
const links = (doc: Y.Doc) => doc.getMap<Y.Map<unknown>>(ROOTS.links);
const settingsOf = (node: Y.Map<unknown>) => node.get('settings') as Y.Map<unknown>;
const kindOf = (node: Y.Map<unknown>) => node.get('kind') as NodeKind;

/** A setting of a device as a map of its fields, made with these fields when the device has none. */
function settingMap(node: Y.Map<unknown>, key: string, fields: Readonly<Record<string, string | number | boolean>>): Y.Map<unknown> {
  const settings = settingsOf(node);
  let map = settings.get(key) as Y.Map<unknown> | undefined;
  if (map === undefined) {
    map = toY(fields) as Y.Map<unknown>;
    settings.set(key, map);
  }
  return map;
}

/** Changes a device in one transaction when the text passes the rule; says what it came to. */
function setChecked(doc: Y.Doc, id: Id, checked: CheckedField, change: (node: Y.Map<unknown>, value: string) => void, origin: unknown): CheckedField {
  const node = nodes(doc).get(id);
  if (node === undefined || 'invalid' in checked) return checked;
  doc.transact(() => change(node, checked.value), origin);
  return checked;
}

export function renameDevice(doc: Y.Doc, id: Id, name: string, origin: unknown): void {
  const node = nodes(doc).get(id);
  if (node !== undefined) doc.transact(() => node.set('name', name), origin);
}

/** What a PC or notebook shows as its name (Host.useIPAsName, useMACAsName): its address, its MAC address, both or its name. */
export function setHostLabels(doc: Y.Doc, id: Id, labels: { readonly ipAddress: boolean; readonly macAddress: boolean }, origin: unknown): void {
  const node = nodes(doc).get(id);
  if (node === undefined) return;
  const policy = labels.ipAddress && labels.macAddress ? 'ipAndMAC' : labels.ipAddress ? 'ipAddress' : labels.macAddress ? 'macAddress' : 'manual';
  doc.transact(() => node.set('labelPolicy', policy), origin);
}

export type HostAddressField = 'ipAddress' | 'subnetMask' | 'defaultGateway' | 'dnsServer';

const ADDRESS_RULES = { ipAddress: 'ipAddress', subnetMask: 'subnetMask', defaultGateway: 'ipAddressOrEmpty', dnsServer: 'ipAddressOrEmpty' } as const;

/** A PC's or notebook's address, mask, gateway or DNS server (Betriebssystem.setzeIPAdresse …). */
export function setHostAddress(doc: Y.Doc, id: Id, field: HostAddressField, text: string, origin: unknown): CheckedField {
  return setChecked(
    doc,
    id,
    checkField(ADDRESS_RULES[field], text),
    (node, value) => settingMap(node, 'device', { ipAddress: '192.168.0.10', subnetMask: '255.255.255.0', defaultGateway: '', dnsServer: '' }).set(field, value),
    origin,
  );
}

/** IP forwarding, kept only where it differs from the kind's (as the project keeps it). */
export function setIpForwarding(doc: Y.Doc, id: Id, on: boolean, origin: unknown): void {
  const node = nodes(doc).get(id);
  if (node === undefined) return;
  doc.transact(() => {
    if (on === forwardsIPv4ByDefault(kindOf(node))) settingsOf(node).delete('ipForwarding');
    else settingsOf(node).set('ipForwarding', on);
  }, origin);
}

/**
 * DHCP for the configuration. On a PC or notebook it stops the device's own
 * DHCP server (JHostKonfiguration.aenderungenAnnehmen); a home router's
 * panel (its WAN card) leaves its server running, as Java does.
 */
export function setDhcpClient(doc: Y.Doc, id: Id, on: boolean, origin: unknown): void {
  const node = nodes(doc).get(id);
  if (node === undefined) return;
  doc.transact(() => {
    if (!on) {
      settingsOf(node).delete('dhcpClient');
      return;
    }
    settingsOf(node).set('dhcpClient', toY({ isEnabled: true }));
    if (kindOf(node) === 'pc' || kindOf(node) === 'notebook') (settingsOf(node).get('dhcpServer') as Y.Map<unknown> | undefined)?.set('isActive', false);
  }, origin);
}

const wirelessOf = (node: Y.Map<unknown>) => (settingsOf(node).get('wireless') as Y.Map<unknown> | undefined)?.get('isEnabled') === true;

/** The cables of a device to a switch: a wireless host's wireless connections. */
function linksToSwitches(doc: Y.Doc, id: Id): string[] {
  return [...links(doc).entries()]
    .filter(([, link]) => {
      const ends = [link.get('sourceNode') as Id, link.get('targetNode') as Id];
      const other = ends[0] === id ? ends[1]! : ends[1] === id ? ends[0]! : undefined;
      const node = other === undefined ? undefined : nodes(doc).get(other);
      return node !== undefined && kindOf(node) === 'networkSwitch';
    })
    .map(([linkId]) => linkId);
}

/** Why a host's card cannot become wireless (Java disables the choice): its cable is plugged. */
export type WirelessError = 'cablePlugged' | ConnectError;

/**
 * A PC's or notebook's card by cable or wireless, and the SSID of the network
 * it joins ('' for none). Java (JHostKonfiguration.updateWifiConnection):
 * when either changes, the host leaves its wireless network, then joins the
 * first switch with that SSID, when it is wireless and names one. A card
 * whose cable is plugged cannot become wireless. The SSID stays when the
 * card goes back to the cable, as Java keeps it.
 */
export function setHostWireless(doc: Y.Doc, id: Id, wireless: boolean, ssid: string, linkId: Id, origin: unknown): { readonly link?: Id } | { readonly error: WirelessError } {
  const node = nodes(doc).get(id);
  if (node === undefined) return { error: 'unknownDevice' };
  const before = settingsOf(node).get('wireless') as Y.Map<unknown> | undefined;
  const wasWireless = wirelessOf(node);
  const plugged = [...links(doc).values()].some((link) => link.get('sourceNode') === id || link.get('targetNode') === id);
  if (wireless && !wasWireless && plugged) return { error: 'cablePlugged' };
  if (wasWireless === wireless && ((before?.get('ssid') as string | undefined) ?? '') === ssid) return {};
  let result: { readonly link?: Id } | { readonly error: WirelessError } = {};
  doc.transact(() => {
    if (wasWireless) for (const each of linksToSwitches(doc, id)) links(doc).delete(each);
    if (!wireless && ssid === '') settingsOf(node).delete('wireless');
    else settingsOf(node).set('wireless', toY({ isEnabled: wireless, ssid }));
    if (!wireless || ssid === '') return;
    const accessPoint = inOrder(nodes(doc)).find(([, candidate]) => kindOf(candidate) === 'networkSwitch' && (settingsOf(candidate).get('switch') as Y.Map<unknown> | undefined)?.get('ssid') === ssid);
    if (accessPoint !== undefined) result = connect(doc, { node: id }, { node: accessPoint[0] }, linkId, origin);
  }, origin);
  return result;
}

const SWITCH_DEFAULTS = (id: Id) => ({ ...defaultSwitchConfiguration(id) });

/** A switch's SSID; a new one drops its wireless hosts (JSwitchKonfiguration.aenderungenAnnehmen). */
export function setSwitchSsid(doc: Y.Doc, id: Id, text: string, origin: unknown): CheckedField {
  return setChecked(
    doc,
    id,
    checkField('ssid', text),
    (node, value) => {
      const setting = settingMap(node, 'switch', SWITCH_DEFAULTS(id));
      if (setting.get('ssid') === value) return;
      setting.set('ssid', value);
      for (const linkId of [...links(doc).keys()]) {
        const link = links(doc).get(linkId)!;
        const ends = [link.get('sourceNode') as Id, link.get('targetNode') as Id];
        const host = ends[0] === id ? ends[1]! : ends[1] === id ? ends[0]! : undefined;
        const other = host === undefined ? undefined : nodes(doc).get(host);
        if (other !== undefined && (kindOf(other) === 'pc' || kindOf(other) === 'notebook') && wirelessOf(other)) links(doc).delete(linkId);
      }
    },
    origin,
  );
}

/** How long a switch keeps a learned MAC address, in seconds as the panel asks for it. */
export function setSwitchRetention(doc: Y.Doc, id: Id, text: string, origin: unknown): CheckedField {
  return setChecked(doc, id, checkField('seconds', text), (node, value) => settingMap(node, 'switch', SWITCH_DEFAULTS(id)).set('retentionTimeMilliseconds', Number(value) * 1000), origin);
}

/** A switch drawn as a cloud (Switch.cloud), kept only when true. */
export function setSwitchCloud(doc: Y.Doc, id: Id, cloud: boolean, origin: unknown): void {
  const node = nodes(doc).get(id);
  if (node === undefined) return;
  doc.transact(() => {
    const setting = settingMap(node, 'switch', SWITCH_DEFAULTS(id));
    if (cloud) setting.set('showsAsCloud', true);
    else setting.delete('showsAsCloud');
  }, origin);
}

/** A modem's port: the pair it belongs to (two modems on one port are a pair, as the export writes them). */
export function setModemPort(doc: Y.Doc, id: Id, text: string, origin: unknown): CheckedField {
  return setChecked(
    doc,
    id,
    checkField('port', text),
    (node, value) =>
      settingMap(node, 'remoteLink', { pairIdentifier: '', latencyMilliseconds: DEFAULT_REMOTE_LINK_LATENCY_MILLISECONDS, isEnabled: true }).set('pairIdentifier', modemPair(Number(value))),
    origin,
  );
}

const portsOf = (node: Y.Map<unknown>) => node.get('ports') as Y.Array<Y.Map<unknown>>;

/**
 * A router's or home router's interface: its address or mask
 * (NetzwerkInterface.setIp, setSubnetzMaske). The device's own settings
 * mirror its first interface, as the project keeps them (the home router's
 * WAN card).
 */
export function setInterfaceAddress(doc: Y.Doc, id: Id, portId: Id, field: 'ipAddress' | 'subnetMask', text: string, origin: unknown): CheckedField {
  const node = nodes(doc).get(id);
  const ports = node === undefined ? [] : portsOf(node).toArray();
  const index = ports.findIndex((port) => port.get('id') === portId);
  if (index < 0) return checkField(field, text);
  return setChecked(
    doc,
    id,
    checkField(field, text),
    (device, value) => {
      const port = ports[index]!;
      let config = port.get('config') as Y.Map<unknown> | undefined;
      if (config === undefined) {
        config = toY({ ipAddress: '192.168.0.10', subnetMask: '255.255.255.0' }) as Y.Map<unknown>;
        port.set('config', config);
      }
      config.set(field, value);
      if (index === 0) (settingsOf(device).get('device') as Y.Map<unknown> | undefined)?.set(field, value);
    },
    origin,
  );
}

/**
 * A router's or home router's standard gateway (setStandardGateway: the
 * gateway of every card), empty for none. A router keeps its own settings
 * only while it has a gateway, as the project keeps them.
 */
export function setRouterGateway(doc: Y.Doc, id: Id, text: string, origin: unknown): CheckedField {
  return setChecked(
    doc,
    id,
    checkField('ipAddressOrEmpty', text),
    (node, value) => {
      const first = portsOf(node).get(0)?.get('config') as Y.Map<unknown> | undefined;
      const device = settingMap(node, 'device', {
        ipAddress: (first?.get('ipAddress') as string | undefined) ?? '',
        subnetMask: (first?.get('subnetMask') as string | undefined) ?? '',
        defaultGateway: '',
        dnsServer: '',
      });
      device.set('defaultGateway', value);
      if (kindOf(node) === 'router' && value === '' && device.get('dnsServer') === '') settingsOf(node).delete('device');
    },
    origin,
  );
}

/** RIP on a router, kept only when on (as the project keeps it). */
export function setRip(doc: Y.Doc, id: Id, on: boolean, origin: unknown): void {
  const node = nodes(doc).get(id);
  if (node === undefined) return;
  doc.transact(() => {
    if (on) settingsOf(node).set('rip', true);
    else settingsOf(node).delete('rip');
  }, origin);
}

/** A column of the forwarding table's manual rows. */
export type RouteColumn = keyof ManualRoute;

export const ROUTE_COLUMNS: readonly RouteColumn[] = ['destinationNetwork', 'subnetMask', 'gateway', 'interfaceIPAddress'];

/** Each column's rule (JWeiterleitungsTabelle: musterIpAdresse, musterSubNetz for the mask). */
const routeRule = (column: RouteColumn) => (column === 'subnetMask' ? 'subnetMask' : 'ipAddress');

function routesOf(node: Y.Map<unknown>): Y.Array<Y.Map<unknown>> {
  let routes = settingsOf(node).get('routes') as Y.Array<Y.Map<unknown>> | undefined;
  if (routes === undefined) {
    routes = new Y.Array<Y.Map<unknown>>();
    settingsOf(node).set('routes', routes);
  }
  return routes;
}

/**
 * A new manual row, taken once all four cells pass (Java keeps a new row in
 * the table until Weiterleitungstabelle.validate takes it); the columns
 * that do not pass otherwise.
 */
export function addRoute(doc: Y.Doc, id: Id, cells: Readonly<Record<RouteColumn, string>>, origin: unknown): { readonly route: ManualRoute } | { readonly invalid: readonly RouteColumn[] } {
  const checked = ROUTE_COLUMNS.map((column) => [column, checkField(routeRule(column), cells[column])] as const);
  const invalid = checked.filter(([, each]) => 'invalid' in each).map(([column]) => column);
  const node = nodes(doc).get(id);
  if (invalid.length > 0 || node === undefined) return { invalid };
  const route = Object.fromEntries(checked.map(([column, each]) => [column, (each as { value: string }).value])) as unknown as ManualRoute;
  doc.transact(() => routesOf(node).push([toY({ ...route }) as Y.Map<unknown>]), origin);
  return { route };
}

/** A cell of a manual row (by its place among the manual rows). */
export function setRouteCell(doc: Y.Doc, id: Id, index: number, column: RouteColumn, text: string, origin: unknown): CheckedField {
  return setChecked(doc, id, checkField(routeRule(column), text), (node, value) => (settingsOf(node).get('routes') as Y.Array<Y.Map<unknown>> | undefined)?.get(index)?.set(column, value), origin);
}

/** Removes a manual row (by its place among the manual rows); the list goes with its last row, as the project keeps it. */
export function removeRoute(doc: Y.Doc, id: Id, index: number, origin: unknown): void {
  const node = nodes(doc).get(id);
  const routes = node === undefined ? undefined : (settingsOf(node).get('routes') as Y.Array<Y.Map<unknown>> | undefined);
  if (node === undefined || routes === undefined || index < 0 || index >= routes.length) return;
  doc.transact(() => {
    routes.delete(index, 1);
    if (routes.length === 0) settingsOf(node).delete('routes');
  }, origin);
}
