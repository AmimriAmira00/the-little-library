import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { formatPublicationDate, formatTimestamp } from '../../features/books/formatters';
import { shelfTitle, STATUS_LABELS } from '../../features/books/shelves';
import { getSpineAppearance } from '../../features/books/spineStyle';
import { useDialogBehavior } from '../../hooks/useDialogBehavior';
import { describeError } from '../../services/httpClient';
import type { Book, ReadingStatus } from '../../types/book';
import type { ProgressInput, StampInput } from '../../types/reading';
import { StatusPicker } from '../ui/StatusPicker';
import { StatusSticker } from '../ui/StatusSticker';
import { BookBackCover } from './BookBackCover';
import { BookCover } from './BookCover';
import { BookStamps } from './BookStamps';
import { ReadingProgressPanel } from './ReadingProgressPanel';

export interface BookDetailProps {
  book: Book;
  /** Where the spine was on screen when the book was picked up. */
  origin: DOMRect | null;
  onClose: () => void;
  onEdit: (book: Book) => void;
  onOpenNotebook: (book: Book) => void;
  onDelete: (book: Book) => void;
  onChangeStatus: (book: Book, status: ReadingStatus) => Promise<void>;
  onUpdateProgress?: (book: Book, progress: ProgressInput) => Promise<void>;
  onAddStamp?: (book: Book, stamp: StampInput) => Promise<void>;
  onRemoveStamp?: (book: Book, stampId: string) => Promise<void>;
  onPlayAccent?: (sound: 'pageTurn' | 'footsteps' | 'bookPlace') => void;
  notebookSummary?: { entries: number; attachments: number } | null;
  isFavourite?: boolean;
  onToggleFavourite?: (book: Book, isFavourite: boolean) => Promise<void>;
}

/** Position of the book relative to its resting place in the detail view. */
type Flight = {
  x: number;
  y: number;
  scale: number;
  rotateY: number;
};

const AT_REST: Flight = { x: 0, y: 0, scale: 1, rotateY: 0 };
const FLIGHT_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];
const RETURN_EASE: [number, number, number, number] = [0.4, 0, 0.2, 1];
const LONG_DESCRIPTION = 280;
/** Space kept clear of the sticky header when a spine is scrolled into view. */
const HEADER_CLEARANCE = 130;

/** The transform that puts the book, spine towards the viewer, where its spine is on the shelf. */
function flightFromShelf(spine: DOMRect, home: DOMRect): Flight {
  return {
    x: spine.left + spine.width / 2 - (home.left + home.width / 2),
    y: spine.top + spine.height / 2 - (home.top + home.height / 2),
    scale: Math.max(0.2, spine.height / Math.max(home.height, 1)),
    rotateY: 90,
  };
}

/**
 * A book taken down from the shelf. It slides out spine-first, turns to show
 * its front cover, can be turned around to read the back, and flies back to
 * wherever it now belongs when the reader returns to the shelves.
 */
export function BookDetail({
  book,
  origin,
  onClose,
  onEdit,
  onOpenNotebook,
  onDelete,
  onChangeStatus,
  onUpdateProgress,
  onAddStamp,
  onRemoveStamp,
  onPlayAccent,
  notebookSummary,
  isFavourite = false,
  onToggleFavourite,
}: BookDetailProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<HTMLDivElement>(null);
  const closingRef = useRef(false);
  const prefersReducedMotion = useReducedMotion();

  const [entry, setEntry] = useState<Flight | null>(null);
  const [exit, setExit] = useState<Flight | null>(null);
  const [hasLanded, setHasLanded] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [isFlipped, setIsFlipped] = useState(false);
  // The shelf the reader just chose, shown at once while the server confirms it.
  const [pendingStatus, setPendingStatus] = useState<ReadingStatus | null>(null);
  const [statusNote, setStatusNote] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);

  const appearance = useMemo(() => getSpineAppearance(book), [book]);

  // Measure the resting place once, then mount the book where it was picked up.
  useLayoutEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    setEntry(origin && !prefersReducedMotion ? flightFromShelf(origin, scene.getBoundingClientRect()) : AT_REST);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, when the book is picked up
  }, []);

  const close = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setIsClosing(true);

    const scene = sceneRef.current;
    // The book may have moved to another shelf while it was out.
    const spine = document.querySelector<HTMLElement>(`[data-book-id="${book.id}"]`);
    if (!scene || !spine || prefersReducedMotion) {
      onClose();
      return;
    }

    const spineRect = spine.getBoundingClientRect();
    if (spineRect.top < HEADER_CLEARANCE || spineRect.bottom > window.innerHeight - 24) {
      spine.scrollIntoView?.({ block: 'center' });
    }
    setExit(flightFromShelf(spine.getBoundingClientRect(), scene.getBoundingClientRect()));
  }, [book.id, onClose, prefersReducedMotion]);

  // Never leave the reader stuck if the return flight is interrupted.
  useEffect(() => {
    if (!exit) return undefined;
    const timer = window.setTimeout(onClose, 700);
    return () => window.clearTimeout(timer);
  }, [exit, onClose]);

  useDialogBehavior(dialogRef, close);

  const flip = () => {
    if (closingRef.current) return;
    setIsFlipped((current) => !current);
    onPlayAccent?.('pageTurn');
  };

  const handleStatusChange = async (status: ReadingStatus) => {
    if (status === book.reading_status || pendingStatus) return;
    setPendingStatus(status);
    setStatusNote({ tone: 'info', text: `Moving to the “${shelfTitle(status)}” shelf…` });
    try {
      await onChangeStatus(book, status);
      onPlayAccent?.('bookPlace');
      setStatusNote({ tone: 'info', text: `Moved to the “${shelfTitle(status)}” shelf.` });
    } catch (error) {
      // The picker falls back to the shelf the book is really on.
      setStatusNote({ tone: 'error', text: describeError(error) });
    } finally {
      setPendingStatus(null);
    }
  };

  const facts: Array<[string, string]> = [];
  if (book.publisher) facts.push(['Publisher', book.publisher]);
  const published = formatPublicationDate(book.publication_date);
  if (published) facts.push(['Published', published]);
  if (book.language) facts.push(['Language', book.language]);
  if (book.genre) facts.push(['Genre', book.genre]);
  if (book.isbn) facts.push(['ISBN', book.isbn]);
  const added = formatTimestamp(book.created_at);
  if (added) facts.push(['Added', added]);

  const bindingStyle = {
    '--cloth': appearance.palette.cloth,
    '--ink': appearance.palette.ink,
  } as CSSProperties;

  const target = exit ?? { ...AT_REST, rotateY: isFlipped ? 180 : 0 };
  const transition = exit
    ? { duration: 0.42, ease: RETURN_EASE }
    : hasLanded
      ? prefersReducedMotion
        ? { duration: 0 }
        : { type: 'spring' as const, stiffness: 80, damping: 16 }
      : { duration: 0.6, ease: FLIGHT_EASE };

  return (
    <motion.div
      ref={dialogRef}
      className="book-detail"
      role="dialog"
      aria-modal="true"
      aria-labelledby="book-detail-title"
      tabIndex={-1}
      initial={{ opacity: 0 }}
      animate={{ opacity: isClosing ? 0 : 1 }}
      transition={isClosing ? { duration: 0.28, delay: 0.14 } : { duration: 0.25 }}
    >
      <div className="book-detail__backdrop" onClick={close} aria-hidden="true" />

      <div className="book-detail__content" style={bindingStyle}>
        <button type="button" className="btn btn--ghost book-detail__return" onClick={close} data-autofocus="">
          <span aria-hidden="true">←</span> Return to the shelves
        </button>

        <div className="book-detail__stage">
          <div className="book3d-scene" ref={sceneRef}>
            {entry && (
              <motion.div
                className="book3d"
                data-flipped={isFlipped}
                initial={entry}
                animate={target}
                transition={transition}
                onAnimationComplete={() => {
                  if (closingRef.current) onClose();
                  else setHasLanded(true);
                }}
                onClick={flip}
              >
                <div className="book3d__face book3d__face--front" aria-hidden={isFlipped}>
                  <BookCover book={book} />
                </div>
                <div className="book3d__face book3d__face--back" aria-hidden={!isFlipped}>
                  <BookBackCover book={book} />
                </div>
                <div className="book3d__face book3d__face--spine" aria-hidden="true">
                  <span>{appearance.displayTitle}</span>
                </div>
                <div className="book3d__face book3d__face--pages" aria-hidden="true" />
              </motion.div>
            )}
          </div>
          <div className="book-detail__shadow" aria-hidden="true" />
          <button type="button" className="btn btn--brass" onClick={flip} aria-pressed={isFlipped}>
            {isFlipped ? 'Show the front cover' : 'Turn the book around'}
          </button>
        </div>

        <article className="catalogue-card">
          <p className="catalogue-card__eyebrow">
            <StatusSticker status={book.reading_status} />
            {STATUS_LABELS[book.reading_status]}
          </p>
          <h2 className="catalogue-card__title" id="book-detail-title">
            {book.title}
          </h2>
          {book.subtitle && <p className="catalogue-card__subtitle">{book.subtitle}</p>}
          <p className="catalogue-card__author">by {book.author}</p>

          <dl className="catalogue-card__facts">
            {facts.map(([label, value]) => (
              <div key={label} className="catalogue-card__fact">
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>

          {(book.categories?.length || book.tags.length > 0) && (
            <div className="catalogue-card__labels">
              {book.categories?.map((category) => (
                <span key={category} className="catalogue-card__category">
                  {category}
                </span>
              ))}
              {book.tags.map((tag) => (
                <span key={tag} className="catalogue-card__tag">
                  #{tag}
                </span>
              ))}
            </div>
          )}

          {book.description && book.description.length > LONG_DESCRIPTION && (
            <details className="catalogue-card__blurb">
              <summary>Read the full description</summary>
              <p>{book.description}</p>
            </details>
          )}

          <StatusPicker
            name="detail-reading-status"
            legend="Shelf"
            value={pendingStatus ?? book.reading_status}
            onChange={handleStatusChange}
          />
          <p
            className={`catalogue-card__note catalogue-card__note--${statusNote?.tone ?? 'info'}`}
            role="status"
            aria-live="polite"
          >
            {statusNote?.text ?? ''}
          </p>

          {onUpdateProgress && (
            <ReadingProgressPanel
              key={`progress-${book.id}`}
              book={book}
              onSave={(progress) => onUpdateProgress(book, progress)}
            />
          )}
          {onToggleFavourite && (
            <div className="catalogue-card__actions">
              <button
                type="button"
                className={`btn btn--small ${isFavourite ? 'btn--brass' : 'btn--ghost'}`}
                aria-pressed={isFavourite}
                onClick={() => void onToggleFavourite(book, isFavourite)}
              >
                {isFavourite ? '★ Favourite' : '☆ Mark as favourite'}
              </button>
            </div>
          )}
          {onAddStamp && onRemoveStamp && (
            <BookStamps
              key={`stamps-${book.id}`}
              book={book}
              onAddStamp={(stamp) => onAddStamp(book, stamp)}
              onRemoveStamp={(stampId) => onRemoveStamp(book, stampId)}
            />
          )}

          <div className="catalogue-card__actions">
            <button
              type="button"
              className="btn btn--brass"
              onClick={() => {
                onPlayAccent?.('pageTurn');
                onOpenNotebook(book);
              }}
            >
              Open notebook
              {notebookSummary && notebookSummary.entries > 0
                ? ` (${notebookSummary.entries})`
                : ''}
            </button>
            <button type="button" className="btn btn--ink" onClick={() => onEdit(book)}>
              Edit details
            </button>
            <button type="button" className="btn btn--ink btn--ink-danger" onClick={() => onDelete(book)}>
              Remove from library
            </button>
          </div>
        </article>
      </div>
    </motion.div>
  );
}
