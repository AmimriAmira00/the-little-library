import type { Book, ReadingStatus } from '../../types/book';

export interface ShelfDefinition {
  status: ReadingStatus;
  /** DOM id, used by the shelf navigation. */
  id: string;
  title: string;
  navLabel: string;
  caption: string;
  emptyMessage: string;
}

/** Shelves in the order they appear in the bookcase: unread on top, read at the bottom. */
export const SHELVES: readonly ShelfDefinition[] = [
  {
    status: 'unread',
    id: 'shelf-unread',
    title: 'Unread',
    navLabel: 'Unread',
    caption: 'Volumes waiting to be opened',
    emptyMessage: 'Nothing is waiting here yet. Books you mean to read will stand on this shelf.',
  },
  {
    status: 'reading',
    id: 'shelf-reading',
    title: 'Currently Reading',
    navLabel: 'Reading',
    caption: 'Open on the reading desk',
    emptyMessage: 'No book is open at the moment.',
  },
  {
    status: 'read',
    id: 'shelf-read',
    title: 'Read',
    navLabel: 'Read',
    caption: 'Finished and returned to the shelf',
    emptyMessage: 'Finished books will be shelved here.',
  },
  {
    status: 'abandoned',
    id: 'shelf-abandoned',
    title: 'Abandoned',
    navLabel: 'Abandoned',
    caption: 'Set aside, kept for the record',
    emptyMessage: 'Books set aside will rest here, with their notes and details intact.',
  },
];

export const STATUS_LABELS: Record<ReadingStatus, string> = {
  unread: 'Unread',
  reading: 'Currently reading',
  read: 'Read',
  abandoned: 'Abandoned',
};

export function shelfTitle(status: ReadingStatus): string {
  return SHELVES.find((shelf) => shelf.status === status)?.title ?? status;
}

export type BooksByStatus = Record<ReadingStatus, Book[]>;

/** Decides which shelf every book stands on. */
export function groupBooksByStatus(books: readonly Book[]): BooksByStatus {
  const grouped: BooksByStatus = { unread: [], reading: [], read: [], abandoned: [] };
  for (const book of books) {
    grouped[book.reading_status].push(book);
  }
  return grouped;
}

export interface CollectionCounts {
  total: number;
  unread: number;
  reading: number;
  read: number;
  abandoned: number;
}

export function countBooks(books: readonly Book[]): CollectionCounts {
  const counts: CollectionCounts = { total: books.length, unread: 0, reading: 0, read: 0, abandoned: 0 };
  for (const book of books) {
    counts[book.reading_status] += 1;
  }
  return counts;
}
