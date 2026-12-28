import type { Book, StampType } from '../../types/book';
import type { BookSortField, LibraryStats, MonthBucket, NamedBucket, ReadingEvent, SortDirection } from '../../types/reading';

/** Default decorative stamps and their ink. */
export const STAMP_DEFAULTS: Record<StampType, { label: string; style: 'wax' | 'ink' | 'ribbon' }> = {
  added: { label: 'Added to the collection', style: 'ink' },
  finished: { label: 'Finished reading', style: 'wax' },
  favourite: { label: 'Favourite', style: 'wax' },
  important: { label: 'Important', style: 'ink' },
  abandoned: { label: 'Set aside', style: 'ribbon' },
  custom: { label: 'Personal seal', style: 'ribbon' },
};

export interface BookQuery {
  q: string;
  tag: string | null;
  category: string | null;
  status: Book['reading_status'] | null;
  sort: BookSortField;
  direction: SortDirection;
}

const STATUS_ORDER: Record<Book['reading_status'], number> = {
  unread: 0,
  reading: 1,
  read: 2,
  abandoned: 3,
};

function compare(a: Book, b: Book, sort: BookSortField): number {
  if (sort === 'reading_status') return STATUS_ORDER[a.reading_status] - STATUS_ORDER[b.reading_status];
  if (sort === 'created_at' || sort === 'updated_at') {
    return new Date(a[sort]).getTime() - new Date(b[sort]).getTime();
  }
  const left = (a[sort] ?? '').toLocaleLowerCase();
  const right = (b[sort] ?? '').toLocaleLowerCase();
  return left.localeCompare(right);
}

/** Filters by status, category, tag and free text, then sorts deterministically. */
export function filterAndSortBooks(books: readonly Book[], query: BookQuery): Book[] {
  const needle = query.q.trim().toLocaleLowerCase();
  const tag = query.tag?.trim().toLocaleLowerCase() ?? null;
  const category = query.category?.trim().toLocaleLowerCase() ?? null;

  const filtered = books.filter((book) => {
    if (query.status && book.reading_status !== query.status) return false;
    if (category && !(book.categories ?? []).some((item) => item.toLocaleLowerCase() === category)) return false;
    if (tag && !book.tags.some((item) => item.toLocaleLowerCase() === tag)) return false;
    if (needle) {
      const haystack = [
        book.title,
        book.author,
        book.isbn,
        book.genre,
        ...(book.categories ?? []),
        ...book.tags,
      ]
        .filter(Boolean)
        .join(' ')
        .toLocaleLowerCase();
      if (!haystack.includes(needle)) return false;
    }
    return true;
  });

  const sign = query.direction === 'desc' ? -1 : 1;
  return filtered.sort((a, b) => sign * compare(a, b, query.sort) || a.id.localeCompare(b.id));
}

function monthKey(date: string): string {
  return date.slice(0, 7);
}

function monthBuckets(values: string[]): MonthBucket[] {
  const counts = new Map<string, number>();
  for (const value of values) {
    const key = monthKey(value);
    if (!/^\d{4}-\d{2}$/.test(key)) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, count]) => ({ month, count }));
}

function namedBuckets(values: string[]): NamedBucket[] {
  const counts = new Map<string, number>();
  for (const value of values) {
    const name = value.trim();
    if (!name) continue;
    const key = name.toLocaleLowerCase();
    const existing = [...counts.entries()].find(([label]) => label.toLocaleLowerCase() === key);
    if (existing) counts.set(existing[0], existing[1] + 1);
    else counts.set(name, 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name, count]) => ({ name, count }));
}

/**
 * Computes statistics from actual book and reading-event records.
 * Completion dates are only counted when explicitly recorded; no dates are inferred.
 */
export function computeLibraryStats(books: readonly Book[], events: readonly ReadingEvent[]): LibraryStats {
  const counts = { total_books: books.length, read_books: 0, unread_books: 0, reading_books: 0, abandoned_books: 0 };
  for (const book of books) {
    if (book.reading_status === 'read') counts.read_books += 1;
    else if (book.reading_status === 'unread') counts.unread_books += 1;
    else if (book.reading_status === 'reading') counts.reading_books += 1;
    else counts.abandoned_books += 1;
  }

  const completed = books
    .filter((book) => book.completion_date)
    .map((book) => ({ id: book.id, title: book.title, completion_date: book.completion_date as string }))
    .sort((a, b) => b.completion_date.localeCompare(a.completion_date));

  const started = books
    .filter((book) => book.reading_start_date)
    .map((book) => ({
      id: book.id,
      title: book.title,
      reading_start_date: book.reading_start_date as string,
      completion_date: book.completion_date,
    }))
    .sort((a, b) => b.reading_start_date.localeCompare(a.reading_start_date));

  const recentlyAdded = [...books]
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime() || a.id.localeCompare(b.id))
    .slice(0, 6)
    .map((book) => ({
      id: book.id,
      title: book.title,
      author: book.author,
      reading_status: book.reading_status,
      created_at: book.created_at,
    }));

  return {
    ...counts,
    completed_over_time: monthBuckets(completed.map((item) => item.completion_date)),
    activity_over_time: monthBuckets(events.map((event) => event.event_date)),
    added_over_time: monthBuckets(books.map((book) => isoDate(book.created_at))),
    genre_distribution: namedBuckets(books.map((book) => book.genre ?? '')),
    category_distribution: namedBuckets(books.flatMap((book) => book.categories ?? [])),
    tag_distribution: namedBuckets(books.flatMap((book) => book.tags)),
    recently_added: recentlyAdded,
    books_with_start_date: started.length,
    books_with_completion_date: completed.length,
    reading_start_dates: started,
    completion_dates: completed,
  };
}

/** UTC calendar date (YYYY-MM-DD) of an ISO timestamp. */
export function isoDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
}

/** Human-friendly month label for "YYYY-MM" buckets. */
export function formatMonth(month: string): string {
  const [year, number] = month.split('-');
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const name = names[Number(number) - 1] ?? number;
  return `${name} ${year}`;
}
