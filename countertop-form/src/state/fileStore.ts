/**
 * Keeps attached files in IndexedDB so they survive a page reload together
 * with the rest of the draft. Falls back to memory when IndexedDB is unavailable.
 */
const DB_NAME = 'artizia-countertop-files';
const STORE = 'files';

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        if (typeof indexedDB === 'undefined') return resolve(null);
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return dbPromise;
}

function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  return openDb().then((db) => new Promise<T | undefined>((resolve) => {
    if (!db) return resolve(undefined);
    try {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  }));
}

const memory = new Map<string, File>();

export const fileStore = {
  get(id: string): File | undefined {
    return memory.get(id);
  },
  async put(id: string, file: File): Promise<void> {
    memory.set(id, file);
    await tx('readwrite', (s) => s.put(file, id));
  },
  async remove(id: string): Promise<void> {
    memory.delete(id);
    await tx('readwrite', (s) => s.delete(id));
  },
  /** Loads the given ids from IndexedDB into memory; returns ids that could not be found. */
  async restore(ids: string[]): Promise<string[]> {
    const missing: string[] = [];
    for (const id of ids) {
      if (memory.has(id)) continue;
      const blob = await tx<File>('readonly', (s) => s.get(id) as IDBRequest<File>);
      if (blob instanceof Blob) memory.set(id, blob as File);
      else missing.push(id);
    }
    return missing;
  },
  async clear(): Promise<void> {
    memory.clear();
    await tx('readwrite', (s) => s.clear());
  },
};
