// The editor's page and bundle, from the folder the build put them in
// (`editor/` beside main.mjs in the image), so that the editor comes from
// the host F answers on and takes it for its server (main.tsx). Only GET and
// HEAD, only files inside the folder: a `..`, also an encoded one, never
// leaves it. Vite names the files under assets/ by their content, so those
// are kept a year; everything else (index.html above all) is asked for again
// each time, so that a new image is seen at the next opening. Beside a
// compressible file the build lays a .br and a .gz (precompress.ts); they go
// out instead when the browser takes them (the proxy compresses nothing).

import { createReadStream, type Stats } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';

export const ASSET_CACHE = 'public, max-age=31536000, immutable';
export const PAGE_CACHE = 'no-cache';

/** The encodings laid beside a file, the better first. */
export const ENCODINGS = [
  { name: 'br', suffix: '.br' },
  { name: 'gzip', suffix: '.gz' },
] as const;

const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};

/** Answers a request for a file of the editor; false when it is none (the caller says 404). */
export type EditorFiles = (request: IncomingMessage, response: ServerResponse, path: string) => Promise<boolean>;

/**
 * The path of the file inside `root` a request path names, none when it
 * leaves the folder. The one wall is the last line: `join` resolves every
 * `..`, also a decoded one, and what lands outside `root` is refused.
 */
export function fileOf(root: string, path: string): string | undefined {
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return undefined;
  }
  const file = join(root, decoded === '/' ? 'index.html' : decoded);
  return file.startsWith(root + sep) ? file : undefined;
}

/** Whether an Accept-Encoding header takes `name` (not with q=0). */
export function accepts(header: string, name: string): boolean {
  return header.split(',').some((each) => {
    const [token, ...parameters] = each.split(';').map((part) => part.trim().toLowerCase());
    return token === name && !parameters.some((parameter) => /^q=0(\.0*)?$/.test(parameter));
  });
}

async function fileStats(file: string): Promise<Stats | undefined> {
  try {
    const found = await stat(file);
    return found.isFile() ? found : undefined;
  } catch {
    return undefined;
  }
}

export function editorFiles(folder: string): EditorFiles {
  const root = resolve(folder);
  return async (request, response, path) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') return false;
    const file = fileOf(root, path);
    if (file === undefined) return false;
    const plain = await fileStats(file);
    if (plain === undefined) return false;
    let sent = { file, size: plain.size, encoding: undefined as string | undefined };
    const accepted = String(request.headers['accept-encoding'] ?? '');
    for (const { name, suffix } of ENCODINGS) {
      if (!accepts(accepted, name)) continue;
      const packed = await fileStats(file + suffix);
      if (packed === undefined) continue;
      sent = { file: file + suffix, size: packed.size, encoding: name };
      break;
    }
    response.writeHead(200, {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'content-length': String(sent.size),
      'cache-control': file.startsWith(join(root, 'assets') + sep) ? ASSET_CACHE : PAGE_CACHE,
      'x-content-type-options': 'nosniff',
      vary: 'Accept-Encoding',
      ...(sent.encoding === undefined ? {} : { 'content-encoding': sent.encoding }),
    });
    // Node sends no body for HEAD. A browser that goes away mid-file is no
    // fault of F's.
    await pipeline(createReadStream(sent.file), response).catch(() => response.destroy());
    return true;
  };
}
