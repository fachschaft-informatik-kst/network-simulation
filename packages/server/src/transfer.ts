// Projects into and out of F as FILIUS files (plan §11, F6.1): a project's
// first state from a .fls — one of FILIUS' examples, which lie beside F (they
// are GPL like this repository and stay out of the dashboard), or a file the
// dashboard sends —, and a project's document as a .fls. A large file of a
// computer goes into F's blob store before the state that names it (as the
// editor does with an upload); a .fls takes the blobs' bytes back from the
// store, and is not made when one of them is missing (it would hold the file
// empty, without a word).

import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as Y from 'yjs';
import { attachBlobs, blobsOf, docArchive, memoryBlobSide, writeProject } from '@mdg-filius/doc';
import { openProjectArchive } from '@mdg-filius/fls';
import type { BlobStore } from './blobs.js';

/** A FILIUS file as a project's first state, with what Java's file held that the project cannot (warnings); throws on a file that is none. */
export async function stateOfArchive(archive: Uint8Array, blobs: BlobStore): Promise<{ readonly state: Uint8Array; readonly warnings: readonly string[] }> {
  // A plain Uint8Array, not the request's Buffer: the files' bytes are pieces of it, and Yjs takes no
  // Buffer into a document ("Unexpected content type").
  const project = openProjectArchive(new Uint8Array(archive), randomUUID);
  const kept: Uint8Array[] = [];
  const doc = new Y.Doc();
  attachBlobs(
    doc,
    memoryBlobSide((_sha, bytes) => kept.push(bytes)),
  );
  writeProject(doc, project);
  for (const bytes of kept) await blobs.put(bytes);
  return { state: Y.encodeStateAsUpdate(doc), warnings: project.warnings };
}

/** A project's document as a FILIUS file, the blobs' bytes from F's store; the blobs the store does not have, if any. */
export async function archiveOf(doc: Y.Doc, blobs: BlobStore): Promise<{ readonly archive: Uint8Array; readonly warnings: readonly string[] } | { readonly missing: readonly string[] }> {
  const wanted = [...blobsOf(doc)];
  const found = await blobs.get(wanted);
  const missing = wanted.filter((sha) => !found.has(sha));
  if (missing.length > 0) return { missing };
  // A copy with the bytes beside it: the live document has no blob side on F's main thread.
  const copy = new Y.Doc();
  const side = memoryBlobSide();
  side.arrived(found);
  attachBlobs(copy, side);
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
  return docArchive(copy);
}

const EXAMPLE_SUFFIX = '.fls';

/** The examples in F's folder, by name (the file's name without .fls; Node lists a folder sorted, libuv sorts it); none without the folder. */
export async function exampleNames(folder: string | undefined): Promise<string[]> {
  const files = folder === undefined ? [] : await readdir(folder).catch(() => []);
  return files.filter((file) => file.endsWith(EXAMPLE_SUFFIX)).map((file) => file.slice(0, -EXAMPLE_SUFFIX.length));
}

/** An example's file; undefined for anything that is not the name of one of the folder's (never a path). */
export async function exampleArchive(folder: string | undefined, name: unknown): Promise<Uint8Array | undefined> {
  if (folder === undefined || !(await exampleNames(folder)).includes(name as string)) return undefined;
  return new Uint8Array(await readFile(join(folder, `${name as string}${EXAMPLE_SUFFIX}`)));
}
