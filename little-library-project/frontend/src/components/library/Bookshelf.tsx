import { useMemo, type ReactNode } from 'react';
import { groupBooksByStatus, SHELVES } from '../../features/books/shelves';
import type { Book } from '../../types/book';
import { BookcaseFrame } from './BookcaseFrame';
import { ShelfSection } from './ShelfSection';

export interface BookshelfProps {
  books: Book[];
  /** The book currently taken off the shelf, if any. */
  selectedId: string | null;
  /** A book to draw the eye to (just added or just moved). */
  highlightedId: string | null;
  onSelectBook: (book: Book, origin: DOMRect) => void;
  /** Optional personal shelf arrangement (book IDs). */
  shelfOrder?: string[];
  /** Optional notice shown above the shelves (used when the library is empty). */
  notice?: ReactNode;
}

/** The whole bookcase: one section per reading status, unread on top and read at the bottom. */
export function Bookshelf({ books, selectedId, highlightedId, onSelectBook, shelfOrder = [], notice }: BookshelfProps) {
  const grouped = useMemo(() => {
    const base = groupBooksByStatus(books);
    if (shelfOrder.length === 0) return base;
    const rank = new Map(shelfOrder.map((id, index) => [id, index]));
    return Object.fromEntries(
      Object.entries(base).map(([status, list]) => [
        status,
        [...list].sort((a, b) => {
          const ra = rank.get(a.id) ?? Number.MAX_SAFE_INTEGER;
          const rb = rank.get(b.id) ?? Number.MAX_SAFE_INTEGER;
          return ra - rb;
        }),
      ]),
    ) as typeof base;
  }, [books, shelfOrder]);

  return (
    <BookcaseFrame>
      {notice}
      {SHELVES.map((shelf) => (
        <ShelfSection
          key={shelf.status}
          shelf={shelf}
          books={grouped[shelf.status]}
          selectedId={selectedId}
          highlightedId={highlightedId}
          onSelectBook={onSelectBook}
        />
      ))}
    </BookcaseFrame>
  );
}
