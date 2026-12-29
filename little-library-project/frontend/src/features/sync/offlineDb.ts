/**
 * Version 6 structured offline cache, written on top of IndexedDB.
 *
 * The service worker caches the app shell and media; this store holds the
 * queryable collection, notebook entries, original attachment blobs, pending
 * mutations and conflicts. Every method degrades to a no-op when IndexedDB is
 * unavailable (private browsing / test environments).
 */

import type { Book } from '../../types/book';
import type {
  CategoryOption,
  LibraryStats,
  ReadingHistoryResponse,
  TagOption,
} from '../../types/reading';
import type { NotebookEntry } from '../../types/notebook';

export const DB_NAME = 'little-library-v6';
export const DB_VERSION = 1;

export type StoreName = 'snapshots' | 'notebooks' | 'blobs' | 'outbox' | 'conflicts' | 'settings';

export interface LibrarySnapshot {
  books: Book[];
  categories: CategoryOption[];
  tags: TagOption[];
  history: ReadingHistoryResponse | null;
  stats: LibraryStats | null;
  savedAt: string;
}

export interface PendingAttachment {
  filename: string;
  contentType: string;
  blob: Blob;
}

export interface PendingMutation {
  /** Stable UUID used as the Idempotency-Key on every retry. */
  clientMutationId: string;
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  body?: unknown;
  /** Revision the client based its edit on, for conflict detection. */
  baseRevision?: number;
  resource: 'book' | 'notebook_entry';
  resourceId: string;
  label: string;
  createdAt: string;
  attempts: number;
  lastError?: string;
  attachment?: PendingAttachment;
}

export interface SyncConflict {
  mutation: PendingMutation;
  server: unknown;
  detectedAt: string;
}

export interface CachedBlob {
  id: string;
  blob: Blob;
  filename: string;
  contentType: string;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        for (const name of ['snapshots', 'notebooks', 'blobs', 'outbox', 'conflicts', 'settings'] as StoreName[]) {
          if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

async function withStore<T>(
  store: StoreName,
  mode: IDBTransactionMode,
  run: (objectStore: IDBObjectStore) => IDBRequest<T>,
): Promise<T | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(store, mode);
      const request = run(tx.objectStore(store));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      tx.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export const offlineDb = {
  async get<T>(store: StoreName, key: string): Promise<T | null> {
    return (await withStore<T>(store, 'readonly', (s) => s.get(key))) ?? null;
  },

  async put(store: StoreName, key: string, value: unknown): Promise<void> {
    await withStore(store, 'readwrite', (s) => s.put(value, key));
  },

  async delete(store: StoreName, key: string): Promise<void> {
    await withStore(store, 'readwrite', (s) => s.delete(key));
  },

  async getAll<T>(store: StoreName): Promise<T[]> {
    return (await withStore<T[]>(store, 'readonly', (s) => s.getAll())) ?? [];
  },

  async clear(store: StoreName): Promise<void> {
    await withStore(store, 'readwrite', (s) => s.clear());
  },

  async snapshot(): Promise<LibrarySnapshot | null> {
    return this.get<LibrarySnapshot>('snapshots', 'library');
  },

  async saveSnapshot(snapshot: LibrarySnapshot): Promise<void> {
    await this.put('snapshots', 'library', snapshot);
  },

  /** Replaces a single book inside the cached collection (used for optimistic updates). */
  async patchBook(book: Book): Promise<void> {
    const current = await this.snapshot();
    if (!current) return;
    const exists = current.books.some((item) => item.id === book.id);
    const books = exists
      ? current.books.map((item) => (item.id === book.id ? book : item))
      : [...current.books, book];
    await this.saveSnapshot({ ...current, books, savedAt: new Date().toISOString() });
  },

  async removeBook(bookId: string): Promise<void> {
    const current = await this.snapshot();
    if (!current) return;
    await this.saveSnapshot({
      ...current,
      books: current.books.filter((item) => item.id !== bookId),
      savedAt: new Date().toISOString(),
    });
  },

  async notebooksForBook(bookId: string): Promise<NotebookEntry[]> {
    const entries = await this.getAll<NotebookEntry & { book_id: string }>('notebooks');
    return entries.filter((entry) => entry.book_id === bookId);
  },

  async saveNotebookEntry(bookId: string, entry: NotebookEntry): Promise<void> {
    await this.put('notebooks', `${bookId}:${entry.id}`, { ...entry, book_id: bookId });
  },

  async removeNotebookEntry(bookId: string, entryId: string): Promise<void> {
    await this.delete('notebooks', `${bookId}:${entryId}`);
  },

  async saveBlob(item: CachedBlob): Promise<void> {
    await this.put('blobs', item.id, item);
  },

  async getBlob(id: string): Promise<CachedBlob | null> {
    return this.get<CachedBlob>('blobs', id);
  },

  async pending(): Promise<PendingMutation[]> {
    const items = await this.getAll<PendingMutation>('outbox');
    return items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  },

  async conflicts(): Promise<SyncConflict[]> {
    const items = await this.getAll<SyncConflict>('conflicts');
    return items.sort((a, b) => a.detectedAt.localeCompare(b.detectedAt));
  },

  async clearAll(): Promise<void> {
    for (const store of ['snapshots', 'notebooks', 'blobs', 'outbox', 'conflicts', 'settings'] as StoreName[]) {
      await this.clear(store);
    }
  },
};
