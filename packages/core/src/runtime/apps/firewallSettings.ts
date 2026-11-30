// The firewall settings page of routers and home routers (FirewallWebKonfig,
// the web server's plug-in konfig), written as Java writes it: from its
// template (tmpl/firewall_konfig_webseite) and the texts of its message
// bundle, in the project's language. A form posted to it changes the
// firewall: the general settings, the default action, the order of the
// rules, a rule deleted or added.
//
// Departures from Java (firewallSettings.test.ts names each):
// - a field is checked against the others once all are read. Java checks
//   the source IP against a mask not read yet, and the mask against an IP
//   not read yet, whatever their order; it takes no rule with a source or
//   destination address.
// - an error shows on the answer to the add that failed, not on later pages
//   (Java keeps it), and only when adding was the action (with several
//   buttons Java writes the bare list).
// - what the form sent is escaped on the page (Java writes it as it is; a
//   "$" made Java's page fail).
// - the data is split into its fields before they are decoded: an "&" or
//   "=" typed into a field stays there (Java decodes first, and so splits
//   the field); a field that is no URL encoding is read as it came, as Java
//   means to (its decoder throws and no page comes).
// - moving rule 0 down does nothing (Java throws).

import { ALL_PORTS, firewallRule, type FirewallAction, type FirewallConfiguration } from '../config.js';
import { javaTrim, javaUrlDecode } from '../http.js';
import { firewallActionText, type PageLanguage } from './routerPages.js';
import { IP_ADDRESS_PATTERN } from './web.js';

/** Java's template as WebServerPlugIn.textDateiEinlesen reads it: each line ended by "\n". */
const TEMPLATE: Record<PageLanguage, string> = {
  de: "<html>\n  <head>\n    <title>Konfiguration der Firewall auf dem Vermittlungsrechner</title>\n  </head>\n\n  <body>\n:errorMsg:\n    <form action=\":action_pfad:\" method=\"POST\">\n\t<center> <table border=\"0\" cellspacing=\"5\" width=\"400\"> <tr><td> <h2>Firewall-Konfiguration </h2> </td></tr><tr><td>\n      <table bgcolor=\"#E0E0E0\" border=\"0\" width=\"100%\" cellpadding=\"5\">\n        <tr><td align=\"center\">\n          <table border=\"0\" cellpadding=\"5\">\n            <tr>\n              <td width=\"10%\">\n:firewallActivate:\n              </td>\n              <td width=\"90%\">Firewall aktivieren</td>\n            </tr>\n            <tr>\n              <td colspan=\"2\">\n\t        Erst durch Aktivieren der Firewall werden die Firewall-Regeln angewendet. \n\t\tBei deaktivierter Firewall findet keine Filterung statt.\n              </td>\n            </tr>\n\t    <tr>\n\t      <td>\n:dropICMP:\t      \n\t      </td>\n\t      <td>ICMP-Pakete filtern</td>\n\t    </tr>\n\t    <tr>\n\t      <td colspan=\"2\">\n\t        Alle ICMP Pakete, z.B. Ping-Anfragen, werden von der Firewall verworfen.\n\t      </td>\n\t    </tr>\n\t    <tr>\n\t      <td>\n:onlySYN:\t\n\t      </td>\n\t      <td>\n\t        nur SYN-Pakete verwerfen\n\t      </td>\n\t    </tr>\n\t    <tr>\n\t      <td colspan=\"2\">\n\t        Neue Verbindungsanfragen zu gesperrten Ports werden verworfen.\n\t\tDer Rückkanal für erlaubte Verbindungsanfragen wird akzeptiert.\n\t      </td>\n\t    </tr>\n          </table>\n      </tr>\n\t    <tr>\n          <td><input type=\"submit\" name=\"btnSave\" value=\"speichern\"></td>\n        </tr>\n      </table>\n\n    </td></tr><tr><td>\n\n    <!-- Konfiguration der Regeln -->\n      <table  border=\"0\" bgcolor=\"#E0E0E0\" width=\"100%\" cellpadding=\"5\">\n        <tr>\n          <td>\n            <h3>Firewall-Regeln:</h3><br>\n\t    Die Regeln werden von oben nach unten gepr&uuml;ft.<br>\n\t    Sobald eine Regel zutrifft, wird die angegebene Aktion ausgef&uuml;hrt.\n          </td>\n        </tr>\n        <tr>\n          <td>\n\t    Falls keine Regel zutrifft, wird folgende Standard-Aktion ausgef&uuml;hrt:<br>\n\t    <select name=\"defaultPolicy\" size=\"1\">\n\t      <option value=\"drop\"\n:defPolDropSelected:\t      \n\t      >verwerfen</option>\n\t      <option value=\"accept\"\n:defPolAcceptSelected:\t      \n\t      >akzeptieren</option>\n\t    </select>\n\t    <input type=\"submit\" name=\"defPolSet\" value=\"speichern\">\n\t  </td>\n        </tr>\n        <tr>\n          <td>\n\t  <font size=\"-2\">\n            <table border=\"1\" width=\"100%\">\n              <tr>\n\t\t<th>lfd. Nr.</th>\n                <th>Quell-IP</th>\n\t\t<th>Quell-Subnetzmaske</th>\n\t\t<th>Ziel-IP</th>\n\t\t<th>Ziel-Subnetzmaske</th>\n\t\t<th>Protokoll</th>\n\t\t<th>Port</th>\n                <th>Aktion</th>\n              </tr>\n\n:ruleset:\n\n            </table>\n          </font>\n\t  </td>\n        </tr>\n\t<tr>\n\t  <td>\n\t    Aktion f&uuml;r ausgew&auml;hlte Regel:\n\t  </td>\n\t</tr>\n        <tr>\n          <td>\n            <input type=\"submit\" name=\"moveup\" value=\"rauf\">\n            <input type=\"submit\" name=\"movedown\" value=\"runter\">\n            <input type=\"submit\" name=\"delrule\" value=\"l&ouml;schen\">\n          </td>\n        </tr>\n      </table>\n\n    </td></tr><tr><td>\n:errorMsg:\n\n    <!-- Konfiguration neuer Regeln -->\n      <table  border=\"0\" bgcolor=\"#E0E0E0\" width=\"100%\" cellpadding=\"5\">\n        <tr>\n          <td colspan=\"2\">\n            <h3>Neue Regel erstellen</h3><br>\n\t    Alle Felder sind optional und werden <br>-- falls leer gelassen --<br> f&uuml;r die Filterung nicht verwendet.\n          </td>\n        </tr>\n        <tr>\n          <td width=\"30%\">Quell-IP: </td>\n          <td width=\"70%\"><input name=\"srcIP\" type=\"text\" size=\"15\" maxlength=\"15\" value=\":srcIP:\"></td>\n\t</tr>\n\t<tr>\n          <td>Quell-Subnetzmaske: </td>\n          <td><input name=\"srcMask\" type=\"text\" size=\"15\" maxlength=\"15\" value=\":srcMask:\"></td>\n        </tr>\n        <tr>\n          <td>Ziel-IP: </td>\n          <td> <input name=\"destIP\" type=\"text\" size=\"15\" maxlength=\"15\" value=\":destIP:\"></td>\n        </tr>\n        <tr>\n          <td>Ziel-Subnetzmaske: </td>\n          <td> <input name=\"destMask\" type=\"text\" size=\"15\" maxlength=\"15\" value=\":destMask:\"></td>\n        </tr>\n        <tr>\n          <td>Protokoll: </td>\n          <td> \n\t    <select name=\"protocol\" size=\"1\">\n\t      <option value=\"*\" :optionProtAll:>*</option>\n\t      <option value=\"TCP\" :optionProtTCP:>TCP</option>\n\t      <option value=\"UDP\" :optionProtUDP:>UDP</option>\n\t    </select>\n\t  </td>\n        </tr>\n        <tr>\n          <td>Port: </td>\n          <td> <input name=\"port\" type=\"text\" size=\"5\" maxlength=\"5\" value=\":port:\"></td>\n        </tr>\n        <tr>\n          <td>Aktion: </td>\n          <td> \n\t    <select name=\"action\" size=\"1\">\n\t      <option value=\"drop\" :optionActionDrop:>verwerfen</option>\n\t      <option value=\"accept\" :optionActionAccept:>akzeptieren</option>\n\t    </select>\n\t  </td>\n        </tr>\n        <tr>\n          <td colspan=\"2\">\n            <input type=\"submit\" name=\"addrule\" value=\"hinzuf&uuml;gen\">\n          </td>\n        </tr>\n      </table>\n    </td></tr></table></center>\n    </form>\n  </body>\n</html>\n",
  en: "<html>\n  <head>\n    <title>Router Firewall Configuration</title>\n  </head>\n\n  <body>\n:errorMsg:\n    <form action=\":action_pfad:\" method=\"POST\">\n    <center> <table border=\"0\" cellspacing=\"5\" width=\"400\"> <tr><td> <h2>Router Firewall Configuration</h2> </td></tr><tr><td>\n      <table bgcolor=\"#E0E0E0\" border=\"0\" width=\"100%\" cellpadding=\"5\">\n        <tr><td align=\"center\">\n          <table border=\"0\" cellpadding=\"5\">\n            <tr>\n              <td width=\"10%\">\n:firewallActivate:\n              </td>\n              <td width=\"90%\">Activate firewall</td>\n            </tr>\n            <tr>\n              <td colspan=\"2\">\n                Firewall rules will only be applied, if the firewall is activated. \n\t\tIn the case of a not activated firewall no packet filtering will take place.\n              </td>\n            </tr>\n\t    <tr>\n              <td>\n:dropICMP:\n              </td>\n              <td>Filter ICMP packets</td>\n            </tr>\n            <tr>\n              <td colspan=\"2\">\n                All ICMP packets, e.g., ping requests, will be dropped.\n              </td>\n            </tr>\n            <tr>\n              <td>\n:onlySYN:\n              </td>\n\t      <td>\n\t        only drop SYN packets\n\t      </td>\n\t    </tr>\n\t    <tr>\n              <td colspan=\"2\">\n                New connection requests to blocked ports will be dropped.\n\t\tBack channels for allowed connection requests will be accepted.\n\t      </td>\n            </tr>\n          </table>\n      </tr>\n        <tr>\n          <td><input type=\"submit\" name=\"btnSave\" value=\"save\"></td>\n        </tr>\n      </table>\n\n    </td></tr><tr><td>\n\n\n    <!-- Konfiguration der Regeln -->\n      <table  border=\"0\" bgcolor=\"#E0E0E0\" width=\"100%\" cellpadding=\"5\">\n        <tr>\n          <td>\n            <h3>Firewall rules:</h3><br>\n            The rules are evaluated from top to bottom.<br>\n            If a rule matches, the given action will be followed.\n          </td>\n        </tr>\n        <tr>\n          <td>\n            If no rule applies, the following default policy is used:<br>\n            <select name=\"defaultPolicy\" size=\"1\">\n              <option value=\"drop\"\n:defPolDropSelected:          \n              >drop</option>\n              <option value=\"accept\"\n:defPolAcceptSelected:        \n              >accept</option>\n            </select>\n            <input type=\"submit\" name=\"defPolSet\" value=\"speichern\">\n          </td>\n        </tr>\n        <tr>\n          <td>\n          <font size=\"-2\">\n            <table border=\"1\" width=\"100%\">\n              <tr>\n                <th>no.</th>\n                <th>source IP</th>\n                <th>source subnet mask</th>\n                <th>dest. IP</th>\n                <th>dest. subnet mask</th>\n                <th>protocol</th>\n                <th>port</th>\n                <th>action</th>\n              </tr>\n\n:ruleset:\n\n            </table>\n          </font>\n          </td>\n        </tr>\n        <tr>\n          <td>\n            Action for selected rule:\n          </td>\n        </tr>\n        <tr>\n          <td>\n            <input type=\"submit\" name=\"moveup\" value=\"move upwards\">\n            <input type=\"submit\" name=\"movedown\" value=\"move downwards\">\n            <input type=\"submit\" name=\"delrule\" value=\"delete\">\n          </td>\n        </tr>\n      </table>\n\n    </td></tr><tr><td>\n\n:errorMsg:\n    <!-- Konfiguration neuer Regeln -->\n      <table  border=\"0\" bgcolor=\"#E0E0E0\" width=\"100%\" cellpadding=\"5\">\n        <tr>\n          <td colspan=\"2\">\n            <h3>Create new rule</h3><br>\n            All fields are optional and will be<br> -- if empty --<br> ignored for filtering.\n          </td>\n        </tr>\n        <tr>\n          <td width=\"30%\">source IP: </td>\n          <td width=\"70%\"><input name=\"srcIP\" type=\"text\" size=\"15\" maxlength=\"15\" value=\":srcIP:\"></td>\n        </tr>\n        <tr>\n          <td>source subnet mask: </td>\n          <td><input name=\"srcMask\" type=\"text\" size=\"15\" maxlength=\"15\" value=\":srcMask:\"></td>\n        </tr>\n        <tr>\n          <td>dest. IP: </td>\n          <td> <input name=\"destIP\" type=\"text\" size=\"15\" maxlength=\"15\" value=\":destIP:\"></td>\n        </tr>\n        <tr>\n          <td>dest. subnet mask: </td>\n          <td> <input name=\"destMask\" type=\"text\" size=\"15\" maxlength=\"15\" value=\":destMask:\"></td>\n        </tr>\n        <tr>\n          <td>protocol: </td>\n          <td>\n            <select name=\"protocol\" size=\"1\">\n              <option value=\"*\" :optionProtAll:>*</option>\n              <option value=\"TCP\" :optionProtTCP:>TCP</option>\n              <option value=\"UDP\" :optionProtUDP:>UDP</option>\n            </select>\n          </td>\n        </tr>\n        <tr>\n          <td>port: </td>\n          <td> <input name=\"port\" type=\"text\" size=\"5\" maxlength=\"5\" value=\":port:\"></td>\n        </tr>\n        <tr>\n          <td>action: </td>\n          <td>\n            <select name=\"action\" size=\"1\">\n              <option value=\"drop\" :optionActionDrop:>drop</option>\n              <option value=\"accept\" :optionActionAccept>accept</option>\n            </select>\n          </td>\n        </tr>\n        <tr>\n          <td colspan=\"2\">\n            <input type=\"submit\" name=\"addrule\" value=\"add rule\">\n          </td>\n        </tr>\n      </table>\n    </td></tr></table></center>\n    </form>\n  </body>\n</html>\n",
};

/** What is wrong with a rule to add (firewallwebkonfig_msg2 to msg7). */
export type FirewallSettingsError = 'sourceIPAddress' | 'sourceSubnetMask' | 'destinationIPAddress' | 'destinationSubnetMask' | 'port' | 'maskWithoutAddress';

const ERROR_TEXTS: Record<PageLanguage, { readonly heading: string } & Record<FirewallSettingsError, string>> = {
  de: {
    heading: 'Fehlerhafte Eingabe(n):',
    sourceIPAddress: 'Quell-IP ung&uuml;ltig',
    sourceSubnetMask: 'Quell-Subnetzmaske leer oder ung&uuml;ltig',
    destinationIPAddress: 'Ziel-IP ung&uuml;ltig',
    destinationSubnetMask: 'Ziel-Subnetzmaske leer oder ung&uuml;ltig',
    port: 'Port ung&uuml;ltig',
    maskWithoutAddress: 'Subnetzmaske angegeben, aber keine IP',
  },
  en: {
    heading: 'Erroneous input(s):',
    sourceIPAddress: 'Source IP invalid',
    sourceSubnetMask: 'Source subnet mask empty or invalid',
    destinationIPAddress: 'Dest. IP invalid',
    destinationSubnetMask: 'Dest. subnet mask empty or invalid',
    port: 'Port invalid',
    maskWithoutAddress: 'Subnet mask available, but no IP given',
  },
};

/** A rule that could not be added: the form's fields as they came, and what is wrong. */
export interface RejectedFirewallRule {
  readonly sourceIPAddress: string;
  readonly sourceSubnetMask: string;
  readonly destinationIPAddress: string;
  readonly destinationSubnetMask: string;
  readonly protocol: 'all' | 'tcp' | 'udp';
  readonly portText: string;
  readonly action: FirewallAction;
  readonly errors: readonly FirewallSettingsError[];
}

export interface FirewallSettingsResult {
  readonly configuration: FirewallConfiguration;
  readonly rejected?: RejectedFirewallRule;
}

/** Java's String.split on a character: trailing empty pieces dropped (for "" Java keeps one; nothing here tells them apart). */
function javaSplit(text: string, separator: string): string[] {
  const pieces = text.split(separator);
  while (pieces.length > 0 && pieces[pieces.length - 1] === '') pieces.pop();
  return pieces;
}

/**
 * Integer.parseInt for ASCII digits: undefined where Java throws. Beyond
 * Java's int it reads on; no number that large passes any check here.
 */
function javaParseInt(text: string): number | undefined {
  return /^[+-]?[0-9]+$/.test(text) ? Number.parseInt(text, 10) : undefined;
}

/** EingabenUeberpruefung.musterPort. */
const PORT_PATTERN = /^([1-9]|[1-9][0-9]{1,3}|[1-5][0-9]{1,4}|6[0-4][0-9]{3}|65[0-4][0-9]{2}|655[0-2][0-9]|6553[0-5])$/;

/** EingabenUeberpruefung.isValidSubnetmask: four numbers of 0 to 255 whose bits are ones, then zeros (at least one one). */
function isValidSubnetMask(text: string): boolean {
  const pieces = javaSplit(text, '.');
  if (pieces.length !== 4) return false;
  let bits = '';
  for (const piece of pieces) {
    const value = javaParseInt(piece);
    if (value === undefined || value < 0 || value > 255) return false;
    bits += value.toString(2).padStart(8, '0');
  }
  return /^11*0*$/.test(bits);
}

/**
 * FirewallWebKonfig.processParameters: what a form posted to the page does
 * to the firewall. A browser posts every field of the form, in its order,
 * and the button pressed. The data's pairs are read in order (the last of a
 * name counts); of the buttons, the first in Java's order acts: save the general
 * settings, set the default action, move the chosen rule up or down, delete
 * it, add a rule. No data (a GET) changes nothing, nor do data without a
 * button.
 */
export function applyFirewallSettings(configuration: FirewallConfiguration, postData: string | undefined): FirewallSettingsResult {
  if (postData === undefined) return { configuration };
  const decoded = (text: string) => javaTrim(javaUrlDecode(text) ?? text);
  const pairs = javaSplit(postData, '&').map((piece) => {
    const parts = javaSplit(piece, '=');
    return [decoded(parts[0] ?? ''), decoded(parts[1] ?? '')] as const;
  });
  const last = (name: string) => pairs.findLast(([each]) => each === name)?.[1] ?? '';
  const has = (name: string) => pairs.some(([each]) => each === name);

  const sourceIPAddress = last('srcIP');
  const sourceSubnetMask = last('srcMask');
  const destinationIPAddress = last('destIP');
  const destinationSubnetMask = last('destMask');
  const errors: FirewallSettingsError[] = [];
  let radioRule = -1;
  let port = ALL_PORTS;
  for (const [name, value] of pairs) {
    if (name === 'srcIP' && value !== '') {
      if (!IP_ADDRESS_PATTERN.test(value)) errors.push('sourceIPAddress');
      if (!isValidSubnetMask(sourceSubnetMask)) errors.push('sourceSubnetMask');
    } else if (name === 'srcMask' && value !== '') {
      if (!isValidSubnetMask(value)) errors.push('sourceSubnetMask');
      if (sourceIPAddress === '') errors.push('maskWithoutAddress');
    } else if (name === 'destIP' && value !== '') {
      if (!IP_ADDRESS_PATTERN.test(value)) errors.push('destinationIPAddress');
      if (!isValidSubnetMask(destinationSubnetMask)) errors.push('destinationSubnetMask');
    } else if (name === 'destMask' && value !== '') {
      if (!isValidSubnetMask(value)) errors.push('destinationSubnetMask');
      if (destinationIPAddress === '') errors.push('maskWithoutAddress');
    } else if (name === 'port') {
      const parsed = javaParseInt(value);
      if (parsed !== undefined) {
        port = parsed;
        if (port !== ALL_PORTS && !PORT_PATTERN.test(value)) errors.push('port');
      } else if (value !== '') {
        errors.push('port');
      }
    } else if (name === 'radioRule') {
      radioRule = javaParseInt(value) ?? radioRule;
    }
  }
  const protocolText = last('protocol');
  const protocol = protocolText === 'TCP' ? 'tcp' : protocolText === 'UDP' ? 'udp' : 'all';
  const action: FirewallAction = last('action') === 'accept' ? 'accept' : 'drop';

  const rules = [...configuration.rules];
  if (has('btnSave')) {
    return { configuration: { ...configuration, isActive: has('firewallActivate'), dropIcmp: has('dropICMP'), filterSynSegmentsOnly: has('onlySYN') } };
  }
  if (has('defPolSet')) return { configuration: { ...configuration, defaultPolicy: last('defaultPolicy') === 'accept' ? 'accept' : 'drop' } };
  if (has('moveup')) {
    if (radioRule > 1 && radioRule <= rules.length) rules.splice(radioRule - 2, 0, ...rules.splice(radioRule - 1, 1));
    return { configuration: { ...configuration, rules } };
  }
  if (has('movedown')) {
    if (radioRule >= 1 && radioRule < rules.length) rules.splice(radioRule, 0, ...rules.splice(radioRule - 1, 1));
    return { configuration: { ...configuration, rules } };
  }
  if (has('delrule')) {
    if (radioRule >= 1 && radioRule <= rules.length) rules.splice(radioRule - 1, 1);
    return { configuration: { ...configuration, rules } };
  }
  if (!has('addrule')) return { configuration };
  if (errors.length > 0) {
    const portText = last('port');
    return { configuration, rejected: { sourceIPAddress, sourceSubnetMask, destinationIPAddress, destinationSubnetMask, protocol, portText, action, errors } };
  }
  rules.push(firewallRule({ sourceIPAddress, sourceSubnetMask, destinationIPAddress, destinationSubnetMask, port, protocol, action }));
  return { configuration: { ...configuration, rules } };
}

/** Text from the form or the rules, as it may stand in the page. */
function escaped(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function checkbox(name: string, checked: boolean): string {
  return `\t\t<input name="${name}" type="checkbox" value="1" size="30" maxlength="40"${checked ? ' checked="checked"' : ''} />`;
}

/**
 * FirewallWebKonfig.konfigSeiteErstellen: the page with the firewall's
 * settings and rules; after a rule that could not be added, what is wrong
 * and the form's fields as they came.
 */
export function firewallSettingsPage(configuration: FirewallConfiguration, language: PageLanguage, rejected?: RejectedFirewallRule): string {
  const ruleTable = configuration.rules
    .map((rule, index) => {
      const protocol = rule.protocol === 'tcp' ? 'TCP' : rule.protocol === 'udp' ? 'UDP' : '';
      return (
        `<tr><td><input name="radioRule" type="radio" value="${index + 1}" size="10" maxlength="40" />&nbsp;${index + 1}</td>` +
        `<td>${escaped(rule.sourceIPAddress)}</td><td>${escaped(rule.sourceSubnetMask)}</td><td>${escaped(rule.destinationIPAddress)}</td><td>${escaped(rule.destinationSubnetMask)}</td>` +
        `<td>${protocol}</td><td>${rule.port >= 0 ? rule.port : ''}</td><td>${firewallActionText(rule.action, language)}</td></tr>`
      );
    })
    .join('');
  const texts = ERROR_TEXTS[language];
  const selected = (yes: boolean) => (yes ? ' selected' : '');
  const fields: Record<string, string> = {
    ':action_pfad:': 'konfig',
    ':firewallActivate:': checkbox('firewallActivate', configuration.isActive),
    ':dropICMP:': checkbox('dropICMP', configuration.dropIcmp),
    ':onlySYN:': checkbox('onlySYN', configuration.filterSynSegmentsOnly),
    ':defPolDropSelected:': configuration.defaultPolicy === 'accept' ? '' : ' selected="selected"',
    ':defPolAcceptSelected:': configuration.defaultPolicy === 'accept' ? ' selected="selected"' : '',
    ':ruleset:': ruleTable,
    ':errorMsg:':
      rejected === undefined
        ? ''
        : `<font color="red">${texts.heading}<ul>${rejected.errors.map((error) => `<li>${texts[error]}</li>`).join('')}</ul></font><br>`,
    ':srcIP:': escaped(rejected?.sourceIPAddress ?? ''),
    ':srcMask:': escaped(rejected?.sourceSubnetMask ?? ''),
    ':destIP:': escaped(rejected?.destinationIPAddress ?? ''),
    ':destMask:': escaped(rejected?.destinationSubnetMask ?? ''),
    ':port:': escaped(rejected?.portText ?? ''),
    ':optionProtAll:': selected(rejected?.protocol === 'all'),
    ':optionProtTCP:': selected(rejected?.protocol === 'tcp'),
    ':optionProtUDP:': selected(rejected?.protocol === 'udp'),
    ':optionActionDrop:': selected(rejected?.action === 'drop'),
    ':optionActionAccept:': selected(rejected?.action === 'accept'),
  };
  return TEMPLATE[language].replace(/:[A-Za-z_]+:/g, (placeholder) => fields[placeholder] ?? placeholder);
}
