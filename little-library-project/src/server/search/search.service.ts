import { ilike, or, sql } from 'drizzle-orm';
import { db } from '@/db';
import { books, notebookAttachments, notebookEntries } from '@/db/schema';
import { bookService } from '@/server/books/book.service';
import { SEARCH_RESULT_KINDS, type SearchResultKind, type UnifiedSearchResponse, type UnifiedSearchResult } from '@frontend/types/search';

const MAX_QUERY = 200;
const MAX_RESULTS = 50;
const SNIPPET = 160;

function escapeLike(value: string): string {
  return value.replace(/([\\%_])/g, '\\$1');
}

function snippet(text: string | null | undefined, needle: string): string {
  const clean = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const position = clean.toLocaleLowerCase().indexOf(needle.toLocaleLowerCase());
  if (position < 0) return clean.slice(0, SNIPPET) + (clean.length > SNIPPET ? '…' : '');
  const start = Math.max(0, position - 55);
  const excerpt = clean.slice(start, start + SNIPPET);
  return (start > 0 ? '…' : '') + excerpt + (start + SNIPPET < clean.length ? '…' : '');
}

/** Version 7 unified search over books, notes, quotes, code and attachment names. */
export async function unifiedSearch(rawQuery: string, rawTypes?: string | null, rawLimit = 50): Promise<UnifiedSearchResponse> {
  const query = rawQuery.replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY);
  const wanted = rawTypes
    ? new Set(rawTypes.split(',').map((t) => t.trim()).filter((t): t is SearchResultKind => (SEARCH_RESULT_KINDS as readonly string[]).includes(t)))
    : null;
  const limit = Math.max(1, Math.min(rawLimit, MAX_RESULTS));
  if (!query) return { query: '', total: 0, results: [], types: [] };

  const pattern = `%${escapeLike(query)}%`;
  const needle = query.toLocaleLowerCase();
  const results: UnifiedSearchResult[] = [];
  const seen = new Set<string>();

  const add = (
    kind: SearchResultKind,
    title: string,
    text: string,
    book: { id: string; title: string; author: string },
    entryId?: string,
    attachmentId?: string,
  ) => {
    if (wanted && !wanted.has(kind)) return;
    const key = `${kind}:${book.id}:${entryId ?? ''}:${attachmentId ?? ''}:${title}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push({
      id: key,
      kind,
      title: title.slice(0, 200),
      snippet: snippet(text, query),
      book_id: book.id,
      book_title: book.title,
      book_author: book.author,
      entry_id: entryId,
      attachment_id: attachmentId,
      link: `/books/${book.id}${entryId ? `/notebook/${entryId}` : ''}`,
    });
  };

  const [allBooks, bookRows, entryRows, attachmentRows] = await Promise.all([
    bookService.list({}),
    db.select().from(books).where(
      or(
        ilike(books.title, pattern),
        ilike(books.subtitle, pattern),
        ilike(books.author, pattern),
        ilike(books.description, pattern),
        ilike(books.isbn, pattern),
        ilike(books.publisher, pattern),
        ilike(books.genre, pattern),
        sql`coalesce(${books.categories}::text, '') ilike ${pattern}`,
        sql`exists (
          select 1 from book_tags bt join tags t on t.id = bt.tag_id
          where bt.book_id = ${books.id} and t.name ilike ${pattern}
        )`,
      ),
    ),
    db.select().from(notebookEntries).where(
      or(
        ilike(notebookEntries.title, pattern),
        ilike(notebookEntries.content, pattern),
        ilike(notebookEntries.category, pattern),
        ilike(notebookEntries.language, pattern),
        sql`coalesce(${notebookEntries.tags}::text, '') ilike ${pattern}`,
      ),
    ),
    db.select().from(notebookAttachments).where(ilike(notebookAttachments.filename, pattern)),
  ]);

  const byId = new Map(allBooks.items.map((book) => [book.id, book]));
  for (const row of bookRows) {
    const book = byId.get(row.id);
    if (!book) continue;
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

  for (const row of entryRows) {
    const book = byId.get(row.bookId);
    if (!book) continue;
    const kind: SearchResultKind = row.entryType === 'quote' || row.entryType === 'code' ? row.entryType : 'note';
    add(kind, row.title, row.content ?? row.title, book, row.id);
  }

  for (const row of attachmentRows) {
    const book = byId.get(row.bookId);
    if (!book) continue;
    add('attachment', row.filename, `Attached file in ${book.title}`, book, row.entryId, row.id);
  }

  return {
    query,
    total: results.length,
    results: results.slice(0, limit),
    types: [...new Set(results.map((item) => item.kind))].sort(),
  };
}
