// SPDX-License-Identifier: GPL-3.0-only
import { useEffect, useState } from 'react';
import { changeFiles, fileText, installedSoftware, setSoftware, softwareActive, writeRunState, type Software } from '@mdg-filius/doc';
import { useLanguage, useTranslate } from '../i18n/i18n.js';
import type { Change } from './NameField.js';

const SERVICES = [
  { program: 'webServer', port: 'HTTP · TCP 80 (Standard)', server: true },
  { program: 'dnsServer', port: 'UDP 53', server: true },
  { program: 'emailServer', port: 'SMTP / POP3', server: true },
  { program: 'echoServer', port: 'TCP 55555 (Standard)', server: true },
  { program: 'webBrowser', port: 'HTTP', server: false },
  { program: 'commandPrompt', port: 'Ping · IP · DNS', server: false },
  { program: 'gnutella', port: 'Peer-to-Peer', server: false },
  { program: 'fileExplorer', port: '', server: false },
] as const satisfies readonly { program: Software; port: string; server: boolean }[];

const INDEX = '/webserver/index.html';

export function ClassroomServices({ change, onLaunch, onDhcp, dhcpClient }: {
  readonly change: Change;
  readonly onLaunch: (program: Software) => void;
  readonly onDhcp: () => void;
  readonly dhcpClient: boolean;
}) {
  const t = useTranslate();
  const language = useLanguage();
  const installed = installedSoftware(change.doc, change.id) ?? [];
  const share = fileText(change.doc, change.id, '/networklab-share/accounts.json')?.toString();
  const [shareDraft,setShareDraft] = useState(share ?? '');
  const [shareMessage,setShareMessage] = useState('');
  useEffect(()=>setShareDraft(share ?? ''),[share,change.id]);
  const html = fileText(change.doc, change.id, INDEX)?.toString();
  const [draft, setDraft] = useState(html ?? '');
  const [htmlMessage, setHtmlMessage] = useState('');
  const [editingHtml, setEditingHtml] = useState(false);
  useEffect(() => { setDraft(html ?? ''); }, [html, change.id]);

  const install = (program: Software) => change.run(() =>
    setSoftware(change.doc, change.id, { install: [program], remove: [] }, language, change.origin));
  const setActive = (program: Software, active: boolean) => change.run(() =>
    writeRunState(change.doc, new Map([[change.id, { active: { [program]: active } }]]), change.origin));
  function saveShare() {
    try {
      const accounts = JSON.parse(shareDraft);
      if (!Array.isArray(accounts) || !accounts.length || accounts.length > 32 || !accounts.every(a=>a && typeof a.user==='string' && /^[a-zA-Z0-9_-]{1,32}$/.test(a.user) && typeof a.password==='string' && a.password.length>0 && a.password.length<=64 && ['reader','editor'].includes(a.role)) || new Set(accounts.map(a=>a.user)).size!==accounts.length) throw new Error('Ungültige Konten oder Rollen.');
      change.run(()=>changeFiles(change.doc,change.id,change.origin,files=>{
        if(!files.contains('/networklab-share')) files.createDirectory('/networklab-share');
        files.writeTextFile('/networklab-share/accounts.json',JSON.stringify(accounts,null,2));
        if(!files.contains('/networklab-share/notes.txt')) files.writeTextFile('/networklab-share/notes.txt','Virtuelle gemeinsame Notiz');
      }));
      setShareMessage('Dateidienst konfiguriert.');
    } catch(error) { setShareMessage(String(error)); }
  }
  function saveHtml() {
    try {
      if (html === undefined) throw new Error(t('classroom.htmlUnavailable'));
      change.run(() => changeFiles(change.doc, change.id, change.origin, files => files.writeTextFile(INDEX, draft)));
      setHtmlMessage(t('classroom.htmlSaved'));
    } catch (error) { setHtmlMessage(String(error)); }
  }
  return (
    <section className="classroom-services" aria-label={t('classroom.services')}>
      <h3>{t('classroom.services')}</h3>
      <p>{t('classroom.servicesHint')}</p>
      <div className="classroom-service card">
        <div><strong>{t('sheet.dhcpServer')}</strong><small>UDP 67 / 68</small></div>
        <button className="btn btn-sm btn-outline-primary" type="button" disabled={dhcpClient} onClick={onDhcp}>{t('classroom.configure')}</button>
      </div>
      {SERVICES.map(({ program, port, server }) => {
        const present = installed.includes(program);
        const active = softwareActive(change.doc, change.id, program) === true;
        return <div className="classroom-service card" key={program}>
          <div><strong>{t(`program.${program}`)}</strong>{port && <small>{port}</small>}</div>
          {present
            ? <button className="btn btn-sm btn-outline-primary" type="button" onClick={() => onLaunch(program)} aria-label={t('classroom.openProgram', { program: t(`program.${program}`) })}>{t('classroom.open')}</button>
            : <button className="btn btn-sm btn-outline-primary" type="button" onClick={() => install(program)} aria-label={t('classroom.installProgram', { program: t(`program.${program}`) })}>{t('classroom.install')}</button>}
          {present && server && <label className="classroom-start form-check"><input className="form-check-input" type="checkbox" checked={active} onChange={event => setActive(program, event.target.checked)} aria-label={t('classroom.startProgram', { program: t(`program.${program}`) })}/>{t('classroom.startOnSimulation')}</label>}
          {present && program === 'webServer' && <div className="classroom-html">
            <details><summary>Zentraler Dateidienst (HTTP)</summary>
              <p className="small">Virtuelle Textdatei mit Lese- und Schreibrechten. Nur fiktive Zugangsdaten verwenden.</p>
              <button type="button" className="btn btn-sm btn-outline-primary" onClick={()=>setShareDraft(JSON.stringify([{user:'gast',password:'lesen',role:'reader'},{user:'team',password:'schreiben',role:'editor'}],null,2))}>Beispielkonten einsetzen</button>
              <label><span>Konten und Rollen (JSON)</span><textarea className="form-control font-monospace" rows={6} value={shareDraft} onChange={e=>setShareDraft(e.target.value)}/></label>
              <button type="button" className="btn btn-sm btn-primary" onClick={saveShare} disabled={!shareDraft.trim()}>Dateidienst konfigurieren</button>
              <small>Nach Webserver-Start: /networklab-share.html im virtuellen Browser aufrufen.</small>
              {shareMessage && <p role="status">{shareMessage}</p>}
            </details>
          </div>}
          {present && program === 'webServer' && <div className="classroom-html">
            <button className="btn btn-sm btn-outline-primary" type="button" aria-expanded={editingHtml} onClick={() => setEditingHtml(value => !value)}>{t('classroom.editHtml')}</button>
            {editingHtml && (html === undefined ? <p>{t('classroom.htmlUnavailable')}</p> : <>
              <label><span>{INDEX}</span><textarea className="form-control font-monospace" aria-label={INDEX} rows={8} value={draft} spellCheck={false} onChange={event => { setDraft(event.target.value); setHtmlMessage(''); }}/></label>
              <button className="btn btn-sm btn-outline-primary" type="button" disabled={draft === html} onClick={saveHtml}>{t('classroom.saveHtml')}</button>
              {draft !== html && <small>{t('classroom.htmlDraft')}</small>}
              {htmlMessage && <p role="status">{htmlMessage}</p>}
            </>)}
          </div>}
        </div>;
      })}
    </section>
  );
}
