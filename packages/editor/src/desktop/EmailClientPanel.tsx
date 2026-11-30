// A computer's e-mail program, after Java's GUIApplicationEmailAnwendungWindow:
// the buttons to fetch, write, answer and delete a mail and to set up the
// account above, the inbox and the sent mails, the mail chosen below (Java's
// welcome before one is). Writing and the account open a window over the
// program, as Java's desktop shows them; Java's message dialogs show as a
// notice with its OK. The program is the room's: what the panel shows is its
// view, and it checks a mail and an account as Java's window does before it
// hands them over; a failure the program had comes as Java's dialog does.
//
// Better than Java: deleting deletes the mail chosen in the folder shown
// (Java's deleted the one chosen before in the other folder, where there was
// one).

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { accountOfForm, mailFormProblem, validMailField, type AccountForm, type EmailClientLogEntry, type LogLine, type MailForm } from '@mdg-filius/core';
import { inboxRow, replyForm, sentRow, type EmailClientView } from '@mdg-filius/protocol';
import answerIcon from '../assets/desktop/email_email_antworten.png';
import composeIcon from '../assets/desktop/email_email_verfassen.png';
import fetchIcon from '../assets/desktop/email_emails_abholen.png';
import welcomeIcon from '../assets/desktop/email_icon.png';
import sentIcon from '../assets/desktop/email_ordner_gesendet.png';
import inboxIcon from '../assets/desktop/email_ordner_posteingang.png';
import { useTranslate } from '../i18n/i18n.js';
import type { Simulation } from '../simulation/useSimulation.js';
import { mailFailureText } from './mailLines.js';

type Folder = 'inbox' | 'sent';
const NO_LINES: readonly LogLine<EmailClientLogEntry>[] = [];
const EMPTY_MAIL: MailForm = { to: '', cc: '', bcc: '', subject: '', text: '' };

/** The account dialog's fields for the program's account; Java's ports for a new one. */
function accountForm(view: EmailClientView): AccountForm {
  const account = view.account;
  if (account === null) return { name: '', email: '', pop3Host: '', pop3Port: '110', smtpHost: '', smtpPort: '25', username: '', password: '' };
  return {
    name: `${account.firstName} ${account.lastName}`,
    email: account.email,
    pop3Host: account.pop3Host,
    pop3Port: String(account.pop3Port),
    smtpHost: account.smtpHost,
    smtpPort: String(account.smtpPort),
    username: account.username,
    password: account.password,
  };
}

const ACCOUNT_FIELDS = ['name', 'email', 'pop3Host', 'pop3Port', 'smtpHost', 'smtpPort', 'username', 'password'] as const;

export function EmailClientPanel({ node, simulation }: { readonly node: string; readonly simulation: Simulation }) {
  const t = useTranslate();
  const topic = `app:${node}/emailClient` as const;
  const { watch, act } = simulation;
  useEffect(() => watch([topic]), [watch, topic]);
  const view = simulation.views.get(topic) as EmailClientView | null | undefined;
  const app = simulation.apps.get(topic);
  const lines = (app?.lines as readonly LogLine<EmailClientLogEntry>[] | undefined) ?? NO_LINES;
  const [folder, setFolder] = useState<Folder>('inbox');
  const [chosen, setChosen] = useState<{ readonly folder: Folder; readonly index: number } | null>(null);
  const [compose, setCompose] = useState<MailForm | null>(null);
  const [account, setAccount] = useState<AccountForm | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // A failure the program had since the window opened: Java's dialog with its message.
  const seen = useRef(lines.length);
  useEffect(() => {
    const from = Math.max(seen.current, app?.live ?? 0);
    seen.current = lines.length;
    const failed = lines.slice(from).filter((line) => line.kind === 'failed');
    if (failed.length > 0) setNotice(mailFailureText((failed.at(-1) as Extract<EmailClientLogEntry, { kind: 'failed' }>).failure, t));
  }, [lines, app?.live, t]);

  if (view === null || view === undefined) return <div className="mail-client" />;
  const mails = folder === 'inbox' ? view.inbox : view.sent;
  const chosenMail = chosen !== null && chosen.folder === folder ? mails[chosen.index] : undefined;

  const send = (event: FormEvent) => {
    event.preventDefault();
    if (compose === null) return;
    const problem = mailFormProblem(compose, view.account !== null);
    if (problem !== undefined) {
      setNotice(t(`emailClient.${problem}`));
      return;
    }
    act(node, 'emailClient', 'send', { ...compose });
    setCompose(null);
    setFolder('sent');
    setChosen(null);
  };
  const saveAccount = (event: FormEvent) => {
    event.preventDefault();
    if (account === null) return;
    if (accountOfForm(account) === undefined) {
      setNotice(t('emailClient.accountInvalid'));
      return;
    }
    act(node, 'emailClient', 'setAccount', { ...account });
    setAccount(null);
  };
  const answer = () => {
    if (chosenMail === undefined) return setCompose(EMPTY_MAIL);
    const reply = replyForm(chosenMail, { re: t('emailClient.re'), wrote: t('emailClient.wrote') });
    setCompose({ ...EMPTY_MAIL, ...reply });
  };
  const remove = () => {
    if (chosenMail === undefined || chosen === null) return;
    act(node, 'emailClient', 'removeMail', { folder: chosen.folder, index: chosen.index });
    setChosen(null);
  };

  return (
    <div className="mail-client">
      <div className="mail-toolbar" role="toolbar">
        <button
          type="button"
          title={t('emailClient.fetch')}
          aria-label={t('emailClient.fetch')}
          onClick={() => {
            act(node, 'emailClient', 'fetch');
            setFolder('inbox');
          }}
        >
          <img src={fetchIcon} alt="" />
        </button>
        <button type="button" title={t('emailClient.compose')} aria-label={t('emailClient.compose')} onClick={() => setCompose(EMPTY_MAIL)}>
          <img src={composeIcon} alt="" />
        </button>
        <button type="button" title={t('emailClient.answer')} aria-label={t('emailClient.answer')} onClick={answer}>
          <img src={answerIcon} alt="" />
        </button>
        <button type="button" title={t('emailClient.deleteHint')} onClick={remove}>
          {t('emailClient.delete')}
        </button>
        <button type="button" title={t('emailClient.accountHint')} onClick={() => setAccount(accountForm(view))}>
          {t('emailClient.account')}
        </button>
      </div>
      <div className="mail-tabs" role="tablist">
        {(['inbox', 'sent'] as const).map((each) => (
          <button key={each} type="button" role="tab" aria-selected={folder === each} onClick={() => setFolder(each)}>
            <img src={each === 'inbox' ? inboxIcon : sentIcon} alt="" />
            {t(`emailClient.${each}`)}
          </button>
        ))}
      </div>
      <div className="mail-list" role="tabpanel" aria-label={t(`emailClient.${folder}`)}>
        <table>
          <thead>
            <tr>
              <th>{t(folder === 'inbox' ? 'emailClient.sender' : 'emailClient.recipient')}</th>
              <th>{t('emailClient.subject')}</th>
            </tr>
          </thead>
          <tbody>
            {mails.map((mail, index) => {
              const [who, subject] = folder === 'inbox' ? inboxRow(mail) : sentRow(mail);
              return (
                <tr key={index} aria-selected={chosen?.folder === folder && chosen.index === index} onClick={() => setChosen({ folder, index })}>
                  <td>{who}</td>
                  <td>{subject}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mail-preview" aria-label={t('emailClient.preview')}>
        {chosenMail === undefined ? (
          <p className="mail-welcome">
            <img src={welcomeIcon} alt="" />
            {`${t('emailClient.welcome')}!`}
          </p>
        ) : (
          <pre>{chosenMail.text}</pre>
        )}
      </div>
      {compose === null ? null : (
        <form className="mail-dialog" aria-label={t('emailClient.composeTitle')} onSubmit={send}>
          <h4>{t('emailClient.composeTitle')}</h4>
          <div className="mail-dialog-buttons">
            <button type="submit">{t('emailClient.send')}</button>
            <button type="button" onClick={() => setCompose(null)}>
              {t('emailClient.cancel')}
            </button>
          </div>
          <select aria-label={t('emailClient.sender')} value={view.account?.username ?? ''} disabled>
            {view.account === null ? <option value="" /> : <option value={view.account.username}>{view.account.username}</option>}
          </select>
          {(['to', 'cc', 'bcc', 'subject'] as const).map((field) => (
            <label key={field}>
              <span>{t(`emailClient.${field}Label`)}</span>
              <input
                value={compose[field]}
                aria-invalid={field === 'subject' || validMailField(compose[field]) ? undefined : 'true'}
                autoCapitalize="off"
                spellCheck={field === 'subject'}
                onChange={(event) => setCompose({ ...compose, [field]: event.target.value })}
              />
            </label>
          ))}
          <textarea aria-label={t('emailClient.text')} value={compose.text} onChange={(event) => setCompose({ ...compose, text: event.target.value })} />
        </form>
      )}
      {account === null ? null : (
        <form className="mail-dialog" aria-label={t('emailClient.accountTitle')} onSubmit={saveAccount}>
          <h4>{t('emailClient.accountTitle')}</h4>
          {ACCOUNT_FIELDS.map((field) => (
            <label key={field}>
              <span>{t(`emailClient.${field}`)}</span>
              <input
                type={field === 'password' ? 'password' : 'text'}
                value={account[field]}
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                autoComplete={field === 'password' ? 'new-password' : 'off'}
                onChange={(event) => setAccount({ ...account, [field]: event.target.value })}
              />
            </label>
          ))}
          <div className="mail-dialog-buttons">
            <button type="submit">{t('emailClient.save')}</button>
            <button type="button" onClick={() => setAccount(null)}>
              {t('emailClient.cancel')}
            </button>
          </div>
        </form>
      )}
      {notice === null ? null : (
        <div className="mail-question" role="alertdialog" aria-label={notice}>
          <p>{notice}</p>
          <button type="button" onClick={() => setNotice(null)}>
            {t('mail.ok')}
          </button>
        </div>
      )}
    </div>
  );
}
