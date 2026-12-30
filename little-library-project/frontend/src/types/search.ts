/** Version 7 unified search contract shared by both API hosts and the UI. */

export type SearchResultKind =
  | 'book'
  | 'author'
  | 'description'
  | 'category'
  | 'tag'
  | 'note'
  | 'quote'
  | 'code'
  | 'attachment';

export interface UnifiedSearchResult {
  id: string;
  kind: SearchResultKind;
  title: string;
  /** Short matching excerpt (never the full 5000-character description). */
  snippet: string;
  book_id: string;
  book_title: string;
  book_author: string;
  entry_id?: string;
  attachment_id?: string;
  /** Stable client link: open the book, or its notebook at the matching entry. */
  link: string;
}

export interface UnifiedSearchResponse {
  query: string;
  total: number;
  results: UnifiedSearchResult[];
  types: SearchResultKind[];
}

export const SEARCH_RESULT_KINDS: readonly SearchResultKind[] = [
  'book',
  'author',
  'description',
  'category',
  'tag',
  'note',
  'quote',
  'code',
  'attachment',
] as const;
