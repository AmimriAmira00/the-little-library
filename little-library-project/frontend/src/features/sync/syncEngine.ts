/**
 * Version 6 offline-first synchronization engine.
 *
 * Guarantees:
 *  - Every mutation gets a stable clientMutationId -> Idempotency-Key, so a
 *    retry after a dropped connection can never duplicate a book or note.
 *  - Mutations carry X-Base-Revision; a 409 sync_conflict is recorded with the
 *    server copy and surfaced to the user instead of silently discarding work.
 *  - Notes and attachments are never dropped by status/metadata changes.
 *  - IndexedDB stores the last synchronized snapshot, notebooks, blobs and the
 *    pending outbox so the app launches and works fully offline.
 */

import { filterAndSortBooks, computeLibraryStats } from '../books/collection';
import { cacheUrlsInServiceWorker } from '../pwa/pwa';
import { API_BASE_URL } from '../../services/config';
import type { Book, BookInput, ReadingStatus } from '../../types/book';
import type {
  AttachmentUploadResponse,
  NotebookEntry,
  NotebookEntryInput,
  NotebookListResponse,
  NotebookSummary,
} from '../../types/notebook';
import type { CategoryOption, LibraryStats, ProgressInput, ReadingHistoryResponse, TagOption } from '../../types/reading';
import {
  offlineDb,
  type LibrarySnapshot,
  type PendingMutation,
  type SyncConflict,
} from './offlineDb';

export interface SyncStatus {
  online: boolean;
  syncing: boolean;
  pending: number;
  conflicts: number;
  lastSyncedAt: string | null;
  error: string | null;
}

export class SyncConflictError extends Error {
  readonly conflict: SyncConflict;
  constructor(conflict: SyncConflict) {
    super('This record changed on another device. Choose which version to keep.');
    this.name = 'SyncConflictError';
    this.conflict = conflict;
  }
}

export interface ApiResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  network: boolean;
}

type Listener = (status: SyncStatus) => void;
const listeners = new Set<Listener>();

let currentStatus: SyncStatus = {
  online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  syncing: false,
  pending: 0,
  conflicts: 0,
  lastSyncedAt: null,
  error: null,
};

let flushPromise: Promise<void> | null = null;
let statePromise: Promise<boolean> | null = null;
let hasSnapshot = false;
const bookRevisions = new Map<string, number>();
const entryRevisions = new Map<string, number>();

export function getBookRevision(id: string): number | undefined {
  return bookRevisions.get(id);
}

export function getEntryRevision(id: string): number | undefined {
  return entryRevisions.get(id);
}

export function hasOfflineSnapshot(): boolean {
  return hasSnapshot;
}

function emit(patch: Partial<SyncStatus> = {}): void {
  currentStatus = { ...currentStatus, ...patch };
  for (const listener of listeners) listener(currentStatus);
}

function uuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}`;
}

async function refreshCounts(): Promise<void> {
  const [pending, conflicts, snapshot] = await Promise.all([
    offlineDb.pending(),
    offlineDb.conflicts(),
    offlineDb.snapshot(),
  ]);
  emit({ pending: pending.length, conflicts: conflicts.length, lastSyncedAt: snapshot?.savedAt ?? null });
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit,
  extra?: { idempotencyKey?: string; baseRevision?: number },
): Promise<ApiResult<T>> {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  let body = init.body;
  const isSpecialBody =
    body == null ||
    typeof body === 'string' ||
    (typeof FormData !== 'undefined' && body instanceof FormData) ||
    (typeof Blob !== 'undefined' && body instanceof Blob) ||
    (typeof ArrayBuffer !== 'undefined' && body instanceof ArrayBuffer);
  if (!isSpecialBody) {
    body = JSON.stringify(body);
    headers.set('Content-Type', 'application/json');
  } else if (typeof body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Little-Library', '1');
  if (extra?.idempotencyKey) headers.set('Idempotency-Key', extra.idempotencyKey);
  if (extra?.baseRevision != null) headers.set('X-Base-Revision', String(extra.baseRevision));

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { ...init, body, headers, credentials: 'same-origin' });
  } catch {
    return { ok: false, status: 0, data: null, network: true };
  }
  if (response.status === 204) return { ok: true, status: 204, data: null, network: false };
  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  return { ok: response.ok, status: response.status, data: data as T, network: false };
}

/** Extracts the book id from `/books/<bookId>/...` mutation paths. */
function pathBookId(path: string): string {
  return path.split('/')[2] ?? '';
}

async function applySuccess(spec: PendingMutation, data: unknown): Promise<void> {
  const bookId = pathBookId(spec.path);
  if (spec.resource === 'book') {
    if (spec.method === 'DELETE') {
      await offlineDb.removeBook(spec.resourceId);
      bookRevisions.delete(spec.resourceId);
    } else if (data && typeof data === 'object' && 'id' in data) {
      const book = data as Book;
      await offlineDb.patchBook(book);
      if (book.revision != null) bookRevisions.set(book.id, book.revision);
    }
  } else if (spec.resource === 'notebook_entry') {
    const existing = (await offlineDb.notebooksForBook(bookId)).find((item) => item.id === spec.resourceId);
    if (spec.label === 'attachment' && data && typeof data === 'object' && 'id' in data) {
      // Attachment uploads return a NotebookAttachment, not a NotebookEntry.
      // Keep the cached note intact and replace the temporary placeholder.
      if (existing) {
        const uploaded = data as import('../../types/notebook').NotebookAttachment;
        const placeholder = `pending:${spec.clientMutationId}`;
        const attachments = (existing.attachments ?? []).filter((item) => item.id !== placeholder);
        if (!attachments.some((item) => item.id === uploaded.id)) attachments.push(uploaded);
        await offlineDb.saveNotebookEntry(bookId, { ...existing, attachments });
        const cached = await offlineDb.getBlob(placeholder);
        if (cached) {
          await offlineDb.saveBlob({ ...cached, id: uploaded.id });
          await offlineDb.delete('blobs', placeholder);
        }
      }
    } else if (spec.method === 'DELETE') {
      if (spec.label === 'remove attachment') {
        const attachmentId = spec.path.split('/').pop();
        if (existing) {
          await offlineDb.saveNotebookEntry(bookId, {
            ...existing,
            attachments: (existing.attachments ?? []).filter((item) => item.id !== attachmentId),
          });
          await offlineDb.delete('blobs', attachmentId ?? '');
        }
      } else {
        await offlineDb.removeNotebookEntry(bookId, spec.resourceId);
        entryRevisions.delete(spec.resourceId);
      }
    } else if (data && typeof data === 'object' && 'id' in data && 'title' in data) {
      const entry = data as NotebookEntry;
      if (entry.revision != null) entryRevisions.set(entry.id, entry.revision);
      // Preserve server-managed attachment metadata when a note is edited offline.
      const merged = [...(entry.attachments ?? [])];
      for (const item of existing?.attachments ?? []) {
        if (!merged.some((other) => other.id === item.id)) merged.push(item);
      }
      await offlineDb.saveNotebookEntry(bookId, { ...entry, attachments: merged });
    }
  }
  await Promise.all([
    offlineDb.delete('outbox', spec.clientMutationId),
    offlineDb.delete('conflicts', spec.clientMutationId),
  ]);
  // Keep subsequent queued edits to the same record based on the new revision.
  const revision = (data as { revision?: number } | null)?.revision;
  if (typeof revision === 'number') {
    const queued = await offlineDb.pending();
    for (const item of queued) {
      if (item.resource === spec.resource && item.resourceId === spec.resourceId) {
        await offlineDb.put('outbox', item.clientMutationId, { ...item, baseRevision: revision });
      }
    }
  }
  await refreshCounts();
}

async function optimisticResult(spec: PendingMutation): Promise<unknown> {
  const snapshot = await offlineDb.snapshot();
  if (spec.resource === 'book') {
    const existing = snapshot?.books.find((item) => item.id === spec.resourceId);
    if (spec.method === 'POST' && spec.body) {
      const created: Book = {
        ...(spec.body as BookInput),
        id: spec.resourceId,
        stamps: [],
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      await offlineDb.patchBook(created);
      return created;
    }
    if (existing) {
      let updated: Book = existing;
      if (spec.label === 'status' && spec.body && typeof spec.body === 'object' && 'reading_status' in spec.body) {
        updated = { ...existing, reading_status: (spec.body as { reading_status: ReadingStatus }).reading_status };
      } else if (spec.label === 'progress' && spec.body) {
        updated = { ...existing, ...(spec.body as Partial<Book>) };
      } else if (spec.label === 'edit' && spec.body) {
        updated = { ...existing, ...(spec.body as Partial<Book>) };
      } else if (spec.label === 'delete') {
        await offlineDb.removeBook(existing.id);
        return undefined;
      }
      await offlineDb.patchBook(updated);
      return updated;
    }
  }
  if (spec.resource === 'notebook_entry' && spec.body) {
    const bookId = pathBookId(spec.path);
    const body = spec.body as NotebookEntryInput;
    const entries = await offlineDb.notebooksForBook(bookId);
    const existing = entries.find((item) => item.id === spec.resourceId);
    const now = new Date().toISOString();
    const entry: NotebookEntry = {
      id: spec.resourceId,
      book_id: bookId,
      title: body.title,
      content: body.content ?? null,
      entry_type: body.entry_type ?? 'note',
      language: body.language ?? null,
      category: body.category ?? null,
      tags: body.tags ?? [],
      attachments: existing?.attachments ?? [],
      created_at: existing?.created_at ?? now,
      updated_at: now,
      revision: existing?.revision,
    };
    if (spec.method === 'DELETE') {
      await offlineDb.removeNotebookEntry(bookId, entry.id);
      return undefined;
    }
    await offlineDb.saveNotebookEntry(bookId, entry);
    if (spec.attachment) {
      const blobKey = `pending:${spec.clientMutationId}`;
      await offlineDb.saveBlob({
        id: blobKey,
        blob: spec.attachment.blob,
        filename: spec.attachment.filename,
        contentType: spec.attachment.contentType,
      });
      let objectUrl = '';
      try {
        if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
          objectUrl = URL.createObjectURL(spec.attachment.blob);
        }
      } catch {
        // Some restricted browser contexts refuse object URLs; the cached blob
        // remains available through IndexedDB regardless.
      }
      entry.attachments = [
        ...entry.attachments,
        {
          id: blobKey,
          entry_id: entry.id,
          book_id: bookId,
          filename: spec.attachment.filename,
          content_type: spec.attachment.contentType,
          byte_size: spec.attachment.blob.size,
          url: objectUrl,
          created_at: now,
        },
      ];
      await offlineDb.saveNotebookEntry(bookId, entry);
      return entry.attachments[entry.attachments.length - 1];
    }
    return entry;
  }
  return null;
}

async function runMutation<T>(
  spec: Omit<PendingMutation, 'clientMutationId' | 'createdAt' | 'attempts'>,
  force = false,
): Promise<T> {
  const mutation: PendingMutation = {
    ...spec,
    clientMutationId: uuid(),
    createdAt: new Date().toISOString(),
    attempts: 0,
  };
  const revision = force ? undefined : mutation.baseRevision;
  const body = mutation.attachment && mutation.body instanceof FormData ? mutation.body : mutation.body;
  const result = await apiFetch<T>(mutation.path, { method: mutation.method, body: body as BodyInit | undefined }, {
    idempotencyKey: mutation.clientMutationId,
    baseRevision: revision,
  });

  if (result.ok) {
    await applySuccess(mutation, result.data);
    emit({ error: null });
    return result.data as T;
  }

  if (result.status === 409 && (result.data as { code?: string } | null)?.code === 'sync_conflict') {
    const conflict: SyncConflict = { mutation, server: result.data, detectedAt: new Date().toISOString() };
    await offlineDb.put('conflicts', mutation.clientMutationId, conflict);
    await offlineDb.delete('outbox', mutation.clientMutationId);
    await refreshCounts();
    throw new SyncConflictError(conflict);
  }

  if (result.network) {
    mutation.attempts = 1;
    mutation.lastError = 'Waiting for a connection';
    await offlineDb.put('outbox', mutation.clientMutationId, mutation);
    const optimistic = await optimisticResult(mutation);
    await refreshCounts();
    emit({ error: null });
    return optimistic as T;
  }

  // Real server errors (422, 409 duplicate, 413, 500...) propagate to the UI.
  const bodyData = result.data as { detail?: string; errors?: unknown } | null;
  const { ApiError } = await import('../../services/httpClient');
  throw new ApiError(bodyData?.detail ?? `The library could not complete that request (error ${result.status}).`, result.status, [], bodyData);
}

/** Sends queued offline changes in order; stops on the first still-unreachable request. */
export async function flushOutbox(): Promise<void> {
  if (flushPromise) return flushPromise;
  flushPromise = (async () => {
    emit({ syncing: true });
    try {
      const pending = await offlineDb.pending();
      for (const mutation of pending) {
        const result = await apiFetch<unknown>(
          mutation.path,
          { method: mutation.method, body: mutation.body as BodyInit | undefined },
          { idempotencyKey: mutation.clientMutationId, baseRevision: mutation.baseRevision },
        );
        if (result.ok) {
          await applySuccess(mutation, result.data);
          continue;
        }
        if (result.status === 409 && (result.data as { code?: string } | null)?.code === 'sync_conflict') {
          await offlineDb.put('conflicts', mutation.clientMutationId, {
            mutation,
            server: result.data,
            detectedAt: new Date().toISOString(),
          });
          await offlineDb.delete('outbox', mutation.clientMutationId);
          await refreshCounts();
          continue;
        }
        if (result.status >= 400 && result.status < 500 && result.status !== 429) {
          // Permanent client error: keep the mutation in the outbox but stop retrying
          // until the user resolves it, rather than dropping their notes.
          await offlineDb.put('outbox', mutation.clientMutationId, {
            ...mutation,
            attempts: mutation.attempts + 1,
            lastError: (result.data as { detail?: string } | null)?.detail ?? `Error ${result.status}`,
          });
          emit({ error: 'Some offline changes need attention before they can synchronize.' });
          continue;
        }
        await offlineDb.put('outbox', mutation.clientMutationId, {
          ...mutation,
          attempts: mutation.attempts + 1,
          lastError: (result.data as { detail?: string } | null)?.detail ?? `Server error (${result.status})`,
        });
        emit({
          error:
            result.network || result.status >= 500
              ? 'Could not reach the library. Your changes are saved on this device and will retry automatically.'
              : 'The library is busy right now. Your changes are saved on this device and will retry automatically.',
        });
        break;
      }
      await refreshCounts();
      if ((await offlineDb.conflicts()).length === 0 && (await offlineDb.pending()).length === 0) {
        emit({ error: null });
      }
    } finally {
      emit({ syncing: false });
    }
  })().finally(() => {
    flushPromise = null;
  });
  return flushPromise;
}

/** Explicit user resolution of a conflict: keep local (rebased) or keep server. */
export async function resolveConflict(clientMutationId: string, choice: 'local' | 'server'): Promise<void> {
  const conflicts = await offlineDb.conflicts();
  const conflict = conflicts.find((item) => item.mutation.clientMutationId === clientMutationId);
  if (!conflict) return;
  const { mutation } = conflict;

  if (choice === 'server') {
    const server = (conflict.server as { server?: unknown } | null)?.server;
    if (mutation.resource === 'book' && server && typeof server === 'object' && 'id' in server) {
      const book = server as Book;
      await offlineDb.patchBook(book);
      if (book.revision != null) bookRevisions.set(book.id, book.revision);
    } else if (mutation.resource === 'notebook_entry' && server && typeof server === 'object' && 'id' in server) {
      const entry = server as NotebookEntry;
      await offlineDb.saveNotebookEntry(pathBookId(mutation.path), entry);
      if (entry.revision != null) entryRevisions.set(entry.id, entry.revision);
    }
    await Promise.all([
      offlineDb.delete('outbox', clientMutationId),
      offlineDb.delete('conflicts', clientMutationId),
    ]);
    await refreshCounts();
    return;
  }

  // Keep this device's edit: resend without the stale base revision, while the
  // server's idempotency ledger still prevents duplicate creation.
  await offlineDb.delete('conflicts', clientMutationId);
  await offlineDb.put('outbox', clientMutationId, { ...mutation, baseRevision: undefined });
  await flushOutbox();
}

/** Fetches the consolidated server state and stores it for offline use. */
export async function captureServerState(): Promise<boolean> {
  if (statePromise) return statePromise;
  statePromise = (async () => {
    const result = await apiFetch<{
      books?: Book[];
      categories?: CategoryOption[];
      tags?: TagOption[];
      history?: ReadingHistoryResponse;
      stats?: LibraryStats;
      notebooks?: Array<{ bookId: string; entries: NotebookEntry[] }>;
      preferences?: Record<string, unknown>;
    }>('/sync/state', { method: 'GET' });
    const data = result.data;
    const books = data?.books;
    if (!result.ok || !data || !Array.isArray(books)) return false;
    const snapshot: LibrarySnapshot = {
      books,
      categories: data.categories ?? [],
      tags: data.tags ?? [],
      history: data.history ?? null,
      stats: data.stats ?? null,
      savedAt: new Date().toISOString(),
    };
    await offlineDb.saveSnapshot(snapshot);
    hasSnapshot = true;
    bookRevisions.clear();
    for (const book of books) {
      if (book.revision != null) bookRevisions.set(book.id, book.revision);
    }
    if (data.preferences) await offlineDb.put('settings', 'preferences', data.preferences);

    for (const group of data.notebooks ?? []) {
      for (const entry of group.entries) {
        await offlineDb.saveNotebookEntry(group.bookId, entry);
        if (entry.revision != null) entryRevisions.set(entry.id, entry.revision);
      }
    }
    // Ask the service worker to keep covers/attachments available offline.
    const urls = books
      .map((book) => book.cover_image_url)
      .concat((data.notebooks ?? []).flatMap((group) => group.entries.flatMap((entry) => entry.attachments.map((item) => item.url))))
      .filter((url): url is string => typeof url === 'string' && url.startsWith('/'));
    cacheUrlsInServiceWorker(urls.slice(0, 40));
    await refreshCounts();
    return true;
  })().finally(() => {
    statePromise = null;
  });
  return statePromise;
}

export function getSyncStatus(): SyncStatus {
  return currentStatus;
}

export function subscribeSync(listener: Listener): () => void {
  listeners.add(listener);
  listener(currentStatus);
  return () => listeners.delete(listener);
}

let hydratePromise: Promise<void> | null = null;

/** Restores snapshot and revision maps from IndexedDB before the first network call. */
export function hydrateOfflineCache(): Promise<void> {
  if (hydratePromise) return hydratePromise;
  hydratePromise = (async () => {
    const snapshot = await offlineDb.snapshot();
    if (snapshot) {
      hasSnapshot = true;
      for (const book of snapshot.books) {
        if (book.revision != null) bookRevisions.set(book.id, book.revision);
      }
    }
    const notebooks = await offlineDb.getAll<NotebookEntry>('notebooks');
    for (const entry of notebooks) {
      if (entry.revision != null) entryRevisions.set(entry.id, entry.revision);
    }
    await refreshCounts();
  })().finally(() => {
    hydratePromise = null;
  });
  return hydratePromise;
}

export function startSyncListeners(): () => void {
  if (typeof window === 'undefined') return () => undefined;
  let retryTimer: ReturnType<typeof setInterval> | undefined;
  const syncNow = (periodic = false) => {
    if (!currentStatus.online || currentStatus.syncing) return;
    if (periodic && currentStatus.pending === 0 && !currentStatus.error && hasSnapshot) return;
    void flushOutbox().then(() => captureServerState());
  };
  const onOnline = () => {
    emit({ online: true, error: null });
    syncNow();
  };
  const onOffline = () => emit({ online: false });
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  // Periodic retry covers dropped replies and transient 5xx responses where no
  // 'online' event fires (for example, the server restarting).
  retryTimer = setInterval(() => syncNow(true), 30_000);
  void hydrateOfflineCache().then(() => {
    if (currentStatus.online) syncNow();
  });
  return () => {
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
    if (retryTimer) clearInterval(retryTimer);
  };
}

/** Reads from the offline cache using the same filter/sort rules as the API. */
export async function offlineBooks(params: {
  q?: string;
  status?: ReadingStatus | null;
  category?: string | null;
  tag?: string | null;
  sort?: import('../../types/reading').BookSortField;
  direction?: import('../../types/reading').SortDirection;
}): Promise<Book[]> {
  const snapshot = await offlineDb.snapshot();
  if (!snapshot) return [];
  return filterAndSortBooks(snapshot.books, {
    q: params.q ?? '',
    status: params.status ?? null,
    category: params.category ?? null,
    tag: params.tag ?? null,
    sort: params.sort ?? 'created_at',
    direction: params.direction ?? 'desc',
  });
}

export async function offlineStats(): Promise<LibraryStats> {
  const snapshot = await offlineDb.snapshot();
  return computeLibraryStats(snapshot?.books ?? [], snapshot?.history?.items ?? []);
}

export const syncEngine = {
  runMutation,
  flushOutbox,
  captureServerState,
  resolveConflict,
  subscribeSync,
  startSyncListeners,
  getStatus: getSyncStatus,
  refreshCounts,
  uuid,
  apiFetch,

  createBook(input: BookInput): Promise<Book> {
    return runMutation<Book>({
      method: 'POST',
      path: '/books',
      body: input,
      resource: 'book',
      resourceId: uuid(),
      label: 'create',
    });
  },

  updateBook(id: string, input: BookInput, baseRevision?: number): Promise<Book> {
    return runMutation<Book>({
      method: 'PUT',
      path: `/books/${id}`,
      body: input,
      baseRevision,
      resource: 'book',
      resourceId: id,
      label: 'edit',
    });
  },

  changeStatus(id: string, readingStatus: ReadingStatus, baseRevision?: number): Promise<Book> {
    return runMutation<Book>({
      method: 'PATCH',
      path: `/books/${id}/status`,
      body: { reading_status: readingStatus },
      baseRevision,
      resource: 'book',
      resourceId: id,
      label: 'status',
    });
  },

  updateProgress(id: string, progress: ProgressInput, baseRevision?: number): Promise<Book> {
    return runMutation<Book>({
      method: 'PATCH',
      path: `/books/${id}/progress`,
      body: progress,
      baseRevision,
      resource: 'book',
      resourceId: id,
      label: 'progress',
    });
  },

  addStamp(id: string, stamp: import('../../types/reading').StampInput): Promise<Book['stamps'][number]> {
    return runMutation({
      method: 'POST',
      path: `/books/${id}/stamps`,
      body: stamp,
      resource: 'book',
      resourceId: id,
      label: 'stamp',
    });
  },

  removeBook(id: string, confirmNotebookDeletion = false, baseRevision?: number): Promise<void> {
    return runMutation<void>({
      method: 'DELETE',
      path: `/books/${id}${confirmNotebookDeletion ? '?confirm_notebook_deletion=true' : ''}`,
      baseRevision,
      resource: 'book',
      resourceId: id,
      label: 'delete',
    });
  },

  createEntry(bookId: string, input: NotebookEntryInput): Promise<NotebookEntry> {
    const entryId = uuid();
    return runMutation<NotebookEntry>({
      method: 'POST',
      path: `/books/${bookId}/notebook`,
      body: { ...input, id: entryId },
      resource: 'notebook_entry',
      resourceId: entryId,
      label: 'create note',
    });
  },

  updateEntry(bookId: string, entryId: string, input: NotebookEntryInput, baseRevision?: number): Promise<NotebookEntry> {
    return runMutation<NotebookEntry>({
      method: 'PUT',
      path: `/books/${bookId}/notebook/${entryId}`,
      body: input,
      baseRevision,
      resource: 'notebook_entry',
      resourceId: entryId,
      label: 'edit note',
    });
  },

  removeEntry(bookId: string, entryId: string, baseRevision?: number): Promise<void> {
    return runMutation<void>({
      method: 'DELETE',
      path: `/books/${bookId}/notebook/${entryId}`,
      baseRevision,
      resource: 'notebook_entry',
      resourceId: entryId,
      label: 'delete note',
    });
  },

  uploadAttachment(bookId: string, entryId: string, file: File): Promise<AttachmentUploadResponse> {
    const form = new FormData();
    form.append('file', file, file.name);
    return runMutation<AttachmentUploadResponse>({
      method: 'POST',
      path: `/books/${bookId}/notebook/${entryId}/attachments`,
      body: form,
      resource: 'notebook_entry',
      resourceId: entryId,
      label: 'attachment',
      attachment: { filename: file.name, contentType: file.type, blob: file },
    });
  },

  removeAttachment(bookId: string, entryId: string, attachmentId: string): Promise<void> {
    return runMutation<void>({
      method: 'DELETE',
      path: `/books/${bookId}/notebook/${entryId}/attachments/${attachmentId}`,
      resource: 'notebook_entry',
      resourceId: entryId,
      label: 'remove attachment',
    });
  },
};
