// SPDX-License-Identifier: GPL-3.0-only
import type { VirtualFileSystem } from '../../model/virtualFileSystem.js';

export const SHARE_CONFIG = '/networklab-share/accounts.json';
export const SHARE_FILE = '/networklab-share/notes.txt';
const SAFE_NAME = /^[a-zA-Z0-9_-]{1,32}$/;
type Account = { user: string; password: string; role: 'reader' | 'editor' };
function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!));
}
function read(fs: VirtualFileSystem, path: string): string | undefined {
  if (!fs.contains(path)) return undefined;
  const entry = fs.entry(path);
  return entry?.content.kind === 'text' ? entry.content.text : undefined;
}
const formEncoder = new TextEncoder();
const formDecoder = new TextDecoder();
function decodeFormComponent(value: string): string {
  const bytes: number[] = [];
  for (let index = 0; index < value.length;) {
    const character = value[index]!;
    if (character === '+') {
      bytes.push(0x20);
      index += 1;
    } else if (character === '%' && /^[\da-f]{2}$/i.test(value.slice(index + 1, index + 3))) {
      bytes.push(Number.parseInt(value.slice(index + 1, index + 3), 16));
      index += 3;
    } else {
      const codePoint = value.codePointAt(index)!;
      const text = String.fromCodePoint(codePoint);
      bytes.push(...formEncoder.encode(text));
      index += text.length;
    }
  }
  return formDecoder.decode(new Uint8Array(bytes));
}
/** URLSearchParams.get semantics for application/x-www-form-urlencoded data, without requiring DOM typings in core. */
function formValue(body: string, name: string): string | null {
  for (const pair of body.split('&')) {
    const separator = pair.indexOf('=');
    const key = separator < 0 ? pair : pair.slice(0, separator);
    if (decodeFormComponent(key) === name) return decodeFormComponent(separator < 0 ? '' : pair.slice(separator + 1));
  }
  return null;
}
/** Opt-in virtual HTTP extension. This is a teaching service, not SMB or production authentication.
 * Accounts and data remain outside the public web root. Every read/write is authorized on the server. */
export function classroomShare(fs: VirtualFileSystem | undefined, post: string | undefined): string | undefined {
  if (!fs) return undefined;
  let accounts: Account[];
  try {
    const config = read(fs, SHARE_CONFIG);
    if (config === undefined) return undefined;
    const parsed: unknown = JSON.parse(config);
    if (!Array.isArray(parsed) || parsed.length > 32 || !parsed.every(a => a && typeof a.user === 'string' && SAFE_NAME.test(a.user) && typeof a.password === 'string' && a.password.length > 0 && a.password.length <= 64 && (a.role === 'reader' || a.role === 'editor')) || new Set(parsed.map(a=>a.user)).size !== parsed.length) throw new Error('config');
    accounts = parsed;
  } catch { return '<html><body><h1>Ungültige Dateidienst-Konfiguration</h1></body></html>'; }
  const form = '<form method="post" action="/networklab-share.html"><p><label>Benutzer <input name="user"></label></p><p><label>Übungspasswort <input type="password" name="password"></label></p><p><label>Dateiinhalt zum Schreiben <textarea name="content" maxlength="4096"></textarea></label></p><button name="operation" value="read">Lesen</button> <button name="operation" value="write">Schreiben</button></form>';
  let result = '';
  if (post !== undefined) {
    const body = post.trim();
    const user = formValue(body, 'user');
    const password = formValue(body, 'password');
    const account = accounts.find(a => a.user === user && a.password === password);
    const operation = formValue(body, 'operation');
    if (!account || (operation !== 'read' && operation !== 'write') || (operation === 'write' && account.role !== 'editor')) result = '<h2>Zugriff verweigert</h2>';
    else if (operation === 'write') {
      const content = formValue(body, 'content') ?? '';
      if (content.length > 4096) result = '<h2>Datei zu gross</h2>';
      else { try { fs.writeTextFile(SHARE_FILE,content); result = '<h2>Datei gespeichert</h2>'; } catch { result = '<h2>Schreiben fehlgeschlagen</h2>'; } }
    } else result = '<h2>Datei gelesen</h2><pre>'+escapeHtml(read(fs,SHARE_FILE)??'')+'</pre>';
  }
  return '<html lang="de"><head><title>Network Lab Dateidienst</title></head><body><h1>Zentraler Dateidienst</h1><p>Gemeinsame Textdatei notes.txt. Nur fiktive Übungskonten verwenden: HTTP ist nicht verschlüsselt.</p>'+result+form+'</body></html>';
}
