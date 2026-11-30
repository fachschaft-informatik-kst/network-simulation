// A computer's image viewer, after Java's GUIApplicationImageViewerWindow:
// "Öffnen" above, Java's file dialog over it (FileDialog), the picture below
// as the document has it. What it does is the window's (ImageViewerWindow,
// fileExplorer.ts, with what it does better than Java).

import { useEffect, useState, useSyncExternalStore } from 'react';
import type * as Y from 'yjs';
import { base64Encode } from '@mdg-filius/core';
import { nodeFiles } from '@mdg-filius/doc';
import { useTranslate } from '../i18n/i18n.js';
import { FileDialog } from './FileDialog.js';
import { imageViewerWindow, type ImageViewerWindow } from './fileExplorer.js';

/** A computer's image viewer window, drawn anew with each change of it. */
export function useImageViewer(doc: Y.Doc, node: string): ImageViewerWindow {
  const window = imageViewerWindow(doc, node);
  useSyncExternalStore(
    (listener) => window.subscribe(listener),
    () => window.version,
  );
  return window;
}

export function ImageViewerPanel({ doc, node }: { readonly doc: Y.Doc; readonly node: string }) {
  const t = useTranslate();
  const viewer = useImageViewer(doc, node);
  const [opening, setOpening] = useState(false);
  const [, setVersion] = useState(0);
  // The dialog lists the files as they are now.
  useEffect(() => {
    if (!opening) return;
    const update = () => setVersion((version) => version + 1);
    doc.on('update', update);
    return () => doc.off('update', update);
  }, [doc, opening]);
  const picture = viewer.picture;
  const files = opening ? nodeFiles(doc, node) : undefined;
  return (
    <div className="image-viewer">
      <div className="text-editor-bar">
        <button type="button" onClick={() => setOpening(true)}>
          {t('viewer.open')}
        </button>
      </div>
      <div className="image-viewer-picture">{picture === undefined ? null : <img src={`data:${picture.mediaType};base64,${base64Encode(picture.data)}`} alt={t('viewer.picture')} />}</div>
      {files === undefined ? null : (
        <FileDialog
          kind="open"
          files={files}
          onChoose={(folder, name) => {
            const result = viewer.open(folder, name);
            if (result === 'opened') {
              setOpening(false);
              return null;
            }
            return t(`viewer.${result}`, { name });
          }}
          onCancel={() => setOpening(false)}
        />
      )}
    </div>
  );
}
