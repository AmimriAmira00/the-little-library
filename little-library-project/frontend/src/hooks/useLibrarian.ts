import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { describeOutcome, executeToolProposal, type ToolOutcome, type ToolServices } from '../features/librarian/toolExecutor';
import { intentToProposal } from '../features/librarian/toolProposals';
import { assistantApi } from '../services/assistantApi';
import { ApiError, describeError } from '../services/httpClient';
import { librarianOperations } from '../services/librarianApi';
import { searchApi } from '../services/searchApi';
import type { AiInterpretResponse, PersonalPreferences } from '../types/ai';
import type { Book } from '../types/book';
import type { CatalogEdition, DuplicateBookErrorBody } from '../types/catalog';

const HELP_TEXT =
  'I can find books in the Google Books and Open Library catalogues, show you an edition before shelving it, ' +
  'point out a book you already own, remove a book with your confirmation, show what you are currently reading, ' +
  'search your notes, quotes and code snippets, suggest related reading from your collection, or help organise your shelves. ' +
  'Try “Find The Picture of Dorian Gray”, “What am I currently reading?”, “Find notes about memory”, ' +
  '“Recommend something for me” or “I want to delete a book”. You may say “Cancel” at any time.';

export interface UseLibrarianOptions {
  books: Book[];
  onAdoptBook: (book: Book) => void;
  onDeleteBook: (id: string) => Promise<void>;
  onOpenBook: (book: Book) => void;
  onBookShelved?: (book: Book) => void;
  personalization?: PersonalPreferences | null;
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
  personalization,
}: UseLibrarianOptions): UseLibrarianResult {
  const greeting = personalization?.librarian_greeting?.trim() || greetingText(books.length);
  const [messages, setMessages] = useState<ChatMessage[]>(() => [makeMessage('librarian', greeting)]);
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

  const toolServices = useMemo<ToolServices>(
    () => ({
      listBooks: () => librarianOperations.listBooks(),
      searchCatalogues: (query) => librarianOperations.searchCatalogues(query),
      findLocalBooks: (query) => librarianOperations.findLocalBooks(query),
      unifiedSearch: async (query) => (await searchApi(query)).results,
      recommendations: async (bookId) => (await assistantApi.recommendations(bookId)).items,
      suggestCategories: async (query) => (await assistantApi.suggestCategories(query)).items,
      organize: async () => (await assistantApi.organize()).suggestions,
    }),
    [],
  );

  // Greet once when the desk opens; ignore later collection updates.
  useEffect(() => {
    generation.current += 1;
    setMessages([makeMessage('librarian', greeting)]);
    setConversationPhase('idle');
    setIsBusy(false);
    setError(null);
    setPendingEdition(null);
    setPendingDelete(null);
    pulseMood('greeting', 1800);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Personal greeting arrives asynchronously from preferences; show it if the desk is still untouched.
  useEffect(() => {
    setMessages((current) =>
      current.length === 1 && current[0].role === 'librarian'
        ? [makeMessage('librarian', greeting)]
        : current,
    );
  }, [greeting]);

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

  /** Renders a read-only tool outcome as safe conversation messages. Never mutates data. */
  const handleOutcome = useCallback(
    (outcome: ToolOutcome, interpretation?: AiInterpretResponse | null) => {
      const source = interpretation?.source ?? 'builtin';
      const aiReply = interpretation?.source === 'ai' ? interpretation.reply.trim() : '';
      const line = aiReply ? `${aiReply} ${describeOutcome(outcome)}` : describeOutcome(outcome);

      switch (outcome.kind) {
        case 'editions': {
          if (outcome.response.editions.length === 0) {
            setConversationPhase('idle');
            say(line, { kind: 'error', retryQuery: outcome.query, source });
            return;
          }
          setConversationPhase('editions');
          say(line, {
            kind: 'editions',
            editions: outcome.response.editions,
            source,
            ...(outcome.response.warnings.length ? {} : {}),
          });
          if (outcome.localMatches.length > 0) {
            say(`You also already own ${outcome.localMatches.length} related ${outcome.localMatches.length === 1 ? 'book' : 'books'}:`, {
              kind: 'local_books',
              books: outcome.localMatches,
              action: 'open',
            });
          }
          return;
        }
        case 'local_books': {
          if (outcome.action === 'delete') {
            if (outcome.books.length === 0) {
              setConversationPhase('idle');
              say(line, { kind: 'error', retryQuery: outcome.query || undefined, source });
              return;
            }
            if (outcome.books.length === 1) {
              setPendingDelete(outcome.books[0]);
              pendingDeleteRef.current = outcome.books[0];
              setConversationPhase('confirm_delete');
              say(confirmDeleteText(outcome.books[0]), {
                kind: 'confirm_delete',
                book: outcome.books[0],
                source,
              });
              return;
            }
            setConversationPhase('choosing_delete_match');
            say(
              `${line} ${outcome.books.length} books match “${outcome.query}”. Which one did you mean?`,
              { kind: 'local_books', books: outcome.books, action: 'delete', source },
            );
            return;
          }
          setConversationPhase('idle');
          if (outcome.books.length === 0) {
            say(line, { kind: 'error', retryQuery: outcome.query || undefined, source });
            return;
          }
          say(line, { kind: 'local_books', books: outcome.books, action: 'open', source });
          return;
        }
        case 'currently_reading':
          setConversationPhase('idle');
          say(line, {
            kind: outcome.books.length ? 'local_books' : 'text',
            books: outcome.books,
            action: 'open',
            source,
          });
          return;
        case 'notes':
          setConversationPhase('idle');
          say(line, { kind: outcome.results.length ? 'search_results' : 'text', searchResults: outcome.results, source });
          return;
        case 'recommendations':
          setConversationPhase('idle');
          say(line, {
            kind: outcome.items.length ? 'recommendations' : 'text',
            recommendations: outcome.items,
            recommendationLabel: 'Suggestion based on your collection — not a catalogue record.',
            source,
          });
          return;
        case 'categories':
          setConversationPhase('idle');
          say(line, { kind: outcome.items.length ? 'categories' : 'text', categoryItems: outcome.items, source });
          return;
        case 'organize':
          setConversationPhase('idle');
          say(line, {
            kind: outcome.suggestions.length ? 'organize' : 'text',
            organizeSuggestions: outcome.suggestions,
            source,
          });
          return;
        case 'message':
          setConversationPhase('idle');
          say(line, { kind: 'text', source });
          return;
      }
    },
    [say, setConversationPhase],
  );

  const runTool = useCallback(
    async (proposal: ReturnType<typeof intentToProposal>, interpretation?: AiInterpretResponse | null) => {
      const ticket = ++generation.current;
      setIsBusy(true);
      setError(null);
      setConversationPhase('searching');
      try {
        const outcome = await executeToolProposal(proposal, toolServices);
        if (ticket !== generation.current) return;
        setIsBusy(false);
        handleOutcome(outcome, interpretation);
      } catch (reason) {
        if (ticket !== generation.current) return;
        setIsBusy(false);
        showError(describeError(reason));
      }
    },
    [handleOutcome, setConversationPhase, showError, toolServices],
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
      const isV7Intent = ['currently_reading', 'notes', 'recommend', 'related', 'organize', 'categories'].includes(
        intent.kind,
      );
      if (currentPhase === 'confirm_add' || currentPhase === 'editions') {
        // Allow a new search or a fresh request while editions are on screen.
        if (
          intent.kind !== 'search' &&
          intent.kind !== 'add' &&
          intent.kind !== 'show_local' &&
          intent.kind !== 'delete' &&
          !isV7Intent
        ) {
          say('Please choose an edition above, or say “Cancel” to start over.');
          return;
        }
      }

      // Optional AI interpretation sits above the deterministic rules; it can only
      // propose whitelisted read-only tools and never performs data access itself.
      if (personalization?.ai_enabled && !['greet', 'help', 'add', 'confirm'].includes(intent.kind)) {
        let interpretation: AiInterpretResponse | null = null;
        try {
          interpretation = await assistantApi.interpret(trimmed);
        } catch {
          interpretation = null;
        }
        if (interpretation?.tool) {
          await runTool(interpretation.tool, interpretation);
          return;
        }
      }

      if (isV7Intent) {
        await runTool(intentToProposal(intent, trimmed));
        return;
      }

      switch (intent.kind) {
        case 'greet':
          setConversationPhase('idle');
          say(greeting);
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
          say('I am afraid I did not quite follow. I can find a book, show one you already have, search your notes, or remove one with your confirmation.');
      }
    },
    [
      books.length,
      cancel,
      confirmAdd,
      confirmDelete,
      greeting,
      isBusy,
      personalization?.ai_enabled,
      runDeleteLookup,
      runSearch,
      runShowLocal,
      runTool,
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
