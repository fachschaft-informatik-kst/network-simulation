// A computer's web browser, after Java's GUIApplicationWebBrowserWindow: an
// address line with Java's "Start" button above the page. The window is the
// room's (BrowserWindow) — its address line, title and page, the same for
// everyone who opens it —; this panel types into it and shows its page in a
// sandboxed frame (plan §7.3): no script runs, nothing loads but the images
// that came, and a link or a form's button goes to the room as Java's window
// hands it to its program. A mark in the page (#top) stays in the page: the
// panel scrolls to it, as the frame's own link would lead to the editor's
// address (a srcdoc frame's links count from its parent's).
//
// Java's start page, its browser's logo, shows before the first load.

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { BROWSER_START, type BrowserView } from '@mdg-filius/protocol';
import logo from '../assets/desktop/browser_waterwolf_logo.png';
import { useTranslate } from '../i18n/i18n.js';
import type { Simulation } from '../simulation/useSimulation.js';
import { pageDocument } from './browserPage.js';

/** The frame's sandbox: no script, no popup, no navigation of its own; forms submit only to the panel (and the policy sends none). */
export const PAGE_SANDBOX = 'allow-same-origin allow-forms';

/** The view the room sent for a computer's browser; Java's start while it sent none. */
export function browserView(simulation: Simulation, node: string): BrowserView {
  return (simulation.views.get(`app:${node}/webBrowser`) as BrowserView | null | undefined) ?? BROWSER_START;
}

/** What a form sends, as Java's window sends it: its fields in order with the button pressed, form-encoded; a GET form's after a "?" in the address. */
export function formRequest(form: HTMLFormElement, submitter: HTMLElement | null): { readonly href: string; readonly post?: string } {
  const data = new URLSearchParams(new FormData(form, submitter) as unknown as Record<string, string>).toString();
  const action = form.getAttribute('action') ?? '';
  return form.method.toLowerCase() === 'post' ? { href: action, post: data } : { href: `${action.split('?')[0]}?${data}` };
}

export function BrowserPanel({ node, simulation }: { readonly node: string; readonly simulation: Simulation }) {
  const t = useTranslate();
  const topic = `app:${node}/webBrowser` as const;
  const { watch, act } = simulation;
  useEffect(() => watch([topic]), [watch, topic]);
  const view = browserView(simulation, node);
  const [typed, setTyped] = useState(view.address);
  const frame = useRef<HTMLIFrameElement>(null);
  // Java's window writes each load's address into its line, and "http://" for one that is none.
  useEffect(() => setTyped(view.address), [view.address, view.loading]);
  const document = pageDocument(view.page, t);

  const open = (event: FormEvent) => {
    event.preventDefault();
    act(node, 'webBrowser', 'open', { address: typed });
  };

  // The page's links and forms go to the room; the frame runs no script, so the panel listens in it.
  const onLoad = () => {
    const page = frame.current?.contentDocument;
    if (page === null || page === undefined) return;
    page.addEventListener('click', (event) => {
      const link = (event.target as Element | null)?.closest?.('a[href]');
      if (link === null || link === undefined) return;
      const href = link.getAttribute('href')!.trim();
      event.preventDefault();
      // A mark in the page: scrolled to here (the frame's own links would lead to the editor's address).
      if (href.startsWith('#')) {
        const name = decodeURIComponent(href.slice(1));
        (page.getElementById(name) ?? page.getElementsByName(name)[0])?.scrollIntoView();
        return;
      }
      act(node, 'webBrowser', 'follow', { href });
    });
    page.addEventListener('submit', (event) => {
      event.preventDefault();
      const request = formRequest(event.target as HTMLFormElement, (event as SubmitEvent).submitter);
      act(node, 'webBrowser', 'follow', request.post === undefined ? { href: request.href } : { href: request.href, post: request.post });
    });
  };

  return (
    <div className="browser">
      <form className="browser-address input-group" onSubmit={open}>
        <input
          className="form-control"
          name="address"
          value={typed}
          aria-label={t('browser.address')}
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          inputMode="url"
          enterKeyHint="go"
          onChange={(event) => setTyped(event.target.value)}
        />
        <button className="btn btn-primary" type="submit">{t('browser.go')}</button>
      </form>
      <div className="browser-page">
        {document === undefined ? (
          <div className="browser-start">
            <img src={logo} alt="" />
          </div>
        ) : (
          <iframe ref={frame} title={t('browser.page')} sandbox={PAGE_SANDBOX} srcDoc={document} onLoad={onLoad} />
        )}
      </div>
    </div>
  );
}
