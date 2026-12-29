/**
 * Minimal in-memory IndexedDB stand-in for offline sync tests.
 * Supports the single-store operations used by frontend/src/features/sync/offlineDb.ts.
 */

type Store = Map<string, unknown>;

interface FakeRequest<T> {
  result: T;
  onsuccess: (() => void) | null;
  onerror: (() => void) | null;
}

export function installFakeIndexedDb(): () => void {
  const databases = new Map<string, Map<string, Store>>();

  const fake = {
    open(name: string, version: number) {
      const request: FakeRequest<unknown> = { result: null, onsuccess: null, onerror: null };
      let stores = databases.get(name);
      const isNew = !stores;
      if (!stores) {
        stores = new Map<string, Store>();
        for (const storeName of ['snapshots', 'notebooks', 'blobs', 'outbox', 'conflicts', 'settings']) {
          stores.set(storeName, new Map());
        }
        databases.set(name, stores);
      }
      void isNew;
      const db = {
        objectStoreNames: { contains: (store: string) => stores.has(store) },
        createObjectStore(store: string) {
          stores.set(store, new Map());
        },
        transaction(storeName: string) {
          const store = stores.get(storeName) ?? new Map<string, Store>().get(storeName);
          if (!store) throw new Error(`Missing object store ${storeName}`);
          const objectStore = {
            get(key: string) {
              const req: FakeRequest<unknown> = { result: store.get(key) ?? null, onsuccess: null, onerror: null };
              queueMicrotask(() => req.onsuccess?.());
              return req;
            },
            getAll() {
              const req: FakeRequest<unknown[]> = { result: [...store.values()], onsuccess: null, onerror: null };
              queueMicrotask(() => req.onsuccess?.());
              return req;
            },
            put(value: unknown, key: string) {
              store.set(key, structuredClone(value));
              const req: FakeRequest<unknown> = { result: key, onsuccess: null, onerror: null };
              queueMicrotask(() => req.onsuccess?.());
              return req;
            },
            delete(key: string) {
              store.delete(key);
              const req: FakeRequest<unknown> = { result: undefined, onsuccess: null, onerror: null };
              queueMicrotask(() => req.onsuccess?.());
              return req;
            },
            clear() {
              store.clear();
              const req: FakeRequest<unknown> = { result: undefined, onsuccess: null, onerror: null };
              queueMicrotask(() => req.onsuccess?.());
              return req;
            },
          };
          const tx = {
            objectStore: () => objectStore,
            onerror: null,
            onabort: null,
          };
          void version;
          return tx;
        },
      };
      request.result = db;
      queueMicrotask(() => {
        if (typeof request.onsuccess === 'function') request.onsuccess();
      });
      return request;
    },
  };
  Object.defineProperty(globalThis, 'indexedDB', { value: fake, configurable: true, writable: true });
  return () => {
    delete (globalThis as { indexedDB?: unknown }).indexedDB;
  };
}
