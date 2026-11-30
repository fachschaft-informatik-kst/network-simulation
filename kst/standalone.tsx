// SPDX-License-Identifier: GPL-3.0-only
// KST standalone entry point, built against the mdg-filius editor and codec.
// This file is copied into packages/editor/src/main.tsx for the static build.
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import * as Y from 'yjs';
import { attachBlobs, docArchive, emptyProject, memoryBlobSide, writeProject } from '@mdg-filius/doc';
import { openProjectArchive } from '@mdg-filius/fls';
import { Editor } from './Editor.js';
import { LanguageProvider } from './i18n/i18n.js';
import './theme/tokens.css';

const examples = import.meta.glob('../../../corpus/java-examples/*.fls', { query: '?url', import: 'default', eager: true }) as Record<string, string>;

function makeDoc(bytes?: Uint8Array) {
  const doc = new Y.Doc();
  attachBlobs(doc, memoryBlobSide());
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
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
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

  function mayReplace() {
    return !dirty || window.confirm('Ungespeicherte Änderungen verwerfen?');
  }

  function replace(bytes: Uint8Array | undefined, name: string) {
    const next = makeDoc(bytes);
    setProject({ ...next, name });
    setDirty(false);
    setMessage(next.warnings?.join(' | ') || '');
  }

  async function load(file: File) {
    if (!mayReplace()) return;
    setBusy(true);
    try { replace(new Uint8Array(await file.arrayBuffer()), file.name); }
    catch (error) { setMessage('Öffnen fehlgeschlagen: ' + String(error)); }
    finally { setBusy(false); }
  }

  async function loadExample(path: string) {
    if (!path || !mayReplace()) return;
    setBusy(true);
    try {
      const response = await fetch(examples[path]!);
      if (!response.ok) throw new Error('HTTP ' + response.status);
      replace(new Uint8Array(await response.arrayBuffer()), path.split('/').pop() || 'beispiel.fls');
    } catch (error) { setMessage('Beispiel konnte nicht geöffnet werden: ' + String(error)); }
    finally { setBusy(false); }
  }

  async function save() {
    const currentVersion = version.current;
    setBusy(true);
    try {
      const result = await docArchive(doc);
      if (result.warnings.length && !window.confirm('Beim FLS-Export gibt es Hinweise:\n' + result.warnings.join('\n') + '\nTrotzdem speichern?')) return;
      const name = project.name.toLowerCase().endsWith('.fls') ? project.name : project.name + '.fls';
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
    finally { setBusy(false); }
  }

  return <LanguageProvider language="de">
    <div style={{display:'flex',flexDirection:'column',height:'100%'}}>
      <header style={{display:'flex',flexWrap:'wrap',gap:10,alignItems:'center',padding:'8px 12px',borderBottom:'1px solid var(--border-default)',background:'var(--surface-card)'}}>
        <strong>Network Simulation · KST (Vorschau)</strong>
        <button disabled={busy} onClick={() => { if(mayReplace()) replace(undefined,'netzwerk.fls'); }}>Neu</button>
        <button disabled={busy} onClick={() => input.current?.click()}>Öffnen …</button>
        <input ref={input} hidden type="file" accept=".fls" onChange={event => { const file=event.target.files?.[0]; event.target.value=''; if(file) void load(file); }}/>
        <button disabled={busy} onClick={() => void save()}>Speichern (.fls)</button>
        <label>Projektname <input value={project.name} disabled={busy} onChange={event => setProject(previous => ({ ...previous, name:event.target.value }))}/></label>
        <label>Beispiele <select disabled={busy} value="" onChange={event => void loadExample(event.target.value)}><option value="">Auswählen …</option>{Object.keys(examples).sort().map(path => <option key={path} value={path}>{path.split('/').pop()}</option>)}</select></label>
        <span role="status">{dirty ? 'Ungespeichert' : ''}</span>
        <a href="https://github.com/fachschaft-informatik-kst/network-simulation">Quellcode / GPL-3.0</a>
      </header>
      {message && <div role="status" style={{padding:'6px 12px'}}>{message}</div>}
      <main style={{flex:1,minHeight:0}}><Editor key={doc.guid} doc={doc} projectName={project.name}/></main>
    </div>
  </LanguageProvider>;
}
createRoot(document.getElementById('root')!).render(<App />);
