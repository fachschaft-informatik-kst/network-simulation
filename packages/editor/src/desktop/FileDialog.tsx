// Java's file dialog for a program's "open" and "save" (DMTNFileChooser),
// over the program's window: its title, the folder and „Ordner aufwärts“,
// the folder's entries in the order they were made with Java's icons, the
// name field, the dialog's own button and „Abbrechen“. It starts in the
// root, as Java's does.
//
// Better than Java: the folder is shown by its path (Java's label shows its
// name only, the root as "root"); a single tap opens a folder or takes a
// file's name (Java wants a double click, which a finger rarely makes); what
// the program refuses is said in the dialog, which stays open.

import { useState, type FormEvent } from 'react';
import { folderEntries, parentPath, type VirtualFileSystem } from '@mdg-filius/core';
import fileIcon from '../assets/desktop/datei.png';
import folderIcon from '../assets/desktop/ordner.png';
import { useTranslate } from '../i18n/i18n.js';

export interface FileDialogProps {
  readonly kind: 'open' | 'save';
  /** The computer's files, as they are now. */
  readonly files: VirtualFileSystem;
  /** The dialog's folder and name chosen: what the program says against it, or null when it is done. */
  readonly onChoose: (folder: string, name: string) => string | null;
  readonly onCancel: () => void;
}

export function FileDialog({ kind, files, onChoose, onCancel }: FileDialogProps) {
  const t = useTranslate();
  const [folder, setFolder] = useState('/');
  const [name, setName] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  // A folder removed meanwhile: the root.
  const shown = files.contains(folder) && files.entry(folder).content.kind === 'directory' ? files.entry(folder).path : '/';
  const entries = folderEntries(files, shown);
  const choose = (event: FormEvent) => {
    event.preventDefault();
    setProblem(onChoose(shown, name));
  };
  const title = t(kind === 'open' ? 'fileDialog.openTitle' : 'fileDialog.saveTitle');
  return (
    <form className="mail-dialog file-dialog" role="dialog" aria-label={title} onSubmit={choose}>
      <h4>{title}</h4>
      <div className="file-dialog-folder">
        <span>{`${t('fileDialog.folder')} ${shown}`}</span>
        <button type="button" disabled={shown === '/'} onClick={() => setFolder(parentPath(shown))}>
          {t('fileDialog.up')}
        </button>
      </div>
      <ul className="file-dialog-entries" aria-label={t('fileDialog.entries')}>
        {entries.map((entry) => (
          <li key={entry.path}>
            <button
              type="button"
              data-kind={entry.kind}
              aria-pressed={entry.kind === 'file' ? entry.name === name : undefined}
              onClick={() => {
                setProblem(null);
                if (entry.kind === 'folder') setFolder(entry.path);
                else setName(entry.name);
              }}
            >
              <img src={entry.kind === 'folder' ? folderIcon : fileIcon} alt="" />
              <span>{entry.name}</span>
            </button>
          </li>
        ))}
      </ul>
      <label>
        <span>{t('fileDialog.name')}</span>
        <input
          value={name}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          onChange={(event) => {
            setName(event.target.value);
            setProblem(null);
          }}
        />
      </label>
      {problem === null ? null : (
        <p className="mail-notice" role="alert">
          {problem}
        </p>
      )}
      <div className="mail-dialog-buttons">
        <button type="submit">{t(kind === 'open' ? 'fileDialog.open' : 'fileDialog.save')}</button>
        <button type="button" onClick={onCancel}>
          {t('fileDialog.cancel')}
        </button>
      </div>
    </form>
  );
}
