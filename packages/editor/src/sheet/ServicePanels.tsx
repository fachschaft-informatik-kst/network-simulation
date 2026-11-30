// Pages of the device sheet that Java opens as dialogs: a DHCP server's
// settings (JDHCPKonfiguration: base settings, static assignments) and a
// home router's port forwarding (JPortForwardingDialog). Java takes a
// dialog's fields with its OK button; here each field when it is left, as
// on the rest of the sheet.

import { useState } from 'react';
import {
  addDhcpStaticAssignment,
  addPortForwarding,
  PORT_FORWARDING_COLUMNS,
  PORT_FORWARDING_PROTOCOLS,
  removeDhcpStaticAssignment,
  removePortForwarding,
  setDhcpServerAddress,
  setDhcpServerFlag,
  setDhcpStaticCell,
  setPortForwardingCell,
  STATIC_ASSIGNMENT_COLUMNS,
  type DhcpServerField,
  type DhcpServerSheet,
  type HomeRouterSheet,
  type PortForwardingColumn,
  type StaticAssignmentColumn,
} from '@mdg-filius/doc';
import { useTranslate } from '../i18n/i18n.js';
import type { Change } from './NameField.js';
import { RowsEditor, type RowsColumn } from './RowsEditor.js';
import { SheetCheck, SheetField } from './SheetField.js';
import { SheetTabs } from './SheetTabs.js';
import { SheetPanel } from './SheetLock.js';

export function DhcpServerPanel({ server, change }: { readonly server: DhcpServerSheet; readonly change: Change }) {
  const t = useTranslate();
  const [tab, setTab] = useState('basic');
  const address = (field: DhcpServerField) => (text: string) => change.run(() => setDhcpServerAddress(change.doc, change.id, field, text, change.origin));
  const columns: RowsColumn<StaticAssignmentColumn>[] = STATIC_ASSIGNMENT_COLUMNS.map((column) => ({ key: column, label: t(`dhcp.${column}`), rule: column }));
  return (
    <>
      <SheetTabs
        tabs={[
          { key: 'basic', label: t('dhcp.basic') },
          { key: 'static', label: t('dhcp.static') },
        ]}
        selected={tab}
        onSelect={setTab}
        variant="segmented"
      />
      <SheetPanel key={tab}>
        {tab === 'basic' ? (
          <>
            <SheetField name="lowerBound" label={t('dhcp.lowerBound')} value={server.lowerBoundIPAddress} rule="ipAddress" inputMode="decimal" onCommit={address('lowerBoundIPAddress')} />
            <SheetField name="upperBound" label={t('dhcp.upperBound')} value={server.upperBoundIPAddress} rule="ipAddress" inputMode="decimal" onCommit={address('upperBoundIPAddress')} />
            <SheetField name="dhcpSubnetMask" label={t('dhcp.subnetMask')} value={server.subnetMask} rule="name" readOnly onCommit={() => ({ invalid: true })} />
            {/* What the server hands out: shown as Java determines it, open only where the server's own setting counts. */}
            <SheetField
              name="dhcpGateway"
              label={t('dhcp.gateway')}
              value={server.gateway}
              rule="ipAddress"
              inputMode="decimal"
              readOnly={!server.gatewayEditable}
              onCommit={address('gatewayIPAddress')}
            />
            <SheetField
              name="dhcpDnsServer"
              label={t('dhcp.dnsServer')}
              value={server.dnsServer}
              rule="ipAddress"
              inputMode="decimal"
              readOnly={!server.dnsServerEditable}
              onCommit={address('dnsServerIPAddress')}
            />
            {server.ownSettingsOffered ? (
              <>
                <SheetCheck
                  name="ownSettings"
                  label={t('dhcp.ownSettings')}
                  checked={server.useOwnSettings}
                  onChange={(on) => change.run(() => setDhcpServerFlag(change.doc, change.id, 'useOwnSettings', on, change.origin))}
                />
                {/* Java's tooltip; a finger has no hover. */}
                <p className="sheet-note">{t('dhcp.ownSettingsHint')}</p>
              </>
            ) : null}
            <SheetCheck
              name="dhcpActive"
              label={t('dhcp.active')}
              checked={server.isActive}
              onChange={(on) => change.run(() => setDhcpServerFlag(change.doc, change.id, 'isActive', on, change.origin))}
            />
          </>
        ) : (
          <RowsEditor
            name="static"
            columns={columns}
            rows={server.staticAssignments.map((cells, index) => ({ cells, index }))}
            blank={{ macAddress: '', ipAddress: '' }}
            keptCount={server.staticAssignments.length}
            newLabel={t('dhcp.add')}
            removeLabel={t('dhcp.remove')}
            onAdd={(cells) => {
              const result = change.run(() => addDhcpStaticAssignment(change.doc, change.id, cells, crypto.randomUUID(), change.origin));
              return 'assignment' in result ? { taken: true } : { taken: false, ...('error' in result ? { message: t('dhcp.macTaken') } : {}) };
            }}
            onSetCell={(index, column, text) => change.run(() => setDhcpStaticCell(change.doc, change.id, index, column, text, change.origin))}
            onRemove={(index) => change.run(() => removeDhcpStaticAssignment(change.doc, change.id, index, change.origin))}
          />
        )}
      </SheetPanel>
    </>
  );
}

const FORWARDING_RULES = { protocolValue: undefined, publicPortValue: 'port', lanIPAddress: 'ipAddress', lanPortValue: 'port' } as const;

/** A home router's port forwarding; a row Java's firmware would not forward (from a file) is marked. */
export function PortForwardingPanel({ sheet, change }: { readonly sheet: HomeRouterSheet; readonly change: Change }) {
  const t = useTranslate();
  const columns: RowsColumn<PortForwardingColumn>[] = PORT_FORWARDING_COLUMNS.map((column) =>
    column === 'protocolValue'
      ? { key: column, label: t(`forwarding.${column}`), options: PORT_FORWARDING_PROTOCOLS }
      : { key: column, label: t(`forwarding.${column}`), rule: FORWARDING_RULES[column] },
  );
  return (
    <RowsEditor
      name="forwarding"
      columns={columns}
      rows={sheet.portForwarding.map(({ forwarded, ...cells }, index) => ({ cells, index, marked: !forwarded }))}
      blank={{ protocolValue: 'TCP', publicPortValue: '', lanIPAddress: '', lanPortValue: '' }}
      keptCount={sheet.portForwarding.length}
      newLabel={t('sheet.newEntry')}
      removeLabel={t('sheet.deleteEntry')}
      onAdd={(cells) => ({ taken: 'row' in change.run(() => addPortForwarding(change.doc, change.id, cells, change.origin)) })}
      onSetCell={(index, column, text) => change.run(() => setPortForwardingCell(change.doc, change.id, index, column, text, change.origin))}
      onRemove={(index) => change.run(() => removePortForwarding(change.doc, change.id, index, change.origin))}
    />
  );
}
