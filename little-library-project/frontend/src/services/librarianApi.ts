import type { Book } from '../types/book';
import type { CatalogEdition, CatalogSearchResponse } from '../types/catalog';
import { booksApi } from './booksApi';
import { catalogApi } from './catalogApi';

/**
 * The complete set of safe operations the librarian may invoke.
 * Requests are parsed locally by features/librarian/intents.ts; every
 * database mutation still goes through a validated REST endpoint.
 * No AI model is involved, and no free-form code or SQL is ever executed.
 */
export interface LibrarianOperations {
  searchCatalogues(query: string): Promise<CatalogSearchResponse>;
  importEdition(edition: CatalogEdition): Promise<Book>;
  findLocalBooks(query: string): Promise<Book[]>;
  listBooks(): Promise<Book[]>;
  deleteBook(id: string): Promise<void>;
  getBook(id: string): Promise<Book>;
}

export const librarianOperations: LibrarianOperations = {
  searchCatalogues: (query) => catalogApi.search(query),
  importEdition: (edition) => catalogApi.importEdition(edition),
  async findLocalBooks(query) {
    const result = await catalogApi.findLocalBooks(query);
    return result.items;
  },
  async listBooks() {
    const result = await booksApi.list();
    return result.items;
  },
  deleteBook: (id) => booksApi.remove(id),
  getBook: (id) => booksApi.get(id),
};
