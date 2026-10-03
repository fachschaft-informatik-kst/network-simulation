// A computer's echo server and generic client, after Java's
// GUIApplicationServerBausteinWindow and GUIApplicationClientBausteinWindow
// (measured with tools/java-oracle's EchoWindowRun). The server: its start
// button ("Starten"/"Anhalten") with the port beside it, which can be typed
// into only while it does not run, and its lines. The client: the server's
// address and port (typed into only while it is not connected; they show the
// program's again when it changes, as Java's window sets them from it),
// "Verbinden"/"Trennen", the message and "Senden" (only while connected; the
// message is emptied once it is sent) and the lines. The programs are the
// room's: the panels show their views and lines and hand over what is done.
//
// Better than Java: a port that is no port (Java's Integer.parseInt throws,
// and the button does nothing) is marked red, and the button hands it not
// over.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { LogLine, ServerLogEntry, SimpleClientLogEntry } from '@mdg-filius/core';
import { portOfText, type EchoServerView, type SimpleClientView } from '@mdg-filius/protocol';
import { useTranslate } from '../i18n/i18n.js';
import type { Simulation } from '../simulation/useSimulation.js';
import { serverLine, simpleClientLine } from './serverLines.js';

const NO_LINES: readonly LogLine<never>[] = [];

/** A program's lines as text, the newest in sight as Java's text area scrolls. */
function useLines<Entry>(simulation: Simulation, topic: `app:${string}`, line: (entry: Entry) => string) {
  const lines = (simulation.apps.get(topic as never)?.lines as readonly LogLine<Entry>[] | undefined) ?? NO_LINES;
  const text = lines.map((each) => `${line(each)}\n`).join('');
  const element = useRef<HTMLPreElement>(null);
  useLayoutEffect(() => {
    if (element.current !== null) element.current.scrollTop = element.current.scrollHeight;
  }, [text]);
  return { text, element };
}

export function EchoServerPanel({ node, simulation }: { readonly node: string; readonly simulation: Simulation }) {
  const t = useTranslate();
  const topic = `app:${node}/echoServer` as const;
  const { watch, act } = simulation;
  useEffect(() => watch([topic]), [watch, topic]);
  const view = simulation.views.get(topic) as EchoServerView | null | undefined;
  const [port, setPort] = useState(view === null || view === undefined ? '' : String(view.port));
  useEffect(() => {
    if (view !== null && view !== undefined) setPort(String(view.port));
  }, [view]);
  const { text, element } = useLines<ServerLogEntry>(simulation, topic, (entry) => serverLine(entry, t));
  if (view === null || view === undefined) return <div className="web-server" />;
  const typed = portOfText(port);
  const press = () => {
    if (view.active) act(node, 'echoServer', 'setActive', { active: false });
    else if (typed !== undefined) act(node, 'echoServer', 'setActive', { active: true, port: typed });
  };
  return (
    <div className="web-server echo-server">
      <div className="web-server-bar">
        <button type="button" onClick={press}>
          {t(view.active ? 'echoServer.stop' : 'echoServer.start')}
        </button>
        <label>
          {t('echoServer.port')}
          <input
            value={port}
            inputMode="numeric"
            readOnly={view.active}
            aria-invalid={typed === undefined ? 'true' : undefined}
            onChange={(event) => setPort(event.target.value)}
            onKeyDown={(event) => event.key === 'Enter' && press()}
          />
        </label>
      </div>
      <pre className="web-server-log" ref={element} aria-label={t('echoServer.log')} tabIndex={0}>
        {text}
      </pre>
    </div>
  );
}

export function SimpleClientPanel({ node, simulation }: { readonly node: string; readonly simulation: Simulation }) {
  const t = useTranslate();
  const topic = `app:${node}/simpleClient` as const;
  const { watch, act } = simulation;
  useEffect(() => watch([topic]), [watch, topic]);
  const view = simulation.views.get(topic) as SimpleClientView | null | undefined;
  const [address, setAddress] = useState(view?.address ?? '');
  const [port, setPort] = useState(view === null || view === undefined ? '' : String(view.port));
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (view === null || view === undefined) return;
    setAddress(view.address);
    setPort(String(view.port));
  }, [view]);
  const { text, element } = useLines<SimpleClientLogEntry>(simulation, topic, (entry) => simpleClientLine(entry, t));
  if (view === null || view === undefined) return <div className="web-server" />;
  const typed = portOfText(port);
  const connect = () => {
    if (view.connected) act(node, 'simpleClient', 'disconnect');
    else if (typed !== undefined) act(node, 'simpleClient', 'connect', { address, port: typed });
  };
  const send = () => {
    act(node, 'simpleClient', 'send', { text: message });
    setMessage('');
  };
  return (
    <div className="web-server simple-client">
      <label className="simple-client-field">
        <span>{t('simpleClient.address')}</span>
        <input value={address} readOnly={view.connected} autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(event) => setAddress(event.target.value)} />
      </label>
      <label className="simple-client-field">
        <span>{t('simpleClient.port')}</span>
        <input value={port} inputMode="numeric" readOnly={view.connected} aria-invalid={typed === undefined ? 'true' : undefined} onChange={(event) => setPort(event.target.value)} />
      </label>
      <div className="web-server-bar">
        <button type="button" onClick={connect}>
          {t(view.connected ? 'simpleClient.disconnect' : 'simpleClient.connect')}
        </button>
      </div>
      <label className="simple-client-message">
        <span>{t('simpleClient.message')}</span>
        <textarea value={message} onChange={(event) => setMessage(event.target.value)} />
      </label>
      <div className="web-server-bar">
        <button type="button" disabled={!view.connected} onClick={send}>
          {t('simpleClient.send')}
        </button>
      </div>
      <pre className="web-server-log" ref={element} aria-label={t('simpleClient.output')} tabIndex={0}>
        {text}
      </pre>
    </div>
  );
}
