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
  const html = fileText(change.doc, change.id, INDEX)?.toString();
  const [draft, setDraft] = useState(html ?? '');
  const [htmlMessage, setHtmlMessage] = useState('');
  const [editingHtml, setEditingHtml] = useState(false);
  useEffect(() => { setDraft(html ?? ''); }, [html, change.id]);

  const install = (program: Software) => change.run(() =>
    setSoftware(change.doc, change.id, { install: [program], remove: [] }, language, change.origin));
  const setActive = (program: Software, active: boolean) => change.run(() =>
    writeRunState(change.doc, new Map([[change.id, { active: { [program]: active } }]]), change.origin));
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
