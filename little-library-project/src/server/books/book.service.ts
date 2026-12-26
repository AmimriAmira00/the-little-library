import {
  isBlank,
  isReadingStatus,
  validateBookInput,
  validateReadingStatusInput,
  VALIDATION_MESSAGES,
} from '@frontend/features/books/bookValidation';
import type { Book, BookInput, BookListResponse, ReadingStatus } from '@frontend/types/book';
import { coverService } from '@/server/covers/cover.service';
import { NotFoundError, ValidationError } from '@/server/http/errors';
import { isUuid } from '@/server/http/route';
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

  async remove(id: string): Promise<void> {
    const row = await bookRepository.remove(parseBookId(id));
    if (!row) throw new NotFoundError();
    await coverService.removeIfUnused(row.coverImageUrl);
  },
};
