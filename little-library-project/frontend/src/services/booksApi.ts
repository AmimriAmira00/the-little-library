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
import { request } from './httpClient';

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
  list(params: BookQueryParams = {}): Promise<BookListResponse> {
    return request<BookListResponse>(`/books${queryString(params)}`);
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

  /** Updates optional reading progress without touching notes, metadata or attachments. */
  updateProgress(id: string, input: ProgressInput): Promise<Book> {
    return request<Book>(`/books/${id}/progress`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },

  addStamp(id: string, input: StampInput): Promise<Book['stamps'][number]> {
    return request<Book['stamps'][number]>(`/books/${id}/stamps`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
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

  history(): Promise<ReadingHistoryResponse> {
    return request<ReadingHistoryResponse>('/history');
  },

  stats(): Promise<import('../types/reading').LibraryStats> {
    return request<import('../types/reading').LibraryStats>('/stats');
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
