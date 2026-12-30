import { SEARCH_RESULT_KINDS, type SearchResultKind, type UnifiedSearchResponse, type UnifiedSearchResult } from '../types/search';
import type { Book } from '../types/book';
import type { NotebookEntry } from '../types/notebook';
import { offlineDb } from '../features/sync/offlineDb';
import { ApiError, request } from './httpClient';

const MAX_QUERY = 200;
const SNIPPET = 160;

function snippet(text: string | null | undefined, needle: string): string {
  const clean = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const position = clean.toLocaleLowerCase().indexOf(needle.toLocaleLowerCase());
  if (position < 0) return clean.slice(0, SNIPPET) + (clean.length > SNIPPET ? '…' : '');
  const start = Math.max(0, position - 55);
  const excerpt = clean.slice(start, start + SNIPPET);
  return (start > 0 ? '…' : '') + excerpt + (start + SNIPPET < clean.length ? '…' : '');
}

/** Pure offline fallback mirroring the server's unified search result contract. */
export function searchSnapshot(
  query: string,
  books: Book[],
  entries: Array<NotebookEntry & { book_id: string }>,
  types?: SearchResultKind[] | null,
  limit = 50,
): UnifiedSearchResponse {
  const text = query.replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY);
  const wanted = types && types.length ? new Set(types) : null;
  if (!text) return { query: '', total: 0, results: [], types: [] };
  const needle = text.toLocaleLowerCase();
  const results: UnifiedSearchResult[] = [];
  const seen = new Set<string>();
  const count = Math.max(1, Math.min(limit, 50));

  const add = (
    kind: SearchResultKind,
    title: string,
    body: string,
    book: Book,
    entryId?: string,
    attachmentId?: string,
  ) => {
    if (wanted && !wanted.has(kind)) return;
    const id = `${kind}:${entryId ?? attachmentId ?? book.id}:${title}`;
    if (seen.has(id)) return;
    seen.add(id);
    results.push({
      id,
      kind,
      title: title.slice(0, 200),
      snippet: snippet(body, text),
      book_id: book.id,
      book_title: book.title,
      book_author: book.author,
      entry_id: entryId,
      attachment_id: attachmentId,
      link: `/books/${book.id}${entryId ? `/notebook/${entryId}` : ''}`,
    });
  };

  for (const book of books) {
    const haystack = [
      book.title,
      book.subtitle,
      book.author,
      book.description,
      book.isbn,
      book.publisher,
      book.genre,
      (book.categories ?? []).join(' '),
      book.tags.join(' '),
    ]
      .filter(Boolean)
      .join(' ')
      .toLocaleLowerCase();
    if (!haystack.includes(needle)) continue;
    if (book.title.toLocaleLowerCase().includes(needle)) add('book', book.title, book.description ?? book.title, book);
    if (book.author.toLocaleLowerCase().includes(needle)) add('author', book.author, book.description ?? book.author, book);
    if (book.description?.toLocaleLowerCase().includes(needle)) add('description', book.title, book.description, book);
    for (const category of book.categories ?? []) {
      if (category.toLocaleLowerCase().includes(needle)) add('category', category, `Category of ${book.title}`, book);
    }
    for (const tag of book.tags) {
      if (tag.toLocaleLowerCase().includes(needle)) add('tag', tag, `Tag on ${book.title}`, book);
    }
  }

  const byId = new Map(books.map((book) => [book.id, book]));
  for (const entry of entries) {
    const book = byId.get(entry.book_id);
    if (!book) continue;
    const body = [entry.title, entry.content, entry.category, entry.language, (entry.tags ?? []).join(' ')]
      .filter(Boolean)
      .join(' ')
      .toLocaleLowerCase();
    if (!body.includes(needle)) continue;
    const kind: SearchResultKind = entry.entry_type === 'quote' || entry.entry_type === 'code' ? entry.entry_type : 'note';
    add(kind, entry.title, entry.content ?? entry.title, book, entry.id);
  }

  return {
    query: text,
    total: results.length,
    results: results.slice(0, count),
    types: [...new Set(results.map((item) => item.kind))].sort(),
  };
}

function queryString(query: string, types?: SearchResultKind[] | null, limit = 50): string {
  const params = new URLSearchParams({ q: query, limit: String(limit) });
  if (types?.length) params.set('types', types.join(','));
  return `?${params.toString()}`;
}

/** Unified search over books, authors, descriptions, categories, tags, notes, quotes, code and attachments. */
export async function searchApi(
  query: string,
  types?: SearchResultKind[] | null,
  limit = 50,
): Promise<UnifiedSearchResponse> {
  try {
    return await request<UnifiedSearchResponse>(`/search${queryString(query, types, limit)}`);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 0) throw error;
    const snapshot = await offlineDb.snapshot();
    const notebooks = await offlineDb.getAll<NotebookEntry & { book_id: string }>('notebooks');
    return searchSnapshot(query, snapshot?.books ?? [], notebooks, types, limit);
  }
}

export { SEARCH_RESULT_KINDS };
