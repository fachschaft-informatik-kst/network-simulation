// SPDX-License-Identifier: GPL-3.0-only

export interface RecoveryCopy {
  readonly id: string;
  readonly name: string;
  readonly updatedAt: number;
  readonly update: Uint8Array;
}

const DATABASE = 'network-lab-recovery';
const STORE = 'projects';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    let blocked = false;
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onsuccess = () => {
      if (blocked) request.result.close();
      else resolve(request.result);
    };
    request.onerror = () => reject(request.error ?? new Error('Lokaler Speicher konnte nicht geöffnet werden.'));
    request.onblocked = () => {
      blocked = true;
      reject(new Error('Lokaler Speicher wird durch einen anderen Tab blockiert.'));
    };
  });
}

async function transaction<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = operation(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error ?? request.error ?? new Error('Lokaler Speicherzugriff fehlgeschlagen.'));
      tx.onabort = () => reject(tx.error ?? new Error('Lokaler Speicherzugriff abgebrochen.'));
    });
  } finally {
    db.close();
  }
}

export async function listRecoveryCopies(): Promise<RecoveryCopy[]> {
  const values: unknown[] = await transaction('readonly', store => store.getAll());
  return values.map(value => {
    if (typeof value !== 'object' || value === null ||
        !('id' in value) || typeof value.id !== 'string' ||
        !('name' in value) || typeof value.name !== 'string' ||
        !('updatedAt' in value) || typeof value.updatedAt !== 'number' ||
        !('update' in value) || !(value.update instanceof Uint8Array)) {
      throw new Error('Eine lokale Wiederherstellungskopie hat ein ungültiges Format.');
    }
    return { id: value.id, name: value.name, updatedAt: value.updatedAt, update: value.update };
  }).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function writeRecoveryCopy(copy: RecoveryCopy): Promise<void> {
  await transaction('readwrite', store => store.put(copy));
}

export async function deleteRecoveryCopy(id: string): Promise<void> {
  await transaction('readwrite', store => store.delete(id));
}
