// A computer's file explorer, after Java's GUIApplicationFileExplorerWindow:
// the tree of folders and files on the left, the chosen folder's entries on
// the right with Java's icons, Java's menu on a right click (on an entry:
// delete, cut, copy, rename; on the free space: new folder, paste), its
// questions — a name for a new folder, the new name, "Sicher?" before a
// delete — and its import window. What it does is the window's
// (FileExplorerWindow, fileExplorer.ts, with what it does better than Java).
//
// Better than Java: the menu's actions are buttons above the list too, so a
// finger needs no right click (plan F4: no place needs one); a folder of the
// list opens with a double click; the new name starts as the old one; what
// an action refuses is said.

import { useRef, useState, useSyncExternalStore, type FormEvent, type MouseEvent as ReactMouseEvent } from 'react';
import type * as Y from 'yjs';
import { entryName, IMPORT_MAXIMUM_BYTES } from '@mdg-filius/core';
import { fileBytes } from '@mdg-filius/doc';
import fileIcon from '../assets/desktop/datei.png';
import folderIcon from '../assets/desktop/ordner.png';
import { useDashboardFiles } from '../bridge/dashboardFilesContext.js';
import { ContextMenu } from '../design/ContextMenu.js';
import { useTranslate } from '../i18n/i18n.js';
import { fileExplorerWindow, type ExplorerItem, type FileExplorerWindow } from './fileExplorer.js';

const ITEM_KEYS: Readonly<Record<ExplorerItem, string>> = {
  newFolder: 'explorer.newFolder',
  delete: 'explorer.delete',
  cut: 'explorer.cut',
  copy: 'explorer.copy',
  paste: 'explorer.paste',
  rename: 'explorer.rename',
};

function useExplorer(doc: Y.Doc, node: string): FileExplorerWindow {
  const window = fileExplorerWindow(doc, node);
  useSyncExternalStore(
    (listener) => window.subscribe(listener),
    () => window.version,
  );
  return window;
}

type Asking = { readonly kind: 'newFolder' | 'rename'; readonly name: string; readonly problem: string | null } | { readonly kind: 'delete' } | { readonly kind: 'import' };

export function FileExplorerPanel({ doc, node }: { readonly doc: Y.Doc; readonly node: string }) {
  const t = useTranslate();
  const explorer = useExplorer(doc, node);
  const panel = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ readonly x: number; readonly y: number; readonly onEntry: boolean } | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const folder = explorer.folder;
  const selected = explorer.selected;
  const files = useDashboardFiles();
  const selectedFile = selected !== null && explorer.entries().some((entry) => entry.path === selected && entry.kind === 'file');

  /* D5 (F8): the chosen file into the person's own files — not Java's, the dashboard's; she chooses the folder there. */
  const saveToFiles = async () => {
    setNotice(null);
    if (files === null || selected === null) return;
    const found = fileBytes(doc, node, selected);
    if (found === 'notFile') return;
    if (found === 'missing') {
      setNotice(t('explorer.notHereYet'));
      return;
    }
    const { result, name } = await files.saveFile(found.name, found.bytes);
    if (result === 'saved') setNotice(t('explorer.savedToFiles', { name }));
    else if (result === 'failed') setNotice(t('explorer.saveFailed'));
  };

  const run = (item: ExplorerItem) => {
    setNotice(null);
    switch (item) {
      case 'newFolder':
        setAsking({ kind: 'newFolder', name: '', problem: null });
        return;
      case 'rename':
        if (selected !== null) setAsking({ kind: 'rename', name: entryName(selected), problem: null });
        return;
      case 'delete':
        if (selected !== null) setAsking({ kind: 'delete' });
        return;
      case 'cut':
      case 'copy':
        explorer.take(item === 'cut');
        return;
      case 'paste': {
        const clipboard = explorer.clipboard;
        const result = explorer.paste();
        if (result === 'invalidTarget') setNotice(t('explorer.invalidTarget'));
        else if (result === 'nameTaken') setNotice(t('explorer.pasteTaken', { name: clipboard === null ? '' : entryName(clipboard.path) }));
        else if (result === 'missing') setNotice(t('explorer.pasteMissing'));
        return;
      }
    }
  };

  const enabled = (item: ExplorerItem) => (item === 'newFolder' ? true : item === 'paste' ? explorer.clipboard !== null : selected !== null);

  const openMenu = (event: ReactMouseEvent, path: string | null) => {
    event.preventDefault();
    explorer.choose(path);
    const box = panel.current!.getBoundingClientRect();
    setMenu({ x: event.clientX - box.left, y: event.clientY - box.top, onEntry: path !== null });
  };

  const submitName = (event: FormEvent) => {
    event.preventDefault();
    if (asking === null || (asking.kind !== 'newFolder' && asking.kind !== 'rename')) return;
    const result = asking.kind === 'newFolder' ? explorer.newFolder(asking.name) : explorer.rename(asking.name);
    if (result === 'made' || result === 'renamed') setAsking(null);
    else setAsking({ ...asking, problem: t(`explorer.${result}`, { name: asking.name }) });
  };

  const tree = explorer.tree();
  const entries = explorer.entries();
  return (
    <div className="file-explorer" ref={panel}>
      <div className="file-explorer-bar" role="toolbar" aria-label={t('explorer.menu')}>
        <button type="button" onClick={() => setAsking({ kind: 'import' })}>
          {t('explorer.import')}
        </button>
        {files === null ? null : (
          <button type="button" data-item="saveToFiles" disabled={!selectedFile} onClick={() => void saveToFiles()}>
            {t('explorer.saveToFiles')}
          </button>
        )}
        {(['newFolder', 'delete', 'cut', 'copy', 'paste', 'rename'] as const).map((item) => (
          <button key={item} type="button" data-item={item} disabled={!enabled(item)} onClick={() => run(item)}>
            {t(ITEM_KEYS[item])}
          </button>
        ))}
      </div>
      {notice === null ? null : (
        <p className="mail-notice" role="alert">
          {notice}
        </p>
      )}
      <div className="file-explorer-body">
        <ul className="file-explorer-tree" aria-label={t('explorer.tree')}>
          {tree.map((row) => (
            <li key={row.path}>
              <button
                type="button"
                data-path={row.path}
                style={{ paddingLeft: 6 + row.depth * 16 }}
                aria-current={row.path === folder ? 'true' : undefined}
                aria-pressed={row.kind === 'file' ? row.path === selected : undefined}
                onClick={() => explorer.chooseInTree(row.path)}
              >
                <img src={row.kind === 'folder' ? folderIcon : fileIcon} alt="" />
                <span>{row.name}</span>
              </button>
            </li>
          ))}
        </ul>
        <ul
          className="file-explorer-entries"
          aria-label={t('explorer.entries')}
          onClick={(event) => event.target === event.currentTarget && explorer.choose(null)}
          onContextMenu={(event) => event.target === event.currentTarget && openMenu(event, null)}
        >
          {entries.map((entry) => (
            <li key={entry.path}>
              <button
                type="button"
                data-kind={entry.kind}
                aria-pressed={entry.path === selected}
                onClick={() => explorer.choose(entry.path)}
                onDoubleClick={() => entry.kind === 'folder' && explorer.open(entry.path)}
                onContextMenu={(event) => openMenu(event, entry.path)}
              >
                <img src={entry.kind === 'folder' ? folderIcon : fileIcon} alt="" />
                <span>{entry.name}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      {menu === null ? null : (
        <ContextMenu
          at={{ x: menu.x, y: menu.y }}
          items={[
            ...explorer.menu(menu.onEntry).map((item) => ({ key: item, label: t(ITEM_KEYS[item]), onChoose: () => run(item) })),
            // Not Java's: only beside the dashboard, only on a file.
            ...(files !== null && menu.onEntry && selectedFile ? [{ key: 'saveToFiles', label: t('explorer.saveToFiles'), onChoose: () => void saveToFiles() }] : []),
          ]}
          onClose={() => setMenu(null)}
        />
      )}
      {asking?.kind === 'newFolder' || asking?.kind === 'rename' ? (
        <form className="mail-dialog" role="dialog" aria-label={t(ITEM_KEYS[asking.kind])} onSubmit={submitName}>
          <h4>{t(ITEM_KEYS[asking.kind])}</h4>
          <label>
            <span>{t('explorer.newName')}</span>
            <input value={asking.name} autoFocus autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(event) => setAsking({ ...asking, name: event.target.value, problem: null })} />
          </label>
          {asking.problem === null ? null : (
            <p className="mail-notice" role="alert">
              {asking.problem}
            </p>
          )}
          <div className="mail-dialog-buttons">
            <button type="submit">{t('explorer.ok')}</button>
            <button type="button" onClick={() => setAsking(null)}>
              {t('explorer.cancel')}
            </button>
          </div>
        </form>
      ) : null}
      {asking?.kind === 'delete' ? (
        <div className="mail-question" role="alertdialog" aria-label={t('explorer.sure')}>
          <p>{t('explorer.sure')}</p>
          <button
            type="button"
            onClick={() => {
              explorer.delete();
              setAsking(null);
            }}
          >
            {t('explorer.yes')}
          </button>
          <button type="button" onClick={() => setAsking(null)}>
            {t('explorer.no')}
          </button>
        </div>
      ) : null}
      {asking?.kind === 'import' ? <ImportDialog explorer={explorer} chooseFile={files?.chooseFile} onClose={() => setAsking(null)} /> : null}
    </div>
  );
}

/**
 * Java's import window (fileImport): the local file (read only) and "Datei
 * wählen", the new name (the local file's at first), "Datei importieren",
 * the result, "Schließen".
 */
function ImportDialog({
  explorer,
  chooseFile,
  onClose,
}: {
  readonly explorer: FileExplorerWindow;
  readonly chooseFile: ((maxBytes: number) => Promise<{ readonly name: string; readonly bytes: Uint8Array } | null>) | undefined;
  readonly onClose: () => void;
}) {
  const t = useTranslate();
  const picker = useRef<HTMLInputElement>(null);
  const [local, setLocal] = useState<{ readonly name: string; readonly bytes: Uint8Array } | null>(null);
  const [name, setName] = useState('');
  const [output, setOutput] = useState('');
  const importNow = (event: FormEvent) => {
    event.preventDefault();
    if (local === null || name === '') {
      setOutput(t('explorer.importMissing'));
      return;
    }
    const result = explorer.importLocal(name, local.name, local.bytes);
    setOutput(result === 'imported' ? t('explorer.imported') : result === 'tooLarge' ? `${t('explorer.notImported')}\n${t('explorer.tooLarge')}` : t('explorer.notImported'));
  };
  return (
    <form className="mail-dialog file-import" role="dialog" aria-label={t('explorer.importTitle')} onSubmit={importNow}>
      <h4>{t('explorer.importTitle')}</h4>
      <label>
        <span>{t('explorer.localFile')}</span>
        <input value={local?.name ?? ''} readOnly />
        <button type="button" onClick={() => picker.current?.click()}>
          {t('explorer.chooseFile')}
        </button>
        {/* D4 (F8): the same window, the file from the person's own files — Java's limit holds there too, the dashboard says it before fetching. */}
        {chooseFile === undefined ? null : (
          <button
            type="button"
            onClick={async () => {
              const chosen = await chooseFile(IMPORT_MAXIMUM_BYTES);
              if (chosen === null) return;
              setLocal(chosen);
              setName(chosen.name);
              setOutput('');
            }}
          >
            {t('explorer.fromFiles')}
          </button>
        )}
      </label>
      <input
        ref={picker}
        type="file"
        hidden
        onChange={async (event) => {
          const file = event.target.files?.[0];
          if (file === undefined) return;
          setLocal({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
          setName(file.name);
          setOutput('');
        }}
      />
      <label>
        <span>{t('explorer.newName')}</span>
        <input value={name} autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(event) => setName(event.target.value)} />
        <button type="submit">{t('explorer.importButton')}</button>
      </label>
      <p className="file-import-output" role="status">
        {output}
      </p>
      <div className="mail-dialog-buttons">
        <button type="button" onClick={onClose}>
          {t('explorer.close')}
        </button>
      </div>
    </form>
  );
}
