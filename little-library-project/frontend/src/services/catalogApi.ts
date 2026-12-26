import type { Book } from '../types/book';
import type { CatalogEdition, CatalogImportRequest, CatalogProvider, CatalogSearchResponse } from '../types/catalog';
import { request } from './httpClient';

/** External catalogue calls used by the librarian. Components never call fetch directly. */
export const catalogApi = {
  search(query: string, provider: CatalogProvider | 'all' = 'all', limit = 12): Promise<CatalogSearchResponse> {
    const params = new URLSearchParams({ q: query, provider, limit: String(limit) });
    return request<CatalogSearchResponse>(`/catalog/search?${params.toString()}`);
  },

  importEdition(edition: CatalogEdition): Promise<Book> {
    const body: CatalogImportRequest = { edition };
    return request<Book>('/catalog/import', { method: 'POST', body: JSON.stringify(body) });
  },

  findLocalBooks(query: string, limit = 12): Promise<{ items: Book[]; total: number }> {
    const params = new URLSearchParams({ q: query, limit: String(limit) });
    return request<{ items: Book[]; total: number }>(`/books/search?${params.toString()}`);
  },
};
