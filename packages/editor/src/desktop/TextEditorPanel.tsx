// A computer's text editor, after Java's GUIApplicationTextEditorWindow: the
// buttons „Neu“, „Öffnen“, „Speichern“, „Speichern unter“ above, the text
// below in Java's Courier, Java's file dialog over it (FileDialog). What it
// does is the window's (TextEditorWindow, textEditor.ts, with what it does
// better than Java); the text area follows the open file's Y.Text, so that
// two who have it open type into the same text. Ctrl+Z and Ctrl+Y (or
// Ctrl+Shift+Z) take back and redo this window's own typing in the file.
//
// The file is the document's, so it opens without the simulation's room;
// while the simulation runs, the room takes what is typed into the engine's
// files at once.

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import type * as Y from 'yjs';
import { entryName } from '@mdg-filius/core';
import { nodeFiles } from '@mdg-filius/doc';
import { useTranslate } from '../i18n/i18n.js';
import { FileDialog } from './FileDialog.js';
import { followText } from './textBinding.js';
import { textEditorWindow, type TextEditorWindow } from './textEditor.js';

/** A computer's text editor window, drawn anew with each change of it. */
export function useTextEditorWindow(doc: Y.Doc, node: string): TextEditorWindow {
  const window = textEditorWindow(doc, node);
  useSyncExternalStore(
    (listener) => window.subscribe(listener),
    () => window.version,
  );
  return window;
}

/** The document's files of the computer, read anew after every change while the dialog is open. */
function useFiles(doc: Y.Doc, node: string, reading: boolean) {
  const [, setVersion] = useState(0);
  useEffect(() => {
    if (!reading) return;
    const update = () => setVersion((version) => version + 1);
    doc.on('update', update);
    return () => doc.off('update', update);
  }, [doc, reading]);
  return reading ? nodeFiles(doc, node) : undefined;
}

export function TextEditorPanel({ doc, node }: { readonly doc: Y.Doc; readonly node: string }) {
  const t = useTranslate();
  const window = useTextEditorWindow(doc, node);
  const [dialog, setDialog] = useState<'open' | 'save' | null>(null);
  const files = useFiles(doc, node, dialog !== null);
  const area = useRef<HTMLTextAreaElement>(null);
  const file = window.file;
  const path = window.path;

  // The open file followed (bound once per file: what one types is in the area already).
  useLayoutEffect(() => {
    const element = area.current;
    return element === null || file === undefined ? undefined : followText(element, file, window.origin);
  }, [file, window]);
  // A new text set when it changes (Neu, a file gone), not while it is typed.
  useLayoutEffect(() => {
    const element = area.current;
    if (element !== null && file === undefined && element.value !== window.text) element.value = window.text;
  }, [file, window, window.version]);

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!(event.ctrlKey || event.metaKey) || window.file === undefined) return;
    const key = event.key.toLowerCase();
    if (key === 'z' && !event.shiftKey) window.undo();
    else if (key === 'y' || (key === 'z' && event.shiftKey)) window.redo();
    else return;
    event.preventDefault();
  };

  const open = (folder: string, name: string): string | null => {
    const result = window.open(folder, name);
    if (result === 'opened') {
      setDialog(null);
      return null;
    }
    return t(`textEditor.${result}`, { name });
  };
  const saveAs = (folder: string, name: string): string | null => {
    if (name === '') return t('textEditor.noName');
    const result = window.saveAs(folder, name);
    if (result === 'saved') {
      setDialog(null);
      return null;
    }
    return t(`textEditor.${result}`, { name });
  };

  return (
    <div className="text-editor">
      <div className="text-editor-bar">
        <button type="button" onClick={() => window.newText()}>
          {t('textEditor.new')}
        </button>
        <button type="button" onClick={() => setDialog('open')}>
          {t('textEditor.open')}
        </button>
        <button type="button" disabled={path !== null} title={path === null ? undefined : t('textEditor.savedLive')} onClick={() => window.save() === 'askName' && setDialog('save')}>
          {t('textEditor.save')}
        </button>
        <button type="button" onClick={() => setDialog('save')}>
          {t('textEditor.saveAs')}
        </button>
      </div>
      {window.gone === null ? null : (
        <p className="mail-notice text-editor-notice" role="status">
          {t('textEditor.gone', { name: entryName(window.gone) })}
        </p>
      )}
      <textarea
        ref={area}
        className="text-editor-text"
        aria-label={t('textEditor.text')}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        defaultValue={window.text}
        onInput={(event) => window.input(event.currentTarget.value)}
        onKeyDown={onKeyDown}
      />
      {dialog === null || files === undefined ? null : <FileDialog kind={dialog} files={files} onChoose={dialog === 'open' ? open : saveAs} onCancel={() => setDialog(null)} />}
    </div>
  );
}
