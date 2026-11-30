// FILIUS' e-mail server (filius.software.email: EmailServer, SMTPServer,
// SMTPMitarbeiter, POP3Server, POP3Mitarbeiter): accounts of one domain,
// SMTP on port 25 takes mails and stores those for its accounts, POP3 on
// port 110 hands an account its mails. Switched on and off together. The
// window shows each connection's messages both ways and each mail stored.
// From the window (GUIApplicationEmailServerWindow, measured with
// tools/java-oracle's MailWindowRun) the server is switched — the window
// writing a line of its own —, its domain set while it is off, an account
// made or removed.
//
// Departures from Java's window: an account it makes has the name typed (Java
// asks for it and has no field: every account is "Vorname Nachname"; still
// so without a name, as Java's server takes no new account while one has an
// empty name); a user name the server has already is refused (Java's window
// says it made it); an empty domain is none (Java's pattern takes it).
//
// Departures from Java (emailServer.test.ts names each):
// SMTP
// - after a mail, the envelope is new: the next command counts, and the
//   next mail goes only to its own recipients with only its own text (Java
//   answers the next command 503 and keeps sender, recipients and text);
// - a command the state does not take gets 503 (Java answers nothing);
//   HELO again begins anew;
// - during DATA everything is the mail's text, also "quit" (Java ends);
// - a domain is the server's in any case (Java compares exactly and sends
//   such a mail on);
// - a recipient without "@" is unknown, and an empty sender gets no notice
//   (Java's worker throws, and the connection ends); a notice to a mail
//   without From goes to the envelope's sender (Java writes "To: null").
// POP3
// - a message can be retrieved again (Java: only once);
// - LIST without messages, and LIST, RETR, DELE for a message that is not
//   there: "-ERR no such message" (Java lists an error, sends an empty mail
//   or an empty answer); LIST with a number lists that message (Java lists
//   all); a deleted message keeps the other messages' numbers (Java's LIST
//   counts them anew, RETR does not);
// - a command before log-in gets "-ERR unknown command", QUIT "+OK", an
//   unknown command "-ERR unknown command" (Java answers empty or nothing);
// - a missing or wrong argument is an error (Java's worker throws, and the
//   connection ends).

import type { Id } from '../../ids.js';
import type { EmailServerAccount } from '../config.js';
import { addressEntry, addressText, emailMessage, formatMail, javaSplit, mailboxEntry, mailSize, parseMail, type Mail, type MailboxEntry } from '../email.js';
import type { NetworkRuntimeEngine } from '../engine.js';
import { javaTrim } from '../http.js';
import { pause, type Steps } from '../threads.js';
import { sendMailSteps, SMTP_SERVER_PORT, type SmtpClientLogEntry } from './emailClient.js';
import { CommandThread, ProgramLog } from './program.js';
import type { PageLanguage } from './routerPages.js';
import { isDomainName } from './web.js';
import type { EmailServerSnapshot } from '../snapshot.js';
import { TcpServerProgram } from './server.js';

export const SMTP_PORT = 25;
export const POP3_PORT = 110;

/** A line of the e-mail server's window. */
export type EmailServerLogEntry =
  /** EmailServer.LINE_SEPARATOR: a connection began. */
  | { readonly kind: 'connectionOpened' }
  /** "<address>< " and the message. */
  | { readonly kind: 'received'; readonly address: string; readonly text: string }
  /** "<address>> " and the answer. */
  | { readonly kind: 'sent'; readonly address: string; readonly text: string }
  /** sw_smtpmitarbeiter_msg14: the answer could not be sent. */
  | { readonly kind: 'sendFailed'; readonly address: string }
  /** sw_smtpmitarbeiter_msg12, msg13: a mail stored in the account's mailbox. */
  | { readonly kind: 'stored'; readonly username: string }
  /** emailserver_msg2, msg3: the window's own line when its button switched the server. */
  | { readonly kind: 'switched'; readonly active: boolean }
  /** What the SMTP client tells the server when it sends a mail on. */
  | SmtpClientLogEntry;

export interface MailAccount {
  readonly username: string;
  readonly password: string;
  readonly firstName: string;
  readonly lastName: string;
  mailbox: MailboxEntry[];
}

/** sw_smtpmitarbeiter_msg1 to msg11, the SMTP answers. */
const SMTP_TEXTS: Record<PageLanguage, Record<'welcome' | 'bye' | 'ok' | 'senderOk' | 'syntax' | 'recipientOk' | 'data' | 'order' | 'queued', string>> = {
  de: {
    welcome: '220 Willkommen bei',
    bye: '221 Server beendet Verbindung.',
    ok: '250 OK',
    senderOk: '250 Sender OK',
    syntax: '501 Syntax-Fehler - Parameter oder Argument falsch.',
    recipientOk: '250 Recipient OK',
    data: '354 End data with <CR><LF>.<CR><LF>',
    order: '503 Falsche Reihenfolge der Kommandos.',
    queued: '250 Mail queued for delivery',
  },
  en: {
    welcome: '220 Welcome to',
    bye: '221 Server closed connection.',
    ok: '250 OK',
    senderOk: '250 Sender OK',
    syntax: '501 Syntax error - Parameter or argument wrong.',
    recipientOk: '250 Recipient OK',
    data: '354 End data with <CR><LF>.<CR><LF>',
    order: '503 Wrong order of commands.',
    queued: '250 Mail queued for delivery',
  },
};

/** DateFormat.getInstance: short date and time in the project's language. */
function shortDateTime(milliseconds: number, language: PageLanguage): string {
  const date = new Date(milliseconds);
  const two = (value: number) => String(value).padStart(2, '0');
  const day = two(date.getDate());
  const month = two(date.getMonth() + 1);
  const time = `${two(date.getHours())}:${two(date.getMinutes())}`;
  return language === 'de' ? `${day}.${month}.${two(date.getFullYear() % 100)}, ${time}` : `${day}/${month}/${date.getFullYear()}, ${time}`;
}

/** The connection a session talks over. */
export interface MailConnection {
  readonly address: string;
  /** Sends and waits for the acknowledgement; false when it failed. */
  send(text: string): Steps<boolean>;
}

/** How the server sends a mail to other domains (EmailServer.weiterleiten with its SMTPClient). */
export interface MailOutbox {
  /** EmailServer.emailWeiterleiten: later, by the server's own thread. */
  forward(mail: Mail, sender: string, recipients: readonly string[]): void;
  /**
   * SMTPClient.versendeEmail(null, …) in the calling thread: each
   * recipient's mail exchange looked up (Resolver.holeIPAdresseMailServer),
   * the mails then sent in a thread of their own, one after the other; the
   * recipients without a mail exchange.
   */
  lookUpAndSend(mail: Mail, sender: string, recipients: readonly string[]): Steps<string[]>;
}

/** What the server's sessions share: its domain, accounts and window. */
export class MailServerState {
  constructor(
    public domain: string,
    readonly accounts: MailAccount[],
    readonly language: PageLanguage,
    readonly log: (entry: EmailServerLogEntry) => void,
    /** After each change of a mailbox (EmailServer.kontenSpeichern). */
    readonly changed: () => void,
    /** The server's first address (primaryIPAdresse) and the wall clock, for a notice. */
    private readonly ipAddress: () => string,
    private readonly now: () => number,
    private readonly outbox: MailOutbox,
  ) {}

  /** EmailServer.sucheKonto: by name in any case. */
  account(username: string): MailAccount | undefined {
    const lower = username.toLowerCase();
    return this.accounts.find((each) => each.username.toLowerCase() === lower);
  }

  /** EmailServer.pruefeAufSelbeDomain, in any case; an address without "@" has no domain. */
  isOwnDomain(address: string): boolean {
    const at = address.indexOf('@');
    return at >= 0 && address.slice(at + 1).toLowerCase() === this.domain.toLowerCase();
  }

  /**
   * SMTPMitarbeiter.verarbeiteEmail: each of the domain's recipients gets
   * the mail as Java reads it anew; the others' go on to their domains (by
   * the server's thread); the sender hears of the unknown ones.
   */
  *deliver(mail: Mail, sender: string, recipients: readonly string[]): Steps {
    const unknown: string[] = [];
    const elsewhere: string[] = [];
    for (const recipient of recipients) {
      const account = this.isOwnDomain(recipient) ? this.account(javaSplit(recipient, '@')[0] ?? '') : undefined;
      if (account !== undefined) {
        account.mailbox.push({ mail: parseMail(formatMail(mail)), isNew: true, isMarkedForDeletion: false });
        this.log({ kind: 'stored', username: account.username });
      } else if (this.isOwnDomain(recipient) || !recipient.includes('@')) {
        unknown.push(recipient);
      } else {
        elsewhere.push(recipient);
      }
    }
    this.changed();
    // Java sends on the mail as it reads it anew; written for sending, that is the same text.
    if (elsewhere.length > 0) this.outbox.forward(mail, sender, elsewhere);
    if (unknown.length > 0) yield* this.notifyUnknown(mail, sender, unknown);
  }

  /** EmailServer.weiterleiten: the mail sent on; the sender hears of recipients without a mail exchange. */
  *sendOn(mail: Mail, sender: string, recipients: readonly string[]): Steps {
    const unknown = yield* this.outbox.lookUpAndSend(mail, sender, recipients);
    if (unknown.length > 0) yield* this.notifyUnknown(mail, sender, unknown);
  }

  /**
   * EmailServer.sendUnknownReceiverResponse: a notice to the sender, stored
   * when the sender is the domain's, else sent on with an empty sender; none
   * for an empty sender.
   */
  private *notifyUnknown(mail: Mail, sender: string, unknown: readonly string[]): Steps {
    const senderEntry = addressEntry(sender);
    const address = senderEntry.mailAddress;
    if (address === null || address === '') return;
    const text =
      'The mail could not be delivered either because user or mail domain is unknown.\n' +
      'Message could not be delivered to the following recipients:\n' +
      unknown.map((each) => `\t${each}\n`).join('') +
      `\nDate: ${shortDateTime(this.now(), this.language)}\n` +
      `Mail-Server: ${this.ipAddress()}\n` +
      '\n______________________________________________________________________\n' +
      formatMail(mail);
    const notice: Mail = {
      sender: addressEntry(`noreply@${this.domain}`),
      to: [mail.sender ?? { name: null, mailAddress: address }],
      cc: [],
      bcc: [],
      subject: 'Non Delivery Notification',
      text,
      dateReceived: '',
    };
    if (!this.isOwnDomain(address)) {
      yield* this.sendOn(notice, '<>', [addressText(senderEntry)!]);
      return;
    }
    const account = this.account(javaSplit(address, '@')[0] ?? '');
    if (account === undefined) return;
    account.mailbox.push({ mail: notice, isNew: true, isMarkedForDeletion: false });
    this.log({ kind: 'stored', username: account.username });
    this.changed();
  }
}

type SmtpState = 'start' | 'envelope' | 'data';

/** SMTPMitarbeiter: one connection's SMTP dialogue. */
export class SmtpSession {
  private state: SmtpState = 'start';
  private sender: string | undefined;
  private recipients: string[] = [];
  private source = '';
  closed = false;

  constructor(
    private readonly server: MailServerState,
    private readonly connection: MailConnection,
  ) {}

  private get texts() {
    return SMTP_TEXTS[this.server.language];
  }

  /** Sends, then writes the line (Java's senden). */
  private *reply(text: string): Steps {
    const sent = yield* this.connection.send(text);
    this.server.log(sent ? { kind: 'sent', address: this.connection.address, text } : { kind: 'sendFailed', address: this.connection.address });
  }

  /** The constructor's greeting. */
  *begin(): Steps {
    this.server.log({ kind: 'connectionOpened' });
    yield* this.reply(`${this.texts.welcome} ${this.server.domain}`);
  }

  private resetEnvelope(): void {
    this.sender = undefined;
    this.recipients = [];
    this.source = '';
  }

  /** SMTPMitarbeiter.verarbeiteNachricht. */
  *receive(message: string): Steps {
    this.server.log({ kind: 'received', address: this.connection.address, text: message });
    if (this.state === 'data') {
      const lines = javaSplit(message, '\n');
      if (lines.length > 0 && javaTrim(lines[lines.length - 1]!) === '.') {
        const mail = parseMail(this.source + message.slice(0, message.lastIndexOf('.')));
        yield* this.reply(this.texts.queued);
        const sender = this.sender ?? '';
        const recipients = this.recipients;
        this.state = 'envelope';
        this.resetEnvelope();
        yield* this.server.deliver(mail, sender, recipients);
      } else {
        this.source += message;
      }
      return;
    }
    if (javaTrim(message).toLowerCase() === 'quit') {
      yield* this.reply(this.texts.bye);
      this.closed = true;
      return;
    }
    const space = message.indexOf(' ');
    const word = javaTrim(space > 0 ? message.slice(0, space) : message).toLowerCase();
    if (word === 'helo' || word === 'ehlo') {
      yield* this.reply(`250 Hello ${space > 0 ? javaTrim(message.slice(space)) : ''}`);
      this.state = 'envelope';
      this.resetEnvelope();
      return;
    }
    if (word === 'noop') {
      yield* this.reply(this.texts.ok);
      return;
    }
    if (this.state === 'envelope') {
      const colon = message.indexOf(':');
      const command = javaTrim(colon > 0 ? message.slice(0, colon) : message).toLowerCase();
      const start = message.indexOf('<');
      const end = message.indexOf('>');
      const address = start > 0 && end > start ? javaTrim(message.slice(start + 1, end)) : undefined;
      if (command === 'mail from') {
        if (address !== undefined) this.sender = address;
        yield* this.reply(address !== undefined ? this.texts.senderOk : this.texts.syntax);
        return;
      }
      if (command === 'rcpt to') {
        if (address !== undefined) this.recipients.push(address);
        yield* this.reply(address !== undefined ? this.texts.recipientOk : this.texts.syntax);
        return;
      }
      if (command === 'data' && this.sender !== undefined && this.recipients.length > 0) {
        yield* this.reply(this.texts.data);
        this.state = 'data';
        return;
      }
    }
    yield* this.reply(this.texts.order);
  }
}

/** POP3Mitarbeiter: one connection's POP3 dialogue; messages numbered from 0, as Java numbers them. */
export class Pop3Session {
  private username: string | undefined;
  private userKnown = false;
  private account: MailAccount | undefined;
  closed = false;

  constructor(
    private readonly server: MailServerState,
    private readonly connection: MailConnection,
  ) {}

  /** Writes the line, then sends (Java's sendeAntwort). */
  private *reply(text: string): Steps {
    this.server.log({ kind: 'sent', address: this.connection.address, text });
    yield* this.connection.send(text);
  }

  *begin(): Steps {
    this.server.log({ kind: 'connectionOpened' });
    yield* this.reply('+OK POP3 server ready');
  }

  /** The message with a number, if there and not deleted. */
  private entry(argument: string | undefined): MailboxEntry | undefined {
    if (argument === undefined || !/^[+-]?[0-9]+$/.test(argument)) return undefined;
    const entry = this.account?.mailbox[Number.parseInt(argument, 10)];
    return entry === undefined || entry.isMarkedForDeletion ? undefined : entry;
  }

  private status(): string {
    const kept = this.account!.mailbox.filter((each) => !each.isMarkedForDeletion);
    return `+OK ${kept.length} ${kept.reduce((sum, each) => sum + mailSize(each.mail), 0)}`;
  }

  /** POP3Mitarbeiter.verarbeiteNachricht. */
  *receive(message: string): Steps {
    this.server.log({ kind: 'received', address: this.connection.address, text: message });
    const words = javaSplit(message, ' ');
    const command = (words[0] ?? '').toLowerCase();
    const argument = words[1];
    const loggedIn = this.account !== undefined;
    const noSuchMessage = '-ERR no such message';
    switch (command) {
      case 'user':
        if (loggedIn) {
          yield* this.reply('-ERR Please enter USER');
        } else if (argument !== undefined && this.server.account(argument) !== undefined) {
          this.userKnown = true;
          this.username = argument;
          yield* this.reply('+OK enter password');
        } else {
          // Java takes the name once a user was known, so that PASS fails.
          if (this.userKnown) this.username = argument ?? '';
          yield* this.reply('-ERR user or password wrong');
        }
        return;
      case 'pass': {
        if (loggedIn || !this.userKnown) {
          yield* this.reply('-ERR Please enter PASS');
          return;
        }
        const account = this.server.account(this.username!);
        if (argument !== undefined && account !== undefined && account.password === argument) {
          this.account = account;
          yield* this.reply('+OK Mailbox locked and ready');
        } else {
          yield* this.reply('-ERR user or password wrong');
        }
        return;
      }
      case 'quit':
        if (loggedIn) {
          this.account!.mailbox = this.account!.mailbox.filter((each) => !each.isMarkedForDeletion);
          this.server.changed();
        }
        yield* this.reply('+OK');
        this.closed = true;
        return;
      case 'noop':
        yield* this.reply(loggedIn ? '+OK' : '-ERR unknown command');
        return;
    }
    if (!loggedIn || !['stat', 'list', 'retr', 'dele', 'rset'].includes(command)) {
      yield* this.reply('-ERR unknown command');
      return;
    }
    const mailbox = this.account!.mailbox;
    switch (command) {
      case 'stat':
        yield* this.reply(this.status());
        return;
      case 'list':
        if (argument === undefined) {
          const lines = mailbox.flatMap((each, index) => (each.isMarkedForDeletion ? [] : [`${index} ${mailSize(each.mail)}\n`]));
          yield* this.reply(`${this.status()}\n${lines.join('')}`);
        } else {
          const entry = this.entry(argument);
          yield* this.reply(entry === undefined ? noSuchMessage : `+OK ${Number.parseInt(argument, 10)} ${mailSize(entry.mail)}`);
        }
        return;
      case 'retr': {
        const entry = this.entry(argument);
        if (entry === undefined) {
          yield* this.reply(noSuchMessage);
        } else {
          entry.isNew = false;
          this.server.changed();
          yield* this.reply(`+OK message follows \n${formatMail(entry.mail)}`);
        }
        return;
      }
      case 'dele': {
        const index = argument !== undefined && /^[+-]?[0-9]+$/.test(argument) ? Number.parseInt(argument, 10) : -1;
        const entry = mailbox[index];
        if (entry === undefined) {
          yield* this.reply(noSuchMessage);
        } else {
          entry.isMarkedForDeletion = true;
          this.server.changed();
          yield* this.reply('+OK message marked for delete');
        }
        return;
      }
      case 'rset':
        for (const each of mailbox) each.isMarkedForDeletion = false;
        this.server.changed();
        yield* this.reply('+OK');
        return;
    }
  }
}

const encode = (text: string) => new TextEncoder().encode(text);

/** SMTPServer, POP3Server: a server whose connections each hold a session. */
class MailProtocolServer extends TcpServerProgram {
  constructor(
    engine: NetworkRuntimeEngine,
    nodeId: Id,
    port: number,
    isActive: boolean,
    private readonly open: (connection: MailConnection) => SmtpSession | Pop3Session,
  ) {
    super(engine, nodeId, { port, isActive });
  }

  /** Never asked: each connection holds a session (converse). */
  protected answer(): string {
    return '';
  }

  protected override *converse(socketId: Id, address: string): Steps {
    const engine = this.engine;
    const session = this.open({
      address,
      *send(text: string): Steps<boolean> {
        return (yield* engine.sendTcpSteps(socketId, encode(text))) === 'sent';
      },
    });
    yield* session.begin();
    while (!session.closed) {
      const received = yield* engine.receiveTcpSteps(socketId);
      if (received.type !== 'message') return;
      yield* session.receive(new TextDecoder().decode(received.payload));
    }
  }
}

/** EmailServer: its SMTP and POP3 servers, switched on and off together. */
export class EmailServer {
  readonly log: ProgramLog<EmailServerLogEntry>;
  readonly state: MailServerState;
  private readonly smtp: MailProtocolServer;
  private readonly pop3: MailProtocolServer;
  /** The server's own thread (Anwendung.ausfuehren): it sends mails on. */
  private readonly commands: CommandThread;

  constructor(
    private readonly engine: NetworkRuntimeEngine,
    private readonly nodeId: Id,
    configuration: EmailServerSnapshot,
    changed: (accounts: readonly EmailServerAccount[], domain: string) => void,
    ipAddress: () => string,
    now: () => number,
  ) {
    this.log = new ProgramLog(engine);
    const accounts: MailAccount[] = configuration.accounts.map((account) => ({
      username: account.username,
      password: account.password,
      firstName: account.firstName,
      lastName: account.lastName,
      mailbox: account.mailbox.map(mailboxEntry),
    }));
    this.state = new MailServerState(
      configuration.domain,
      accounts,
      engine.state.topologySnapshot.language,
      (entry) => this.log.write(entry),
      () => changed(this.accounts(), this.state.domain),
      ipAddress,
      now,
      {
        forward: (mail, sender, recipients) => {
          this.commands.hand(() => this.state.sendOn(mail, sender, recipients));
          engine.resumeThreads();
        },
        lookUpAndSend: (mail, sender, recipients) => this.lookUpAndSend(mail, sender, recipients),
      },
    );
    this.commands = new CommandThread(engine);
    // POP3 first, as EmailServer.starten (its socket draws the first initial sequence number).
    this.pop3 = new MailProtocolServer(engine, nodeId, POP3_PORT, configuration.isActive, (connection) => new Pop3Session(this.state, connection));
    this.smtp = new MailProtocolServer(engine, nodeId, SMTP_PORT, configuration.isActive, (connection) => new SmtpSession(this.state, connection));
  }

  get isActive(): boolean {
    return this.smtp.isActive;
  }

  /** Both servers on or off; from the window's button, with its line (emailserver_msg2, msg3). */
  setActive(active: boolean, fromWindow = false): void {
    this.pop3.setActive(active);
    this.smtp.setActive(active);
    if (fromWindow) this.log.write({ kind: 'switched', active });
  }

  get domain(): string {
    return this.state.domain;
  }

  /** EmailServer.setMailDomain: a domain name as Java's pattern takes it, not empty; false for none. The window takes it only while the server is off. */
  setDomain(domain: string): boolean {
    if (domain === '' || !isDomainName(domain)) return false;
    this.state.domain = domain;
    this.state.changed();
    return true;
  }

  /** EmailServer.benutzerHinzufuegen: a new account, empty; false when the server has the user name already, in any case. */
  addAccount(account: { readonly username: string; readonly password: string; readonly firstName: string; readonly lastName: string }): boolean {
    if (this.state.account(account.username) !== undefined) return false;
    this.state.accounts.push({ ...account, mailbox: [] });
    this.state.changed();
    return true;
  }

  /** EmailServer.kontoLoeschen: the account of the user name, as written; false when there is none. */
  removeAccount(username: string): boolean {
    const index = this.state.accounts.findIndex((account) => account.username === username);
    if (index < 0) return false;
    this.state.accounts.splice(index, 1);
    this.state.changed();
    return true;
  }

  /**
   * SMTPClient.versendeEmail(null, …): each recipient's mail exchange looked
   * up here, then a new SMTP client sends the mail to each, one after the
   * other, in its own thread; the recipients without a mail exchange.
   */
  private *lookUpAndSend(mail: Mail, sender: string, recipients: readonly string[]): Steps<string[]> {
    const targets: [string, string][] = [];
    const unknown: string[] = [];
    for (const each of javaSplit(recipients.join(','), ',')) {
      if (javaTrim(each) === '') continue;
      const recipient = addressEntry(javaTrim(each)).mailAddress;
      if (recipient === null) continue;
      const domain = javaSplit(recipient, '@')[1];
      const resolution = domain === undefined ? undefined : yield* this.engine.resolveDnsMailServerSteps(this.nodeId, domain);
      const address = resolution?.type === 'resolved' ? resolution.address : undefined;
      if (address === undefined) unknown.push(recipient);
      else targets.push([address, recipient]);
    }
    if (targets.length > 0) {
      const engine = this.engine;
      const nodeId = this.nodeId;
      const log = (entry: SmtpClientLogEntry) => this.log.write(entry);
      engine.startThread(
        (function* (): Steps {
          // A new thread: it begins after the one that made it goes on (the worker reads its next message first).
          yield pause(engine.state.currentTimeMilliseconds);
          for (const [address, recipient] of targets) yield* sendMailSteps(engine, nodeId, log, address, SMTP_SERVER_PORT, mail, sender, recipient);
        })(),
      );
    }
    return unknown;
  }

  /** The accounts as the model keeps them. */
  accounts(): EmailServerAccount[] {
    let id = 1;
    return this.state.accounts.map((account) => ({
      username: account.username,
      password: account.password,
      firstName: account.firstName,
      lastName: account.lastName,
      mailbox: account.mailbox.map((entry) => emailMessage(entry, id++)),
    }));
  }
}
