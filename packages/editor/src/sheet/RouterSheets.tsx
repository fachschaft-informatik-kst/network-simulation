// The sheets of a router and a home router, after Java's panels
// (JVermittlungsrechnerKonfiguration, JGatewayConfiguration): tabs for the
// general settings, each card and — on a router — the forwarding table
// (JWeiterleitungsTabelle), greyed out while automatic routing (RIP) runs.
// The card whose tab is open has its cable drawn active, as Java draws it.
// The firewall, the port forwarding, the DHCP server and the change of the
// cards follow with their dialogs (F4.5c).

import { useEffect, useState } from 'react';
import {
  addRoute,
  checkField,
  ROUTE_COLUMNS,
  removeRoute,
  setDhcpClient,
  setInterfaceAddress,
  setRip,
  setRouteCell,
  setRouterGateway,
  type CheckedField,
  type HomeRouterSheet,
  type InterfaceSheet,
  type RouteColumn,
  type RouterSheet,
} from '@mdg-filius/doc';
import { useTranslate } from '../i18n/i18n.js';
import { NameField, type Change } from './NameField.js';
import { SheetCheck, SheetField } from './SheetField.js';

interface Tab {
  readonly key: string;
  readonly label: string;
  readonly disabled?: boolean;
}

function SheetTabs({ tabs, selected, onSelect }: { readonly tabs: readonly Tab[]; readonly selected: string; readonly onSelect: (key: string) => void }) {
  return (
    <div role="tablist" className="sheet-tabs">
      {tabs.map((tab) => (
        <button key={tab.key} type="button" role="tab" data-tab={tab.key} aria-selected={tab.key === selected} disabled={tab.disabled === true} onClick={() => onSelect(tab.key)}>
          {tab.label}
        </button>
      ))}
    </div>
  );
}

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

export function RouterFields({ sheet, change, onHighlight }: { readonly sheet: RouterSheet; readonly change: Change; readonly onHighlight: (link: string | null) => void }) {
  const t = useTranslate();
  const [tab, setTab] = useState('general');
  // Java greys the table out while RIP runs; an open table goes back to the general tab.
  const shown = tab === 'table' && sheet.rip ? 'general' : tab;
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
      <div role="tabpanel" key={shown}>
        {shown === 'general' ? (
          <>
            <NameField name={sheet.name} change={change} />
            <GatewayField value={sheet.gateway} change={change} />
            <SheetCheck name="rip" label={t('sheet.rip')} checked={sheet.rip} onChange={(on) => change.run(() => setRip(change.doc, change.id, on, change.origin))} />
            <SheetCheck name="ipForwarding" label={t('sheet.ipForwarding')} checked={sheet.ipForwarding} disabled onChange={() => undefined} />
          </>
        ) : card !== undefined ? (
          <InterfaceFields card={card} change={change} />
        ) : (
          <RouteTable sheet={sheet} change={change} />
        )}
      </div>
    </>
  );
}

export function HomeRouterFields({ sheet, change, onHighlight }: { readonly sheet: HomeRouterSheet; readonly change: Change; readonly onHighlight: (link: string | null) => void }) {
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
      <div role="tabpanel" key={tab}>
        {tab === 'general' ? (
          <>
            <NameField name={sheet.name} change={change} />
            <GatewayField value={sheet.gateway} change={change} />
            <SheetCheck name="ipForwarding" label={t('sheet.ipForwarding')} checked={sheet.ipForwarding} disabled onChange={() => undefined} />
          </>
        ) : tab === 'lan' ? (
          <InterfaceFields card={sheet.lan} change={change} />
        ) : (
          <>
            {/* DHCP configures the WAN card; its address and mask are closed meanwhile, as in Java. */}
            <InterfaceFields card={sheet.wan} change={change} closed={sheet.dhcpClient} />
            <SheetCheck name="dhcpClient" label={t('sheet.dhcpClient')} checked={sheet.dhcpClient} onChange={(on) => change.run(() => setDhcpClient(change.doc, change.id, on, change.origin))} />
          </>
        )}
      </div>
    </>
  );
}

const routeRule = (column: RouteColumn) => (column === 'subnetMask' ? 'subnetMask' : 'ipAddress');
const EMPTY_ROW: Readonly<Record<RouteColumn, string>> = { destinationNetwork: '', subnetMask: '', gateway: '', interfaceIPAddress: '' };

/**
 * The forwarding table: all rows or the manual ones only (Java's "show all
 * entries", on at first), a manual row chosen to edit its cells or remove
 * it, one new row at a time, taken once all four cells pass (as Java keeps
 * its new row until Weiterleitungstabelle.validate takes it).
 */
function RouteTable({ sheet, change }: { readonly sheet: RouterSheet; readonly change: Change }) {
  const t = useTranslate();
  const [showAll, setShowAll] = useState(true);
  const [chosen, setChosen] = useState<number | 'new' | null>(null);
  const [draft, setDraft] = useState<Record<RouteColumn, string>>(EMPTY_ROW);
  let manual = -1;
  const rows = sheet.table.map((row) => ({ row, manual: row.isEditable ? ++manual : null })).filter((each) => showAll || each.manual !== null);
  const editing = typeof chosen === 'number' ? sheet.routes[chosen] : undefined;

  const draftCell =
    (column: RouteColumn) =>
    (text: string): CheckedField => {
      const checked = checkField(routeRule(column), text);
      if ('invalid' in checked) return checked;
      const next = { ...draft, [column]: checked.value };
      setDraft(next);
      if (ROUTE_COLUMNS.every((each) => 'value' in checkField(routeRule(each), next[each]))) {
        const added = change.run(() => addRoute(change.doc, change.id, next, change.origin));
        if ('route' in added) {
          setDraft(EMPTY_ROW);
          setChosen(sheet.routes.length);
        }
      }
      return checked;
    };

  return (
    <>
      <SheetCheck name="showAll" label={t('sheet.showAllEntries')} checked={showAll} onChange={setShowAll} />
      <div className="route-table-frame">
        <table className="route-table">
          <thead>
            <tr>
              {ROUTE_COLUMNS.map((column) => (
                <th key={column} scope="col">
                  {t(`route.${column}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ row, manual: index }, place) => (
              <tr key={place} data-manual={index === null ? undefined : String(index)} aria-selected={index !== null && chosen === index} onClick={index === null ? undefined : () => setChosen(index)}>
                {[row.destinationNetwork, row.subnetMask, row.nextHop, row.interfaceIPAddress].map((cell, column) => (
                  // A manual cell the rule refuses (from a file) is marked, not mended.
                  <td key={column} data-invalid={index !== null && 'invalid' in checkField(routeRule(ROUTE_COLUMNS[column]!), cell) ? 'true' : undefined}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
            {chosen === 'new' ? (
              <tr aria-selected data-new>
                {ROUTE_COLUMNS.map((column) => (
                  <td key={column}>{draft[column]}</td>
                ))}
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <div className="sheet-buttons">
        <button type="button" onClick={() => setChosen('new')}>
          {t('sheet.newEntry')}
        </button>
        <button
          type="button"
          disabled={chosen === null}
          onClick={() => {
            if (chosen === 'new') setDraft(EMPTY_ROW);
            else if (chosen !== null) change.run(() => removeRoute(change.doc, change.id, chosen, change.origin));
            setChosen(null);
          }}
        >
          {t('sheet.deleteEntry')}
        </button>
      </div>
      {chosen === 'new' ? (
        <fieldset className="sheet-group" key="new">
          <p className="sheet-note">{t('sheet.newEntryHint')}</p>
          {ROUTE_COLUMNS.map((column) => (
            <SheetField key={column} name={`route-${column}`} label={t(`route.${column}`)} value={draft[column]} rule={routeRule(column)} inputMode="decimal" unfilled onCommit={draftCell(column)} />
          ))}
        </fieldset>
      ) : editing !== undefined ? (
        <fieldset className="sheet-group" key={`row-${String(chosen)}`}>
          {ROUTE_COLUMNS.map((column) => (
            <SheetField
              key={column}
              name={`route-${column}`}
              label={t(`route.${column}`)}
              value={editing[column]}
              rule={routeRule(column)}
              inputMode="decimal"
              onCommit={(text) => change.run(() => setRouteCell(change.doc, change.id, chosen as number, column, text, change.origin))}
            />
          ))}
        </fieldset>
      ) : null}
    </>
  );
}
