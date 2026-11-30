// SPDX-License-Identifier: GPL-3.0-only
// KST standalone entry point, built against the mdg-filius editor and codec.
// This file is copied into packages/editor/src/main.tsx for the static build.
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import * as Y from 'yjs';
import { docArchive, emptyProject, writeProject } from '@mdg-filius/doc';
import { openProjectArchive } from '@mdg-filius/fls';
import { Editor } from './Editor.js';
import { LanguageProvider } from './i18n/i18n.js';
import 'bootstrap/dist/css/bootstrap.min.css';
import './theme/tokens.css';
import './theme/kst.css';

const examples = import.meta.glob('../../../corpus/java-examples/*.fls', { query: '?url', import: 'default', eager: true }) as Record<string, string>;

// Keep upstream file names unchanged for compatibility, but group them by lesson topic.
const exampleGroups = [
  ['Grundlagen und Subnetze', /^(einfaches_rechnernetz|zwei_rechnernetze|internetwork|anwendung)/i],
  ['DHCP und DNS', /^(dhcp|dns)/i],
  ['Serverdienste', /^(webserver|email|multicast)/i],
  ['Internet und Sicherheit', /^(Internet_|Public_and_Private|private_|nat|man-in-the-middle|modem)/i],
] as const;
const exampleName = (path: string) => path.split('/').pop() ?? path;
const categorized = exampleGroups.map(([label, pattern]) => ({
  label, paths: Object.keys(examples).filter(path => pattern.test(exampleName(path))).sort()
}));
const remaining = Object.keys(examples).filter(path => !categorized.some(group => group.paths.includes(path))).sort();
const allGroups = [...categorized, { label: 'Weitere Beispiele', paths: remaining }].filter(group => group.paths.length);

function makeDoc(bytes?: Uint8Array) {
  const doc = new Y.Doc();
  try {
    const project = bytes ? openProjectArchive(bytes, () => crypto.randomUUID()) : emptyProject();
    writeProject(doc, project);
    return { doc, warnings: project.warnings };
  } catch (error) {
    doc.destroy();
    throw error;
  }
}

function App() {
  const [project, setProject] = useState(() => ({ ...makeDoc(), name: 'netzwerk.fls' }));
  const [tutorial, setTutorial] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [dragging, setDragging] = useState(false);
  const [dark, setDark] = useState(() => { try { return localStorage.getItem('kst.theme') === 'dark'; } catch { return false; } });
  const dragDepth = useRef(0);
  const operation = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const version = useRef(0);
  const doc = project.doc;

  useEffect(() => {
    const changed = () => { version.current += 1; setDirty(true); };
    doc.on('update', changed);
    return () => { doc.off('update', changed); doc.destroy(); };
  }, [doc]);

  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (dirty) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [dirty]);

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.documentElement.dataset.bsTheme = dark ? 'dark' : 'light';
    try { localStorage.setItem('kst.theme', dark ? 'dark' : 'light'); } catch { /* storage may be blocked */ }
  }, [dark]);

  function mayReplace() {
    return !dirty || window.confirm('Ungespeicherte Änderungen verwerfen?');
  }

  function replace(bytes: Uint8Array | undefined, name: string) {
    const next = makeDoc(bytes);
    setProject({ ...next, name });
    setTutorial(false);
    setDirty(false);
    setMessage(next.warnings?.join(' | ') || '');
  }

  function startTutorial() {
    if (operation.current) return;
    if (!mayReplace()) return;
    if (!dirty && !window.confirm('Tutorial mit einem neuen leeren Projekt starten?')) return;
    replace(undefined, 'erstes-netzwerk.fls');
    setTutorial(true);
  }

  async function load(file: File) {
    if (operation.current || !mayReplace()) return;
    operation.current = true;
    setBusy(true);
    try { replace(new Uint8Array(await file.arrayBuffer()), file.name); }
    catch (error) { setMessage('Öffnen fehlgeschlagen: ' + String(error)); }
    finally { operation.current = false; setBusy(false); }
  }

  async function loadExample(path: string) {
    if (!path || operation.current || !mayReplace()) return;
    operation.current = true;
    setBusy(true);
    try {
      const response = await fetch(examples[path]!);
      if (!response.ok) throw new Error('HTTP ' + response.status);
      replace(new Uint8Array(await response.arrayBuffer()), path.split('/').pop() || 'beispiel.fls');
    } catch (error) { setMessage('Beispiel konnte nicht geöffnet werden: ' + String(error)); }
    finally { operation.current = false; setBusy(false); }
  }

  async function save() {
    if (operation.current) return;
    operation.current = true;
    const currentVersion = version.current;
    setBusy(true);
    try {
      const result = await docArchive(doc);
      if (result.warnings.length && !window.confirm('Beim FLS-Export gibt es Hinweise:\n' + result.warnings.join('\n') + '\nTrotzdem speichern?')) return;
      const baseName = project.name.trim() || 'netzwerk';
      const name = baseName.toLowerCase().endsWith('.fls') ? baseName : baseName + '.fls';
      const url = URL.createObjectURL(new Blob([new Uint8Array(result.archive).buffer], { type: 'application/octet-stream' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      if (currentVersion === version.current) setDirty(false);
      setMessage('FLS-Download gestartet.' + (result.warnings.length ? ' ' + result.warnings.join(' | ') : ''));
    } catch (error) { setMessage('Speichern fehlgeschlagen: ' + String(error)); }
    finally { operation.current = false; setBusy(false); }
  }

  // File shortcuts remain available while editing a device field or virtual terminal.
  // Do not intercept other browser shortcuts or the editor's undo/redo.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.repeat) return;
      const key = event.key.toLowerCase();
      if (key !== 's' && key !== 'o') return;
      event.preventDefault();
      if (operation.current) return;
      if (key === 's') void save();
      else input.current?.click();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return <LanguageProvider language="de">
    <div className="kst-shell"
      onDragEnter={event => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault(); dragDepth.current++; setDragging(true);
      }}
      onDragOver={event => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault(); event.dataTransfer.dropEffect = operation.current ? 'none' : 'copy';
      }}
      onDragLeave={event => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault(); dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (!dragDepth.current) setDragging(false);
      }}
      onDrop={event => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault(); dragDepth.current = 0; setDragging(false);
        if (operation.current) return;
        const files = event.dataTransfer.files;
        if (files.length !== 1 || !files[0]?.name.toLowerCase().endsWith('.fls')) {
          setMessage('Bitte genau eine .fls-Projektdatei ablegen.'); return;
        }
        void load(files[0]);
      }}>
      <header className="kst-header navbar" data-bs-theme="dark">
        <div className="kst-brand navbar-brand m-0">
          <svg className="kst-logo" viewBox="0 0 32 32" aria-hidden="true"><path d="M9 8 23 8 16 24 9 8" fill="none" stroke="currentColor" strokeWidth="2"/><g fill="currentColor"><circle cx="9" cy="8" r="4"/><circle cx="23" cy="8" r="4"/><circle cx="16" cy="24" r="4"/></g></svg>
          <div><strong>Network Lab</strong><small>Informatik · KST</small></div>
        </div>
        <div className="kst-actions" role="group" aria-label="Projektaktionen">
          <button className="kst-button btn btn-outline-light" disabled={busy} onClick={() => { if(!operation.current && mayReplace()) replace(undefined,'netzwerk.fls'); }}><Icon name="new"/>Neu</button>
          <button className="kst-button btn btn-outline-light" disabled={busy} title="Strg+O / Cmd+O" onClick={() => input.current?.click()}><Icon name="open"/>Öffnen …</button>
          <input ref={input} hidden type="file" accept=".fls" onChange={event => { const file=event.target.files?.[0]; event.target.value=''; if(file) void load(file); }}/>
          <button className="kst-button btn btn-primary" disabled={busy} title="Strg+S / Cmd+S" onClick={() => void save()}><Icon name="save"/>Speichern (.fls)</button>
        </div>
        <label className="kst-field kst-project"><span className="form-label mb-0">Projektname</span><input className="form-control form-control-sm" value={project.name} disabled={busy} onChange={event => { const name = event.target.value; setProject(previous => ({ ...previous, name })); setDirty(true); version.current++; }}/></label>
        <label className="kst-field kst-examples"><span className="form-label mb-0">Beispiele</span><select className="form-select form-select-sm" disabled={busy} value="" onChange={event => void loadExample(event.target.value)}><option value="">Auswählen …</option>{allGroups.map(group => <optgroup key={group.label} label={group.label}>{group.paths.map(path => <option key={path} value={path}>{exampleName(path)}</option>)}</optgroup>)}</select></label>
        <div className="kst-utilities">
          <button type="button" className="btn btn-outline-light btn-sm kst-tutorial-launch" disabled={busy} onClick={() => tutorial ? setTutorial(false) : startTutorial()}>{tutorial ? "Tutorial schliessen" : "Tutorial starten"}</button>
          <span className="kst-status badge rounded-pill" data-dirty={dirty} role="status"><span aria-hidden="true"/> {busy ? 'Bitte warten …' : dirty ? 'Ungespeichert' : 'Lokales Projekt'}</span>
          <button className="kst-button kst-icon-button btn btn-outline-light" aria-label="Dunkles Design" aria-pressed={dark} title="Helles / dunkles Design" onClick={() => setDark(value => !value)}><Icon name={dark ? 'sun' : 'moon'}/></button>
          <a className="kst-source" href="https://github.com/fachschaft-informatik-kst/network-simulation" title="Quellcode / GPL-3.0">GPL-3.0</a>
        </div>
      </header>
      {message && <div role="status" className="kst-message alert alert-info rounded-0 mb-0"><span>{message}</span><button className="btn-close" aria-label="Hinweis schliessen" onClick={() => setMessage('')}/></div>}
      <main className="kst-workspace"><Editor key={doc.guid} doc={doc} projectName={project.name} classroom tutorial={tutorial} onTutorialClose={() => setTutorial(false)}/></main>
      {dragging && <div className="kst-drop-overlay" aria-hidden="true"><div><Icon name="open"/><strong>FILIUS-Projekt öffnen</strong><span>.fls-Datei hier ablegen</span></div></div>}
    </div>
  </LanguageProvider>;
}

// Small local SVG icons: no external font or network requests.
function Icon({ name }: { name: 'new' | 'open' | 'save' | 'sun' | 'moon' }) {
  const paths = {
    new: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M12 11v8 M8 15h8',
    open: 'M3 7V5a2 2 0 0 1 2-2h4l3 3h7a2 2 0 0 1 2 2v2 M3 7h6l3 3h9l-3 10H3z',
    save: 'M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h12l4 4v12a2 2 0 0 1-2 2z M7 3v6h10V3 M7 21v-8h10v8',
    sun: 'M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l2 2 M17 17l2 2 M5 19l2-2 M17 7l2-2 M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
    moon: 'M20.9 13.2A9 9 0 0 1 10.8 3.1 9 9 0 1 0 20.9 13.2Z',
  };
  return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>;
}

createRoot(document.getElementById('root')!).render(<App />);
