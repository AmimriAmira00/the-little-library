import type { Book } from '../../types/book';
import { Fleuron } from '../ui/Ornaments';

export interface BookBackCoverProps {
  book: Book;
}

/** The back of the book: its description, with publisher and ISBN at the foot. */
export function BookBackCover({ book }: BookBackCoverProps) {
  return (
    <div className="back-cover">
      <Fleuron className="back-cover__ornament" />
      {book.description ? (
        <p className="back-cover__blurb">{book.description}</p>
      ) : (
        <p className="back-cover__blurb back-cover__blurb--empty">
          No description has been written on the back of this volume yet.
        </p>
      )}
      <div className="back-cover__foot">
        <span className="back-cover__publisher">{book.publisher ?? ''}</span>
        {book.isbn && <span className="back-cover__isbn">ISBN {book.isbn}</span>}
      </div>
    </div>
  );
}
