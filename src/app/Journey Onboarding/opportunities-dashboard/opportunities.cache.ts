import type { LoadedData } from './opportunities-data.service';

/**
 * The last loaded dashboard, kept in this browser (IndexedDB) so the next visit opens at once and refreshes
 * behind it. One snapshot only: saving for a user replaces whoever was there. Every failure is silent, because
 * the dashboard works without it.
 */
const DB = 'opd-snapshot', STORE = 'snapshot';
/** Bump when LoadedData changes shape, so an old snapshot is ignored. */
const VERSION = 6;
const MAX_AGE_MS = 24 * 3600e3;

interface Snapshot { version: number; savedAt: number; data: LoadedData; }

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export async function readSnapshot(key: string): Promise<LoadedData | null> {
  try {
    const db = await open();
    try {
      const s = await new Promise<Snapshot | undefined>((resolve, reject) => {
        const r = db.transaction(STORE).objectStore(STORE).get(key);
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      return s && s.version === VERSION && Date.now() - s.savedAt < MAX_AGE_MS ? s.data : null;
    } finally { db.close(); }
  } catch { return null; }
}

export async function writeSnapshot(key: string, data: LoadedData): Promise<void> {
  try {
    const db = await open();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        const store = tx.objectStore(STORE);
        store.clear();
        // who is live goes stale in seconds, so it is never kept
        store.put({ version: VERSION, savedAt: Date.now(), data: { ...data, live: [] } } as Snapshot, key);
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => reject(tx.error);
      });
    } finally { db.close(); }
  } catch { /* no space or private mode */ }
}
