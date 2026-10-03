// The editor on a document: for now the surface that draws it (F4.3); the
// tools, the device sheet and the simulation follow (F4.4–F4.8).

import { useEffect, useState } from 'react';
import type * as Y from 'yjs';
import { topologyView, type TopologyView } from '@mdg-filius/doc';
import { Canvas } from './canvas/Canvas.js';

/** The document's drawing, read anew after every change. */
export function useTopologyView(doc: Y.Doc): TopologyView {
  const [view, setView] = useState(() => topologyView(doc));
  useEffect(() => {
    setView(topologyView(doc));
    const update = () => setView(topologyView(doc));
    doc.on('update', update);
    return () => doc.off('update', update);
  }, [doc]);
  return view;
}

export function Editor({ doc }: { readonly doc: Y.Doc }) {
  const view = useTopologyView(doc);
  return <Canvas view={view} />;
}
