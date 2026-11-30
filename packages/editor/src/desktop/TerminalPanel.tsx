// A computer's command line, after Java's GUIApplicationTerminalWindow: grey
// text on black, the prompt before the input line and hidden while a command
// runs on, Enter hands the line over, the arrow keys go through the lines
// entered, Ctrl+C ends a command. The window itself is the room's — the same
// for everyone who opens it, kept over stops (TerminalWindow) — and so is
// what it shows; this panel only types into it.
//
// For a finger, under the window: the commands as chips (a tap puts the
// command into the input line), the arrow keys and Ctrl+C as buttons.

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { historyLine, historyStep, terminalScreen, type TerminalLine } from '@mdg-filius/protocol';
import { useTranslate } from '../i18n/i18n.js';
import type { Simulation } from '../simulation/useSimulation.js';

/** The commands offered as chips: the network's first, as a lesson needs them. */
export const COMMAND_CHIPS = ['ipconfig', 'ping', 'route', 'nslookup', 'host', 'traceroute', 'arp', 'netstat', 'ls', 'cd', 'cat', 'help'] as const;

const NO_LINES: readonly TerminalLine[] = [];

export function TerminalPanel({ node, simulation, onExit }: { readonly node: string; readonly simulation: Simulation; readonly onExit: () => void }) {
  const t = useTranslate();
  const topic = `app:${node}/terminal` as const;
  const { watch, act } = simulation;
  useEffect(() => watch([topic]), [watch, topic]);
  const app = simulation.apps.get(topic);
  const lines = (app?.lines as readonly TerminalLine[] | undefined) ?? NO_LINES;
  const screen = terminalScreen(lines);
  const [input, setInput] = useState('');
  const [pointer, setPointer] = useState(-1);
  const field = useRef<HTMLInputElement>(null);
  const scroller = useRef<HTMLDivElement>(null);

  // exit closes the window — an exit typed now, by anyone; not one of the lines it had when it opened.
  const seen = useRef(lines.length);
  useEffect(() => {
    const from = Math.max(seen.current, app?.live ?? 0);
    seen.current = lines.length;
    if (lines.slice(from).some((line) => line.kind === 'exit')) onExit();
  }, [lines, app?.live, onExit]);

  // The newest text in sight, as Java scrolls to the bottom.
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element !== null) element.scrollTop = element.scrollHeight;
  }, [screen.text, screen.promptShown]);

  useEffect(() => field.current?.focus(), []);

  const enter = () => {
    act(node, 'terminal', 'enter', { line: input });
    setInput('');
    setPointer(-1);
  };
  const browse = (step: 'up' | 'down') => {
    const next = historyStep(pointer, step, screen.history.length);
    setPointer(next);
    setInput(historyLine(screen.history, next));
  };
  const interrupt = () => act(node, 'terminal', 'interrupt');
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      enter();
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      browse(event.key === 'ArrowUp' ? 'up' : 'down');
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c' && event.currentTarget.selectionStart === event.currentTarget.selectionEnd) {
      // Ctrl+C with nothing marked ends the command, as in Java; with text marked it copies.
      event.preventDefault();
      interrupt();
    }
  };

  return (
    <div className="terminal">
      <div className="terminal-screen" ref={scroller} onClick={() => field.current?.focus()}>
        <pre className="terminal-text">{screen.text}</pre>
        <div className="terminal-input">
          <span className="terminal-prompt" style={{ visibility: screen.promptShown ? 'visible' : 'hidden' }}>
            {screen.prompt}
          </span>
          <input
            ref={field}
            name="terminalInput"
            value={input}
            aria-label={t('terminal.input')}
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="send"
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={onKeyDown}
          />
        </div>
      </div>
      <div className="terminal-keys" role="toolbar" aria-label={t('terminal.commands')}>
        {COMMAND_CHIPS.map((command) => (
          <button
            key={command}
            type="button"
            className="terminal-chip"
            onClick={() => {
              setInput(`${command} `);
              setPointer(-1);
              field.current?.focus();
            }}
          >
            {command}
          </button>
        ))}
        <button type="button" className="terminal-chip" aria-label={t('terminal.previous')} title={t('terminal.previous')} onClick={() => browse('up')}>
          ↑
        </button>
        <button type="button" className="terminal-chip" aria-label={t('terminal.next')} title={t('terminal.next')} onClick={() => browse('down')}>
          ↓
        </button>
        <button type="button" className="terminal-chip" aria-label={t('terminal.interrupt')} title={t('terminal.interrupt')} onClick={interrupt}>
          {t('terminal.ctrlC')}
        </button>
      </div>
    </div>
  );
}
