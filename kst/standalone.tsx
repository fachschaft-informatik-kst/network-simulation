// SPDX-License-Identifier: GPL-3.0-only
// KST standalone entry point, built against the mdg-filius editor and codec.
// This file is copied into packages/editor/src/main.tsx for the static build.
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import * as Y from 'yjs';
import { docArchive, emptyProject, SCHEMA_VERSION, writeProject } from '@mdg-filius/doc';
import { openProjectArchive } from '@mdg-filius/fls';
import { Editor } from './Editor.js';
import { LESSONS, type LessonId } from './design/lessonCatalog.js';
import { prepareLesson } from './design/lessonStarter.js';
import logo from './assets/network-lab.svg';
import webPages from '../browser/fixtures/web-pages.fls?url';
import { LanguageProvider } from './i18n/i18n.js';
import { deleteRecoveryCopy, listRecoveryCopies, writeRecoveryCopy, type RecoveryCopy } from './recovery.js';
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
  const [tutorial, setTutorial] = useState<LessonId | false>(false);
  const lessonDialog = useRef<HTMLDialogElement>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [recoveries, setRecoveries] = useState<RecoveryCopy[]>([]);
  const [recoveryStatus, setRecoveryStatus] = useState('Lokale Wiederherstellung wird vorbereitet …');
  const [recoveryError, setRecoveryError] = useState('');
  const [dragging, setDragging] = useState(false);
  const [dark, setDark] = useState(() => { try { return localStorage.getItem('kst.theme') === 'dark'; } catch { return false; } });
  const dragDepth = useRef(0);
  const operation = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const version = useRef(0);
  const recoveryId = useRef(crypto.randomUUID());
  const recoveryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recoveryFirstChange = useRef<number | null>(null);
  const recoveryQueue = useRef<Promise<void>>(Promise.resolve());
  const recoveryVersion = useRef(0);
  const projectName = useRef(project.name);
  projectName.current = project.name;
  const doc = project.doc;

  function scheduleRecovery(currentDoc: Y.Doc, name: string) {
    if (recoveryTimer.current !== null) clearTimeout(recoveryTimer.current);
    const now = Date.now();
    recoveryFirstChange.current ??= now;
    const delay = Math.min(500, Math.max(0, 3000 - (now - recoveryFirstChange.current)));
    const revision = ++recoveryVersion.current;
    const id = recoveryId.current;
    setRecoveryStatus('Lokale Wiederherstellungskopie wird aktualisiert …');
    recoveryTimer.current = setTimeout(() => {
      recoveryTimer.current = null;
      recoveryFirstChange.current = null;
      const copy: RecoveryCopy = { id, name, updatedAt: Date.now(), update: Y.encodeStateAsUpdate(currentDoc) };
      recoveryQueue.current = recoveryQueue.current.then(async () => {
        await writeRecoveryCopy(copy);
        if (revision === recoveryVersion.current) {
          setRecoveryError('');
          setRecoveryStatus('Lokale Wiederherstellungskopie aktuell');
        }
      }).catch(error => {
        setRecoveryError('Lokale Wiederherstellung fehlgeschlagen: ' + String(error) + '. Bitte das Projekt als .fls speichern.');
        setRecoveryStatus('Keine aktuelle Wiederherstellungskopie garantiert');
      });
    }, delay);
  }

  useEffect(() => {
    let active = true;
    const revision = recoveryVersion.current;
    void listRecoveryCopies().then(copies => {
      if (active) {
        setRecoveries(copies);
        if (revision === recoveryVersion.current) setRecoveryStatus('Lokale Wiederherstellung bereit');
      }
    }).catch(error => {
      if (active) {
        setRecoveryError('Lokale Wiederherstellung nicht verfügbar: ' + String(error) + '. Bitte das Projekt als .fls speichern.');
        setRecoveryStatus('Lokale Wiederherstellung nicht verfügbar');
      }
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const changed = () => { version.current += 1; setDirty(true); scheduleRecovery(doc, projectName.current); };
    doc.on('update', changed);
    if (dirty) scheduleRecovery(doc, projectName.current);
    return () => {
      doc.off('update', changed);
      if (recoveryTimer.current !== null) clearTimeout(recoveryTimer.current);
      recoveryTimer.current = null;
      recoveryFirstChange.current = null;
      doc.destroy();
    };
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

  function replace(bytes: Uint8Array | undefined, name: string, lesson?: LessonId) {
    const next = makeDoc(bytes);
    try { if (lesson) prepareLesson(next.doc, lesson); } catch (error) { next.doc.destroy(); throw error; }
    recoveryVersion.current++;
    recoveryId.current = crypto.randomUUID();
    setRecoveryStatus('Noch keine Wiederherstellungskopie für dieses Projekt');
    setProject({ ...next, name });
    setTutorial(false);
    setDirty(false);
    setMessage(next.warnings?.join(' | ') || '');
  }

  function restore(copy: RecoveryCopy) {
    if (operation.current || !mayReplace()) return;
    const restored = new Y.Doc();
    try {
      Y.applyUpdate(restored, copy.update);
      if (restored.getMap('meta').get('schema') !== SCHEMA_VERSION) throw new Error('Das Dokumentformat wird nicht unterstützt.');
      recoveryVersion.current++;
      recoveryId.current = crypto.randomUUID();
      version.current++;
      setProject({ doc: restored, name: copy.name, warnings: [] });
      setTutorial(false);
      setDirty(true);
      setMessage('Wiederherstellungskopie geöffnet. Bitte das Projekt als .fls speichern; der Tutorialfortschritt wird nicht wiederhergestellt.');
    } catch (error) {
      restored.destroy();
      setMessage('Wiederherstellung fehlgeschlagen: ' + String(error));
    }
  }

  async function discardRecovery(id: string) {
    try {
      await deleteRecoveryCopy(id);
      setRecoveries(previous => previous.filter(copy => copy.id !== id));
    } catch (error) {
      setRecoveryError('Wiederherstellungskopie konnte nicht gelöscht werden: ' + String(error));
    }
  }

  async function startTutorial(id: LessonId) {
    if (operation.current) return;
    if (!mayReplace()) return;
    if (!dirty && !window.confirm('Tutorial mit einem neuen Projekt starten?')) return;
    lessonDialog.current?.close();
    operation.current = true;
    setBusy(true);
    try {
      const lesson = LESSONS.find(item => item.id === id)!;
      let bytes: Uint8Array | undefined;
      if (lesson.file) {
        const url = lesson.file === 'web-pages.fls' ? webPages : Object.entries(examples).find(([path]) => exampleName(path) === lesson.file)?.[1];
        if (!url) throw new Error('Startprojekt fehlt: ' + lesson.file);
        const response = await fetch(url);
        if (!response.ok) throw new Error('HTTP ' + response.status);
        bytes = new Uint8Array(await response.arrayBuffer());
      }
      replace(bytes, id === 'lan' ? 'erstes-netzwerk.fls' : 'tutorial-' + id + '.fls', id);
      setTutorial(id);
    } catch (error) { setMessage('Tutorial konnte nicht gestartet werden: ' + String(error)); }
    finally { operation.current = false; setBusy(false); }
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
          <img className="kst-logo" src={logo} alt="" width="42" height="42"/>
          <div><strong>Network Lab</strong><small>Informatik · KST</small></div>
        </div>
        <div className="kst-actions" role="group" aria-label="Projektaktionen">
          <button className="kst-button btn btn-outline-light" disabled={busy} onClick={() => { if(!operation.current && mayReplace()) replace(undefined,'netzwerk.fls'); }}><Icon name="new"/>Neu</button>
          <button className="kst-button btn btn-outline-light" disabled={busy} title="Strg+O / Cmd+O" onClick={() => input.current?.click()}><Icon name="open"/>Öffnen …</button>
          <input ref={input} hidden type="file" accept=".fls" onChange={event => { const file=event.target.files?.[0]; event.target.value=''; if(file) void load(file); }}/>
          <button className="kst-button btn btn-primary" disabled={busy} title="Strg+S / Cmd+S" onClick={() => void save()}><Icon name="save"/>Speichern (.fls)</button>
        </div>
        <label className="kst-field kst-project"><span className="form-label mb-0">Projektname</span><input className="form-control form-control-sm" value={project.name} disabled={busy} onChange={event => { const name = event.target.value; projectName.current = name; setProject(previous => ({ ...previous, name })); setDirty(true); version.current++; scheduleRecovery(doc, name); }}/></label>
        <label className="kst-field kst-examples"><span className="form-label mb-0">Beispiele</span><select className="form-select form-select-sm" disabled={busy} value="" onChange={event => void loadExample(event.target.value)}><option value="">Auswählen …</option>{allGroups.map(group => <optgroup key={group.label} label={group.label}>{group.paths.map(path => <option key={path} value={path}>{exampleName(path)}</option>)}</optgroup>)}</select></label>
        <div className="kst-utilities">
          <button type="button" className="btn btn-outline-light btn-sm kst-tutorial-launch" disabled={busy} onClick={() => lessonDialog.current?.showModal()}>Tutorials</button>
          <span className="kst-status badge rounded-pill" data-dirty={dirty} role="status"><span aria-hidden="true"/> {busy ? 'Bitte warten …' : dirty ? 'Ungespeichert' : 'Lokales Projekt'}</span>
          <button className="kst-button kst-icon-button btn btn-outline-light" aria-label="Dunkles Design" aria-pressed={dark} title="Helles / dunkles Design" onClick={() => setDark(value => !value)}><Icon name={dark ? 'sun' : 'moon'}/></button>
          <a className="kst-source" href="https://github.com/fachschaft-informatik-kst/network-simulation" title="Quellcode / GPL-3.0">GPL-3.0</a>
        </div>
      </header>
      <dialog ref={lessonDialog} className="kst-lesson-dialog" aria-labelledby="kst-lessons-title" onClick={event => { if (event.target === event.currentTarget) lessonDialog.current?.close(); }}>
        <div className="modal-content">
          <div className="modal-header"><div className="d-flex align-items-center gap-3"><img src={logo} alt="" width="48" height="48"/><div><h2 className="h5 mb-1" id="kst-lessons-title">Network Lab · Lernpfad</h2><p className="small text-body-secondary mb-0">Wähle ein interaktives Labor.</p></div></div><button type="button" className="btn-close" aria-label="Tutorial-Auswahl schliessen" onClick={() => lessonDialog.current?.close()}/></div>
          <div className="modal-body">
            <p className="small mb-3">Das erste Tutorial beginnt mit einem leeren Netz. Die Vertiefungen verwenden vorbereitete virtuelle Netzwerke. Du kannst jedes Projekt als .fls speichern.</p>
            {['Grundlagen','Netzwerkdienste','Sicherheit'].map(level => <section className="mb-3" key={level}><h3 className="h6 text-body-secondary">{level}</h3><div className="kst-lesson-grid">{LESSONS.filter(lesson=>lesson.level===level).map(lesson=><button key={lesson.id} type="button" className="kst-lesson-card card text-start" onClick={()=>void startTutorial(lesson.id)}><span className="badge text-bg-primary align-self-start">{lesson.minutes} min · Richtwert</span><strong>{lesson.title}</strong><span className="small text-body-secondary">{lesson.description}</span><span className="small fw-semibold text-primary">Tutorial starten →</span></button>)}</div></section>)}
          </div>
          <div className="modal-footer">{tutorial && <button type="button" className="btn btn-outline-secondary" onClick={()=>{setTutorial(false);lessonDialog.current?.close();}}>Laufendes Tutorial beenden</button>}<button type="button" className="btn btn-secondary" onClick={()=>lessonDialog.current?.close()}>Schliessen</button></div>
        </div>
      </dialog>
      {message && <div role="status" className="kst-message alert alert-info rounded-0 mb-0"><span>{message}</span><button className="btn-close" aria-label="Hinweis schliessen" onClick={() => setMessage('')}/></div>}
      <div className="alert alert-secondary rounded-0 mb-0 py-1 small" role="status">
        {recoveryStatus}. Die Kopie bleibt in diesem Browser und ersetzt keinen FLS-Export. Browserdaten können gelöscht werden.
      </div>
      {recoveryError && <div className="alert alert-warning rounded-0 mb-0" role="alert">{recoveryError}</div>}
      {recoveries.length > 0 && <section className="alert alert-info rounded-0 mb-0" aria-label="Lokale Wiederherstellungskopien">
        <strong>Lokale Wiederherstellungskopien</strong>
        <p className="mb-1">Diese Projekte liegen nur in diesem Browser. Prüfe auf gemeinsam genutzten Geräten, ob du sie löschen möchtest.</p>
        {recoveries.map(copy => <div key={copy.id} className="d-flex flex-wrap align-items-center gap-2">
          <span>{copy.name} · {new Date(copy.updatedAt).toLocaleString('de-CH')}</span>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => restore(copy)}>Wiederherstellen</button>
          <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => void discardRecovery(copy.id)}>Kopie löschen</button>
        </div>)}
      </section>}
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
