import { useCallback, useEffect, useState } from 'react';
import { booksApi } from '../services/booksApi';
import { describeError } from '../services/httpClient';
import type { Book, BookInput, ReadingStatus } from '../types/book';

export type LibraryPhase = 'loading' | 'ready' | 'error';

export interface UseBooksResult {
  books: Book[];
  phase: LibraryPhase;
  errorMessage: string | null;
  reload: () => void;
  createBook: (input: BookInput) => Promise<Book>;
  /** Adds a book returned by a validated backend import without posting it again. */
  adoptBook: (book: Book) => void;
  updateBook: (id: string, input: BookInput) => Promise<Book>;
  changeStatus: (id: string, status: ReadingStatus) => Promise<Book>;
  deleteBook: (id: string, confirmNotebookDeletion?: boolean) => Promise<void>;
}

/**
 * Owns the collection. Books are always read from the API; local state is
 * only updated with what the server returns, never ahead of it.
 */
export function useBooks(): UseBooksResult {
  const [books, setBooks] = useState<Book[]>([]);
  const [phase, setPhase] = useState<LibraryPhase>('loading');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    booksApi.list().then(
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
  }, [attempt]);

  const reload = useCallback(() => {
    setPhase('loading');
    setErrorMessage(null);
    setAttempt((current) => current + 1);
  }, []);

  const createBook = useCallback(async (input: BookInput) => {
    const book = await booksApi.create(input);
    setBooks((current) => [...current, book]);
    return book;
  }, []);

  const adoptBook = useCallback((book: Book) => {
    setBooks((current) => (current.some((item) => item.id === book.id) ? current : [...current, book]));
  }, []);

  const replaceBook = useCallback((book: Book) => {
    setBooks((current) => current.map((item) => (item.id === book.id ? book : item)));
    return book;
  }, []);

  const updateBook = useCallback(
    async (id: string, input: BookInput) => replaceBook(await booksApi.update(id, input)),
    [replaceBook],
  );

  const changeStatus = useCallback(
    async (id: string, status: ReadingStatus) => replaceBook(await booksApi.updateStatus(id, status)),
    [replaceBook],
  );

  const deleteBook = useCallback(async (id: string, confirmNotebookDeletion = false) => {
    await booksApi.remove(id, confirmNotebookDeletion);
    setBooks((current) => current.filter((item) => item.id !== id));
  }, []);

  return { books, phase, errorMessage, reload, createBook, adoptBook, updateBook, changeStatus, deleteBook };
}
