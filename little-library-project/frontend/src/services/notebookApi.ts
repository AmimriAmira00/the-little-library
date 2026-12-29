import type {
  AttachmentUploadResponse,
  NotebookEntry,
  NotebookEntryInput,
  NotebookListResponse,
  NotebookSummary,
} from '../types/notebook';
import { ApiError, request } from './httpClient';
import { getEntryRevision, syncEngine } from '../features/sync/syncEngine';
import { offlineDb } from '../features/sync/offlineDb';

export interface NotebookFilters {
  entry_type?: string;
  category?: string;
  tag?: string;
  q?: string;
}

function offlineRevision(id: string): number | undefined {
  return getEntryRevision(id);
}

/** Every notebook request the interface makes. Components never call fetch directly. */
export const notebookApi = {
  async list(bookId: string, filters: NotebookFilters = {}): Promise<NotebookListResponse> {
    try {
      return await request<NotebookListResponse>(`/books/${bookId}/notebook${querySuffix(filters)}`);
    } catch (error) {
      if (error instanceof ApiError && error.status === 0) {
        const entries = await offlineDb.notebooksForBook(bookId);
        const needle = (filters.q ?? '').trim().toLocaleLowerCase();
        const filtered = entries.filter((entry) => {
          if (filters.entry_type && entry.entry_type !== filters.entry_type) return false;
          if (filters.category && (entry.category ?? '').toLocaleLowerCase() !== filters.category.toLocaleLowerCase()) {
            return false;
          }
          if (filters.tag && !entry.tags.some((tag) => tag.toLocaleLowerCase() === filters.tag?.toLocaleLowerCase())) {
            return false;
          }
          if (needle) {
            const haystack = [entry.title, entry.content ?? '', entry.category ?? '', ...entry.tags]
              .join(' ')
              .toLocaleLowerCase();
            if (!haystack.includes(needle)) return false;
          }
          return true;
        });
        return { items: filtered, total: filtered.length };
      }
      throw error;
    }
  },

  async summary(bookId: string): Promise<NotebookSummary> {
    try {
      return await request<NotebookSummary>(`/books/${bookId}/notebook/summary`);
    } catch (error) {
      if (error instanceof ApiError && error.status === 0) {
        const entries = await offlineDb.notebooksForBook(bookId);
        return {
          entries: entries.length,
          attachments: entries.reduce((total, entry) => total + (entry.attachments?.length ?? 0), 0),
        };
      }
      throw error;
    }
  },

  async get(bookId: string, entryId: string): Promise<NotebookEntry> {
    try {
      return await request<NotebookEntry>(`/books/${bookId}/notebook/${entryId}`);
    } catch (error) {
      if (error instanceof ApiError && error.status === 0) {
        const entry = (await offlineDb.notebooksForBook(bookId)).find((item) => item.id === entryId);
        if (entry) return entry;
      }
      throw error;
    }
  },

  create(bookId: string, input: NotebookEntryInput): Promise<NotebookEntry> {
    return syncEngine.createEntry(bookId, input);
  },

  update(bookId: string, entryId: string, input: NotebookEntryInput): Promise<NotebookEntry> {
    return syncEngine.updateEntry(bookId, entryId, input, offlineRevision(entryId));
  },

  remove(bookId: string, entryId: string): Promise<void> {
    return syncEngine.removeEntry(bookId, entryId, offlineRevision(entryId));
  },

  uploadAttachment(bookId: string, entryId: string, file: File): Promise<AttachmentUploadResponse> {
    return syncEngine.uploadAttachment(bookId, entryId, file);
  },

  removeAttachment(bookId: string, entryId: string, attachmentId: string): Promise<void> {
    return syncEngine.removeAttachment(bookId, entryId, attachmentId);
  },

  attachmentUrl(attachmentId: string, download = false): string {
    return `/api/uploads/notebook/${attachmentId}${download ? '?download=true' : ''}`;
  },
};

function querySuffix(filters: NotebookFilters): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value) query.set(key, value);
  }
  const text = query.toString();
  return text ? `?${text}` : '';
}
