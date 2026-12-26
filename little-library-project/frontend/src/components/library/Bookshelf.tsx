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
  /** Optional notice shown above the shelves (used when the library is empty). */
  notice?: ReactNode;
}

/** The whole bookcase: one section per reading status, unread on top and read at the bottom. */
export function Bookshelf({ books, selectedId, highlightedId, onSelectBook, notice }: BookshelfProps) {
  const grouped = useMemo(() => groupBooksByStatus(books), [books]);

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
