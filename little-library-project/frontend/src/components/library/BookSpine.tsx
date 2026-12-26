import { memo, useMemo, type CSSProperties } from 'react';
import { motion, type Variants } from 'framer-motion';
import { STATUS_LABELS } from '../../features/books/shelves';
import { getSpineAppearance } from '../../features/books/spineStyle';
import type { Book } from '../../types/book';
import { StatusSticker } from '../ui/StatusSticker';

export interface BookSpineProps {
  book: Book;
  /** True while the book is off the shelf, being looked at. */
  isOut: boolean;
  isHighlighted: boolean;
  onSelect: (book: Book, origin: DOMRect) => void;
}

const spineVariants: Variants = {
  shelved: { y: 0, opacity: 1, transition: { type: 'spring', stiffness: 360, damping: 30 } },
  out: {
    y: -30,
    opacity: 0,
    transition: { y: { duration: 0.22, ease: 'easeOut' }, opacity: { duration: 0.12, delay: 0.14 } },
  },
};

/**
 * A book as it stands on the shelf: spine, lettered title and status sticker.
 * Renders its own shelf slot (<li>) so the spine's dimensions can be passed
 * down as CSS custom properties.
 */
export const BookSpine = memo(function BookSpine({ book, isOut, isHighlighted, onSelect }: BookSpineProps) {
  const appearance = useMemo(() => getSpineAppearance(book), [book]);

  const slotStyle = {
    '--spine-cloth': appearance.palette.cloth,
    '--spine-ink': appearance.palette.ink,
    '--spine-scale': appearance.heightScale,
    '--spine-w': `${appearance.width}px`,
  } as CSSProperties;

  const className = [
    'spine',
    `spine--${appearance.ornament}`,
    `spine--${book.reading_status}`,
    isHighlighted ? 'spine--highlight' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <li className="shelf-slot" style={slotStyle}>
      <motion.button
        type="button"
        className={className}
        data-book-id={book.id}
        data-status={book.reading_status}
        data-lines={appearance.titleLines}
        data-tone={appearance.palette.tone ?? 'dark'}
        aria-label={`${book.title} by ${book.author}. ${STATUS_LABELS[book.reading_status]}.`}
        aria-haspopup="dialog"
        tabIndex={isOut ? -1 : 0}
        onClick={(event) => onSelect(book, event.currentTarget.getBoundingClientRect())}
        variants={spineVariants}
        initial={false}
        animate={isOut ? 'out' : 'shelved'}
        whileHover={isOut ? undefined : { y: -8 }}
        whileTap={isOut ? undefined : { y: -12 }}
      >
        {book.reading_status === 'reading' && <span className="spine__bookmark" aria-hidden="true" />}
        <span className="spine__title" data-size={appearance.titleSize} aria-hidden="true">
          {appearance.displayTitle}
        </span>
        <StatusSticker status={book.reading_status} />
        <span className="spine__tag" aria-hidden="true">
          <strong>{book.title}</strong>
          <em>{book.author}</em>
        </span>
      </motion.button>
    </li>
  );
});
