import type { Book, BookInput, BookListResponse, CoverUploadResponse, ReadingStatus } from '../types/book';
import { request } from './httpClient';

/** Every call the interface makes to the REST API. Components never call fetch directly. */
export const booksApi = {
  list(): Promise<BookListResponse> {
    return request<BookListResponse>('/books');
  },

  get(id: string): Promise<Book> {
    return request<Book>(`/books/${id}`);
  },

  create(input: BookInput): Promise<Book> {
    return request<Book>('/books', { method: 'POST', body: JSON.stringify(input) });
  },

  update(id: string, input: BookInput): Promise<Book> {
    return request<Book>(`/books/${id}`, { method: 'PUT', body: JSON.stringify(input) });
  },

  updateStatus(id: string, readingStatus: ReadingStatus): Promise<Book> {
    return request<Book>(`/books/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ reading_status: readingStatus }),
    });
  },

  remove(id: string, confirmNotebookDeletion = false): Promise<void> {
    const suffix = confirmNotebookDeletion ? '?confirm_notebook_deletion=true' : '';
    return request<void>(`/books/${id}${suffix}`, { method: 'DELETE' });
  },

  uploadCover(file: File): Promise<CoverUploadResponse> {
    const form = new FormData();
    form.append('file', file);
    return request<CoverUploadResponse>('/uploads/covers', { method: 'POST', body: form });
  },
};
