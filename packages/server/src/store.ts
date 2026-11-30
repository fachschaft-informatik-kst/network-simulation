// Where F keeps each project's document (plan §5.4): its compacted state in
// filius_doc, the updates since then in filius_doc_update, in the order they
// came. A project's row is written when the project is made, so that the
// compaction's FOR UPDATE has a row to lock (a lock on a missing row locks
// nothing; Scratch's lesson 6.13). A frozen project (its deadline passed,
// plan §10.3) is read by everyone and written by no one.

import pg from 'pg';

export interface StoredDocument {
  readonly state: Uint8Array;
  readonly updates: readonly Uint8Array[];
  /** The last update's sequence number, "0" without one. */
  readonly lastSeq: string;
  readonly rev: number;
}

export interface DocStore {
  /** Makes the tables, if they are not there. */
  migrate(): Promise<void>;
  /** A new project with its first state; false if it is there already. */
  create(project: string, state: Uint8Array): Promise<boolean>;
  /** A project's state and the updates since, undefined without the project. */
  load(project: string): Promise<StoredDocument | undefined>;
  /** An update kept; its sequence number. */
  append(project: string, update: Uint8Array): Promise<string>;
  /** A new state, which holds every update up to `upToSeq`: those go. */
  compact(project: string, state: Uint8Array, upToSeq: string): Promise<void>;
  /** A project frozen or thawed; false without the project. */
  freeze(project: string, frozen: boolean): Promise<boolean>;
  /** How many updates wait for the next compaction. */
  pending(project: string): Promise<number>;
  /** A project gone, its updates with it; false without the project. */
  remove(project: string): Promise<boolean>;
  close(): Promise<void>;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS filius_doc (
  project_uuid uuid PRIMARY KEY,
  state bytea NOT NULL,
  rev integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS filius_doc_update (
  project_uuid uuid NOT NULL REFERENCES filius_doc ON DELETE CASCADE,
  seq bigserial NOT NULL,
  update bytea NOT NULL,
  PRIMARY KEY (project_uuid, seq)
);
ALTER TABLE filius_doc ADD COLUMN IF NOT EXISTS frozen boolean NOT NULL DEFAULT false;
`;

const bytes = (buffer: Buffer) => new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);

export class PostgresStore implements DocStore {
  constructor(readonly pool: pg.Pool) {}

  static connect(url: string): PostgresStore {
    return new PostgresStore(new pg.Pool({ connectionString: url }));
  }

  async migrate(): Promise<void> {
    await this.pool.query(SCHEMA);
  }

  async create(project: string, state: Uint8Array): Promise<boolean> {
    const result = await this.pool.query('INSERT INTO filius_doc (project_uuid, state) VALUES ($1, $2) ON CONFLICT DO NOTHING', [project, Buffer.from(state)]);
    return result.rowCount === 1;
  }

  async load(project: string): Promise<StoredDocument | undefined> {
    const doc = await this.pool.query<{ state: Buffer; rev: number }>('SELECT state, rev FROM filius_doc WHERE project_uuid = $1', [project]);
    const row = doc.rows[0];
    if (row === undefined) return undefined;
    const updates = await this.pool.query<{ seq: string; update: Buffer }>('SELECT seq, update FROM filius_doc_update WHERE project_uuid = $1 ORDER BY seq', [project]);
    return { state: bytes(row.state), updates: updates.rows.map((each) => bytes(each.update)), lastSeq: updates.rows.at(-1)?.seq ?? '0', rev: row.rev };
  }

  async append(project: string, update: Uint8Array): Promise<string> {
    const result = await this.pool.query<{ seq: string }>('INSERT INTO filius_doc_update (project_uuid, update) VALUES ($1, $2) RETURNING seq', [project, Buffer.from(update)]);
    return result.rows[0]!.seq;
  }

  async compact(project: string, state: Uint8Array, upToSeq: string): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const locked = await client.query('SELECT 1 FROM filius_doc WHERE project_uuid = $1 FOR UPDATE', [project]);
      if (locked.rowCount !== 1) throw new Error(`no document for project ${project}`);
      await client.query('UPDATE filius_doc SET state = $2, rev = rev + 1, updated_at = now() WHERE project_uuid = $1', [project, Buffer.from(state)]);
      await client.query('DELETE FROM filius_doc_update WHERE project_uuid = $1 AND seq <= $2', [project, upToSeq]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async freeze(project: string, frozen: boolean): Promise<boolean> {
    const result = await this.pool.query('UPDATE filius_doc SET frozen = $2 WHERE project_uuid = $1', [project, frozen]);
    return result.rowCount === 1;
  }

  async pending(project: string): Promise<number> {
    const result = await this.pool.query<{ count: string }>('SELECT count(*) FROM filius_doc_update WHERE project_uuid = $1', [project]);
    return Number(result.rows[0]!.count);
  }

  async remove(project: string): Promise<boolean> {
    const result = await this.pool.query('DELETE FROM filius_doc WHERE project_uuid = $1', [project]);
    return result.rowCount === 1;
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
