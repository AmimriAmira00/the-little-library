import type { Book, BookInput, BookListResponse, CoverUploadResponse, ReadingStatus } from '../types/book';
import type {
  BookSortField,
  CategoryListResponse,
  ProgressInput,
  ReadingHistoryResponse,
  SortDirection,
  StampInput,
  TagListResponse,
} from '../types/reading';
import { ApiError, request } from './httpClient';
import { getBookRevision, hasOfflineSnapshot, offlineBooks, offlineStats, syncEngine } from '../features/sync/syncEngine';

function offlineRevision(id: string): number | undefined {
  return getBookRevision(id);
}

export interface BookQueryParams {
  q?: string;
  status?: ReadingStatus | null;
  category?: string | null;
  tag?: string | null;
  sort?: BookSortField;
  direction?: SortDirection;
}

function queryString(params: BookQueryParams): string {
  const search = new URLSearchParams();
  if (params.q?.trim()) search.set('q', params.q.trim());
  if (params.status) search.set('status', params.status);
  if (params.category) search.set('category', params.category);
  if (params.tag) search.set('tag', params.tag);
  if (params.sort) search.set('sort', params.sort);
  if (params.direction) search.set('direction', params.direction);
  const text = search.toString();
  return text ? `?${text}` : '';
}

/** Every call the interface makes to the REST API. Components never call fetch directly. */
export const booksApi = {
  async list(params: BookQueryParams = {}): Promise<BookListResponse> {
    try {
      const response = await request<BookListResponse>(`/books${queryString(params)}`);
      return response;
    } catch (error) {
      if (error instanceof ApiError && error.status === 0 && hasOfflineSnapshot()) {
        const items = await offlineBooks(params);
        return { items, total: items.length };
      }
      throw error;
    }
  },

  async get(id: string): Promise<Book> {
    try {
      return await request<Book>(`/books/${id}`);
    } catch (error) {
      if (error instanceof ApiError && error.status === 0) {
        const { offlineDb } = await import('../features/sync/offlineDb');
        const book = (await offlineDb.snapshot())?.books.find((item) => item.id === id);
        if (book) return book;
      }
      throw error;
    }
  },

  create(input: BookInput): Promise<Book> {
    return syncEngine.createBook(input);
  },

  update(id: string, input: BookInput): Promise<Book> {
    return syncEngine.updateBook(id, input, offlineRevision(id));
  },

  updateStatus(id: string, readingStatus: ReadingStatus): Promise<Book> {
    return syncEngine.changeStatus(id, readingStatus, offlineRevision(id));
  },

  /** Updates optional reading progress without touching notes, metadata or attachments. */
  updateProgress(id: string, input: ProgressInput): Promise<Book> {
    return syncEngine.updateProgress(id, input, offlineRevision(id));
  },

  addStamp(id: string, input: StampInput): Promise<Book['stamps'][number]> {
    return syncEngine.addStamp(id, input);
  },

  removeStamp(id: string, stampId: string): Promise<void> {
    return request<void>(`/books/${id}/stamps/${stampId}`, { method: 'DELETE' });
  },

  listCategories(): Promise<CategoryListResponse> {
    return request<CategoryListResponse>('/categories');
  },

  createCategory(name: string): Promise<CategoryListResponse['items'][number]> {
    return request<CategoryListResponse['items'][number]>('/categories', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
  },

  renameCategory(id: string, name: string): Promise<CategoryListResponse['items'][number]> {
    return request<CategoryListResponse['items'][number]>(`/categories/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ name }),
    });
  },

  listTags(): Promise<TagListResponse> {
    return request<TagListResponse>('/tags');
  },

  createTag(name: string): Promise<TagListResponse['items'][number]> {
    return request<TagListResponse['items'][number]>('/tags', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
  },

  renameTag(id: string, name: string): Promise<TagListResponse['items'][number]> {
    return request<TagListResponse['items'][number]>(`/tags/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ name }),
    });
  },

  async history(): Promise<ReadingHistoryResponse> {
    try {
      return await request<ReadingHistoryResponse>('/history');
    } catch (error) {
      if (error instanceof ApiError && error.status === 0) {
        const { offlineDb } = await import('../features/sync/offlineDb');
        const cached = (await offlineDb.snapshot())?.history;
        if (cached) return cached;
      }
      throw error;
    }
  },

  async stats(): Promise<import('../types/reading').LibraryStats> {
    try {
      return await request<import('../types/reading').LibraryStats>('/stats');
    } catch (error) {
      if (error instanceof ApiError && error.status === 0 && hasOfflineSnapshot()) {
        return offlineStats();
      }
      throw error;
    }
  },

  remove(id: string, confirmNotebookDeletion = false): Promise<void> {
    return syncEngine.removeBook(id, confirmNotebookDeletion, offlineRevision(id));
  },

  uploadCover(file: File): Promise<CoverUploadResponse> {
    const form = new FormData();
    form.append('file', file);
    return request<CoverUploadResponse>('/uploads/covers', { method: 'POST', body: form });
  },
};
