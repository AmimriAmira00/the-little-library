import { useCallback, useEffect, useRef, useState } from 'react';
import {
  cancelText,
  confirmAddText,
  confirmDeleteText,
  editionsText,
  greetingText,
  makeMessage,
  moodForPhase,
  type ChatMessage,
  type ConversationPhase,
  type LibrarianMood,
} from '../features/librarian/conversation';
import { parseIntent } from '../features/librarian/intents';
import { ApiError, describeError } from '../services/httpClient';
import { librarianOperations } from '../services/librarianApi';
import type { Book } from '../types/book';
import type { CatalogEdition, DuplicateBookErrorBody } from '../types/catalog';

const HELP_TEXT =
  'I can find books in the Google Books and Open Library catalogues, show you an edition before shelving it, ' +
  'point out a book you already own, or remove a book with your confirmation. Try “Find The Picture of Dorian Gray”, ' +
  '“I want to add a book”, “Show me a book I already have” or “I want to delete a book”. You may say “Cancel” at any time.';

export interface UseLibrarianOptions {
  books: Book[];
  onAdoptBook: (book: Book) => void;
  onDeleteBook: (id: string) => Promise<void>;
  onOpenBook: (book: Book) => void;
  onBookShelved?: (book: Book) => void;
}

export interface UseLibrarianResult {
  messages: ChatMessage[];
  phase: ConversationPhase;
  mood: LibrarianMood;
  isBusy: boolean;
  error: string | null;
  submit: (text: string) => Promise<void>;
  selectEdition: (edition: CatalogEdition) => void;
  selectDeleteBook: (book: Book) => void;
  confirmAdd: () => Promise<void>;
  confirmDelete: () => Promise<void>;
  openExisting: (book: Book) => void;
  openExistingByEdition: (edition: CatalogEdition) => Promise<void>;
  cancel: () => void;
}

/** Conversation controller: interprets intents and invokes only predefined operations. */
export function useLibrarian({
  books,
  onAdoptBook,
  onDeleteBook,
  onOpenBook,
  onBookShelved,
}: UseLibrarianOptions): UseLibrarianResult {
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    makeMessage('librarian', greetingText(books.length)),
  ]);
  const [phase, setPhase] = useState<ConversationPhase>('idle');
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingEdition, setPendingEdition] = useState<CatalogEdition | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Book | null>(null);
  const [moodPulse, setMoodPulse] = useState<LibrarianMood | null>('greeting');

  const generation = useRef(0);
  const phaseRef = useRef<ConversationPhase>(phase);
  const pendingEditionRef = useRef<CatalogEdition | null>(null);
  const pendingDeleteRef = useRef<Book | null>(null);
  const pulseTimer = useRef<number | null>(null);

  const setConversationPhase = useCallback((next: ConversationPhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const pulseMood = useCallback((mood: LibrarianMood, durationMs = 1600) => {
    if (pulseTimer.current !== null) window.clearTimeout(pulseTimer.current);
    setMoodPulse(mood);
    pulseTimer.current = window.setTimeout(() => {
      pulseTimer.current = null;
      setMoodPulse(null);
    }, durationMs);
  }, []);

  useEffect(() => () => {
    if (pulseTimer.current !== null) window.clearTimeout(pulseTimer.current);
  }, []);

  const say = useCallback((text: string, extra: Parameters<typeof makeMessage>[2] = {}) => {
    setMessages((current) => [...current, makeMessage('librarian', text, extra)]);
  }, []);

  // Greet once when the desk opens; ignore later collection updates.
  useEffect(() => {
    generation.current += 1;
    setMessages([makeMessage('librarian', greetingText(books.length))]);
    setConversationPhase('idle');
    setIsBusy(false);
    setError(null);
    setPendingEdition(null);
    setPendingDelete(null);
    pulseMood('greeting', 1800);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cancel = useCallback(() => {
    generation.current += 1;
    if (pulseTimer.current !== null) window.clearTimeout(pulseTimer.current);
    pulseTimer.current = null;
    setMoodPulse(null);
    setIsBusy(false);
    setError(null);
    setPendingEdition(null);
    setPendingDelete(null);
    pendingEditionRef.current = null;
    pendingDeleteRef.current = null;
    const previous = phaseRef.current;
    setConversationPhase('idle');
    say(cancelText(previous));
  }, [say, setConversationPhase]);

  const showError = useCallback(
    (message: string, retryQuery?: string) => {
      setConversationPhase('error');
      setError(message);
      say(message, { kind: 'error', retryQuery });
    },
    [say, setConversationPhase],
  );

  const showDuplicate = useCallback(
    (existing: Book) => {
      setPendingEdition(null);
      pendingEditionRef.current = null;
      setConversationPhase('idle');
      say(`“${existing.title}” is already on your ${existing.reading_status} shelf. Shall I open its entry instead?`, {
        kind: 'duplicate',
        book: existing,
      });
    },
    [say, setConversationPhase],
  );

  const runSearch = useCallback(
    async (query: string) => {
      const ticket = ++generation.current;
      setPendingEdition(null);
      pendingEditionRef.current = null;
      setIsBusy(true);
      setError(null);
      setConversationPhase('searching');
      try {
        const response = await librarianOperations.searchCatalogues(query);
        if (ticket !== generation.current) return;
        setIsBusy(false);
        if (response.editions.length === 0) {
          setConversationPhase('idle');
          say(editionsText(response), { kind: 'error', retryQuery: query });
          return;
        }
        setConversationPhase('editions');
        say(editionsText(response), { kind: 'editions', editions: response.editions });
      } catch (reason) {
        if (ticket !== generation.current) return;
        setIsBusy(false);
        showError(describeError(reason), query);
      }
    },
    [say, setConversationPhase, showError],
  );

  const runDeleteLookup = useCallback(
    async (query: string) => {
      const ticket = ++generation.current;
      setPendingDelete(null);
      pendingDeleteRef.current = null;
      setIsBusy(true);
      setError(null);
      try {
        const matches = await librarianOperations.findLocalBooks(query);
        if (ticket !== generation.current) return;
        setIsBusy(false);
        if (matches.length === 0) {
          setConversationPhase('idle');
          say(`I could not find “${query}” anywhere in your library, so nothing has been changed.`, {
            kind: 'error',
            retryQuery: query,
          });
          return;
        }
        if (matches.length === 1) {
          setPendingDelete(matches[0]);
          pendingDeleteRef.current = matches[0];
          setConversationPhase('confirm_delete');
          say(confirmDeleteText(matches[0]), { kind: 'confirm_delete', book: matches[0] });
          return;
        }
        setConversationPhase('choosing_delete_match');
        say(`I found ${matches.length} books that could be “${query}”. Which one did you mean?`, {
          kind: 'local_books',
          books: matches,
          action: 'delete',
        });
      } catch (reason) {
        if (ticket !== generation.current) return;
        setIsBusy(false);
        showError(describeError(reason), query);
      }
    },
    [say, setConversationPhase, showError],
  );

  const runShowLocal = useCallback(
    async (query: string | null) => {
      const ticket = ++generation.current;
      setIsBusy(true);
      setError(null);
      try {
        const matches = query
          ? await librarianOperations.findLocalBooks(query)
          : (await librarianOperations.listBooks()).slice(0, 1);
        if (ticket !== generation.current) return;
        setIsBusy(false);
        if (matches.length === 0) {
          setConversationPhase('idle');
          say(`I do not see “${query}” on your shelves yet. Would you like me to look for it in the catalogues?`, {
            kind: 'error',
            retryQuery: query ?? undefined,
          });
          return;
        }
        setConversationPhase('idle');
        if (matches.length === 1) {
          say(`Here is “${matches[0].title}” from your collection:`, {
            kind: 'local_books',
            books: matches,
            action: 'open',
          });
        } else {
          say(`I found ${matches.length} books on your shelves matching “${query}”. Which one would you like to open?`, {
            kind: 'local_books',
            books: matches,
            action: 'open',
          });
        }
      } catch (reason) {
        if (ticket !== generation.current) return;
        setIsBusy(false);
        showError(describeError(reason), query ?? undefined);
      }
    },
    [say, setConversationPhase, showError],
  );

  const confirmAdd = useCallback(async () => {
    const edition = pendingEditionRef.current;
    if (!edition || isBusy) return;
    const existingDuplicate =
      books.find(
        (book) =>
          (book.source_provider === edition.provider && book.source_id === edition.external_id) ||
          (edition.isbn !== null && book.isbn === edition.isbn),
      ) ?? null;
    if (existingDuplicate) {
      showDuplicate(existingDuplicate);
      return;
    }
    const ticket = ++generation.current;
    setIsBusy(true);
    setError(null);
    try {
      const created = await librarianOperations.importEdition(edition);
      if (ticket !== generation.current) return;
      onAdoptBook(created);
      setPendingEdition(null);
      pendingEditionRef.current = null;
      setIsBusy(false);
      setConversationPhase('idle');
      say(`“${created.title}” is now on the Unread shelf with its cover and catalogue details.`, {
        kind: 'text',
      });
      pulseMood('happy', 1800);
      onBookShelved?.(created);
    } catch (reason) {
      if (ticket !== generation.current) return;
      setIsBusy(false);
      if (reason instanceof ApiError && reason.status === 409) {
        const duplicate = (reason.payload as Partial<DuplicateBookErrorBody> | undefined)?.duplicate;
        if (duplicate) {
          showDuplicate(duplicate);
          return;
        }
      }
      showError(describeError(reason));
    }
  }, [books, isBusy, onAdoptBook, onBookShelved, pulseMood, say, setConversationPhase, showDuplicate, showError]);

  const confirmDelete = useCallback(async () => {
    const target = pendingDeleteRef.current;
    if (!target || isBusy) return;
    const ticket = ++generation.current;
    setIsBusy(true);
    setError(null);
    try {
      await onDeleteBook(target.id);
      if (ticket !== generation.current) return;
      setPendingDelete(null);
      pendingDeleteRef.current = null;
      setIsBusy(false);
      setConversationPhase('idle');
      say(`“${target.title}” has been removed from the library.`);
      pulseMood('happy', 1400);
    } catch (reason) {
      if (ticket !== generation.current) return;
      setIsBusy(false);
      if (reason instanceof ApiError && reason.status === 409) {
        const summary = (reason.payload as { notebook_summary?: { entries: number; attachments: number } })
          ?.notebook_summary;
        showError(
          summary
            ? `“${target.title}” has a notebook with ${summary.entries} ${
                summary.entries === 1 ? 'entry' : 'entries'
              } and ${summary.attachments} ${summary.attachments === 1 ? 'file' : 'files'}. Open the book and use “Remove from library” to confirm deleting its notebook too.`
            : describeError(reason),
        );
      } else {
        showError(describeError(reason));
      }
    }
  }, [isBusy, onDeleteBook, pulseMood, say, setConversationPhase, showError]);

  const selectEdition = useCallback(
    (edition: CatalogEdition) => {
      if (isBusy) return;
      if (edition.already_in_library && edition.existing_book_id) {
        const existing = books.find((book) => book.id === edition.existing_book_id);
        if (existing) {
          showDuplicate(existing);
          return;
        }
      }
      setPendingEdition(edition);
      pendingEditionRef.current = edition;
      setConversationPhase('confirm_add');
      say(confirmAddText(edition), { kind: 'confirm_edition', edition });
    },
    [books, isBusy, say, setConversationPhase, showDuplicate],
  );

  const chooseDeleteBook = useCallback(
    (book: Book) => {
      if (isBusy) return;
      setPendingDelete(book);
      pendingDeleteRef.current = book;
      setConversationPhase('confirm_delete');
      say(confirmDeleteText(book), { kind: 'confirm_delete', book });
    },
    [isBusy, say, setConversationPhase],
  );

  const openExisting = useCallback(
    (book: Book) => {
      setConversationPhase('idle');
      onOpenBook(book);
    },
    [onOpenBook, setConversationPhase],
  );

  const openExistingByEdition = useCallback(
    async (edition: CatalogEdition) => {
      const id = edition.existing_book_id;
      if (!id) return;
      const local = books.find((book) => book.id === id);
      const found = local ?? (await librarianOperations.getBook(id).catch(() => null));
      if (found) openExisting(found);
      else showError('That book is no longer on your shelves.');
    },
    [books, openExisting, showError],
  );

  const submit = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || isBusy) return;
      setError(null);
      setMessages((current) => [...current, makeMessage('user', trimmed)]);
      const intent = parseIntent(trimmed);
      const currentPhase = phaseRef.current;

      if (intent.kind === 'cancel') {
        cancel();
        return;
      }
      // While waiting for a title, a bare title belongs to the operation in progress.
      if (
        (currentPhase === 'awaiting_delete_query' || currentPhase === 'awaiting_add_query') &&
        intent.kind !== 'help' &&
        intent.kind !== 'greet' &&
        intent.kind !== 'show_local'
      ) {
        if (currentPhase === 'awaiting_delete_query') {
          await runDeleteLookup(intent.kind === 'delete' && intent.query ? intent.query : trimmed);
        } else {
          await runSearch(intent.kind === 'search' ? intent.query : trimmed);
        }
        return;
      }
      if (currentPhase === 'confirm_add' && intent.kind === 'confirm') {
        await confirmAdd();
        return;
      }
      if ((currentPhase === 'confirm_delete' || currentPhase === 'choosing_delete_match') && intent.kind === 'confirm') {
        if (pendingDeleteRef.current) await confirmDelete();
        else say('Please choose which book you would like to remove.');
        return;
      }
      if (currentPhase === 'confirm_add' || currentPhase === 'editions') {
        // Allow a new search or a fresh request while editions are on screen.
        if (intent.kind !== 'search' && intent.kind !== 'add' && intent.kind !== 'show_local' && intent.kind !== 'delete') {
          say('Please choose an edition above, or say “Cancel” to start over.');
          return;
        }
      }

      switch (intent.kind) {
        case 'greet':
          setConversationPhase('idle');
          say(greetingText(books.length));
          return;
        case 'help':
          setConversationPhase('idle');
          say(HELP_TEXT);
          return;
        case 'add':
          setConversationPhase('awaiting_add_query');
          say('Certainly. What title shall I look for? If you know the author as well, include both.');
          return;
        case 'search':
          await runSearch(intent.query);
          return;
        case 'delete':
          if (intent.query === null) {
            setConversationPhase('awaiting_delete_query');
            say('Which book would you like me to remove? Give me the title, or part of it.');
          } else {
            await runDeleteLookup(intent.query);
          }
          return;
        case 'show_local':
          await runShowLocal(intent.query);
          return;
        case 'confirm':
          say('Please choose one of the options above, or tell me what you would like to do.');
          return;
        default:
          say('I am afraid I did not quite follow. I can find a book, show one you already have, or remove one with your confirmation.');
      }
    },
    [
      books.length,
      cancel,
      confirmAdd,
      confirmDelete,
      isBusy,
      runDeleteLookup,
      runSearch,
      runShowLocal,
      say,
      setConversationPhase,
    ],
  );

  return {
    messages,
    phase,
    mood: moodPulse ?? moodForPhase(phase, isBusy),
    isBusy,
    error,
    submit,
    selectEdition,
    selectDeleteBook: chooseDeleteBook,
    confirmAdd,
    confirmDelete,
    openExisting,
    openExistingByEdition,
    cancel,
  };
}
