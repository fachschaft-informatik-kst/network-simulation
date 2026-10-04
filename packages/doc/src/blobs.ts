// A computer's large binary files outside the document (plan §5.1: no
// binary in the CRDT): from BLOB_THRESHOLD_BYTES on, a picture's or other
// binary file's entry holds `blob` — the SHA-256 of its bytes, in hex — and
// `size` instead of `data`; the bytes are on F, content-addressed. Text
// stays Y.Text whatever its size: two type into it together. Below the
// threshold a binary stays in the entry, which spares a small icon a fetch.
//
// Where the bytes are is a document's blob side (attachBlobs): the editor's
// on F (it fetches and uploads), the room thread's (it asks F's main
// thread). A document without one — the development page, the tests, the
// room in a worker of the page — keeps every binary in its entry. Reading a
// blob whose bytes have not come yet gives no bytes; whoever needs them all
// asks for the missing ones first (missingBlobs) and hears them come
// (onBlobsArrive).

import { sha256 } from '@noble/hashes/sha2.js';
import type * as Y from 'yjs';
import { ROOTS } from './projectDoc.js';

export const BLOB_THRESHOLD_BYTES = 16 * 1024;

export interface BlobSide {
  /** A blob's bytes, if this side has them. */
  bytes(sha: string): Uint8Array | undefined;
  /** Bytes become a blob: kept here and taken to F. */
  keep(sha: string, bytes: Uint8Array): void;
  /** Hears blobs come; returns how to stop. */
  onArrive(listener: () => void): () => void;
}

const sides = new WeakMap<Y.Doc, BlobSide>();

/** Where a document's blobs are, from now on. */
export function attachBlobs(doc: Y.Doc, side: BlobSide): void {
  sides.set(doc, side);
}

export function blobSideOf(doc: Y.Doc | null | undefined): BlobSide | undefined {
  return doc === null || doc === undefined ? undefined : sides.get(doc);
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

/** A blob's name: the SHA-256 of its bytes, in hex. */
export function blobSha(bytes: Uint8Array): string {
  return hex(sha256(bytes));
}

export const isBlobSha = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

/** Every blob the document's files name. */
export function blobsOf(doc: Y.Doc): Set<string> {
  const found = new Set<string>();
  for (const node of doc.getMap<Y.Map<unknown>>(ROOTS.nodes).values()) {
    const files = node.get('files') as Y.Map<Y.Map<unknown>> | undefined;
    for (const entry of files?.values() ?? []) {
      const sha = entry.get('blob');
      if (isBlobSha(sha)) found.add(sha);
    }
  }
  return found;
}

/** The blobs the document names whose bytes its side has not got (all, without a side). */
export function missingBlobs(doc: Y.Doc): string[] {
  const side = blobSideOf(doc);
  return [...blobsOf(doc)].filter((sha) => side?.bytes(sha) === undefined);
}

/** Hears the document's blobs come (nothing without a side); returns how to stop. */
export function onBlobsArrive(doc: Y.Doc, listener: () => void): () => void {
  return blobSideOf(doc)?.onArrive(listener) ?? (() => {});
}

/** A side that keeps blobs in memory and tells when some come (`arrived`); `taken` hears each kept one. */
export function memoryBlobSide(taken: (sha: string, bytes: Uint8Array) => void = () => {}): BlobSide & { arrived(blobs: ReadonlyMap<string, Uint8Array>): void } {
  const held = new Map<string, Uint8Array>();
  const listeners = new Set<() => void>();
  return {
    bytes: (sha) => held.get(sha),
    keep(sha, bytes) {
      if (held.has(sha)) return;
      held.set(sha, bytes);
      taken(sha, bytes);
    },
    onArrive(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    arrived(blobs) {
      for (const [sha, bytes] of blobs) held.set(sha, bytes);
      if (blobs.size > 0) for (const listener of listeners) listener();
    },
  };
}
