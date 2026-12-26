import type { ShelfDefinition } from '../../features/books/shelves';
import type { Book } from '../../types/book';
import { DeskLamp } from '../ui/Ornaments';
import { StatusSticker } from '../ui/StatusSticker';
import { BookSpine } from './BookSpine';

export interface ShelfSectionProps {
  shelf: ShelfDefinition;
  books: Book[];
  selectedId: string | null;
  highlightedId: string | null;
  onSelectBook: (book: Book, origin: DOMRect) => void;
}

/** One labelled run of shelves holding every book with a given reading status. */
export function ShelfSection({ shelf, books, selectedId, highlightedId, onSelectBook }: ShelfSectionProps) {
  const headingId = `${shelf.id}-title`;
  const count = `${books.length} ${books.length === 1 ? 'volume' : 'volumes'}`;

  return (
    <section className={`shelf-section shelf-section--${shelf.status}`} id={shelf.id} aria-labelledby={headingId}>
      <div className="shelf-section__rail">
        <div className="shelf-label">
          <StatusSticker status={shelf.status} />
          <h2 className="shelf-label__title" id={headingId}>
            {shelf.title}
          </h2>
          <span className="shelf-label__count">{count}</span>
        </div>
        <p className="shelf-section__caption">{shelf.caption}</p>
      </div>

      <div className="shelf-section__shelves">
        {books.length === 0 ? (
          <div className="shelf-rows shelf-rows--empty">
            <p className="shelf-rows__empty">{shelf.emptyMessage}</p>
          </div>
        ) : (
          <ul className="shelf-rows">
            {books.map((book) => (
              <BookSpine
                key={book.id}
                book={book}
                isOut={book.id === selectedId}
                isHighlighted={book.id === highlightedId}
                onSelect={onSelectBook}
              />
            ))}
          </ul>
        )}
        {shelf.status === 'reading' && <DeskLamp className="shelf-section__lamp" />}
      </div>
    </section>
  );
}
