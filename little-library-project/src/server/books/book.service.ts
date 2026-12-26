import { identityKey } from '@/server/catalog/catalogNormalization';
import {
  isBlank,
  isReadingStatus,
  validateBookInput,
  validateReadingStatusInput,
  VALIDATION_MESSAGES,
} from '@frontend/features/books/bookValidation';
import type { Book, BookInput, BookListResponse, ReadingStatus } from '@frontend/types/book';
import { coverService } from '@/server/covers/cover.service';
import { NotFoundError, NotebookDeletionRequiredError, ValidationError } from '@/server/http/errors';
import { isUuid } from '@/server/http/route';
import { notebookRepository } from '@/server/notebook/notebook.repository';
import { attachmentStorage } from '@/server/storage/storage';
import { bookRepository, type BookRow, type BookValues } from './book.repository';

function toBook(row: BookRow): Book {
  return {
    id: row.id,
    title: row.title,
    subtitle: row.subtitle,
    author: row.author,
    description: row.description,
    cover_image_url: row.coverImageUrl,
    isbn: row.isbn,
    publisher: row.publisher,
    publication_date: row.publicationDate,
    language: row.language,
    genre: row.genre,
    source_provider: row.sourceProvider,
    source_id: row.sourceId,
    source_url: row.sourceUrl,
    categories: row.categories,
    reading_status: row.readingStatus as ReadingStatus,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

function toValues(input: BookInput): BookValues {
  return {
    title: input.title,
    subtitle: input.subtitle,
    author: input.author,
    description: input.description,
    coverImageUrl: input.cover_image_url,
    isbn: input.isbn,
    publisher: input.publisher,
    publicationDate: input.publication_date,
    language: input.language,
    genre: input.genre,
    sourceProvider: input.source_provider,
    sourceId: input.source_id,
    sourceUrl: input.source_url,
    categories: input.categories,
    readingStatus: input.reading_status,
  };
}

function parseBookId(id: string): string {
  if (!isUuid(id)) {
    throw new ValidationError([{ field: 'book_id', message: 'The book identifier is not valid.' }]);
  }
  return id;
}

function parseBookInput(payload: unknown): BookInput {
  const result = validateBookInput(payload);
  if (!result.ok) throw new ValidationError(result.errors);
  return result.value;
}

/** Business logic for the catalogue. Route handlers call this; it calls the repository. */
export const bookService = {
  async list(filter: { status?: string | null } = {}): Promise<BookListResponse> {
    let status: ReadingStatus | undefined;
    if (!isBlank(filter.status)) {
      if (!isReadingStatus(filter.status)) {
        throw new ValidationError([{ field: 'status', message: VALIDATION_MESSAGES.readingStatus }]);
      }
      status = filter.status;
    }
    const rows = await bookRepository.list(status);
    return { items: rows.map(toBook), total: rows.length };
  },

  /** Rank local books by title/author/category matches for the librarian. */
  async search(query: string, limit: number = 12): Promise<Book[]> {
    const needle = identityKey(query);
    if (!needle) return [];
    const rows = (await bookRepository.list()).map(toBook);
    const scored = rows
      .map((book) => {
        const title = identityKey(book.title);
        const author = identityKey(book.author);
        let score = 0;
        if (title.includes(needle)) score += 3;
        if (title.startsWith(needle)) score += 2;
        if (author.includes(needle)) score += 1;
        if ((book.categories ?? []).some((category) => identityKey(category).includes(needle))) score += 1;
        return { score, book };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || a.book.title.localeCompare(b.book.title));
    return scored.slice(0, Math.max(1, Math.min(limit, 30))).map((item) => item.book);
  },

  async get(id: string): Promise<Book> {
    const row = await bookRepository.findById(parseBookId(id));
    if (!row) throw new NotFoundError();
    return toBook(row);
  },

  async create(payload: unknown): Promise<Book> {
    const input = parseBookInput(payload);
    return toBook(await bookRepository.insert(toValues(input)));
  },

  /** Full update. A missing reading status keeps the book on its current shelf. */
  async update(id: string, payload: unknown): Promise<Book> {
    const bookId = parseBookId(id);
    const existing = await bookRepository.findById(bookId);
    if (!existing) throw new NotFoundError();

    const isObject = typeof payload === 'object' && payload !== null && !Array.isArray(payload);
    const merged =
      isObject && isBlank((payload as Record<string, unknown>).reading_status)
        ? { ...(payload as Record<string, unknown>), reading_status: existing.readingStatus }
        : payload;

    const row = await bookRepository.update(bookId, toValues(parseBookInput(merged)));
    if (!row) throw new NotFoundError();
    if (existing.coverImageUrl !== row.coverImageUrl) {
      await coverService.removeIfUnused(existing.coverImageUrl);
    }
    return toBook(row);
  },

  async changeStatus(id: string, payload: unknown): Promise<Book> {
    const bookId = parseBookId(id);
    const result = validateReadingStatusInput(payload);
    if (!result.ok) throw new ValidationError(result.errors);
    const row = await bookRepository.update(bookId, { readingStatus: result.value });
    if (!row) throw new NotFoundError();
    return toBook(row);
  },

  async remove(id: string, confirmNotebookDeletion = false): Promise<void> {
    const bookId = parseBookId(id);
    const existing = await bookRepository.findById(bookId);
    if (!existing) throw new NotFoundError();
    const summary = await notebookRepository.summary(bookId);
    if (summary.entries > 0 && !confirmNotebookDeletion) {
      throw new NotebookDeletionRequiredError(summary.entries, summary.attachments);
    }
    // Collect storage keys before the database cascades the notebook rows.
    const keys = (await notebookRepository.attachmentsForBook(bookId)).map((item) => item.storageKey);
    const row = await bookRepository.remove(bookId);
    if (!row) throw new NotFoundError();
    await coverService.removeIfUnused(row.coverImageUrl);
    for (const key of keys) {
      try {
        await attachmentStorage.delete(key);
      } catch (error) {
        console.error(`[notebook] Could not remove attachment file ${key}`, error);
      }
    }
  },
};
