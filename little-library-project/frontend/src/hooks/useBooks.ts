import { useCallback, useEffect, useState } from 'react';
import { booksApi, type BookQueryParams } from '../services/booksApi';
import { describeError } from '../services/httpClient';
import type { Book, BookInput, ReadingStatus } from '../types/book';
import type { CategoryOption, ProgressInput, StampInput, TagOption } from '../types/reading';

export type LibraryPhase = 'loading' | 'ready' | 'error';

export interface UseBooksResult {
  books: Book[];
  categories: CategoryOption[];
  tags: TagOption[];
  phase: LibraryPhase;
  errorMessage: string | null;
  reload: () => void;
  createBook: (input: BookInput) => Promise<Book>;
  /** Adds a book returned by a validated backend import without posting it again. */
  adoptBook: (book: Book) => void;
  updateBook: (id: string, input: BookInput) => Promise<Book>;
  changeStatus: (id: string, status: ReadingStatus) => Promise<Book>;
  updateProgress: (id: string, progress: ProgressInput) => Promise<Book>;
  addStamp: (id: string, stamp: StampInput) => Promise<Book>;
  refreshBook: (id: string) => Promise<Book>;
  createCategory: (name: string) => Promise<CategoryOption>;
  createTag: (name: string) => Promise<TagOption>;
  deleteBook: (id: string, confirmNotebookDeletion?: boolean) => Promise<void>;
}

/**
 * Owns the collection. Books are always read from the API; local state is
 * only updated with what the server returns, never ahead of it.
 */
export function useBooks(query: BookQueryParams = {}): UseBooksResult {
  const [books, setBooks] = useState<Book[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [tags, setTags] = useState<TagOption[]>([]);
  const [phase, setPhase] = useState<LibraryPhase>('loading');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const queryKey = JSON.stringify(query);

  useEffect(() => {
    let cancelled = false;
    const params = JSON.parse(queryKey) as BookQueryParams;
    booksApi.list(params).then(
      (response) => {
        if (cancelled) return;
        setBooks(response.items);
        setPhase('ready');
      },
      (error: unknown) => {
        if (cancelled) return;
        setErrorMessage(describeError(error));
        setPhase('error');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [attempt, queryKey]);

  // Vocabulary is optional decoration for editing; a failure never blocks the shelves.
  const loadVocabulary = useCallback(async () => {
    try {
      const [categoryResponse, tagResponse] = await Promise.all([booksApi.listCategories(), booksApi.listTags()]);
      setCategories(categoryResponse.items);
      setTags(tagResponse.items);
    } catch {
      // Keep the last known vocabulary (or an empty one) when the endpoints are unavailable.
    }
  }, []);

  useEffect(() => {
    void loadVocabulary();
  }, [loadVocabulary, attempt]);

  const reload = useCallback(() => {
    setPhase('loading');
    setErrorMessage(null);
    setAttempt((current) => current + 1);
  }, []);

  const createBook = useCallback(async (input: BookInput) => {
    const book = await booksApi.create(input);
    setBooks((current) => (current.some((item) => item.id === book.id) ? current : [...current, book]));
    void loadVocabulary();
    return book;
  }, [loadVocabulary]);

  const adoptBook = useCallback((book: Book) => {
    setBooks((current) => (current.some((item) => item.id === book.id) ? current : [...current, book]));
  }, []);

  const replaceBook = useCallback((book: Book) => {
    setBooks((current) => current.map((item) => (item.id === book.id ? book : item)));
    return book;
  }, []);

  const updateBook = useCallback(
    async (id: string, input: BookInput) => {
      const updated = await booksApi.update(id, input);
      void loadVocabulary();
      return replaceBook(updated);
    },
    [loadVocabulary, replaceBook],
  );

  const changeStatus = useCallback(
    async (id: string, status: ReadingStatus) => replaceBook(await booksApi.updateStatus(id, status)),
    [replaceBook],
  );

  const updateProgress = useCallback(
    async (id: string, progress: ProgressInput) => replaceBook(await booksApi.updateProgress(id, progress)),
    [replaceBook],
  );

  const addStamp = useCallback(
    async (id: string, stamp: StampInput) => {
      await booksApi.addStamp(id, stamp);
      return replaceBook(await booksApi.get(id));
    },
    [replaceBook],
  );

  const refreshBook = useCallback(async (id: string) => replaceBook(await booksApi.get(id)), [replaceBook]);

  const createCategory = useCallback(
    async (name: string) => {
      const created = await booksApi.createCategory(name);
      setCategories((current) => (current.some((item) => item.name === created.name) ? current : [...current, created]));
      return created;
    },
    [],
  );

  const createTag = useCallback(
    async (name: string) => {
      const created = await booksApi.createTag(name);
      setTags((current) => (current.some((item) => item.name === created.name) ? current : [...current, created]));
      return created;
    },
    [],
  );

  const deleteBook = useCallback(async (id: string, confirmNotebookDeletion = false) => {
    await booksApi.remove(id, confirmNotebookDeletion);
    setBooks((current) => current.filter((item) => item.id !== id));
  }, []);

  return {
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
    createCategory,
    createTag,
    deleteBook,
  };
}
