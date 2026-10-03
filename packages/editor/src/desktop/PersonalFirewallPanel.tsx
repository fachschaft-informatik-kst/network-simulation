// A computer's firewall, after Java's GUIApplicationFirewallWindow (measured
// with tools/java-oracle's FirewallWindowRun): two tabs. The first holds the
// three boxes — the firewall on, ICMP allowed, UDP filtered; the last two
// only while it is on —, the port with its protocol (TCP, UDP, "*") and its
// senders (all, or those of the same network), "Hinzufügen" (the field is
// emptied after it), "Löschen" of the row chosen, and the table of rules.
// The second holds the log: the firewall's lines and the rules added or
// removed. The firewall is the room's: the panel shows its view and lines
// and hands over what is done.
//
// Better than Java:
// - a port that is none (Java takes any number, and refuses one after a
//   space without a word) is marked red and not handed over.
// - Java writes the firewall's explanation but never shows it; here it
//   stands under the boxes.
// - a rule the window cannot make (from a file: one that drops, or names an
//   address) shows what it is in the sender column; Java shows it as a port
//   opened for all senders.
// - the log cannot be typed into (Java's can).

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { firewallPortOfText, type FirewallLogEntry, type LogLine, type PortRuleProtocol } from '@mdg-filius/core';
import type { FirewallView, FirewallViewRule } from '@mdg-filius/protocol';
import { useTranslate, type Translate } from '../i18n/i18n.js';
import type { Simulation } from '../simulation/useSimulation.js';
import { firewallLine } from './serverLines.js';

const NO_LINES: readonly LogLine<FirewallLogEntry>[] = [];
const PROTOCOL_NAMES: Readonly<Record<FirewallViewRule['protocol'], string>> = { tcp: 'TCP', udp: 'UDP', all: '*', icmp: 'ICMP' };
/** Java's list: TCP, UDP, "*". */
const PROTOCOLS: readonly PortRuleProtocol[] = ['tcp', 'udp', 'all'];

/** A rule's cells as Java's ruleToVector writes them: protocol, port (none for every port), sender. */
export function firewallRow(rule: FirewallViewRule, t: Translate): readonly [string, string, string] {
  const sender = rule.sender === 'all' ? t('personalFirewall.allSenders') : rule.sender === 'sameNetwork' ? t('personalFirewall.localNetwork') : rule.text;
  return [PROTOCOL_NAMES[rule.protocol], rule.port >= 0 ? String(rule.port) : '', sender];
}

export function PersonalFirewallPanel({ node, simulation }: { readonly node: string; readonly simulation: Simulation }) {
  const t = useTranslate();
  const topic = `app:${node}/firewall` as const;
  const { watch, act } = simulation;
  useEffect(() => watch([topic]), [watch, topic]);
  const view = simulation.views.get(topic) as FirewallView | null | undefined;
  const [tab, setTab] = useState<'setup' | 'log'>('setup');
  const [port, setPort] = useState('');
  const [protocol, setProtocol] = useState<PortRuleProtocol>('tcp');
  const [sameNetworkOnly, setSameNetworkOnly] = useState(false);
  const [chosen, setChosen] = useState<number | null>(null);
  const lines = (simulation.apps.get(topic as never)?.lines as readonly LogLine<FirewallLogEntry>[] | undefined) ?? NO_LINES;
  const log = lines.map((each) => `${firewallLine(each, t)}\n`).join('');
  const logElement = useRef<HTMLPreElement>(null);
  useLayoutEffect(() => {
    if (logElement.current !== null) logElement.current.scrollTop = logElement.current.scrollHeight;
  }, [log, tab]);
  if (view === null || view === undefined) return <div className="web-server" />;
  const typed = firewallPortOfText(port);
  const chosenRow = chosen !== null && chosen < view.rules.length ? chosen : null;

  const add = () => {
    if (typed === undefined) return;
    act(node, 'firewall', 'addRule', { port: typed, protocol, sameNetworkOnly });
    setPort('');
  };
  const remove = () => {
    if (chosenRow === null) return;
    act(node, 'firewall', 'removeRule', { row: chosenRow });
    setChosen(null);
  };
  const choose = (row: number) => (event: KeyboardEvent<HTMLTableRowElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    setChosen(row);
  };

  return (
    <div className="web-server personal-firewall">
      <div className="mail-tabs" role="tablist">
        {(['setup', 'log'] as const).map((each) => (
          <button key={each} type="button" role="tab" aria-selected={tab === each} onClick={() => setTab(each)}>
            {t(`personalFirewall.${each}`)}
          </button>
        ))}
      </div>
      {tab === 'log' ? (
        <pre className="web-server-log" ref={logElement} role="tabpanel" aria-label={t('personalFirewall.log')} tabIndex={0}>
          {log}
        </pre>
      ) : (
        <div className="personal-firewall-page" role="tabpanel" aria-label={t('personalFirewall.setup')}>
          <div className="personal-firewall-boxes">
            <label>
              <input type="checkbox" checked={view.active} onChange={(event) => act(node, 'firewall', 'setActive', { active: event.target.checked })} />
              {t('firewall.active')}
            </label>
            <label>
              <input type="checkbox" checked={view.icmpAllowed} disabled={!view.active} onChange={(event) => act(node, 'firewall', 'setIcmpAllowed', { allowed: event.target.checked })} />
              {t('personalFirewall.allowIcmp')}
            </label>
            <label>
              <input type="checkbox" checked={view.filterUdp} disabled={!view.active} onChange={(event) => act(node, 'firewall', 'setFilterUdp', { enabled: event.target.checked })} />
              {t('personalFirewall.filterUdp')}
            </label>
          </div>
          <p className="personal-firewall-hint">{t('personalFirewall.hint')}</p>
          <div className="web-server-bar">
            <label>
              {t('personalFirewall.port')}
              <input
                value={port}
                inputMode="numeric"
                aria-invalid={port !== '' && typed === undefined ? 'true' : undefined}
                onChange={(event) => setPort(event.target.value)}
                onKeyDown={(event) => event.key === 'Enter' && add()}
              />
            </label>
            <select aria-label={t('firewall.protocol')} value={protocol} onChange={(event) => setProtocol(event.target.value as PortRuleProtocol)}>
              {PROTOCOLS.map((each) => (
                <option key={each} value={each}>
                  {PROTOCOL_NAMES[each]}
                </option>
              ))}
            </select>
            <select aria-label={t('personalFirewall.sender')} value={sameNetworkOnly ? 'sameNetwork' : 'all'} onChange={(event) => setSameNetworkOnly(event.target.value === 'sameNetwork')}>
              <option value="all">{t('personalFirewall.allSenders')}</option>
              <option value="sameNetwork">{t('personalFirewall.sameNetwork')}</option>
            </select>
          </div>
          <div className="web-server-bar">
            <button type="button" disabled={typed === undefined} onClick={add}>
              {t('personalFirewall.add')}
            </button>
            <button type="button" disabled={chosenRow === null} onClick={remove}>
              {t('personalFirewall.delete')}
            </button>
          </div>
          <table className="dns-server-table personal-firewall-table" aria-label={t('personalFirewall.rules')}>
            <thead>
              <tr>
                <th>{t('firewall.protocol')}</th>
                <th>{t('personalFirewall.portColumn')}</th>
                <th>{t('personalFirewall.sender')}</th>
              </tr>
            </thead>
            <tbody>
              {view.rules.map((rule, row) => (
                <tr key={row} tabIndex={0} aria-selected={row === chosenRow} onPointerDown={() => setChosen(row)} onKeyDown={choose(row)}>
                  {firewallRow(rule, t).map((cell, column) => (
                    <td key={column}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
