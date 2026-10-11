// The bridge to the dashboard (plan §9; the pattern of Scratch's
// lib/bridge.js and its twin dashboard-bridge.js): the editor runs in an
// iframe on another host, and between the two there is only postMessage.
// This file holds names, a version and the origin check, nothing that could
// drift apart from its twin in the dashboard (lib/bridge.js, F6). Every
// message is checked against the expected origin, both ways.

export const BRIDGE_VERSION = 1;

/** Dashboard → editor. */
export const COMMANDS = {
  /** `{ locale: 'de' | 'en' }` */
  SET_LOCALE: 'setLocale',
  /** `{ theme: 'light' | 'dark', tokens?: { [name]: value } }`: the dashboard's resolved colours. */
  SET_THEME: 'setTheme',
  /** `{ request, name, data: ArrayBuffer }` or `{ request, cancelled: true }`: the answer to `chooseFile` (F8, D4). */
  CHOSEN_FILE: 'chosenFile',
  /** `{ request, result: 'saved' | 'cancelled' | 'failed', name? }`: the answer to `saveFile` (F8, D5). */
  SAVED_FILE: 'savedFile',
} as const;

/** Editor → dashboard. */
export const EVENTS = {
  /** The editor listens. */
  READY: 'ready',
  /** `{ people: [{ id, name, color }] }`: the others in the project, each time they change (plan §7.4: the dashboard's header shows them). */
  PEOPLE: 'people',
  /** `{ request, maxBytes }`: let the person choose a file of her own files, at most so large (F8, D4). */
  CHOOSE_FILE: 'chooseFile',
  /** `{ request, name, data: ArrayBuffer }`: let the person save this file into her own files (F8, D5). */
  SAVE_FILE: 'saveFile',
} as const;

export interface BridgeHandlers {
  readonly onLocale: (locale: string) => void;
  readonly onTheme: (theme: 'light' | 'dark', tokens: Readonly<Record<string, string>>) => void;
}

interface Window {
  readonly parent: { postMessage(message: unknown, targetOrigin: string, transfer?: Transferable[]): void };
  addEventListener(type: 'message', listener: (event: { readonly origin: string; readonly data: unknown }) => void): void;
  removeEventListener(type: 'message', listener: (event: { readonly origin: string; readonly data: unknown }) => void): void;
}

/** Listens to the dashboard at `parentOrigin` and tells it the editor is ready; returns how to stop. */
export function startBridge(window: Window, parentOrigin: string, handlers: BridgeHandlers): () => void {
  const listener = (event: { readonly origin: string; readonly data: unknown }) => {
    if (event.origin !== parentOrigin) return;
    const data = event.data as { v?: unknown; type?: unknown; locale?: unknown; theme?: unknown; tokens?: unknown } | null;
    if (data === null || typeof data !== 'object' || data.v !== BRIDGE_VERSION) return;
    if (data.type === COMMANDS.SET_LOCALE && typeof data.locale === 'string') handlers.onLocale(data.locale);
    if (data.type === COMMANDS.SET_THEME && (data.theme === 'light' || data.theme === 'dark')) {
      const tokens = data.tokens !== null && typeof data.tokens === 'object' ? (data.tokens as Record<string, unknown>) : {};
      handlers.onTheme(data.theme, Object.fromEntries(Object.entries(tokens).filter((entry): entry is [string, string] => entry[0].startsWith('--') && typeof entry[1] === 'string')));
    }
  };
  window.addEventListener('message', listener);
  tellDashboard(window, parentOrigin, EVENTS.READY);
  return () => window.removeEventListener('message', listener);
}

/** Tells the dashboard at `parentOrigin` something the editor says (EVENTS). */
export function tellDashboard(window: Pick<Window, 'parent'>, parentOrigin: string, type: (typeof EVENTS)[keyof typeof EVENTS], fields: Readonly<Record<string, unknown>> = {}): void {
  window.parent.postMessage({ v: BRIDGE_VERSION, type, ...fields }, parentOrigin);
}

/** A file of the person's own files, as the dashboard hands it over. */
export interface ChosenFile {
  readonly name: string;
  readonly bytes: Uint8Array;
}

export type SaveResult = 'saved' | 'cancelled' | 'failed';

/** The two ways between a computer's files and the person's own files in the dashboard (F8: D4, D5). */
export interface DashboardFiles {
  /** A file chosen there, at most `maxBytes` large; none when she cancels. */
  chooseFile(maxBytes: number): Promise<ChosenFile | null>;
  /** The bytes saved there under the name (she chooses the folder, and may rename). */
  saveFile(name: string, bytes: Uint8Array): Promise<{ readonly result: SaveResult; readonly name: string }>;
}

/**
 * Asks the dashboard at `parentOrigin` for files and to save them; each
 * question has its number and waits for the answer with it. The bytes go as
 * a copy (`slice`): the editor keeps its own, the copy is handed over
 * (`transfer`) rather than copied a second time. An answer from elsewhere, of
 * another version or for no question is no answer.
 */
export function dashboardFiles(window: Window, parentOrigin: string): DashboardFiles & { stop(): void } {
  let next = 0;
  const waiting = new Map<number, { readonly kind: string; readonly answer: (data: Record<string, unknown>) => void }>();
  const listener = (event: { readonly origin: string; readonly data: unknown }) => {
    if (event.origin !== parentOrigin) return;
    const data = event.data as Record<string, unknown> | null;
    if (data === null || typeof data !== 'object' || data.v !== BRIDGE_VERSION) return;
    const question = typeof data.request === 'number' ? waiting.get(data.request) : undefined;
    // Only the answer of its own kind: "saved" is no answer to "choose".
    if (question === undefined || question.kind !== data.type) return;
    waiting.delete(data.request as number);
    question.answer(data);
  };
  window.addEventListener('message', listener);
  const ask = (type: (typeof EVENTS)[keyof typeof EVENTS], kind: string, fields: Record<string, unknown>, transfer: Transferable[] = []) =>
    new Promise<Record<string, unknown>>((resolve) => {
      const request = ++next;
      waiting.set(request, { kind, answer: resolve });
      window.parent.postMessage({ v: BRIDGE_VERSION, type, request, ...fields }, parentOrigin, transfer);
    });
  return {
    async chooseFile(maxBytes) {
      const data = await ask(EVENTS.CHOOSE_FILE, COMMANDS.CHOSEN_FILE, { maxBytes });
      if (typeof data.name !== 'string' || !(data.data instanceof ArrayBuffer)) return null;
      return { name: data.name, bytes: new Uint8Array(data.data) };
    },
    async saveFile(name, bytes) {
      const copy = bytes.slice().buffer;
      const data = await ask(EVENTS.SAVE_FILE, COMMANDS.SAVED_FILE, { name, data: copy }, [copy]);
      const result = data.result === 'saved' || data.result === 'cancelled' ? data.result : 'failed';
      return { result, name: typeof data.name === 'string' ? data.name : name };
    },
    stop() {
      window.removeEventListener('message', listener);
    },
  };
}
