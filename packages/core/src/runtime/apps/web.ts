// FILIUS' web server and web browser (filius.software.www: WebServer,
// WebServerMitarbeiter, WebBrowser; the address line of
// GUIApplicationWebBrowserWindow). The server answers GET and POST with the
// files below its document root (/webserver), by host name from the virtual
// hosts of /www.conf/vhosts; the browser loads a page over port 80, then its
// images one after the other over the same connection, and closes.
//
// Better than Java: the server serves nothing outside its document root
// (Java resolves "/../" and serves any file of the host); a request it
// cannot read gets 400 or 501, one without a version is HTTP/1.1 (Java's
// thread dies of it and closes the connection); the browser shows "server
// not reachable" when its request cannot go out or the answer cannot be
// read (Java shows nothing). A page's relative images and links count from
// its folder, as in every browser (Java's window counts them from the
// server's root, so that a page in a folder misses its images and links;
// for a page in the root the requests are Java's). The table of virtual
// hosts is written with its complete rows only (Java writes every row, and
// reading the file again a row with an empty cell takes the next row's
// cell).
//
// A server may make pages itself (Java's plug-ins, WebServerPlugIn): a
// router's or home router's firewall log and routing table (routerPages.ts).

import type { Id } from '../../ids.js';
import type { VirtualFileSystem } from '../../model/virtualFileSystem.js';
import { javaBase64, javaBase64Decode } from '../../util/javaBase64.js';
import type { WebServerSnapshot } from '../snapshot.js';
import type { NetworkRuntimeEngine } from '../engine.js';
import {
  formatHttpRequest,
  formatHttpResponse,
  HTTP_GET,
  HTTP_POST,
  httpPath,
  parseHttpRequest,
  parseHttpResponse,
  type HttpResponse,
} from '../http.js';
import type { Steps } from '../threads.js';
import { CommandThread, ProgramLog } from './program.js';
import { classroomShare } from './classroomFiles.js';
import { TcpServerProgram } from './server.js';

/** The port FILIUS' browser always connects to (WebBrowser.initConnection). */
export const WEB_BROWSER_PORT = 80;

/** A page the server makes itself (WebServerPlugIn.holeHtmlSeite): from a POST's data, or undefined; undefined for none (500). */
export type WebServerPage = (postData: string | undefined) => string | undefined;

/** WebServer's table of virtual hosts: five rows of host name and folder. */
const VIRTUAL_HOST_ROWS = 5;

/** Dateisystem.evaluatePathString: "." and empty parts dropped, ".." steps back (above the root: nothing left). */
function evaluatePath(path: string): string {
  const parts: string[] = [];
  let depth = -1;
  for (const part of path.split('/')) {
    if (part === '') continue;
    if (part === '..') {
      depth -= 1;
    } else if (part !== '.') {
      depth += 1;
      parts[depth] = part;
    }
  }
  if (depth < 0) return '';
  const joined = parts.slice(0, depth + 1).join('/');
  return path.startsWith('/') ? `/${joined}` : joined;
}

/** WebServerMitarbeiter: the content type by the file's name. */
function contentTypeOf(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('html') || lower.endsWith('htm')) return 'text/html';
  if (lower.endsWith('png')) return 'image/png';
  if (lower.endsWith('bmp')) return 'image/bmp';
  if (lower.endsWith('gif')) return 'image/gif';
  if (lower.endsWith('jpg')) return 'image/jpg';
  return 'text/plain';
}

const IMAGE_TYPES = new Set(['image/bmp', 'image/gif', 'image/jpg', 'image/png']);

/** WebServer's table of virtual hosts: five rows of host name and folder, "" where empty. */
export type VirtualHostTable = readonly (readonly [string, string])[];

export class WebServer extends TcpServerProgram {
  private readonly documentRoot: string;
  private virtualHosts: [string, string][];
  private useVirtualHostsValue: boolean;

  constructor(
    engine: NetworkRuntimeEngine,
    nodeId: Id,
    configuration: WebServerSnapshot,
    private readonly fileSystem: VirtualFileSystem | undefined,
    private readonly pages: ReadonlyMap<string, WebServerPage> = new Map(),
  ) {
    super(engine, nodeId, configuration);
    this.documentRoot = configuration.documentRoot;
    // WebServer.initialisiereVHosts: the file's lines, trimmed and without
    // empty ones, in pairs; a file there switches the table on.
    const vhosts = this.readText('/www.conf/vhosts');
    const lines = (vhosts ?? '').split('\n').filter((line) => line !== '').map((line) => line.trim());
    const rows: [string, string][] = [];
    for (let index = 0; index < lines.length && rows.length < VIRTUAL_HOST_ROWS; index += 2) {
      rows.push([lines[index]!, lines[index + 1] ?? '']);
    }
    while (rows.length < VIRTUAL_HOST_ROWS) rows.push(['', '']);
    this.virtualHosts = rows;
    this.useVirtualHostsValue = configuration.virtualHosts || vhosts !== undefined;
  }

  /** Whether the server looks up the request's host in its table (the window's check box). */
  get useVirtualHosts(): boolean {
    return this.useVirtualHostsValue;
  }

  /** WebServer.setUseVHost: from the next request on. */
  setUseVirtualHosts(use: boolean): void {
    this.useVirtualHostsValue = use;
  }

  get virtualHostTable(): VirtualHostTable {
    return this.virtualHosts;
  }

  /**
   * WebServer.changeVHostTable: a cell of the table (column 0 the host name,
   * 1 the folder), saved to /www.conf/vhosts — with the complete rows only,
   * so that Java reads the file as the table is.
   */
  setVirtualHost(row: number, column: 0 | 1, value: string): void {
    const cells = this.virtualHosts[row];
    if (cells === undefined) return;
    cells[column] = value;
    const text = this.virtualHosts
      .filter(([host, folder]) => host !== '' && folder !== '')
      .map(([host, folder]) => `${host}\n${folder}\n`)
      .join('');
    try {
      if (this.fileSystem !== undefined && !this.fileSystem.contains('/www.conf')) this.fileSystem.createDirectory('/www.conf');
      this.fileSystem?.writeTextFile('/www.conf/vhosts', text);
    } catch {
      // A file where the folder should be: the table holds, unsaved, as Java's does when it cannot save.
    }
  }

  /** WebServer.vhostPrefix: the folder of the host name, ignoring case; "" when none. */
  private virtualHostFolder(host: string | undefined): string {
    if (!this.useVirtualHostsValue || host === undefined) return '';
    return this.virtualHosts.find(([name]) => name.toLowerCase() === host.toLowerCase())?.[1] ?? '';
  }

  private readText(path: string): string | undefined {
    try {
      const entry = this.fileSystem?.entry(path);
      return entry?.content.kind === 'text' ? entry.content.text : undefined;
    } catch {
      return undefined;
    }
  }

  /** WebServerMitarbeiter.verarbeiteNachricht. */
  protected answer(message: string): string {
    return formatHttpResponse(this.respond(message));
  }

  private respond(message: string): HttpResponse {
    const response = (statusCode: number, contentType?: string, body?: string): HttpResponse => ({
      protocolVersion: 'HTTP/1.1',
      statusCode,
      contentType,
      body,
    });
    const parsed = parseHttpRequest(message);
    if (parsed.type === 'invalid') return response(parsed.statusCode);
    // HTTPNachricht reads the method in any case; the server answers only GET and POST as written.
    if (parsed.request.method !== HTTP_GET && parsed.request.method !== HTTP_POST) return response(501);
    const path = httpPath(parsed.request.path);
    if (path === '/networklab-share.html') {
      const html = classroomShare(this.fileSystem, parsed.request.method === HTTP_POST ? parsed.request.data : undefined);
      if (html !== undefined) return response(200, 'text/html', html);
    }
    let file = path === '/' ? 'index.html' : path.startsWith('/') ? path.slice(1) : path;
    let folder = this.virtualHostFolder(parsed.request.host);
    if (!folder.endsWith('/')) folder += '/';
    file = folder + file;
    if (file.startsWith('/')) file = file.slice(1);
    // WebServer.holePlugin: a page of its own by its exact path.
    const page = this.pages.get(file);
    if (page !== undefined) {
      const html = page(parsed.request.method === HTTP_POST ? parsed.request.data : undefined);
      return html === undefined ? response(500) : response(200, 'text/html', html);
    }
    const absolute = evaluatePath(`${this.documentRoot}/${file}`);
    if (!absolute.toLowerCase().startsWith(`${this.documentRoot.toLowerCase()}/`)) return response(404);
    let content: string;
    let name: string;
    try {
      const entry = this.fileSystem?.entry(absolute);
      if (entry === undefined || entry.content.kind === 'directory') return response(404);
      content = entry.content.kind === 'text' ? entry.content.text : javaBase64(entry.content.data);
      name = entry.path.slice(entry.path.lastIndexOf('/') + 1);
    } catch {
      return response(404);
    }
    return response(200, contentTypeOf(name), content);
  }
}

/**
 * GUIApplicationWebBrowserWindow.erzeugeURL: the host and path of what was
 * typed into the address line ("host/path" or "http://host/path"; a host
 * Java's patterns accept, also empty: the browser's last); undefined when
 * it is no address.
 */
export function webBrowserAddress(typed: string): { readonly host: string; readonly path: string } | undefined {
  const parts = javaSplit(typed, '/');
  let host: string | undefined;
  let path = '';
  if (parts.length > 0 && parts[0]!.toLowerCase() !== 'http:' && isHostName(parts[0]!)) {
    host = parts[0]!;
    for (const part of parts.slice(1)) path += `/${part}`;
  }
  if (parts.length > 2 && parts[0]!.toLowerCase() === 'http:') {
    if (isHostName(parts[2]!)) host = parts[2]!;
    for (const part of parts.slice(3)) path += `/${part}`;
  }
  if (host === undefined) return undefined;
  return { host, path: path === '' ? '/' : path };
}

/** Java's String.split: trailing empty parts dropped. */
function javaSplit(text: string, separator: string): string[] {
  if (text === '') return [''];
  const parts = text.split(separator);
  while (parts.length > 0 && parts[parts.length - 1] === '') parts.pop();
  return parts;
}

/**
 * A page's reference (an image's src) as the browser requests it: one with
 * a leading slash or a scheme as it is, a relative one from the page's
 * folder, without a leading slash as Java writes it (for a page in the
 * root, Java's request).
 */
export function pageReference(pagePath: string, reference: string): string {
  if (reference.startsWith('/') || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(reference)) return reference;
  const path = pagePath.split('?')[0]!;
  return path.slice(path.startsWith('/') ? 1 : 0, path.lastIndexOf('/') + 1) + reference;
}

/**
 * Where a link of a page leads, as the browser window loads it: an http
 * address to its host, a path to the page's host (relative from the page's
 * folder, with a leading slash as Java's window writes it); undefined for a
 * link the browser does not follow (another scheme, a mark in the page).
 */
export function linkTarget(page: { readonly host: string; readonly path: string }, href: string): { readonly host: string; readonly path: string } | undefined {
  const reference = href.trim();
  if (reference === '' || reference.startsWith('#')) return undefined;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(reference)) {
    if (!/^http:/i.test(reference)) return undefined;
    return webBrowserAddress(reference.split('#')[0]!);
  }
  const target = pageReference(page.path, reference.split('#')[0]!);
  return { host: page.host, path: target.startsWith('/') ? target : `/${target}` };
}

/** EingabenUeberpruefung.musterDomain and musterIpAdresse. */
const DOMAIN_PATTERN = /^([a-zA-Z]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9]){0,1}(\.[a-zA-Z]([a-zA-Z0-9\\-]{0,61}[a-zA-Z0-9]){0,1})*){0,1}\.{0,1}$/;
export const IP_ADDRESS_PATTERN =
  /^(0*([1-9]?[0-9]?|1[0-9]{1,2}|2[0-4]?[0-9]|25[0-5]))\.((0*(1?[0-9]{1,2}|2[0-4]?[0-9]|25[0-5]))\.){2}(0*(1?[0-9]{1,2}|2[0-4]?[0-9]|25[0-5]))$/;

/** EingabenUeberpruefung.musterDomain: a domain name (Java's pattern also takes the empty text). */
export function isDomainName(text: string): boolean {
  return DOMAIN_PATTERN.test(text);
}

function isHostName(text: string): boolean {
  return DOMAIN_PATTERN.test(text) || IP_ADDRESS_PATTERN.test(text);
}

/**
 * The src of each img tag, in order, as Java's HTML parser gives it
 * (TagFindingVisitor, ImageTag.getImageURL): the tag and attribute names in
 * any case, the value in double, single or no quotes.
 */
export function imageSources(html: string): string[] {
  const sources: string[] = [];
  const tag = /<img(?=[\s/>])([^>]*)>/gi;
  for (const match of html.matchAll(tag)) {
    const attribute = /([^\s=/]+)\s*(?:=\s*("[^"]*"|'[^']*'|[^\s>]*))?/g;
    for (const [, name, value] of match[1]!.matchAll(attribute)) {
      if (name!.toLowerCase() !== 'src' || value === undefined) continue;
      sources.push(/^["']/.test(value) ? value.slice(1, -1) : value);
      break;
    }
  }
  return sources;
}

export type WebBrowserLogEntry =
  /** A page came from the host at the path: shown as it is with status 200, else as the browser's error page for the status. */
  | {
      readonly kind: 'page';
      readonly host: string;
      readonly path: string;
      readonly statusCode: number;
      readonly contentType: string | undefined;
      readonly body: string | undefined;
    }
  /** sw_webbrowser_msg1: the server could not be reached (no address, no connection, no answer). */
  | { readonly kind: 'unreachable' }
  /** An image of the page (its src as written) came, with its data — or not: its status; Java tells its window, which loads it anew. */
  | { readonly kind: 'image'; readonly source: string; readonly statusCode: number; readonly contentType: string | undefined; readonly data?: Uint8Array };

/** The page the browser shows: as it came, with the images that came for it (by their src as written). */
export interface WebBrowserPage {
  readonly host: string;
  readonly path: string;
  readonly statusCode: number;
  readonly contentType: string | undefined;
  readonly body: string | undefined;
  readonly images: ReadonlyMap<string, Uint8Array>;
}

export class WebBrowser {
  readonly log: ProgramLog<WebBrowserLogEntry>;
  private hostValue: string | undefined;
  private socketId: Id | undefined;
  private images: string[] = [];
  private shown: (Omit<WebBrowserPage, 'images'> & { readonly images: Map<string, Uint8Array> }) | undefined;
  private readonly commands: CommandThread;

  constructor(
    private readonly engine: NetworkRuntimeEngine,
    private readonly nodeId: Id,
  ) {
    this.log = new ProgramLog(engine);
    this.commands = new CommandThread(engine);
  }

  /** The host of the last address with one (links without a host go there). */
  get host(): string | undefined {
    return this.hostValue;
  }

  get page(): WebBrowserPage | undefined {
    return this.shown;
  }

  /** What was typed into the address line, as the window loads it; false when it is no address (nothing happens). */
  open(typed: string, post?: string): boolean {
    const address = webBrowserAddress(typed);
    if (address === undefined) return false;
    this.load(address.host, address.path, post);
    return true;
  }

  /**
   * WebBrowser.holeWebseite: the page at the path (with its query) on the
   * host, or on the last host when it is "". Java first hands over a close
   * when a connection is open; it never is then here: every load ends with
   * its close, which runs before the next load's commands.
   */
  load(host: string, path: string, post?: string): void {
    this.images = [];
    this.commands.hand(() => this.initConnection(host));
    this.commands.hand(() => this.retrieveWebpage(path, post));
    this.commands.hand(() => this.retrieveImages());
    this.commands.hand(() => this.closeConnection());
    this.engine.resumeThreads();
  }

  private get isConnected(): boolean {
    return this.socketId !== undefined && this.engine.state.socketsById.get(this.socketId)?.tcpState === 'ESTABLISHED';
  }

  /** WebBrowser.initConnection: to port 80 of the host. */
  private *initConnection(host: string): Steps {
    if (host !== '') this.hostValue = host;
    if (this.socketId === undefined) {
      const ipAddress = this.hostValue === undefined ? undefined : yield* this.engine.resolveHostSteps(this.nodeId, this.hostValue);
      const socketId = ipAddress === undefined ? undefined : this.engine.openTcpClientSocket(this.nodeId, ipAddress, WEB_BROWSER_PORT);
      if (socketId === undefined) {
        this.log.write({ kind: 'unreachable' });
        return;
      }
      this.socketId = socketId;
    }
    if (!this.isConnected && (yield* this.engine.connectTcpSteps(this.socketId)) !== 'connected') {
      this.log.write({ kind: 'unreachable' });
    }
  }

  /** One request and its answer over the connection; undefined when it could not go out or no answer came. */
  private *exchange(path: string, post: string | undefined): Steps<HttpResponse | undefined> {
    const request = formatHttpRequest({
      method: post !== undefined && post !== '' ? HTTP_POST : HTTP_GET,
      path,
      host: this.hostValue,
      data: post,
    });
    if ((yield* this.engine.sendTcpSteps(this.socketId!, new TextEncoder().encode(request))) !== 'sent') return undefined;
    const received = yield* this.engine.receiveTcpSteps(this.socketId!);
    return received.type === 'message' ? parseHttpResponse(new TextDecoder().decode(received.payload)) : undefined;
  }

  /** WebBrowser.retrieveWebpage. */
  private *retrieveWebpage(path: string, post: string | undefined): Steps {
    if (!this.isConnected) return;
    const response = yield* this.exchange(path, post);
    if (response === undefined) {
      this.log.write({ kind: 'unreachable' });
      return;
    }
    if (response.statusCode === 200 && response.contentType?.toLowerCase() === 'text/html' && response.body !== undefined) {
      this.images = imageSources(response.body);
    }
    const page = { host: this.hostValue ?? '', path, statusCode: response.statusCode, contentType: response.contentType, body: response.body };
    this.shown = { ...page, images: new Map() };
    this.log.write({ kind: 'page', ...page });
  }

  /** WebBrowser.retrieveImages: each over the same connection, as long as it lasts, from the page's folder. */
  private *retrieveImages(): Steps {
    const pagePath = this.shown?.path ?? '/';
    for (const source of this.images) {
      if (!this.isConnected) return;
      const response = yield* this.exchange(pageReference(pagePath, source), undefined);
      if (response === undefined) continue;
      const isImage = response.contentType !== undefined && IMAGE_TYPES.has(response.contentType.toLowerCase());
      const data = response.statusCode === 200 && isImage ? javaBase64Decode(response.body ?? '') : undefined;
      if (data !== undefined) this.shown?.images.set(source, data);
      this.log.write({ kind: 'image', source, statusCode: response.statusCode, contentType: response.contentType, ...(data === undefined ? {} : { data }) });
    }
  }

  /** WebBrowser.closeConnection. */
  private *closeConnection(): Steps {
    if (this.socketId !== undefined) {
      this.engine.requestTcpClose(this.socketId);
      this.socketId = undefined;
    }
  }
}
