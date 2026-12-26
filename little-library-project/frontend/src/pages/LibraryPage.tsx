import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { AddBookForm } from '../components/book/AddBookForm';
import { BookDetail } from '../components/book/BookDetail';
import { DeleteConfirmation } from '../components/book/DeleteConfirmation';
import { BookcaseFrame } from '../components/library/BookcaseFrame';
import { Bookshelf } from '../components/library/Bookshelf';
import { LibrarianNotice } from '../components/library/LibrarianNotice';
import { LibraryHeader } from '../components/library/LibraryHeader';
import { LibraryLayout } from '../components/library/LibraryLayout';
import { ErrorState } from '../components/ui/ErrorState';
import { LoadingState } from '../components/ui/LoadingState';
import { countBooks, shelfTitle } from '../features/books/shelves';
import { useBooks } from '../hooks/useBooks';
import { booksApi } from '../services/booksApi';
import type { Book, BookInput, ReadingStatus } from '../types/book';

type FormState = { mode: 'add' } | { mode: 'edit'; book: Book };

interface Selection {
  id: string;
  origin: DOMRect | null;
}

interface Notice {
  id: number;
  text: string;
}

/** Scrolls a book's spine into view once it has been rendered on its shelf. */
function revealSpine(bookId: string): void {
  window.setTimeout(() => {
    document
      .querySelector<HTMLElement>(`[data-book-id="${bookId}"]`)
      ?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }, 80);
}

/**
 * The library: the one screen of Version 1. It owns which book is off the
 * shelf and which dialog is open; data lives in useBooks, visuals in components.
 */
export function LibraryPage() {
  const { books, phase, errorMessage, reload, createBook, updateBook, changeStatus, deleteBook } = useBooks();

  const [selection, setSelection] = useState<Selection | null>(null);
  const [formState, setFormState] = useState<FormState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Book | null>(null);
  const [isLibrarianOpen, setIsLibrarianOpen] = useState(false);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  const counts = useMemo(() => (phase === 'ready' ? countBooks(books) : null), [books, phase]);
  const selectedBook = selection ? (books.find((book) => book.id === selection.id) ?? null) : null;

  const announce = useCallback((text: string) => setNotice({ id: Date.now(), text }), []);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(null), 4500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // A moved or newly added book glows briefly once it is back on a shelf.
  useEffect(() => {
    if (!highlightedId || selection) return undefined;
    const timer = window.setTimeout(() => setHighlightedId(null), 2800);
    return () => window.clearTimeout(timer);
  }, [highlightedId, selection]);

  const handleSelectBook = useCallback((book: Book, origin: DOMRect) => {
    setSelection({ id: book.id, origin });
  }, []);

  const handleCloseDetail = useCallback(() => setSelection(null), []);

  const openAddForm = useCallback(() => {
    setIsLibrarianOpen(false);
    setFormState({ mode: 'add' });
  }, []);

  const handleSubmitBook = async (input: BookInput, coverFile: File | null) => {
    const payload = coverFile ? { ...input, cover_image_url: (await booksApi.uploadCover(coverFile)).url } : input;

    if (formState?.mode === 'edit') {
      const updated = await updateBook(formState.book.id, payload);
      if (updated.reading_status !== formState.book.reading_status) setHighlightedId(updated.id);
      announce(`The record for “${updated.title}” was updated.`);
    } else {
      const created = await createBook(payload);
      setHighlightedId(created.id);
      announce(`“${created.title}” was placed on the ${shelfTitle(created.reading_status)} shelf.`);
      revealSpine(created.id);
    }
    setFormState(null);
  };

  const handleChangeStatus = useCallback(
    async (book: Book, status: ReadingStatus) => {
      const updated = await changeStatus(book.id, status);
      setHighlightedId(updated.id);
    },
    [changeStatus],
  );

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    await deleteBook(deleteTarget.id);
    announce(`“${deleteTarget.title}” was removed from the library.`);
    setDeleteTarget(null);
    setSelection(null);
  };

  const emptyLibraryNotice =
    phase === 'ready' && books.length === 0 ? (
      <div className="bookcase-notice">
        <p className="bookcase-notice__title">The shelves are bare</p>
        <p className="bookcase-notice__body">Every library begins with a single volume.</p>
        <button type="button" className="btn btn--brass" onClick={openAddForm}>
          Add your first book
        </button>
      </div>
    ) : undefined;

  return (
    <MotionConfig reducedMotion="user">
      <LibraryLayout
        header={
          <LibraryHeader
            counts={counts}
            onAddBook={openAddForm}
            onTalkToLibrarian={() => setIsLibrarianOpen(true)}
          />
        }
      >
        {phase === 'loading' && (
          <BookcaseFrame>
            <LoadingState />
          </BookcaseFrame>
        )}
        {phase === 'error' && (
          <BookcaseFrame>
            <ErrorState message={errorMessage ?? 'Something went wrong. Please try again.'} onRetry={reload} />
          </BookcaseFrame>
        )}
        {phase === 'ready' && (
          <Bookshelf
            books={books}
            selectedId={selection?.id ?? null}
            highlightedId={highlightedId}
            onSelectBook={handleSelectBook}
            notice={emptyLibraryNotice}
          />
        )}
      </LibraryLayout>

      {selectedBook && (
        <BookDetail
          key={selectedBook.id}
          book={selectedBook}
          origin={selection?.origin ?? null}
          onClose={handleCloseDetail}
          onEdit={(book) => setFormState({ mode: 'edit', book })}
          onDelete={setDeleteTarget}
          onChangeStatus={handleChangeStatus}
        />
      )}

      <AnimatePresence>
        {formState && (
          <AddBookForm
            key={formState.mode === 'edit' ? formState.book.id : 'new-book'}
            book={formState.mode === 'edit' ? formState.book : null}
            onSubmit={handleSubmitBook}
            onCancel={() => setFormState(null)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {deleteTarget && (
          <DeleteConfirmation
            key={deleteTarget.id}
            book={deleteTarget}
            onConfirm={handleConfirmDelete}
            onCancel={() => setDeleteTarget(null)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isLibrarianOpen && (
          <LibrarianNotice key="librarian" onClose={() => setIsLibrarianOpen(false)} onAddBook={openAddForm} />
        )}
      </AnimatePresence>

      <div className="notice-region" role="status" aria-live="polite">
        <AnimatePresence>
          {notice && (
            <motion.p
              key={notice.id}
              className="notice"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.2 }}
            >
              {notice.text}
            </motion.p>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
