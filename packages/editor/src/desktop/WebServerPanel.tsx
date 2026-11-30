// A computer's web server, after Java's GUIApplicationWebServerWindow: the
// start button ("Starten"/"Anhalten"), beside it the virtual hosts' check
// box; while it is ticked their table (five rows of host name and folder,
// each cell written when it is left, as Java's table writes it when its
// editing stops) and below the server's lines. The server is the room's: what
// the panel shows is its view and lines, what it does goes to the room.

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { LogLine, ServerLogEntry } from '@mdg-filius/core';
import type { WebServerView } from '@mdg-filius/protocol';
import { useTranslate } from '../i18n/i18n.js';
import type { Simulation } from '../simulation/useSimulation.js';
import { serverLine } from './serverLines.js';

const NO_LINES: readonly LogLine<ServerLogEntry>[] = [];

/** A cell of the table, written to the server when it is left or Enter is pressed and it changed. */
function HostCell({ value, label, onCommit }: { readonly value: string; readonly label: string; readonly onCommit: (value: string) => void }) {
  const [draft, setDraft] = useState(value);
  const [editing, setEditing] = useState(false);
  // The server's value, but not over what is being typed since the last Enter, Escape or leaving (it may come just after a cell written).
  useEffect(() => {
    if (!editing) setDraft(value);
  }, [value, editing]);
  const commit = () => {
    setEditing(false);
    if (draft !== value) onCommit(draft);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') commit();
    if (event.key === 'Escape') {
      setEditing(false);
      setDraft(value);
    }
  };
  return (
    <input
      value={draft}
      aria-label={label}
      autoCapitalize="off"
      autoCorrect="off"
      spellCheck={false}
      onChange={(event) => {
        setDraft(event.target.value);
        setEditing(true);
      }}
      onBlur={commit}
      onKeyDown={onKeyDown}
    />
  );
}

export function WebServerPanel({ node, simulation }: { readonly node: string; readonly simulation: Simulation }) {
  const t = useTranslate();
  const topic = `app:${node}/webServer` as const;
  const { watch, act } = simulation;
  useEffect(() => watch([topic]), [watch, topic]);
  const view = simulation.views.get(topic) as WebServerView | null | undefined;
  const lines = (simulation.apps.get(topic)?.lines as readonly LogLine<ServerLogEntry>[] | undefined) ?? NO_LINES;
  const text = lines.map((line) => `${serverLine(line, t)}\n`).join('');
  const log = useRef<HTMLPreElement>(null);

  // The newest line in sight, as Java's text area scrolls.
  useLayoutEffect(() => {
    const element = log.current;
    if (element !== null) element.scrollTop = element.scrollHeight;
  }, [text]);

  if (view === null || view === undefined) return <div className="web-server" />;
  return (
    <div className="web-server">
      <div className="web-server-bar">
        <button className={view.active ? "btn btn-outline-danger" : "btn btn-success"} type="button" onClick={() => act(node, 'webServer', 'setActive', { active: !view.active })}>
          {t(view.active ? 'server.stop' : 'server.start')}
        </button>
        <label>
          <input className="form-check-input" type="checkbox" checked={view.useVirtualHosts} onChange={(event) => act(node, 'webServer', 'useVirtualHosts', { use: event.target.checked })} />
          {t('webServer.useVirtualHosts')}
        </label>
      </div>
      {view.useVirtualHosts ? (
        <div className="web-server-hosts">
          <span id={`${node}-virtual-hosts`}>{t('webServer.virtualHosts')}</span>
          <table className="table table-sm table-bordered align-middle mb-0" aria-labelledby={`${node}-virtual-hosts`}>
            <thead>
              <tr>
                <th>{t('webServer.hostName')}</th>
                <th>{t('webServer.folder')}</th>
              </tr>
            </thead>
            <tbody>
              {view.virtualHosts.map(([host, folder], row) => (
                <tr key={row}>
                  {[host, folder].map((value, column) => (
                    <td key={column}>
                      <HostCell
                        value={value}
                        label={`${t(column === 0 ? 'webServer.hostName' : 'webServer.folder')} ${row + 1}`}
                        onCommit={(written) => act(node, 'webServer', 'setVirtualHost', { row, column, value: written })}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <pre className="web-server-log" ref={log} aria-label={t('server.log')} tabIndex={0}>
        {text}
      </pre>
    </div>
  );
}
