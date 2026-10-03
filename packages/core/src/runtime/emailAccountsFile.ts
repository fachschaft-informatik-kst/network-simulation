// The e-mail server's account file, /mailserver/konten.txt, as Java writes
// it (EmailServer.listeBenutzerkontenZuString): Java's server reads it at
// every simulation start and writes it when its accounts change. Written by
// the server at run time and by the project export (packages/fls), from the
// accounts the model keeps. Java's errors are not copied: a field is written
// empty where Java writes "null" (a message's date, which Java never sets),
// and a character a field cannot carry in the format (a separator, a line
// break) becomes a space, with a warning.

import type { EmailAddress, EmailClientAccount, EmailServerAccount } from './config.js';

export const EMAIL_SERVER_ACCOUNTS_FILE = '/mailserver/konten.txt';

/** The e-mail program's account file (EmailAnwendung.speichern), in the root. */
export const EMAIL_CLIENT_ACCOUNT_FILE = '/konten.txt';

/** A field's characters the format cannot carry, each a space, with a warning. */
export function accountFileField(value: string, forbidden: RegExp, what: string, warn: (message: string) => void): string {
  if (!forbidden.test(value)) return value;
  warn(`${what} holds a character Java's account file cannot carry, written there with a space`);
  return value.replace(new RegExp(forbidden.source, 'g'), ' ');
}

/**
 * EmailServer.listeBenutzerkontenZuString: per account a line of user,
 * domain, password, last and first name, then its messages, each "#" and
 * seven fields joined by "$" — the text with Java's escapes
 * (replaceSpecialChar, then line breaks as "|"), the others unescaped.
 */
export function serverAccountsFileText(domain: string, accounts: readonly EmailServerAccount[], warn: (message: string) => void = () => {}): string {
  const where = (what: string) => `${EMAIL_SERVER_ACCOUNTS_FILE}: ${what}`;
  const plain = (value: string, what: string) => accountFileField(value, /[;#$\r\n]/, where(what), warn);
  const address = (entry: EmailAddress, what: string) => {
    const name = entry.name === null ? null : accountFileField(entry.name, /[;#$,<>\r\n]/, where(what), warn);
    const mail = entry.mailAddress === null ? null : accountFileField(entry.mailAddress, /[;#$,<>\r\n]/, where(what), warn);
    if (name === null) return mail === null ? '' : `<${mail}>`;
    return mail === null ? name : `${name} <${mail}>`;
  };
  const addresses = (entries: readonly EmailAddress[], what: string) => entries.map((entry) => address(entry, what)).join(',');
  const escapedText = (text: string) =>
    text.replace(/\$/g, '&&00036&&').replace(/;/g, '&&00059&&').replace(/\|/g, '&&00124&&').replace(/#/g, '&&00035&&').replace(/\n/g, '|');
  return accounts
    .map((account) => {
      const messages = account.mailbox
        .map(
          (message) =>
            '#' +
            [
              address(message.from, 'a sender'),
              addresses(message.to, 'a recipient'),
              addresses(message.cc, 'a recipient'),
              addresses(message.bcc, 'a recipient'),
              message.receivedAtMilliseconds === undefined ? '' : String(message.receivedAtMilliseconds),
              plain(message.subject, 'a subject'),
              accountFileField(escapedText(message.body), /\r$/, where('a text'), warn),
            ].join('$'),
        )
        .join('');
      return [
        plain(account.username, 'a user name'),
        domain,
        plain(account.password, 'a password'),
        plain(account.lastName, 'a last name'),
        plain(account.firstName, 'a first name'),
        messages,
      ].join(';') + '\n';
    })
    .join('');
}

/**
 * EmailKonto.toString, as the e-mail program saves its account
 * (EmailAnwendung.speichern) and the project export writes it: nine fields;
 * a field may hold no ';' and no line break.
 */
export function clientAccountFileText(account: EmailClientAccount, warn: (message: string) => void = () => {}): string {
  const text = (value: string, what: string) => accountFileField(value, /[;\r\n]/, `${EMAIL_CLIENT_ACCOUNT_FILE}: ${what}`, warn);
  return [
    text(account.pop3Host, 'POP3 server'),
    text(account.smtpHost, 'SMTP server'),
    String(account.pop3Port),
    String(account.smtpPort),
    text(account.username, 'user name'),
    text(account.password, 'password'),
    text(account.lastName, 'last name'),
    text(account.firstName, 'first name'),
    text(account.email, 'address'),
  ].join(';');
}
