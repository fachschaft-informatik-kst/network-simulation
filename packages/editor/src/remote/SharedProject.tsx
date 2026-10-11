// The editor on a project of server F (F5.3b): the shared document over
// /sync and the room over /sim, both signed in by the cookie F set at
// /__auth. Until the document is there, a word that it is coming; when F
// refuses or lets go — of the document or the room — a word why, instead of
// the editor. Who only reads gets the editor locked (Editor's readOnly).
// The others in the project are shown in the editor and told to whoever
// embeds it (`onPeople`: the dashboard's header, over the bridge). The
// document's large binary files come from F and go to it (remoteBlobs):
// fetched as the document names them; one that could not be taken to F is
// said. The person's own files (F8) reach a computer only where she may
// write: whoever reads or finds the project frozen may save, not choose.

import { useEffect, useMemo, useState } from 'react';
import { attachBlobs } from '@mdg-filius/doc';
import { DashboardFilesContext, useDashboardFiles } from '../bridge/dashboardFilesContext.js';
import { remoteBlobs, type RemoteBlobs } from './remoteBlobs.js';
import { peopleOf, type PresenceUser } from './presence.js';
import { usePresence } from './usePresence.js';
import { Editor } from '../Editor.js';
import { CATALOGS, useLanguage, useTranslate } from '../i18n/i18n.js';
import type { SimHostFactory } from '../simulation/useSimulation.js';
import { RemoteSimHost, simUrl } from './remoteSimHost.js';
import { connectSharedDoc, type SharedDocState } from './sharedDoc.js';

type Ready = Extract<SharedDocState, { kind: 'ready' }>;

/** The editor on the ready document, with the others in the project. */
function ReadyEditor({
  project,
  state,
  createSimHost,
  onPeople,
  blobs,
}: {
  readonly project: string;
  readonly state: Ready;
  readonly createSimHost: SimHostFactory;
  readonly onPeople: ((people: readonly PresenceUser[]) => void) | undefined;
  readonly blobs: RemoteBlobs;
}) {
  // The blob side before anything reads or writes a file of the document.
  useMemo(() => attachBlobs(state.doc, blobs), [state.doc, blobs]);
  useEffect(() => {
    const fetchMissing = () => void blobs.fetchMissing(state.doc);
    fetchMissing();
    state.doc.on('update', fetchMissing);
    return () => state.doc.off('update', fetchMissing);
  }, [state.doc, blobs]);
  const presence = usePresence(state.awareness, state.you);
  const key = JSON.stringify(peopleOf(presence.peers, state.you.id));
  useEffect(() => onPeople?.(JSON.parse(key) as PresenceUser[]), [key, onPeople]);
  const files = useDashboardFiles();
  const writing = !state.readOnly && !state.frozen;
  const reach = useMemo(() => (files === null || writing ? files : { saveFile: files.saveFile }), [files, writing]);
  return (
    <DashboardFilesContext.Provider value={reach}>
      <Editor doc={state.doc} project={project} createSimHost={createSimHost} readOnly={state.readOnly} frozen={state.frozen} presence={presence} />
    </DashboardFilesContext.Provider>
  );
}

export interface SharedProjectProps {
  /** F's address. */
  readonly server: string;
  readonly project: string;
  /** The others in the project, each time they change. */
  readonly onPeople?: (people: readonly PresenceUser[]) => void;
}

export function SharedProject({ server, project, onPeople }: SharedProjectProps) {
  const t = useTranslate();
  const language = useLanguage();
  const [state, setState] = useState<SharedDocState>({ kind: 'connecting' });
  /** F ended the room for this page: the editor goes as when the document is let go. */
  const [roomEnd, setRoomEnd] = useState<string | null>(null);
  const [uploadFailed, setUploadFailed] = useState(false);
  const blobs = useMemo(() => remoteBlobs({ server, project, onFailure: () => setUploadFailed(true) }), [server, project]);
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
  return (
    <>
      {uploadFailed ? (
        <p role="alert" className="remote-notice">
          {t('remote.uploadFailed')}
        </p>
      ) : null}
      <ReadyEditor key={state.doc.guid} project={project} state={state} createSimHost={createSimHost} onPeople={onPeople} blobs={blobs} />
    </>
  );
}
