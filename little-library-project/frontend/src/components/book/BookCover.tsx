import { useState } from 'react';
import { resolveAssetUrl } from '../../services/config';
import type { Book } from '../../types/book';
import { Fleuron } from '../ui/Ornaments';

export interface BookCoverProps {
  book: Book;
}

/**
 * The front of the book. Shows the cover image when there is one; otherwise
 * (or if the image fails to load) a cloth binding lettered with title and author.
 */
export function BookCover({ book }: BookCoverProps) {
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const source = book.cover_image_url ? resolveAssetUrl(book.cover_image_url) : null;

  if (source && failedSource !== source) {
    return (
      <div className="cover cover--image">
        <img
          src={source}
          alt={`Front cover of ${book.title}`}
          draggable={false}
          onError={() => setFailedSource(source)}
          onLoad={(event) => {
            // Some cover services answer a missing cover with a 1×1 placeholder.
            if (event.currentTarget.naturalWidth < 8) setFailedSource(source);
          }}
        />
      </div>
    );
  }

  // Lettering is sized so that the longest word still fits on one line of the cover.
  const length = book.title.length;
  const longestWord = Math.max(...book.title.split(/\s+/).map((word) => word.length));
  const titleSize =
    longestWord > 13 || length > 60 ? 'xs' : longestWord > 10 || length > 40 ? 'sm' : longestWord > 8 || length > 22 ? 'md' : 'lg';

  return (
    <div className="cover cover--cloth" role="img" aria-label={`Front cover of ${book.title} by ${book.author}`}>
      <div className="cover__frame">
        <Fleuron className="cover__ornament" />
        <p className="cover__title" data-size={titleSize}>
          {book.title}
        </p>
        {book.subtitle && <p className="cover__subtitle">{book.subtitle}</p>}
        <Fleuron className="cover__ornament cover__ornament--foot" />
        <p className="cover__author">{book.author}</p>
      </div>
    </div>
  );
}
