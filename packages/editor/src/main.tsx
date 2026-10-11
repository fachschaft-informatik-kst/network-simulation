// The editor's page. On a project of server F (`?project=<uuid>`, and
// `&server=<address>` when F is not where the page comes from) it opens the
// shared document and the room there (SharedProject); embedded in the
// dashboard (F6) it gets its language and theme over the bridge, and reaches
// the person's own files through it (F8). On its own
// — for development and the browser tests — it opens one of FILIUS'
// examples, an empty project or a file (`?example=<name>` opens that example
// at once, `?example=new` an empty project, `?lang=en` and `?theme=dark` set
// the rest), with its room in a worker of the page.

import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import * as Y from 'yjs';
import { changeFiles, desktopView, deviceSheet, emptyProject, fileText, topologyView, writeProject } from '@mdg-filius/doc';
import { openProjectArchive } from '@mdg-filius/fls';
import { dashboardFiles, EVENTS, startBridge, tellDashboard } from './bridge/dashboardBridge.js';
import { DashboardFilesContext, type FilesLink } from './bridge/dashboardFilesContext.js';
import { Editor } from './Editor.js';
import { SharedProject } from './remote/SharedProject.js';
import type { PresenceUser } from './remote/presence.js';
import { LanguageProvider, translate, type Language } from './i18n/i18n.js';
import './theme/tokens.css';

const EXAMPLES = import.meta.glob('../../../corpus/java-examples/*.fls', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
/** `?example=new`: an empty project. */
const NEW_PROJECT = 'new';
const exampleUrl = (name: string) => Object.entries(EXAMPLES).find(([path]) => path.endsWith(`/${name}`))?.[1];

function docOf(bytes: Uint8Array): Y.Doc {
  const doc = new Y.Doc();
  writeProject(doc, openProjectArchive(bytes, () => crypto.randomUUID()));
  return doc;
}

function App() {
  const params = new URLSearchParams(window.location.search);
  const [language, setLanguage] = useState<Language>(params.get('lang') === 'en' ? 'en' : 'de');
  const [doc, setDoc] = useState<Y.Doc | null>(null);
  /** The open file's name, for what the editor exports. */
  const [fileName, setFileName] = useState<string | undefined>(undefined);
  const [example, setExample] = useState(params.get('example') ?? '');
  const project = params.get('project');
  const parent = params.get('parent');
  /* The person's own files (F8), only beside the dashboard. */
  const [files] = useState<(FilesLink & { stop(): void }) | null>(() => (parent === null ? null : dashboardFiles(window, parent)));
  useEffect(() => () => files?.stop(), [files]);

  useEffect(() => {
    if (params.get('theme') === 'dark') document.documentElement.dataset.theme = 'dark';
    if (parent === null) return undefined;
    return startBridge(window, parent, {
      onLocale: (locale) => setLanguage(locale.startsWith('en') ? 'en' : 'de'),
      onTheme: (theme, tokens) => {
        document.documentElement.dataset.theme = theme;
        for (const [name, value] of Object.entries(tokens)) document.documentElement.style.setProperty(name, value);
      },
    });
    // The page's parameters are read once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (example === NEW_PROJECT) {
      const doc = new Y.Doc();
      writeProject(doc, emptyProject());
      setDoc(doc);
      setFileName(undefined);
      return;
    }
    const url = exampleUrl(example);
    if (url === undefined) return;
    void fetch(url)
      .then((response) => response.arrayBuffer())
      .then((buffer) => {
        setDoc(docOf(new Uint8Array(buffer)));
        setFileName(example);
      });
  }, [example]);

  // The development page lets its browser tests read the document's drawing, count its changes and write into a file as another would (never the editor embedded in the dashboard).
  useEffect(() => {
    let updates = 0;
    const counted = () => (updates += 1);
    doc?.on('update', counted);
    (window as unknown as { filiusDev?: unknown }).filiusDev =
      doc === null
        ? undefined
        : {
            view: () => topologyView(doc),
            updates: () => updates,
            sheet: (id: string) => deviceSheet(doc, id),
            desktop: (id: string) => desktopView(doc, id),
            insertText: (id: string, path: string, index: number, text: string) => doc.transact(() => fileText(doc, id, path)?.insert(index, text), 'other'),
            writeFile: (id: string, path: string, text: string) => changeFiles(doc, id, 'other', (files) => files.writeTextFile(path, text)),
          };
    return () => doc?.off('update', counted);
  }, [doc]);

  const t = (key: string) => translate(language, key);
  if (project !== null)
    return (
      <LanguageProvider language={language}>
        <main style={{ height: '100%' }}>
          <DashboardFilesContext.Provider value={files}>
            <SharedProject
              server={params.get('server') ?? window.location.origin}
              project={project}
              {...(parent === null ? {} : { onPeople: (people: readonly PresenceUser[]) => tellDashboard(window, parent, EVENTS.PEOPLE, { people }) })}
            />
          </DashboardFilesContext.Provider>
        </main>
      </LanguageProvider>
    );
  return (
    <LanguageProvider language={language}>
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        <header style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '8px 12px', borderBottom: '1px solid var(--border-default)', background: 'var(--surface-card)' }}>
          <strong>{t('dev.title')}</strong>
          <label>
            {t('dev.example')}{' '}
            <select value={example} onChange={(event) => setExample(event.target.value)}>
              <option value="" />
              <option value={NEW_PROJECT}>{t('dev.newProject')}</option>
              {Object.keys(EXAMPLES)
                .map((path) => path.slice(path.lastIndexOf('/') + 1))
                .sort()
                .map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            {t('dev.openFile')}{' '}
            <input
              type="file"
              accept=".fls"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file !== undefined)
                  void file.arrayBuffer().then((buffer) => {
                    setDoc(docOf(new Uint8Array(buffer)));
                    setFileName(file.name);
                  });
              }}
            />
          </label>
        </header>
        <main style={{ flex: 1, minHeight: 0 }}>
          {doc === null ? null : <Editor key={doc.guid} doc={doc} {...(fileName === undefined ? {} : { projectName: fileName })} />}
        </main>
      </div>
    </LanguageProvider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
