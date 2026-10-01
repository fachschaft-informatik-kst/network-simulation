// FILIUS' e-mail program (filius.software.email: EmailAnwendung, SMTPClient,
// POP3Client) and the SMTP client its server sends mails on with. The
// program sends a mail to its account's SMTP server, one connection for each
// recipient, and fetches the account's mails from its POP3 server (each
// retrieved, then deleted). The window shows a failure's message; the
// program also writes how each connection went, as Java tells its
// observers.
//
// Departures from Java (emailClientJava.test.ts names each):
// - a connection attempt sends three SYNs, as every TCP connection in the
//   core (Java's client sends one, tcpJava.test.ts);
// - the account's SMTP port counts (Java always connects to 25).

import type { Id } from '../../ids.js';
import type { EmailClientAccount, EmailMessage } from '../config.js';
import { addressEntry, addressList, emailMessage, formatMail, isMailAddress, javaSplit, parseMail, type Mail, type MailboxEntry } from '../email.js';
import type { NetworkRuntimeEngine } from '../engine.js';
import { javaTrim } from '../http.js';
import { pause, type Steps } from '../threads.js';
import type { ConnectFailure } from './echo.js';
import { CommandThread, ProgramLog } from './program.js';

export const SMTP_SERVER_PORT = 25;

/** Why a mail could not be sent or fetched: the server's answer, or the connection. */
export type MailFailure =
  /** An answer the client did not expect (Java throws Exception(answer)). */
  | { readonly kind: 'answer'; readonly text: string }
  /** The connection could not be made (TCPSocket's exceptions). */
  | { readonly kind: 'connect'; readonly failure: ConnectFailure }
  /** The connection ended while the client waited for an answer (sw_tcpsocket_msg9). */
  | { readonly kind: 'receiveFailed' };

/** What the SMTP client tells the program it works for (EmailAnwendung or EmailServer). */
export type SmtpClientLogEntry =
  /** EmailServer.LINE_SEPARATOR: a connection begins. */
  | { readonly kind: 'connectionStarting' }
  /** sw_smtpclient_msg1, msg2. */
  | { readonly kind: 'smtpConnected'; readonly address: string; readonly port: number }
  /** sw_smtpclient_msg4 and the recipient. */
  | { readonly kind: 'mailSent'; readonly recipients: string }
  /** sw_smtpclient_msg1, msg3. */
  | { readonly kind: 'smtpDisconnected'; readonly address: string; readonly port: number }
  | { readonly kind: 'failed'; readonly failure: MailFailure };

export type EmailClientLogEntry = SmtpClientLogEntry;

const encode = (text: string) => new TextEncoder().encode(text);
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

/** EingabenUeberpruefung.musterMindEinZeichen: at least one character, no line break. */
const hasCharacters = (text: string) => /^[^\n\r\u0085\u2028\u2029]+$/.test(text);

/** A thrown failure of a dialogue (Java's exceptions). */
class DialogueFailure extends Error {
  constructor(readonly failure: MailFailure) {
    super(failure.kind);
  }
}

/** A client's connection to a server, as Java's TCPSocket of a ClientAnwendung. */
class ClientConnection {
  private constructor(
    private readonly engine: NetworkRuntimeEngine,
    readonly socketId: Id,
    readonly address: string,
    readonly port: number,
  ) {}

  /**
   * initialisiereSocket: the address (or name) resolved in the program's
   * thread, then connected by the new socket's thread, which begins after
   * what is already awake at this time (the last connection's close sends
   * its FIN first); the failure otherwise.
   */
  static *open(engine: NetworkRuntimeEngine, nodeId: Id, host: string, port: number): Steps<ClientConnection | ConnectFailure> {
    const address = yield* engine.resolveHostSteps(nodeId, host);
    if (address === undefined) return 'unresolved';
    yield pause(engine.state.currentTimeMilliseconds);
    const socketId = engine.openTcpClientSocket(nodeId, address, port);
    const result = socketId === undefined ? 'invalidSocket' : yield* engine.connectTcpSteps(socketId);
    if (result !== 'connected') return result === 'timedOut' ? 'timedOut' : 'failed';
    return new ClientConnection(engine, socketId!, address, port);
  }

  *send(text: string): Steps {
    yield* this.engine.sendTcpSteps(this.socketId, encode(text));
  }

  /** TCPSocket.empfangen: the next message; a failure when the connection ends. */
  *receive(): Steps<string> {
    const received = yield* this.engine.receiveTcpSteps(this.socketId);
    if (received.type !== 'message') throw new DialogueFailure({ kind: 'receiveFailed' });
    return decode(received.payload);
  }

  close(): void {
    this.engine.requestTcpClose(this.socketId);
  }
}

/**
 * SMTPClient.initialisiereSocket, versenden, schliesseSocket: one mail to
 * one server for the recipients given (a comma list), told to `log`; true
 * when the server took it.
 */
export function* sendMailSteps(
  engine: NetworkRuntimeEngine,
  nodeId: Id,
  log: (entry: SmtpClientLogEntry) => void,
  server: string,
  port: number,
  mail: Mail,
  sender: string,
  recipients: string,
): Steps<boolean> {
  log({ kind: 'connectionStarting' });
  const connection = yield* ClientConnection.open(engine, nodeId, server, port);
  if (typeof connection === 'string') {
    log({ kind: 'failed', failure: { kind: 'connect', failure: connection } });
    return false;
  }
  log({ kind: 'smtpConnected', address: connection.address, port: connection.port });
  let sent = false;
  try {
    sent = yield* smtpDialogue(engine, nodeId, connection, mail, sender, recipients);
    log({ kind: 'mailSent', recipients });
  } catch (error) {
    if (!(error instanceof DialogueFailure)) throw error;
    log({ kind: 'failed', failure: error.failure });
  }
  connection.close();
  log({ kind: 'smtpDisconnected', address: connection.address, port: connection.port });
  return sent;
}

/** SMTPClient.versenden: HELO, MAIL FROM, RCPT TO, DATA, the mail, QUIT; false where Java gives up without a word. */
function* smtpDialogue(engine: NetworkRuntimeEngine, nodeId: Id, connection: ClientConnection, mail: Mail, sender: string, recipients: string): Steps<boolean> {
  const expect = function* (command: string, accepted: (answer: string) => boolean): Steps {
    yield* connection.send(command);
    const answer = yield* connection.receive();
    if (!accepted(answer)) throw new DialogueFailure({ kind: 'answer', text: answer });
  };
  const code = (answer: string) => answer.slice(0, 3);
  if (!(yield* connection.receive()).startsWith('220')) return false;
  yield* expect(`HELO ${engine.networkInterfaces(nodeId)[0]?.ipAddress ?? 'null'}`, (answer) => answer.startsWith('250'));
  const senderAddress = addressEntry(sender).mailAddress;
  if (senderAddress === null || (senderAddress !== '' && !isMailAddress(senderAddress))) return false;
  yield* expect(`MAIL FROM: <${senderAddress}>`, (answer) => code(answer) === '250');
  for (const recipient of javaSplit(recipients, ',')) {
    if (!isMailAddress(recipient)) return false;
    yield* expect(`RCPT TO:<${recipient}>`, (answer) => code(answer) === '250' || code(answer) === '251');
  }
  yield* expect('DATA', (answer) => code(answer) === '354');
  yield* expect(`${formatMail(mail)}\r\n.\r\n`, (answer) => answer.startsWith('250'));
  yield* connection.send('QUIT');
  yield* connection.receive();
  return true;
}

/**
 * POP3Client.emailsHolen: connected to the server, logged in, each mail
 * retrieved (and handed to `received`) and deleted, then QUIT; a failure
 * told to `log`.
 */
export function* fetchMailSteps(
  engine: NetworkRuntimeEngine,
  nodeId: Id,
  log: (entry: EmailClientLogEntry) => void,
  server: string,
  port: number,
  username: string,
  password: string,
  received: (mail: Mail) => void,
): Steps {
  const connection = yield* ClientConnection.open(engine, nodeId, server, port);
  if (typeof connection === 'string') {
    log({ kind: 'failed', failure: { kind: 'connect', failure: connection } });
    return;
  }
  const expect = function* (command: string): Steps<string> {
    yield* connection.send(command);
    const answer = yield* connection.receive();
    if (!answer.startsWith('+OK')) throw new DialogueFailure({ kind: 'answer', text: answer });
    return answer;
  };
  try {
    // Java's chain of erfolg: a step that cannot be taken ends it without a word; QUIT comes in any case.
    if ((yield* connection.receive()).startsWith('+') && hasCharacters(username)) {
      yield* expect(`USER ${username}`);
      if (hasCharacters(password)) {
        yield* expect(`PASS ${password}`);
        const count = Number.parseInt(javaSplit(yield* expect('STAT'), ' ')[1] ?? '', 10);
        const numbers =
          count > 0
            ? javaSplit(yield* expect('LIST'), '\n')
                .slice(1)
                .map((line) => Number.parseInt(javaSplit(line, ' ')[0] ?? '', 10))
            : [];
        for (const number of numbers) {
          const answer = yield* expect(`RETR ${number}`);
          const lineEnd = answer.indexOf('\n');
          if (lineEnd > 0) received(parseMail(answer.slice(lineEnd + 1)));
          yield* expect(`DELE ${number}`);
        }
      }
    }
    yield* expect('QUIT');
  } catch (error) {
    if (!(error instanceof DialogueFailure)) throw error;
    log({ kind: 'failed', failure: error.failure });
  }
  connection.close();
}

/** What the program's window asks for a mail (GUIApplicationEmailAnwendungWindow). */
export interface MailForm {
  readonly to: string;
  readonly cc: string;
  readonly bcc: string;
  readonly subject: string;
  readonly text: string;
}

/** Why the window does not send (emailanwendung_msg47, msg20, msg21). */
export type MailFormProblem = 'noAccount' | 'invalidAddress' | 'noRecipient';

/** The window's mailPruefen: each address of the field, if any, as Java's pattern wants it. */
const validField = (field: string) => javaTrim(field) === '' || javaSplit(field, ',').every((each) => isMailAddress(javaTrim(each)));

/** A mail of the program's folders, as the model holds it. */
function entryOf(message: EmailMessage): MailboxEntry {
  const sender = message.from.name === null && message.from.mailAddress === null ? null : message.from;
  return {
    mail: {
      sender,
      to: message.to,
      cc: message.cc,
      bcc: message.bcc,
      subject: message.subject,
      text: message.body,
      dateReceived: message.receivedAtMilliseconds === undefined ? '' : String(message.receivedAtMilliseconds),
    },
    isNew: message.isNew,
    isMarkedForDeletion: message.isMarkedForDeletion,
  };
}

/** The program's folders back in the model: numbered from 1, inbox, sent, drafts. */
export interface EmailClientFolders {
  readonly inbox: readonly EmailMessage[];
  readonly sent: readonly EmailMessage[];
  readonly drafts: readonly EmailMessage[];
  readonly nextMessageID: number;
}

/** EmailAnwendung: its account, inbox and sent mails. */
export class EmailClient {
  readonly log: ProgramLog<EmailClientLogEntry>;
  readonly account: EmailClientAccount | null;
  readonly inbox: MailboxEntry[];
  readonly sent: MailboxEntry[];
  private readonly drafts: readonly EmailMessage[];
  /** The SMTP client's and the POP3 client's threads. */
  private readonly smtp: CommandThread;
  private readonly pop3: CommandThread;

  constructor(
    private readonly engine: NetworkRuntimeEngine,
    private readonly nodeId: Id,
    configuration: { readonly account: EmailClientAccount | null; readonly inbox: readonly EmailMessage[]; readonly sent: readonly EmailMessage[]; readonly drafts: readonly EmailMessage[] },
    private readonly changed: (folders: EmailClientFolders) => void,
  ) {
    this.log = new ProgramLog(engine);
    this.account = configuration.account;
    this.inbox = configuration.inbox.map(entryOf);
    this.sent = configuration.sent.map(entryOf);
    this.drafts = configuration.drafts;
    this.smtp = new CommandThread(engine);
    this.pop3 = new CommandThread(engine);
  }

  /**
   * The window's send button: the mail made from the form (the account's
   * name and address as sender), sent to the account's SMTP server, one
   * connection for each recipient (EmailAnwendung.versendeEmail).
   */
  send(form: MailForm): MailFormProblem | undefined {
    const account = this.account;
    if (account === null) return 'noAccount';
    if (![form.to, form.cc, form.bcc].every(validField)) return 'invalidAddress';
    const mail: Mail = {
      // AddressEntry trims the name: without a last name, Java's window leaves out the space.
      sender: addressEntry(`${account.firstName} ${account.lastName} <${account.email}>`),
      to: addressList(form.to),
      cc: addressList(form.cc),
      bcc: addressList(form.bcc),
      subject: form.subject,
      text: form.text,
      dateReceived: '',
    };
    if (mail.to.length + mail.cc.length + mail.bcc.length === 0) return 'noRecipient';
    // Java joins the addresses into a comma list and reads them back (EmailAnwendung.versendeEmail, SMTPClient.versendeEmail).
    const recipients = [...mail.to, ...mail.cc, ...mail.bcc].map((each) => each.mailAddress).filter((each): each is string => each !== null);
    const entry: MailboxEntry = { mail, isNew: true, isMarkedForDeletion: false };
    for (const recipient of recipients) {
      this.smtp.hand(() => this.sendTo(entry, recipient));
    }
    this.engine.resumeThreads();
    return undefined;
  }

  private *sendTo(entry: MailboxEntry, recipient: string): Steps {
    const account = this.account!;
    const sent = yield* sendMailSteps(this.engine, this.nodeId, (each) => this.log.write(each), account.smtpHost, account.smtpPort, entry.mail, account.email, recipient);
    if (sent && !this.sent.includes(entry)) {
      this.sent.push(entry);
      this.changed(this.folders());
    }
  }

  /** The window's fetch button: the account's mails from its POP3 server (EmailAnwendung.emailsAbholenEmails). */
  fetch(): boolean {
    const account = this.account;
    if (account === null) return false;
    this.pop3.hand(() =>
      fetchMailSteps(this.engine, this.nodeId, (each) => this.log.write(each), account.pop3Host, account.pop3Port, account.username, account.password, (mail) => {
        this.inbox.push({ mail, isNew: true, isMarkedForDeletion: false });
        this.changed(this.folders());
      }),
    );
    this.engine.resumeThreads();
    return true;
  }

  /** The folders as the model keeps them. */
  folders(): EmailClientFolders {
    let id = 1;
    const inbox = this.inbox.map((entry) => emailMessage(entry, id++));
    const sent = this.sent.map((entry) => ({ ...emailMessage(entry, id++), isSent: true }));
    const drafts = this.drafts.map((message) => ({ ...message, id: id++ }));
    return { inbox, sent, drafts, nextMessageID: id };
  }
}
