// The large binary files of the projects' computers (plan §5.1,
// packages/doc's blobs.ts), content-addressed: named by the SHA-256 of
// their bytes, kept once however many projects hold them. F computes the
// name itself; what a client says a blob is called is not believed.
//
// Not yet: forgetting a blob no project names any more (they stay; the
// commits keep theirs in the dashboard, plan §10.1).

import { createHash } from 'node:crypto';
import type pg from 'pg';

/** A blob at most (a picture or a file put into a simulated computer). */
export const BLOB_MAX_BYTES = 16 * 1024 * 1024;

export interface BlobStore {
  migrate(): Promise<void>;
  /** Bytes kept; their name. */
  put(bytes: Uint8Array): Promise<string>;
  /** The blobs of these names that F has. */
  get(shas: readonly string[]): Promise<Map<string, Uint8Array>>;
}

export const shaOf = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS filius_blob (
  sha text PRIMARY KEY,
  bytes bytea NOT NULL,
  size integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
`;

export class PostgresBlobs implements BlobStore {
  constructor(private readonly pool: pg.Pool) {}

  async migrate(): Promise<void> {
    await this.pool.query(SCHEMA);
  }

  async put(bytes: Uint8Array): Promise<string> {
    const sha = shaOf(bytes);
    await this.pool.query('INSERT INTO filius_blob (sha, bytes, size) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [sha, Buffer.from(bytes), bytes.length]);
    return sha;
  }

  async get(shas: readonly string[]): Promise<Map<string, Uint8Array>> {
    if (shas.length === 0) return new Map();
    const result = await this.pool.query<{ sha: string; bytes: Buffer }>('SELECT sha, bytes FROM filius_blob WHERE sha = ANY($1)', [shas]);
    return new Map(result.rows.map((row) => [row.sha, new Uint8Array(row.bytes.buffer, row.bytes.byteOffset, row.bytes.byteLength)]));
  }
}
