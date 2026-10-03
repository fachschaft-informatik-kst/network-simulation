// A router's or home router's firewall as a page of the device sheet, after
// Java's dialog (JFirewallDialog): a general tab with the three switches and
// their explanations, a tab with the default action and the rules — a rule
// chosen to edit its cells, moved up or down, a new rule at the end as
// Java's (TCP, all ports, drop), a rule removed. Java's first tab says
// "network interfaces" though it holds the general switches; here it says so.

import { useState } from 'react';
import {
  addFirewallRule,
  FIREWALL_RULE_COLUMNS,
  firewallCellRule,
  moveFirewallRule,
  removeFirewallRule,
  setFirewallDefaultPolicy,
  setFirewallFlag,
  setFirewallRuleCell,
  setFirewallRuleChoice,
  checkField,
  type FirewallSheet,
} from '@mdg-filius/doc';
import type { FirewallAction, FirewallProtocol, FirewallRule } from '@mdg-filius/core';
import { useTranslate } from '../i18n/i18n.js';
import type { Change } from './NameField.js';
import { SheetCheck, SheetField } from './SheetField.js';
import { SheetTabs } from './SheetTabs.js';

/** Java's protocol names in the rule table (ruleAsVector): "*" for all. */
const PROTOCOL_NAMES: Readonly<Record<FirewallProtocol, string>> = { all: '*', tcp: 'TCP', udp: 'UDP', icmp: 'ICMP' };
/** Java's list offers all, TCP and UDP; ICMP comes only from a file, and is offered where a rule has it. */
const OFFERED: readonly FirewallProtocol[] = ['all', 'tcp', 'udp'];

const cellText = (rule: FirewallRule, column: (typeof FIREWALL_RULE_COLUMNS)[number]) => (column === 'port' ? (rule.port < 0 ? '' : String(rule.port)) : rule[column]);

/** A text with Java's line breaks as paragraphs. */
function Note({ text }: { readonly text: string }) {
  return (
    <>
      {text.split('\n').map((line, index) => (
        <p key={index} className="sheet-note">
          {line}
        </p>
      ))}
    </>
  );
}

export function FirewallPanel({ firewall, change }: { readonly firewall: FirewallSheet; readonly change: Change }) {
  const t = useTranslate();
  const [tab, setTab] = useState('general');
  const [chosen, setChosen] = useState<number | null>(null);
  const rule = chosen === null ? undefined : firewall.rules[chosen];
  const flag = (name: 'isActive' | 'dropIcmp' | 'filterSynSegmentsOnly') => (on: boolean) => change.run(() => setFirewallFlag(change.doc, change.id, name, on, change.origin));
  const move = (step: -1 | 1) => {
    if (chosen !== null && change.run(() => moveFirewallRule(change.doc, change.id, chosen, step, change.origin))) setChosen(chosen + step);
  };
  return (
    <>
      <SheetTabs
        tabs={[
          { key: 'general', label: t('sheet.general') },
          { key: 'rules', label: t('firewall.rules') },
        ]}
        selected={tab}
        onSelect={setTab}
      />
      <div role="tabpanel" key={tab}>
        {tab === 'general' ? (
          <>
            <SheetCheck name="firewallActive" label={t('firewall.active')} checked={firewall.isActive} onChange={flag('isActive')} />
            <Note text={t('firewall.activeHint')} />
            <SheetCheck name="dropIcmp" label={t('firewall.dropIcmp')} checked={firewall.dropIcmp} onChange={flag('dropIcmp')} />
            <Note text={t('firewall.dropIcmpHint')} />
            <SheetCheck name="filterSyn" label={t('firewall.filterSyn')} checked={firewall.filterSynSegmentsOnly} onChange={flag('filterSynSegmentsOnly')} />
            <Note text={t('firewall.filterSynHint')} />
          </>
        ) : (
          <>
            <Note text={t('firewall.intro')} />
            <label className="sheet-field">
              <span>{t('firewall.defaultPolicy')}</span>
              <select
                name="defaultPolicy"
                value={firewall.defaultPolicy}
                onChange={(event) => change.run(() => setFirewallDefaultPolicy(change.doc, change.id, event.target.value as FirewallAction, change.origin))}
              >
                <option value="accept">{t('firewall.accept')}</option>
                <option value="drop">{t('firewall.drop')}</option>
              </select>
            </label>
            <div className="route-table-frame">
              <table className="route-table" data-rows="firewall">
                <thead>
                  <tr>
                    <th scope="col">{t('firewall.number')}</th>
                    {FIREWALL_RULE_COLUMNS.slice(0, 4).map((column) => (
                      <th key={column} scope="col">
                        {t(`firewall.${column}`)}
                      </th>
                    ))}
                    <th scope="col">{t('firewall.protocol')}</th>
                    <th scope="col">{t('firewall.port')}</th>
                    <th scope="col">{t('firewall.action')}</th>
                  </tr>
                </thead>
                <tbody>
                  {firewall.rules.map((each, index) => (
                    <tr key={index} data-manual={String(index)} aria-selected={chosen === index} onClick={() => setChosen(index)}>
                      <td>{index + 1}</td>
                      {FIREWALL_RULE_COLUMNS.slice(0, 4).map((column) => (
                        // A cell its rule refuses (from a file) is marked, not mended.
                        <td key={column} data-invalid={'invalid' in checkField(firewallCellRule(column), cellText(each, column)) ? 'true' : undefined}>
                          {cellText(each, column)}
                        </td>
                      ))}
                      <td>{PROTOCOL_NAMES[each.protocol]}</td>
                      <td data-invalid={'invalid' in checkField('portOrEmpty', cellText(each, 'port')) ? 'true' : undefined}>{cellText(each, 'port')}</td>
                      <td>{t(each.action === 'accept' ? 'firewall.accept' : 'firewall.drop')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="sheet-buttons">
              <button type="button" disabled={chosen === null || chosen === 0} onClick={() => move(-1)}>
                {t('firewall.up')}
              </button>
              <button type="button" disabled={chosen === null || chosen === firewall.rules.length - 1} onClick={() => move(1)}>
                {t('firewall.down')}
              </button>
              <button type="button" onClick={() => setChosen(change.run(() => addFirewallRule(change.doc, change.id, change.origin)) ?? null)}>
                {t('firewall.add')}
              </button>
              <button
                type="button"
                disabled={chosen === null}
                onClick={() => {
                  if (chosen === null) return;
                  change.run(() => removeFirewallRule(change.doc, change.id, chosen, change.origin));
                  // Java keeps the row chosen, or the last one when the last went.
                  const left = firewall.rules.length - 1;
                  setChosen(left === 0 ? null : Math.min(chosen, left - 1));
                }}
              >
                {t('firewall.delete')}
              </button>
            </div>
            {rule === undefined ? null : (
              <fieldset className="sheet-group" key={`rule-${String(chosen)}`}>
                {FIREWALL_RULE_COLUMNS.map((column) => (
                  <SheetField
                    key={column}
                    name={`firewall-${column}`}
                    label={t(`firewall.${column}`)}
                    value={cellText(rule, column)}
                    rule={firewallCellRule(column)}
                    inputMode={column === 'port' ? 'numeric' : 'decimal'}
                    onCommit={(text) => change.run(() => setFirewallRuleCell(change.doc, change.id, chosen!, column, text, change.origin))}
                  />
                ))}
                <label className="sheet-field">
                  <span>{t('firewall.protocol')}</span>
                  <select
                    name="firewall-protocol"
                    value={rule.protocol}
                    onChange={(event) => change.run(() => setFirewallRuleChoice(change.doc, change.id, chosen!, { protocol: event.target.value as FirewallProtocol }, change.origin))}
                  >
                    {(OFFERED.includes(rule.protocol) ? OFFERED : [...OFFERED, rule.protocol]).map((protocol) => (
                      <option key={protocol} value={protocol}>
                        {PROTOCOL_NAMES[protocol]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="sheet-field">
                  <span>{t('firewall.action')}</span>
                  <select
                    name="firewall-action"
                    value={rule.action}
                    onChange={(event) => change.run(() => setFirewallRuleChoice(change.doc, change.id, chosen!, { action: event.target.value as FirewallAction }, change.origin))}
                  >
                    <option value="accept">{t('firewall.accept')}</option>
                    <option value="drop">{t('firewall.drop')}</option>
                  </select>
                </label>
              </fieldset>
            )}
          </>
        )}
      </div>
    </>
  );
}
