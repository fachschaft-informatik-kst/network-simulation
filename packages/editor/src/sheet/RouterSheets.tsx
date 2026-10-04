// The sheets of a router and a home router, after Java's panels
// (JVermittlungsrechnerKonfiguration, JGatewayConfiguration): tabs for the
// general settings, each card and — on a router — the forwarding table
// (JWeiterleitungsTabelle), greyed out while automatic routing (RIP) runs.
// The card whose tab is open has its cable drawn active, as Java draws it.
// The firewall, the port forwarding, the DHCP server and the router's
// connections open as pages of the sheet (ServicePanels, FirewallPanel,
// ConnectionsPanel).

import { useEffect, useState } from 'react';
import {
  addRoute,
  ROUTE_COLUMNS,
  removeRoute,
  setDhcpClient,
  setInterfaceAddress,
  setRip,
  setRouteCell,
  setRouterGateway,
  type HomeRouterSheet,
  type InterfaceSheet,
  type RouteColumn,
  type RouterSheet,
} from '@mdg-filius/doc';
import { useTranslate } from '../i18n/i18n.js';
import { NameField, type Change } from './NameField.js';
import { RowsEditor } from './RowsEditor.js';
import { SheetTabs, type Tab } from './SheetTabs.js';
import { SheetCheck, SheetField } from './SheetField.js';
import { SheetPanel } from './SheetLock.js';

/** Reports the cable of the card whose tab is open, and none once the sheet goes. */
function useHighlight(link: string | null, onHighlight: (link: string | null) => void): void {
  useEffect(() => {
    onHighlight(link);
  }, [link, onHighlight]);
  useEffect(() => () => onHighlight(null), [onHighlight]);
}

/** A card: what its cable joins, its address and mask, its MAC address. */
function InterfaceFields({ card, change, closed = false }: { readonly card: InterfaceSheet; readonly change: Change; readonly closed?: boolean }) {
  const t = useTranslate();
  const set = (field: 'ipAddress' | 'subnetMask') => (text: string) => change.run(() => setInterfaceAddress(change.doc, change.id, card.portId, field, text, change.origin));
  return (
    <>
      <p className="sheet-connected" data-connected={card.connected === null ? 'false' : 'true'}>
        {card.connected === null ? t('sheet.notConnected') : t('sheet.connectedTo', { device: card.connected.device })}
      </p>
      <SheetField name="ipAddress" label={t('sheet.ipAddress')} value={card.ipAddress} rule="ipAddress" inputMode="decimal" disabled={closed} onCommit={set('ipAddress')} />
      <SheetField name="subnetMask" label={t('sheet.subnetMask')} value={card.subnetMask} rule="subnetMask" inputMode="decimal" disabled={closed} onCommit={set('subnetMask')} />
      <SheetField name="macAddress" label={t('sheet.macAddress')} value={card.macAddress} rule="name" readOnly onCommit={() => ({ invalid: true })} />
    </>
  );
}

function GatewayField({ value, change }: { readonly value: string; readonly change: Change }) {
  const t = useTranslate();
  return (
    <SheetField
      name="gateway"
      label={t('sheet.defaultGateway')}
      value={value}
      rule="ipAddressOrEmpty"
      inputMode="decimal"
      onCommit={(text) => change.run(() => setRouterGateway(change.doc, change.id, text, change.origin))}
    />
  );
}

export function RouterFields({
  sheet,
  change,
  onHighlight,
  onOpen,
}: {
  readonly sheet: RouterSheet;
  readonly change: Change;
  readonly onHighlight: (link: string | null) => void;
  readonly onOpen: (page: 'firewall' | 'connections') => void;
}) {
  const t = useTranslate();
  const [tab, setTab] = useState('general');
  // Java greys the table out while RIP runs; an open table goes back to the general tab, as does the tab of a card removed.
  const gone = tab.startsWith('card-') && Number(tab.slice(5)) >= sheet.interfaces.length;
  const shown = (tab === 'table' && sheet.rip) || gone ? 'general' : tab;
  const card = shown.startsWith('card-') ? sheet.interfaces[Number(shown.slice(5))] : undefined;
  useHighlight(card?.connected?.link ?? null, onHighlight);
  const tabs: Tab[] = [
    { key: 'general', label: t('sheet.general') },
    // Java names a card's tab by its address (updateAttribute), "Netzwerkkarte n" without one.
    ...sheet.interfaces.map((each, index) => ({ key: `card-${index}`, label: each.ipAddress === '' ? t('sheet.nic', { number: index + 1 }) : each.ipAddress })),
    { key: 'table', label: t('sheet.forwardingTable'), disabled: sheet.rip },
  ];
  return (
    <>
      <SheetTabs tabs={tabs} selected={shown} onSelect={setTab} />
      {/* A panel per tab: a text typed on one card is not offered to the next. */}
      <SheetPanel key={shown}>
        {shown === 'general' ? (
          <>
            <NameField name={sheet.name} change={change} />
            <GatewayField value={sheet.gateway} change={change} />
            <SheetCheck name="rip" label={t('sheet.rip')} checked={sheet.rip} onChange={(on) => change.run(() => setRip(change.doc, change.id, on, change.origin))} />
            <SheetCheck name="ipForwarding" label={t('sheet.ipForwarding')} checked={sheet.ipForwarding} disabled onChange={() => undefined} />
            <div className="sheet-buttons">
              <button type="button" onClick={() => onOpen('firewall')}>
                {t('sheet.firewall')}
              </button>
              <button type="button" onClick={() => onOpen('connections')}>
                {t('sheet.connections')}
              </button>
            </div>
          </>
        ) : card !== undefined ? (
          <InterfaceFields card={card} change={change} />
        ) : (
          <RouteTable sheet={sheet} change={change} />
        )}
      </SheetPanel>
    </>
  );
}

export function HomeRouterFields({
  sheet,
  change,
  onHighlight,
  onOpen,
}: {
  readonly sheet: HomeRouterSheet;
  readonly change: Change;
  readonly onHighlight: (link: string | null) => void;
  readonly onOpen: (page: 'dhcp' | 'forwarding' | 'firewall') => void;
}) {
  const t = useTranslate();
  const [tab, setTab] = useState('general');
  const card = tab === 'lan' ? sheet.lan : tab === 'wan' ? sheet.wan : undefined;
  useHighlight(card?.connected?.link ?? null, onHighlight);
  // Java's order: general, LAN, WAN; a card's tab says which and its address.
  const tabs: Tab[] = [
    { key: 'general', label: t('sheet.general') },
    { key: 'lan', label: `LAN: ${sheet.lan.ipAddress}` },
    { key: 'wan', label: `WAN: ${sheet.wan.ipAddress}` },
  ];
  return (
    <>
      <SheetTabs tabs={tabs} selected={tab} onSelect={setTab} />
      <SheetPanel key={tab}>
        {tab === 'general' ? (
          <>
            <NameField name={sheet.name} change={change} />
            <GatewayField value={sheet.gateway} change={change} />
            <SheetCheck name="ipForwarding" label={t('sheet.ipForwarding')} checked={sheet.ipForwarding} disabled onChange={() => undefined} />
            <div className="sheet-buttons">
              <button type="button" onClick={() => onOpen('firewall')}>
                {t('sheet.firewall')}
              </button>
              <button type="button" onClick={() => onOpen('forwarding')}>
                {t('sheet.portForwarding')}
              </button>
            </div>
          </>
        ) : tab === 'lan' ? (
          <>
            <InterfaceFields card={sheet.lan} change={change} />
            <div className="sheet-buttons">
              <button type="button" onClick={() => onOpen('dhcp')}>
                {t('sheet.dhcpServer')}
              </button>
            </div>
          </>
        ) : (
          <>
            {/* DHCP configures the WAN card; its address and mask are closed meanwhile, as in Java. */}
            <InterfaceFields card={sheet.wan} change={change} closed={sheet.dhcpClient} />
            <SheetCheck name="dhcpClient" label={t('sheet.dhcpClient')} checked={sheet.dhcpClient} onChange={(on) => change.run(() => setDhcpClient(change.doc, change.id, on, change.origin))} />
          </>
        )}
      </SheetPanel>
    </>
  );
}

const routeRule = (column: RouteColumn) => (column === 'subnetMask' ? 'subnetMask' : 'ipAddress');
const EMPTY_ROW: Readonly<Record<RouteColumn, string>> = { destinationNetwork: '', subnetMask: '', gateway: '', interfaceIPAddress: '' };

/**
 * The forwarding table: all rows or the manual ones only (Java's "show all
 * entries", on at first); the manual rows are kept with RowsEditor (a new
 * row once all four cells pass, as Java keeps its new row until
 * Weiterleitungstabelle.validate takes it).
 */
function RouteTable({ sheet, change }: { readonly sheet: RouterSheet; readonly change: Change }) {
  const t = useTranslate();
  const [showAll, setShowAll] = useState(true);
  let manual = -1;
  const rows = sheet.table
    .map((row) => ({
      cells: { destinationNetwork: row.destinationNetwork, subnetMask: row.subnetMask, gateway: row.nextHop, interfaceIPAddress: row.interfaceIPAddress },
      index: row.isEditable ? ++manual : null,
    }))
    .filter((row) => showAll || row.index !== null);
  return (
    <>
      <SheetCheck name="showAll" label={t('sheet.showAllEntries')} checked={showAll} onChange={setShowAll} />
      <RowsEditor
        name="route"
        columns={ROUTE_COLUMNS.map((column) => ({ key: column, label: t(`route.${column}`), rule: routeRule(column) }))}
        rows={rows}
        blank={EMPTY_ROW}
        keptCount={sheet.routes.length}
        newLabel={t('sheet.newEntry')}
        removeLabel={t('sheet.deleteEntry')}
        onAdd={(cells) => ({ taken: 'route' in change.run(() => addRoute(change.doc, change.id, cells, change.origin)) })}
        onSetCell={(index, column, text) => change.run(() => setRouteCell(change.doc, change.id, index, column, text, change.origin))}
        onRemove={(index) => change.run(() => removeRoute(change.doc, change.id, index, change.origin))}
      />
    </>
  );
}
