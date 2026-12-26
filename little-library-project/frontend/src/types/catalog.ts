/** Catalogue search and librarian operation contract shared by both API implementations. */

export type CatalogProvider = 'google_books' | 'open_library';

export interface CatalogEdition {
  provider: CatalogProvider;
  external_id: string;
  title: string;
  subtitle: string | null;
  author: string;
  description: string | null;
  cover_image_url: string | null;
  isbn: string | null;
  publisher: string | null;
  publication_date: string | null;
  language: string | null;
  categories: string[];
  source_url: string | null;
  already_in_library: boolean;
  existing_book_id: string | null;
}

export interface ProviderStatus {
  provider: CatalogProvider;
  ok: boolean;
  count: number;
  message: string | null;
}

export interface CatalogSearchResponse {
  query: string;
  editions: CatalogEdition[];
  providers: ProviderStatus[];
  warnings: string[];
}

export interface CatalogImportRequest {
  edition: CatalogEdition;
}

export interface DuplicateBookErrorBody {
  detail: string;
  duplicate: import('./book').Book;
}
