import type {
  AttachmentUploadResponse,
  NotebookEntry,
  NotebookEntryInput,
  NotebookListResponse,
  NotebookSummary,
} from '../types/notebook';
import { request } from './httpClient';

export interface NotebookFilters {
  entry_type?: string;
  category?: string;
  tag?: string;
  q?: string;
}

/** Every notebook request the interface makes. Components never call fetch directly. */
export const notebookApi = {
  list(bookId: string, filters: NotebookFilters = {}): Promise<NotebookListResponse> {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value) query.set(key, value);
    }
    const suffix = query.toString();
    return request<NotebookListResponse>(`/books/${bookId}/notebook${suffix ? `?${suffix}` : ''}`);
  },

  summary(bookId: string): Promise<NotebookSummary> {
    return request<NotebookSummary>(`/books/${bookId}/notebook/summary`);
  },

  get(bookId: string, entryId: string): Promise<NotebookEntry> {
    return request<NotebookEntry>(`/books/${bookId}/notebook/${entryId}`);
  },

  create(bookId: string, input: NotebookEntryInput): Promise<NotebookEntry> {
    return request<NotebookEntry>(`/books/${bookId}/notebook`, { method: 'POST', body: JSON.stringify(input) });
  },

  update(bookId: string, entryId: string, input: NotebookEntryInput): Promise<NotebookEntry> {
    return request<NotebookEntry>(`/books/${bookId}/notebook/${entryId}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    });
  },

  remove(bookId: string, entryId: string): Promise<void> {
    return request<void>(`/books/${bookId}/notebook/${entryId}`, { method: 'DELETE' });
  },

  uploadAttachment(bookId: string, entryId: string, file: File): Promise<AttachmentUploadResponse> {
    const form = new FormData();
    form.append('file', file);
    return request<AttachmentUploadResponse>(`/books/${bookId}/notebook/${entryId}/attachments`, {
      method: 'POST',
      body: form,
    });
  },

  removeAttachment(bookId: string, entryId: string, attachmentId: string): Promise<void> {
    return request<void>(`/books/${bookId}/notebook/${entryId}/attachments/${attachmentId}`, {
      method: 'DELETE',
    });
  },

  attachmentUrl(attachmentId: string, download = false): string {
    return `/api/uploads/notebook/${attachmentId}${download ? '?download=true' : ''}`;
  },
};
