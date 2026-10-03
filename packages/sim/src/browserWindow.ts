// A computer's web browser window as the room keeps it (plan §7.3), after
// Java's GUIApplicationWebBrowserWindow (measured with tools/java-oracle's
// BrowserWindowRun): the address line, the title and the page, the same for
// everyone who opens it, kept over stops as Java's window keeps it. An
// address typed or a link followed goes to the program as Java's window
// hands it over; what the program got (a page, an image, no server) comes
// back into the view with the next pull.
//
// Better than Java: the title is the page's title as the page means it
// (Java shows its HTML, "&amp;" and all — read by the client); a link counts
// from the page's folder (linkTarget; Java from the server's root), a mark in
// the page (#top) stays in the page (Java loads the host's start page).

import { javaBase64, linkTarget, webBrowserAddress, type WebBrowser } from '@mdg-filius/core';
import { BROWSER_START, type BrowserPage, type BrowserView } from '@mdg-filius/protocol';

const IMAGE_TYPES = new Set(['image/bmp', 'image/gif', 'image/jpg', 'image/png']);

export class BrowserWindow {
  private viewValue: BrowserView = BROWSER_START;
  /** How many of its program's lines the window has read. */
  private seen = 0;
  /** Where the page shown came from: its links go from there. */
  private pageAddress: { readonly host: string; readonly path: string } | undefined;

  constructor(private browser: WebBrowser) {}

  get view(): BrowserView {
    return this.viewValue;
  }

  /** The program of a new start (Java's window outlives the stop; its page stays). */
  attach(browser: WebBrowser): void {
    if (browser === this.browser) return;
    this.browser = browser;
    this.seen = 0;
  }

  /** What the program got since the last pull, into the view. */
  pull(): void {
    const lines = this.browser.log.all;
    for (const line of lines.slice(this.seen)) {
      switch (line.kind) {
        case 'page':
          this.pageAddress = { host: line.host, path: line.path };
          this.show(browserPage(line.statusCode, line.contentType, line.body));
          break;
        case 'unreachable':
          this.show({ kind: 'unreachable' });
          break;
        case 'image': {
          const page = this.viewValue.page;
          if (page.kind !== 'html' || line.data === undefined || line.contentType === undefined) break;
          const image = { contentType: line.contentType.toLowerCase(), data: javaBase64(line.data).replace(/\s/g, '') };
          this.viewValue = { ...this.viewValue, page: { ...page, images: { ...page.images, [line.source]: image } } };
          break;
        }
      }
    }
    this.seen = lines.length;
  }

  /** Java's address line, Enter or the button: the address loaded, or the line set back to "http://" when it is none. */
  open(typed: string): void {
    const address = webBrowserAddress(typed);
    if (address === undefined) {
      this.viewValue = { ...this.viewValue, address: 'http://' };
      return;
    }
    this.load(address.host, address.path);
  }

  /**
   * A link of the page shown followed, or its form sent (a GET form's data
   * after a "?" in the href, a POST form's as `post`). Nothing happens for a
   * link the browser does not follow, or without a page.
   */
  follow(href: string, post?: string): void {
    const target = this.pageAddress === undefined ? undefined : linkTarget(this.pageAddress, href);
    if (target !== undefined) this.load(target.host, target.path, post);
  }

  private load(host: string, path: string, post?: string): void {
    // Java's window writes the URL it made: the browser's last host where it has none, the path without its query.
    const shown = `http://${host === '' ? (this.browser.host ?? '') : host}${path.split('?')[0]}`;
    this.viewValue = { ...this.viewValue, address: shown, loading: shown, arrived: false };
    this.browser.load(host, path, post);
  }

  private show(page: BrowserPage): void {
    this.viewValue = { ...this.viewValue, arrived: true, page };
  }
}

/** The page for what came: an error page for a status other than 200, else by its content type. */
export function browserPage(statusCode: number, contentType: string | undefined, body: string | undefined): BrowserPage {
  if (statusCode !== 200) return { kind: 'error', statusCode };
  const type = contentType?.toLowerCase();
  if (type === 'text/html') return { kind: 'html', html: body ?? '', images: {} };
  if (type !== undefined && IMAGE_TYPES.has(type)) return { kind: 'image', image: { contentType: type, data: (body ?? '').replace(/\s/g, '') } };
  return { kind: 'text', text: body ?? '' };
}
