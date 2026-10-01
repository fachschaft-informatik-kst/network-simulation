// E-mail as FILIUS writes and reads it (filius.software.email: Email,
// AddressEntry, EmailUtils): the text a client sends after DATA and a
// server sends after RETR — header lines From, To, Cc, Subject (and Date
// Received), an empty line, the text — and the addresses in it, "Name
// <address>", "<address>", an address or a name alone.
//
// Better than Java: the header ends at its empty line. A field Java does not
// know (X-Mailer) is passed over (Java ends the header there, drops the line
// and reads the fields after it as text); a line that is no field begins the
// text (Java drops it).

import type { EmailAddress, EmailMessage } from './config.js';
import { javaTrim } from './http.js';

/** An e-mail as Java's Email holds it while the programs run. */
export interface Mail {
  /** Null when the text had no From field. */
  readonly sender: EmailAddress | null;
  readonly to: readonly EmailAddress[];
  readonly cc: readonly EmailAddress[];
  readonly bcc: readonly EmailAddress[];
  /** Null when the text had no Subject field. */
  readonly subject: string | null;
  /** Each line ended by "\n", as Java reads it. */
  readonly text: string;
  /** Java's free text; "" when none (Java never sets it). */
  readonly dateReceived: string;
}

export const EMPTY_MAIL: Mail = { sender: null, to: [], cc: [], bcc: [], subject: null, text: '', dateReceived: '' };

/** Java's String.split on a character: trailing empty pieces dropped ("" stays one piece). */
export function javaSplit(text: string, separator: string): string[] {
  const pieces = text.split(separator);
  while (pieces.length > 1 && pieces[pieces.length - 1] === '') pieces.pop();
  return pieces.length === 1 && pieces[0] === '' && text !== '' ? [] : pieces;
}

/** AddressEntry(String): "Name <address>", "<address>", an address (with "@"), or a name. */
export function addressEntry(text: string): EmailAddress {
  const trimmed = javaTrim(text);
  const start = trimmed.indexOf('<');
  const end = trimmed.indexOf('>');
  if (start >= 0 && end > start) {
    return { name: start > 0 ? javaTrim(trimmed.slice(0, start)) : null, mailAddress: javaTrim(trimmed.slice(start + 1, end)) };
  }
  if (!trimmed.includes('<') && !trimmed.includes('>') && trimmed.includes('@')) return { name: null, mailAddress: trimmed };
  return { name: trimmed, mailAddress: null };
}

/** AddressEntry.toString; Java's null as "null", where Java's strings show it. */
export function addressText(entry: EmailAddress): string | null {
  if (entry.name === null) return entry.mailAddress === null ? null : `<${entry.mailAddress}>`;
  return entry.mailAddress === null ? entry.name : `${entry.name} <${entry.mailAddress}>`;
}

const shown = (entry: EmailAddress) => addressText(entry) ?? 'null';

/** EmailUtils.stringToAddressEntryList: the addresses of a comma list, without empty ones. */
export function addressList(text: string): EmailAddress[] {
  return javaSplit(text, ',')
    .filter((each) => javaTrim(each) !== '')
    .map(addressEntry);
}

const RAW_MAIL_ADDRESS = '[a-zA-Z0-9]([\\-_\\.]{0,1}[a-zA-Z0-9])*@[a-zA-Z0-9]([\\-_\\.]{0,1}[a-zA-Z0-9])*\\.{0,1}';
const MAIL_ADDRESS_PATTERN = new RegExp(`^(?:[^<]*<${RAW_MAIL_ADDRESS}>|${RAW_MAIL_ADDRESS})$`);

/** EingabenUeberpruefung.musterEmailAdresse: "Name <address>" or an address. */
export function isMailAddress(text: string): boolean {
  return MAIL_ADDRESS_PATTERN.test(text);
}

/** Email(String): the header fields Java knows, then the text, each line ended by "\n". */
export function parseMail(source: string): Mail {
  let sender: EmailAddress | null = null;
  let to: EmailAddress[] = [];
  let cc: EmailAddress[] = [];
  let bcc: EmailAddress[] = [];
  let subject: string | null = null;
  let text = '';
  let header = true;
  const list = (data: string) => javaSplit(data, ',').map(addressEntry);
  for (const line of javaSplit(source, '\n')) {
    if (!header) {
      text += `${line}\n`;
      continue;
    }
    const colon = line.indexOf(':');
    if (colon <= 0) {
      header = false;
      if (javaTrim(line) !== '') text += `${line}\n`;
      continue;
    }
    const name = javaTrim(line.slice(0, colon)).toLowerCase();
    const data = javaTrim(line.slice(colon + 1));
    if (name === 'from') sender = addressEntry(data);
    else if (name === 'to') to = list(data);
    else if (name === 'cc') cc = list(data);
    else if (name === 'bcc') bcc = list(data);
    else if (name === 'subject') subject = data;
  }
  return { sender, to, cc, bcc, subject, text, dateReceived: '' };
}

/** Email.toString: the header lines Java writes (no Bcc), an empty line, the text trimmed. */
export function formatMail(mail: Mail): string {
  let result = '';
  if (mail.sender !== null) result += `From: ${shown(mail.sender)}\n`;
  if (mail.to.length > 0) result += `To: ${mail.to.map(shown).join(', ')}\n`;
  if (mail.cc.length > 0) result += `Cc: ${mail.cc.map(shown).join(', ')}\n`;
  if (mail.subject !== null) result += `Subject: ${javaTrim(mail.subject)}\n`;
  if (mail.dateReceived !== '') result += `Date Received: ${mail.dateReceived}\n`;
  return `${result}\n${javaTrim(mail.text)}`;
}

/**
 * The size POP3Mitarbeiter gives a message (STAT, LIST): the length of its
 * text, sender, subject, recipients (as Java prints a list) and date, in
 * Java's characters.
 */
export function mailSize(mail: Mail): number {
  const sender = mail.sender === null ? 'null' : shown(mail.sender);
  return (mail.text + sender + (mail.subject ?? 'null') + `[${mail.to.map(shown).join(', ')}]` + mail.dateReceived).length;
}

/** A message in a mailbox, as POP3 sees it. */
export interface MailboxEntry {
  mail: Mail;
  isNew: boolean;
  isMarkedForDeletion: boolean;
}

/** A message of the model as Java has it after loading the server's file: new, not deleted. */
export function mailboxEntry(message: EmailMessage): MailboxEntry {
  const reread = (entries: EmailMessage['to']) => addressList(entries.map((entry) => addressText(entry) ?? '').join(','));
  return {
    mail: {
      sender: addressEntry(addressText(message.from) ?? ''),
      to: reread(message.to),
      cc: reread(message.cc),
      bcc: reread(message.bcc),
      subject: message.subject,
      text: message.body,
      dateReceived: message.receivedAtMilliseconds === undefined ? '' : String(message.receivedAtMilliseconds),
    },
    isNew: true,
    isMarkedForDeletion: false,
  };
}

/** A mailbox's message back in the model, numbered by the caller. */
export function emailMessage(entry: MailboxEntry, id: number): EmailMessage {
  const { mail } = entry;
  const received = /^[0-9]+$/.test(mail.dateReceived) ? Number(mail.dateReceived) : undefined;
  return {
    id,
    from: mail.sender ?? { name: null, mailAddress: null },
    to: mail.to,
    cc: mail.cc,
    bcc: mail.bcc,
    subject: mail.subject ?? '',
    body: mail.text,
    ...(received === undefined ? {} : { receivedAtMilliseconds: received }),
    isNew: entry.isNew,
    isMarkedForDeletion: entry.isMarkedForDeletion,
    isSent: false,
  };
}
