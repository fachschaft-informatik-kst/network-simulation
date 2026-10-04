// The editor's blob side on F (packages/doc's blobs.ts): the blobs the
// document names are fetched from F as they come into it (each once, with
// the cookie; one F has not got — yet: the editor that made it may still be
// taking it there — is asked for again a few times, a while apart; one the
// network lost is asked for with the next change). A blob made here (a file
// put into a computer) is kept at once and taken to F — tried again once
// after a while, then told as failed.
// What arrives is told to the document's listeners, so that a picture
// shows once its bytes are here.

import type * as Y from 'yjs';
import { memoryBlobSide, missingBlobs, type BlobSide } from '@mdg-filius/doc';

/** The wait before an upload is tried again. */
export const UPLOAD_RETRY_MILLISECONDS = 2_000;
/** How often, and how long apart, a blob F has not got is asked for again. */
export const BLOB_ASKS = 5;
export const BLOB_ASK_AGAIN_MILLISECONDS = 2_000;

export interface RemoteBlobsOptions {
  /** F's address. */
  readonly server: string;
  readonly project: string;
  /** A blob that could not be taken to F. */
  readonly onFailure?: (sha: string) => void;
  readonly fetch?: typeof fetch;
}

export interface RemoteBlobs extends BlobSide {
  /** Fetches what the document names and is not here; done when every answer has come. */
  fetchMissing(doc: Y.Doc): Promise<void>;
}

export function remoteBlobs({ server, project, onFailure, fetch: request = (input, init) => fetch(input, init) }: RemoteBlobsOptions): RemoteBlobs {
  const address = (path: string) => `${new URL(path, server).href}?project=${encodeURIComponent(project)}`;
  const upload = async (sha: string, bytes: Uint8Array, tries: number): Promise<void> => {
    try {
      const response = await request(address('/blobs'), { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/octet-stream' }, body: bytes as BodyInit });
      const answer = response.ok ? ((await response.json()) as { sha?: unknown }) : undefined;
      if (answer?.sha === sha) return;
    } catch {
      // Tried again below.
    }
    if (tries > 1) {
      await new Promise((resolve) => setTimeout(resolve, UPLOAD_RETRY_MILLISECONDS));
      return upload(sha, bytes, tries - 1);
    }
    onFailure?.(sha);
  };
  const side = memoryBlobSide((sha, bytes) => void upload(sha, bytes, 2));
  const asked = new Set<string>();
  /** Blobs F has not got (not asked for until their wait is over), and how often F said so. */
  const unavailable = new Set<string>();
  const misses = new Map<string, number>();
  const blobs: RemoteBlobs = {
    bytes: side.bytes,
    keep: side.keep,
    onArrive: side.onArrive,
    async fetchMissing(doc) {
      const wanted = missingBlobs(doc).filter((sha) => !asked.has(sha) && !unavailable.has(sha));
      for (const sha of wanted) asked.add(sha);
      const found = await Promise.all(
        wanted.map(async (sha): Promise<[string, Uint8Array] | undefined> => {
          try {
            const response = await request(address(`/blobs/${sha}`), { credentials: 'include' });
            if (response.ok) return [sha, new Uint8Array(await response.arrayBuffer())];
            if (response.status === 404) {
              const asks = (misses.get(sha) ?? 0) + 1;
              misses.set(sha, asks);
              unavailable.add(sha);
              if (asks < BLOB_ASKS)
                setTimeout(() => {
                  unavailable.delete(sha);
                  void blobs.fetchMissing(doc);
                }, BLOB_ASK_AGAIN_MILLISECONDS);
            }
            return undefined;
          } catch {
            return undefined;
          } finally {
            asked.delete(sha);
          }
        }),
      );
      side.arrived(new Map(found.filter((each) => each !== undefined)));
    },
  };
  return blobs;
}
