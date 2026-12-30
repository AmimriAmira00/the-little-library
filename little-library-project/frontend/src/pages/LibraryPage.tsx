import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { AtmosphereControls } from '../components/atmosphere/AtmosphereControls';
import { BackupDialog } from '../components/backup/BackupDialog';
import { AddBookForm } from '../components/book/AddBookForm';
import { BookDetail } from '../components/book/BookDetail';
import { DeleteConfirmation } from '../components/book/DeleteConfirmation';
import { BookNotebook } from '../components/notebook/BookNotebook';
import { LibrarianDesk } from '../components/librarian/LibrarianDesk';
import { PersonalizationDialog } from '../components/personalization/PersonalizationDialog';
import { UnifiedSearchPanel } from '../components/search/UnifiedSearchPanel';
import { useAuth } from '../components/auth/AuthGate';
import { ConflictDialog } from '../components/sync/ConflictDialog';
import { BookcaseFrame } from '../components/library/BookcaseFrame';
import { Bookshelf } from '../components/library/Bookshelf';
import { LibraryHeader, type LibraryQueryControls } from '../components/library/LibraryHeader';
import { LibraryLayout } from '../components/library/LibraryLayout';
import { LibraryLedger } from '../components/library/LibraryLedger';
import { ErrorState } from '../components/ui/ErrorState';
import { LoadingState } from '../components/ui/LoadingState';
import { useAtmosphere } from '../features/atmosphere/useAtmosphere';
import { countBooks, shelfTitle } from '../features/books/shelves';
import { useBooks } from '../hooks/useBooks';
import { useOfflineSync } from '../hooks/useOfflineSync';
import { usePersonalization } from '../hooks/usePersonalization';
import { usePwaInstall } from '../hooks/usePwaInstall';
import { booksApi, type BookQueryParams } from '../services/booksApi';
import { notebookApi } from '../services/notebookApi';
import type { AtmosphereSettings } from '../features/atmosphere/types';
import type { Book, BookInput, ReadingStatus } from '../types/book';
import type { NotebookSummary } from '../types/notebook';
import type { UnifiedSearchResult } from '../types/search';
import type { ProgressInput, StampInput } from '../types/reading';

type FormState = { mode: 'add' } | { mode: 'edit'; book: Book };

interface Selection {
  id: string;
  origin: DOMRect | null;
}

interface Notice {
  id: number;
  text: string;
}

interface ShelfFlight {
  book: Book;
  from: DOMRect | null;
  to: DOMRect | null;
}

/** Scrolls a book's spine into view once it has been rendered on its shelf. */
function revealSpine(bookId: string): void {
  window.setTimeout(() => {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    document
      .querySelector<HTMLElement>(`[data-book-id="${bookId}"]`)
      ?.scrollIntoView?.({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
  }, 80);
}

/**
 * The library: the one screen of the collection. It owns which book is off the
 * shelf and which dialog is open; data lives in useBooks, visuals in components.
 */
const DEFAULT_QUERY: LibraryQueryControls = {
  q: '',
  status: '',
  category: '',
  tag: '',
  sort: 'created_at',
  direction: 'desc',
};

export function LibraryPage() {
  const atmosphere = useAtmosphere();
  const sync = useOfflineSync();
  const install = usePwaInstall();
  const auth = useAuth();
  const personalization = usePersonalization();
  const [isBackupOpen, setIsBackupOpen] = useState(false);
  const [isConflictsOpen, setIsConflictsOpen] = useState(false);
  const [query, setQuery] = useState<LibraryQueryControls>(DEFAULT_QUERY);
  const apiQuery = useMemo<BookQueryParams>(
    () => ({
      q: query.q,
      status: query.status || null,
      category: query.category || null,
      tag: query.tag || null,
      sort: query.sort,
      direction: query.direction,
    }),
    [query],
  );
  const {
    books,
    categories,
    tags,
    phase,
    errorMessage,
    reload,
    createBook,
    adoptBook,
    updateBook,
    changeStatus,
    updateProgress,
    addStamp,
    refreshBook,
    deleteBook,
  } = useBooks(apiQuery);

  const [selection, setSelection] = useState<Selection | null>(null);
  const [formState, setFormState] = useState<FormState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Book | null>(null);
  const [notebookBook, setNotebookBook] = useState<Book | null>(null);
  const [notebookSummary, setNotebookSummary] = useState<NotebookSummary | null>(null);
  const [notebookVersion, setNotebookVersion] = useState(0);
  const [isLibrarianOpen, setIsLibrarianOpen] = useState(false);
  const [isLedgerOpen, setIsLedgerOpen] = useState(false);
  const [isAtmosphereOpen, setIsAtmosphereOpen] = useState(false);
  const [isUnifiedSearchOpen, setIsUnifiedSearchOpen] = useState(false);
  const [isPersonalizationOpen, setIsPersonalizationOpen] = useState(false);
  const [favouritesOnly, setFavouritesOnly] = useState(false);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [flight, setFlight] = useState<ShelfFlight | null>(null);
  const deskRef = useRef<HTMLDivElement>(null);

  const counts = useMemo(() => (phase === 'ready' ? countBooks(books) : null), [books, phase]);
  const selectedBook = selection ? (books.find((book) => book.id === selection.id) ?? null) : null;
  const favouriteIds = useMemo(() => new Set(personalization.preferences?.favourite_book_ids ?? []), [personalization.preferences]);
  const visibleBooks = useMemo(
    () => (favouritesOnly ? books.filter((book) => favouriteIds.has(book.id)) : books),
    [books, favouritesOnly, favouriteIds],
  );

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

  const handleSelectBook = useCallback(
    (book: Book, origin: DOMRect) => {
      atmosphere.playAccent('footsteps');
      setSelection({ id: book.id, origin });
    },
    [atmosphere.playAccent],
  );

  const handleCloseDetail = useCallback(() => setSelection(null), []);

  // The notebook count on the detail card and the warning on book deletion.
  useEffect(() => {
    const bookId = selectedBook?.id ?? deleteTarget?.id;
    if (!bookId) {
      setNotebookSummary(null);
      return undefined;
    }
    let cancelled = false;
    notebookApi
      .summary(bookId)
      .then((summary) => {
        if (!cancelled) setNotebookSummary(summary);
      })
      .catch(() => {
        if (!cancelled) setNotebookSummary(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedBook?.id, deleteTarget?.id, notebookVersion]);

  const handleNotebookChanged = useCallback(() => setNotebookVersion((current) => current + 1), []);

  const handleConfirmDelete = async (confirmNotebookDeletion: boolean) => {
    if (!deleteTarget) return;
    await deleteBook(deleteTarget.id, confirmNotebookDeletion);
    announce(`“${deleteTarget.title}” was removed from the library.`);
    setDeleteTarget(null);
    setSelection(null);
    setNotebookBook(null);
  };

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
      atmosphere.playAccent('bookPlace');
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

  const handleUpdateProgress = useCallback(
    async (book: Book, progress: ProgressInput) => {
      await updateProgress(book.id, progress);
    },
    [updateProgress],
  );

  const handleAddStamp = useCallback(
    async (book: Book, stamp: StampInput) => {
      await addStamp(book.id, stamp);
    },
    [addStamp],
  );

  const handleRemoveStamp = useCallback(
    async (book: Book, stampId: string) => {
      await booksApi.removeStamp(book.id, stampId);
      await refreshBook(book.id);
    },
    [refreshBook],
  );

  const handleToggleFavourite = useCallback(
    async (book: Book, isFavourite: boolean) => {
      if (isFavourite) {
        const stamp = book.stamps.find((item) => item.stamp_type === 'favourite');
        if (stamp) await handleRemoveStamp(book, stamp.id);
      } else {
        await handleAddStamp(book, { stamp_type: 'favourite', style: 'wax', label: 'Favourite' });
      }
      await personalization.reload();
    },
    [handleAddStamp, handleRemoveStamp, personalization],
  );

  const handleApplySavedAtmosphere = useCallback(
    (settings: AtmosphereSettings) => {
      atmosphere.setAtmosphere(settings.atmosphere);
      atmosphere.setIntensity(settings.intensity);
      atmosphere.setSoundEnabled(settings.soundEnabled);
      atmosphere.setVolume(settings.volume);
    },
    [atmosphere],
  );

  const handleOpenSearchResult = useCallback(async (result: UnifiedSearchResult) => {
    setIsUnifiedSearchOpen(false);
    setIsLibrarianOpen(false);
    const book = books.find((item) => item.id === result.book_id) ?? (await booksApi.get(result.book_id));
    const spine = document.querySelector<HTMLElement>(`[data-book-id="${book.id}"]`);
    setSelection({ id: book.id, origin: spine?.getBoundingClientRect() ?? null });
    if (result.entry_id) setNotebookBook(book);
  }, [books]);

  // Animate a librarian-imported volume from her desk onto its new shelf.
  useEffect(() => {
    if (!flight || flight.to) return undefined;
    const timer = window.setTimeout(() => {
      const spine = document.querySelector<HTMLElement>(`[data-book-id="${flight.book.id}"]`);
      if (!spine) {
        setFlight(null);
        setHighlightedId(flight.book.id);
        return;
      }
      const rect = spine.getBoundingClientRect();
      setFlight((current) => (current ? { ...current, to: rect } : null));
    }, 90);
    return () => window.clearTimeout(timer);
  }, [flight]);

  const handleLibrarianBookShelved = useCallback(
    (book: Book) => {
      const from = deskRef.current?.getBoundingClientRect() ?? null;
      setIsLibrarianOpen(false);
      atmosphere.playAccent('bookPlace');
      setFlight({ book, from, to: null });
      announce(`“${book.title}” was placed on the ${shelfTitle(book.reading_status)} shelf.`);
    },
    [announce, atmosphere.playAccent],
  );

  const finishFlight = useCallback(() => {
    if (!flight) return;
    setHighlightedId(flight.book.id);
    revealSpine(flight.book.id);
    setFlight(null);
  }, [flight]);

  const handleOpenFromLibrarian = useCallback((book: Book) => {
    const spine = document.querySelector<HTMLElement>(`[data-book-id="${book.id}"]`);
    const origin = spine?.getBoundingClientRect() ?? deskRef.current?.getBoundingClientRect() ?? null;
    setIsLibrarianOpen(false);
    setSelection({ id: book.id, origin });
  }, []);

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
        atmosphere={atmosphere.atmosphere}
        cssVariables={atmosphere.cssVariables}
        intensity={atmosphere.settings.intensity}
        reducedMotion={atmosphere.prefersReducedMotion}
        header={
          <LibraryHeader
            counts={counts}
            onAddBook={openAddForm}
            onTalkToLibrarian={() => setIsLibrarianOpen(true)}
            onOpenAtmosphere={() => setIsAtmosphereOpen(true)}
            onOpenLedger={() => setIsLedgerOpen(true)}
            onOpenUnifiedSearch={() => setIsUnifiedSearchOpen(true)}
            onOpenPersonalize={() => setIsPersonalizationOpen(true)}
            favouritesOnly={favouritesOnly}
            onToggleFavourites={() => setFavouritesOnly((current) => !current)}
            favouriteCount={favouriteIds.size}
            query={query}
            onQueryChange={setQuery}
            categories={categories}
            tags={tags}
            sync={sync}
            install={install}
            onOpenBackup={() => setIsBackupOpen(true)}
            onOpenConflicts={() => setIsConflictsOpen(true)}
            onRetrySync={() => void sync.retry().then(() => announce('Synchronized with the library.'))}
            onLogout={auth.enabled ? () => void auth.logout() : undefined}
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
          <>
            <Bookshelf
              books={visibleBooks}
              selectedId={selection?.id ?? null}
              highlightedId={highlightedId}
              onSelectBook={handleSelectBook}
              shelfOrder={personalization.preferences?.shelf_order}
              notice={favouritesOnly && visibleBooks.length === 0 ? undefined : emptyLibraryNotice}
            />
            {favouritesOnly && visibleBooks.length === 0 && (
              <div className="bookcase-notice">
                <p className="bookcase-notice__title">No favourites marked yet</p>
                <p className="bookcase-notice__body">Open a book and place a Favourite stamp, or use Personalize.</p>
              </div>
            )}
          </>
        )}
      </LibraryLayout>

      {selectedBook && (
        <BookDetail
          key={selectedBook.id}
          book={selectedBook}
          origin={selection?.origin ?? null}
          onClose={handleCloseDetail}
          onEdit={(book) => setFormState({ mode: 'edit', book })}
          onOpenNotebook={setNotebookBook}
          onDelete={setDeleteTarget}
          onChangeStatus={handleChangeStatus}
          onUpdateProgress={handleUpdateProgress}
          onAddStamp={handleAddStamp}
          onRemoveStamp={handleRemoveStamp}
          onPlayAccent={atmosphere.playAccent}
          notebookSummary={notebookSummary}
          isFavourite={favouriteIds.has(selectedBook.id)}
          onToggleFavourite={handleToggleFavourite}
        />
      )}

      <AnimatePresence>
        {notebookBook && (
          <BookNotebook
            key={notebookBook.id}
            book={notebookBook}
            onClose={() => setNotebookBook(null)}
            onNotebookChanged={handleNotebookChanged}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {formState && (
          <AddBookForm
            key={formState.mode === 'edit' ? formState.book.id : 'new-book'}
            book={formState.mode === 'edit' ? formState.book : null}
            categories={categories}
            tags={tags}
            defaultStatus={personalization.preferences?.reading_preferences.default_status as ReadingStatus | undefined}
            onSubmit={handleSubmitBook}
            onCancel={() => setFormState(null)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isLedgerOpen && <LibraryLedger key="ledger" onClose={() => setIsLedgerOpen(false)} />}
      </AnimatePresence>

      <AnimatePresence>
        {isAtmosphereOpen && (
          <AtmosphereControls
            key="atmosphere"
            settings={atmosphere.settings}
            onSelect={atmosphere.setAtmosphere}
            onSoundChange={atmosphere.setSoundEnabled}
            onIntensityChange={atmosphere.setIntensity}
            onVolumeChange={atmosphere.setVolume}
            onClose={() => setIsAtmosphereOpen(false)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {deleteTarget && (
          <DeleteConfirmation
            key={deleteTarget.id}
            book={deleteTarget}
            notebookSummary={notebookSummary}
            onConfirm={handleConfirmDelete}
            onCancel={() => setDeleteTarget(null)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isBackupOpen && <BackupDialog key="backup" onClose={() => setIsBackupOpen(false)} />}
      </AnimatePresence>

      <AnimatePresence>
        {isUnifiedSearchOpen && (
          <UnifiedSearchPanel
            key="unified-search"
            onClose={() => setIsUnifiedSearchOpen(false)}
            onOpenResult={(result) => void handleOpenSearchResult(result)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isPersonalizationOpen && (
          <PersonalizationDialog
            key="personalization"
            books={books}
            preferences={personalization.preferences}
            atmosphereSettings={atmosphere.settings}
            onApplyAtmosphere={handleApplySavedAtmosphere}
            onToggleFavourite={handleToggleFavourite}
            onChanged={personalization.update}
            onClose={() => setIsPersonalizationOpen(false)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isConflictsOpen && (
          <ConflictDialog
            key="conflicts"
            conflicts={sync.conflictItems}
            onResolve={sync.resolve}
            onClose={() => setIsConflictsOpen(false)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isLibrarianOpen && (
          <LibrarianDesk
            key="librarian"
            books={books}
            deskRef={deskRef}
            onClose={() => setIsLibrarianOpen(false)}
            onAdoptBook={adoptBook}
            onDeleteBook={deleteBook}
            onOpenBook={handleOpenFromLibrarian}
            onBookShelved={handleLibrarianBookShelved}
            personalization={personalization.preferences}
            onPersonalizationChanged={personalization.update}
            onOpenSearchResult={(result) => void handleOpenSearchResult(result)}
          />
        )}
      </AnimatePresence>

      {flight?.from && flight.to && (
        <motion.div
          key={flight.book.id}
          className="shelving-book"
          aria-hidden="true"
          initial={{
            x: flight.from.left + flight.from.width / 2 - 17,
            y: flight.from.top + flight.from.height / 2 - 56,
            rotate: -12,
            opacity: 0.95,
          }}
          animate={{
            x: flight.to.left + flight.to.width / 2 - 17,
            y: flight.to.top + 12,
            rotate: 0,
            opacity: 1,
          }}
          transition={{ duration: 0.72, ease: [0.22, 1, 0.36, 1] }}
          onAnimationComplete={finishFlight}
        >
          {flight.book.title}
        </motion.div>
      )}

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
