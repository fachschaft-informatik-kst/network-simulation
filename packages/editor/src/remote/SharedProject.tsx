// The editor on a project of server F (F5.3b): the shared document over
// /sync and the room over /sim, both signed in by the cookie F set at
// /__auth. Until the document is there, a word that it is coming; when F
// refuses or lets go — of the document or the room — a word why, instead of
// the editor. Who only reads gets the editor locked (Editor's readOnly).

import { useEffect, useMemo, useState } from 'react';
import { Editor } from '../Editor.js';
import { CATALOGS, useLanguage, useTranslate } from '../i18n/i18n.js';
import type { SimHostFactory } from '../simulation/useSimulation.js';
import { RemoteSimHost, simUrl } from './remoteSimHost.js';
import { connectSharedDoc, type SharedDocState } from './sharedDoc.js';

export interface SharedProjectProps {
  /** F's address. */
  readonly server: string;
  readonly project: string;
}

export function SharedProject({ server, project }: SharedProjectProps) {
  const t = useTranslate();
  const language = useLanguage();
  const [state, setState] = useState<SharedDocState>({ kind: 'connecting' });
  /** F ended the room for this page: the editor goes as when the document is let go. */
  const [roomEnd, setRoomEnd] = useState<string | null>(null);
  useEffect(() => connectSharedDoc({ server, project, onState: setState }), [server, project]);
  const createSimHost = useMemo<SimHostFactory>(
    () => () => {
      const host = new RemoteSimHost(simUrl(server, project));
      host.onEnd((end) => setRoomEnd(end.reason));
      return host;
    },
    [server, project],
  );
  const ended = roomEnd ?? (state.kind === 'refused' || state.kind === 'closed' ? state.reason : null);
  if (ended !== null) {
    const key = `remote.${ended}`;
    return (
      <p role="alert" className="remote-message">
        {key in CATALOGS[language] ? t(key) : t('remote.refused', { reason: ended })}
      </p>
    );
  }
  if (state.kind !== 'ready')
    return (
      <p role="status" className="remote-message">
        {t('remote.connecting')}
      </p>
    );
  return <Editor key={state.doc.guid} doc={state.doc} createSimHost={createSimHost} readOnly={state.readOnly} frozen={state.frozen} />;
}
