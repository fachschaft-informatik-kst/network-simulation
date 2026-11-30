// The browser's side of M9: the same function on the page.

import { traceText } from './traceDigest.js';

(globalThis as unknown as { filiusM9: unknown }).filiusM9 = { traceText };
