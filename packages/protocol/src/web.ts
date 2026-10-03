// What the web browser's and the web server's windows show, as the room
// keeps them and every client shows them (plan §7.3), after
// GUIApplicationWebBrowserWindow and GUIApplicationWebServerWindow
// (measured with tools/java-oracle's BrowserWindowRun).
//
// The browser: Java's address line shows "http://", then the address of each
// load as "http://" + host + path without its query (also when nothing
// comes); its title is the program's name, then that address, then the
// title of the page once it came. The page itself goes to the client as it
// came — the client shows it in a sandbox, its images from the data that
// came for them.

/** The page the browser shows. */
export type BrowserPage =
  /** Java's start page: the browser's logo. */
  | { readonly kind: 'start' }
  /** sw_webbrowser_msg1: the server could not be reached. */
  | { readonly kind: 'unreachable' }
  /** A status other than 200: the browser's error page for it (tmpl/http_fehler). */
  | { readonly kind: 'error'; readonly statusCode: number }
  /** An HTML page, with the images that came for it by their src as written (their content type and data in Base64). */
  | { readonly kind: 'html'; readonly html: string; readonly images: Readonly<Record<string, BrowserImage>> }
  /** Any other text (Java shows it as HTML). */
  | { readonly kind: 'text'; readonly text: string }
  /** An image on its own (Java shows its Base64 as HTML). */
  | { readonly kind: 'image'; readonly image: BrowserImage };

export interface BrowserImage {
  readonly contentType: string;
  readonly data: string;
}

export interface BrowserView {
  /** The address line as the room last set it: "http://" at first and after an address that is none. */
  readonly address: string;
  /** The address of the last load, the title until its page came; null before the first load (the title is the program's name). */
  readonly loading: string | null;
  /** Whether the page shown came for the last load (its title is the window's). */
  readonly arrived: boolean;
  readonly page: BrowserPage;
}

/** The browser before it loaded anything. */
export const BROWSER_START: BrowserView = { address: 'http://', loading: null, arrived: false, page: { kind: 'start' } };

/** The web server's window besides its lines: the start button, the virtual hosts' check box and table (five rows of host name and folder). */
export interface WebServerView {
  readonly active: boolean;
  readonly useVirtualHosts: boolean;
  readonly virtualHosts: readonly (readonly [string, string])[];
}

/**
 * The text of an HTML page's first title, as it is written (entities not
 * decoded); undefined without one or with an empty one (Java keeps the
 * title it had).
 */
export function htmlTitle(html: string): string | undefined {
  const match = /<title(?:\s[^>]*)?>([\s\S]*?)<\/title\s*>/i.exec(html);
  if (match === null) return undefined;
  const text = match[1]!.replace(/<[^>]*>/g, '');
  return text.trim() === '' ? undefined : text;
}

/**
 * The browser window's title, as Java's: the program's name before the
 * first load, then the address of the last load, then the title of its page
 * once it came, where the page has one (`pageTitle`: an HTML page's, an
 * error page's in the client's language).
 */
export function browserTitle(view: BrowserView, program: string, pageTitle: (page: BrowserPage) => string | undefined): string {
  if (view.loading === null) return program;
  return (view.arrived ? pageTitle(view.page) : undefined) ?? view.loading;
}
