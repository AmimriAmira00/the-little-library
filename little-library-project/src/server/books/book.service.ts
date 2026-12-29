import { identityKey } from '@/server/catalog/catalogNormalization';
import {
  isBlank,
  isReadingStatus,
  validateBookInput,
  validateBookQuery,
  validateProgressInput,
  validateReadingStatusInput,
  validateStampInput,
  validateLabelName,
  VALIDATION_MESSAGES,
} from '@frontend/features/books/bookValidation';
import type { Book, BookInput, BookListResponse, ReadingStatus, StampStyle, StampType } from '@frontend/types/book';
import type {
  CategoryListResponse,
  LibraryStats,
  ProgressInput,
  ReadingEvent,
  ReadingHistoryResponse,
  StampInput,
  TagListResponse,
} from '@frontend/types/reading';
import { coverService } from '@/server/covers/cover.service';
import { NotFoundError, NotebookDeletionRequiredError, ValidationError } from '@/server/http/errors';
import { isUuid } from '@/server/http/route';
import { notebookRepository } from '@/server/notebook/notebook.repository';
import { attachmentStorage } from '@/server/storage/storage';
import {
  bookRepository,
  categoryRepository,
  eventRepository,
  stampRepository,
  tagRepository,
  type BookRow,
  type BookValues,
  type StampRow,
} from './book.repository';

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function toStamp(row: StampRow) {
  return {
    id: row.id,
    book_id: row.bookId,
    stamp_type: row.stampType as StampType,
    label: row.label,
    stamp_date: row.stampDate,
    style: row.style as StampStyle,
    created_at: row.createdAt.toISOString(),
  };
}

async function attachRelations(rows: BookRow[]): Promise<Book[]> {
  const ids = rows.map((r) => r.id);
  const stamps = await stampRepository.listForBooks(ids);
  const stampsByBook = new Map<string, ReturnType<typeof toStamp>[]>();
  for (const s of stamps) {
    const list = stampsByBook.get(s.bookId) ?? [];
    list.push(toStamp(s));
    stampsByBook.set(s.bookId, list);
  }
  // tags per book (small N; simple loop is fine)
  const result: Book[] = [];
  for (const row of rows) {
    const bookTags = await tagRepository.getForBook(row.id);
    result.push({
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
      tags: bookTags.map((t) => t.name),
      reading_status: row.readingStatus as ReadingStatus,
      current_page: row.currentPage ?? null,
      total_pages: row.totalPages ?? null,
      reading_percentage: row.readingPercentage ?? null,
      reading_start_date: row.readingStartDate ?? null,
      last_reading_date: row.lastReadingDate ?? null,
      completion_date: row.completionDate ?? null,
      stamps: stampsByBook.get(row.id) ?? [],
      created_at: row.createdAt.toISOString(),
      updated_at: row.updatedAt.toISOString(),
      revision: row.revision,
    });
  }
  return result;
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
    currentPage: input.current_page,
    totalPages: input.total_pages,
    readingPercentage: input.reading_percentage,
    readingStartDate: input.reading_start_date,
    lastReadingDate: input.last_reading_date,
    completionDate: input.completion_date,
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

async function syncVocabulary(input: BookInput) {
  await categoryRepository.ensurePresets();
  await categoryRepository.ensureNames(input.categories ?? []);
  // tags created on demand when setting book tags
}

async function recordStatusSideEffects(bookId: string, from: ReadingStatus, to: ReadingStatus, when: string) {
  if (from === to) return;
  await eventRepository.add({
    bookId,
    eventType: 'status_changed',
    fromStatus: from,
    toStatus: to,
    detail: `Status changed from ${from} to ${to}`,
    eventDate: when,
  });
  if (to === 'reading') {
    await eventRepository.add({ bookId, eventType: 'reading_started', toStatus: to, detail: 'Started reading', eventDate: when });
  }
  if (to === 'read') {
    await eventRepository.add({ bookId, eventType: 'completed', toStatus: to, detail: 'Finished reading', eventDate: when });
    await stampRepository.upsert(bookId, { stamp_type: 'finished', label: 'Finished reading', stamp_date: when, style: 'wax' });
  }
  if (to === 'abandoned') {
    await eventRepository.add({ bookId, eventType: 'abandoned', toStatus: to, detail: 'Set aside', eventDate: when });
    await stampRepository.upsert(bookId, { stamp_type: 'abandoned', label: 'Set aside', stamp_date: when, style: 'ink' });
  }
}

export const bookService = {
  async list(filter: { status?: string | null; q?: string | null; category?: string | null; tag?: string | null; sort?: string | null; direction?: string | null } = {}): Promise<BookListResponse> {
    const parsed = validateBookQuery({
      q: filter.q ?? undefined,
      category: filter.category ?? undefined,
      tag: filter.tag ?? undefined,
      status: filter.status ?? undefined,
      sort: filter.sort ?? undefined,
      direction: filter.direction ?? undefined,
    });
    if (!parsed.ok) throw new ValidationError(parsed.errors);
    const rows = await bookRepository.list({
      status: parsed.value.status ?? undefined,
      q: parsed.value.q || undefined,
      category: parsed.value.category ?? undefined,
      tag: parsed.value.tag ?? undefined,
      sort: parsed.value.sort,
      direction: parsed.value.direction,
    });
    const items = await attachRelations(rows);
    return { items, total: items.length };
  },

  async search(query: string, limit: number = 12): Promise<Book[]> {
    const needle = identityKey(query);
    if (!needle) return [];
    const rows = (await bookRepository.list()).map((r) => r);
    const items = await attachRelations(rows);
    const scored = items
      .map((book) => {
        const title = identityKey(book.title);
        const author = identityKey(book.author);
        let score = 0;
        if (title.includes(needle)) score += 3;
        if (title.startsWith(needle)) score += 2;
        if (author.includes(needle)) score += 1;
        if ((book.categories ?? []).some((category) => identityKey(category).includes(needle))) score += 1;
        if ((book.tags ?? []).some((tag) => identityKey(tag).includes(needle))) score += 1;
        return { score, book };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || a.book.title.localeCompare(b.book.title));
    return scored.slice(0, Math.max(1, Math.min(limit, 30))).map((item) => item.book);
  },

  async get(id: string): Promise<Book> {
    const row = await bookRepository.findById(parseBookId(id));
    if (!row) throw new NotFoundError();
    return (await attachRelations([row]))[0];
  },

  async create(payload: unknown): Promise<Book> {
    const input = parseBookInput(payload);
    await syncVocabulary(input);
    const row = await bookRepository.insert(toValues(input));
    await tagRepository.setForBook(row.id, input.tags ?? []);
    const when = today();
    await eventRepository.add({ bookId: row.id, eventType: 'added', toStatus: row.readingStatus as ReadingStatus, detail: 'Added to the collection', eventDate: when });
    await stampRepository.upsert(row.id, { stamp_type: 'added', label: 'Added to the collection', stamp_date: row.createdAt.toISOString().slice(0, 10), style: 'ink' });
    if (row.readingStatus !== 'unread') {
      await recordStatusSideEffects(row.id, 'unread', row.readingStatus as ReadingStatus, when);
    }
    return this.get(row.id);
  },

  async update(id: string, payload: unknown): Promise<Book> {
    const bookId = parseBookId(id);
    const existing = await bookRepository.findById(bookId);
    if (!existing) throw new NotFoundError();
    const isObject = typeof payload === 'object' && payload !== null && !Array.isArray(payload);
    const merged =
      isObject && isBlank((payload as Record<string, unknown>).reading_status)
        ? { ...(payload as Record<string, unknown>), reading_status: existing.readingStatus }
        : payload;
    const input = parseBookInput(merged);
    await syncVocabulary(input);
    const row = await bookRepository.update(bookId, toValues(input));
    if (!row) throw new NotFoundError();
    await tagRepository.setForBook(bookId, input.tags ?? []);
    const from = existing.readingStatus as ReadingStatus;
    const to = row.readingStatus as ReadingStatus;
    if (from !== to) await recordStatusSideEffects(bookId, from, to, today());
    if (existing.coverImageUrl !== row.coverImageUrl) {
      await coverService.removeIfUnused(existing.coverImageUrl);
    }
    return this.get(bookId);
  },

  async changeStatus(id: string, payload: unknown): Promise<Book> {
    const bookId = parseBookId(id);
    const result = validateReadingStatusInput(payload);
    if (!result.ok) throw new ValidationError(result.errors);
    const existing = await bookRepository.findById(bookId);
    if (!existing) throw new NotFoundError();
    const next = result.value;
    const from = existing.readingStatus as ReadingStatus;
    // Only the status changes here: reading dates and page numbers stay as
    // explicitly recorded by the reader, never inferred from a status change.
    const when = today();
    const row = await bookRepository.update(bookId, { readingStatus: next });
    if (!row) throw new NotFoundError();
    await recordStatusSideEffects(bookId, from, next, when);
    return this.get(bookId);
  },

  async updateProgress(id: string, payload: unknown): Promise<Book> {
    const bookId = parseBookId(id);
    const existing = await bookRepository.findById(bookId);
    if (!existing) throw new NotFoundError();
    const result = validateProgressInput(payload);
    if (!result.ok) throw new ValidationError(result.errors);
    const p = result.value as Required<ProgressInput>;
    const row = await bookRepository.update(bookId, {
      currentPage: p.current_page,
      totalPages: p.total_pages,
      readingPercentage: p.reading_percentage,
      readingStartDate: p.reading_start_date,
      lastReadingDate: p.last_reading_date,
      completionDate: p.completion_date,
    });
    if (!row) throw new NotFoundError();
    await eventRepository.add({ bookId, eventType: 'progress_updated', detail: 'Reading progress updated', eventDate: p.last_reading_date ?? today() });
    return this.get(bookId);
  },

  async remove(id: string, confirmNotebookDeletion = false): Promise<void> {
    const bookId = parseBookId(id);
    const existing = await bookRepository.findById(bookId);
    if (!existing) throw new NotFoundError();
    const summary = await notebookRepository.summary(bookId);
    if (summary.entries > 0 && !confirmNotebookDeletion) {
      throw new NotebookDeletionRequiredError(summary.entries, summary.attachments);
    }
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

export const categoryService = {
  async list(): Promise<CategoryListResponse> {
    await categoryRepository.ensurePresets();
    const items = (await categoryRepository.list()).map((c) => ({
      id: c.id, name: c.name, is_preset: c.isPreset, created_at: c.createdAt.toISOString(),
    }));
    return { items, total: items.length };
  },
  async create(payload: unknown) {
    const result = validateLabelName(payload, 'category');
    if (!result.ok) throw new ValidationError(result.errors);
    const row = await categoryRepository.create(result.value, false);
    return { id: row.id, name: row.name, is_preset: row.isPreset, created_at: row.createdAt.toISOString() };
  },
  async rename(id: string, payload: unknown) {
    if (!isUuid(id)) throw new ValidationError([{ field: 'id', message: 'Invalid category id.' }]);
    const result = validateLabelName(payload, 'category');
    if (!result.ok) throw new ValidationError(result.errors);
    const before = (await categoryRepository.list()).find((c) => c.id === id);
    const row = await categoryRepository.rename(id, result.value);
    if (!row) throw new NotFoundError('That category does not exist.');
    // Categories are stored on books by name, so keep book arrays in step with renames.
    const oldName = before?.name.toLocaleLowerCase() ?? null;
    const booksRows = await bookRepository.list();
    for (const b of booksRows) {
      const cats = b.categories ?? [];
      if (oldName && cats.some((c) => c.toLocaleLowerCase() === oldName)) {
        const next = cats.map((c) => (c.toLocaleLowerCase() === oldName ? row.name : c));
        await bookRepository.update(b.id, { categories: next });
      }
    }
    return { id: row.id, name: row.name, is_preset: row.isPreset, created_at: row.createdAt.toISOString() };
  },
  async remove(id: string) {
    if (!isUuid(id)) throw new ValidationError([{ field: 'id', message: 'Invalid category id.' }]);
    const row = await categoryRepository.remove(id);
    if (!row) throw new NotFoundError('That category does not exist or cannot be removed.');
    return { ok: true };
  },
};

export const tagService = {
  async list(): Promise<TagListResponse> {
    const items = (await tagRepository.list()).map((t) => ({ id: t.id, name: t.name, created_at: t.createdAt.toISOString() }));
    return { items, total: items.length };
  },
  async create(payload: unknown) {
    const result = validateLabelName(payload, 'tag');
    if (!result.ok) throw new ValidationError(result.errors);
    const row = await tagRepository.create(result.value);
    return { id: row.id, name: row.name, created_at: row.createdAt.toISOString() };
  },
  async rename(id: string, payload: unknown) {
    if (!isUuid(id)) throw new ValidationError([{ field: 'id', message: 'Invalid tag id.' }]);
    const result = validateLabelName(payload, 'tag');
    if (!result.ok) throw new ValidationError(result.errors);
    const row = await tagRepository.rename(id, result.value);
    if (!row) throw new NotFoundError('That tag does not exist.');
    return { id: row.id, name: row.name, created_at: row.createdAt.toISOString() };
  },
  async remove(id: string) {
    if (!isUuid(id)) throw new ValidationError([{ field: 'id', message: 'Invalid tag id.' }]);
    const row = await tagRepository.remove(id);
    if (!row) throw new NotFoundError('That tag does not exist.');
    return { ok: true };
  },
};

export const stampService = {
  async list(bookId: string) {
    parseBookId(bookId);
    await bookService.get(bookId);
    return { items: (await stampRepository.listForBook(bookId)).map(toStamp), total: (await stampRepository.listForBook(bookId)).length };
  },
  async add(bookId: string, payload: unknown) {
    const id = parseBookId(bookId);
    await bookService.get(id);
    const result = validateStampInput(payload);
    if (!result.ok) throw new ValidationError(result.errors);
    const row = await stampRepository.upsert(id, {
      stamp_type: result.value.stamp_type,
      label: result.value.label ?? result.value.stamp_type,
      stamp_date: result.value.stamp_date ?? null,
      style: (result.value.style ?? 'wax') as StampStyle,
    });
    await eventRepository.add({ bookId: id, eventType: 'stamp_added', detail: `Stamp: ${row.label}`, eventDate: row.stampDate ?? today() });
    return toStamp(row);
  },
  async remove(bookId: string, stampId: string) {
    const id = parseBookId(bookId);
    if (!isUuid(stampId)) throw new ValidationError([{ field: 'stamp_id', message: 'Invalid stamp id.' }]);
    const row = await stampRepository.remove(id, stampId);
    if (!row) throw new NotFoundError('That stamp does not exist.');
    return { ok: true };
  },
};

export const historyService = {
  async list(): Promise<ReadingHistoryResponse> {
    const rows = await eventRepository.list(500);
    const items: ReadingEvent[] = rows.map((r) => ({
      id: r.id,
      book_id: r.bookId,
      book_title: r.bookTitle,
      book_author: r.bookAuthor,
      event_type: r.eventType as ReadingEvent['event_type'],
      from_status: (r.fromStatus as ReadingStatus) ?? null,
      to_status: (r.toStatus as ReadingStatus) ?? null,
      detail: r.detail,
      event_date: r.eventDate,
      created_at: r.createdAt.toISOString(),
    }));
    return {
      items,
      total: items.length,
      summary: {
        books_added: items.filter((i) => i.event_type === 'added').length,
        status_changes: items.filter((i) => i.event_type === 'status_changed').length,
        progress_updates: items.filter((i) => i.event_type === 'progress_updated').length,
        completed_events: items.filter((i) => i.event_type === 'completed').length,
        abandoned_events: items.filter((i) => i.event_type === 'abandoned').length,
      },
    };
  },
};

export const statsService = {
  async get(): Promise<LibraryStats> {
    const all = await attachRelations(await bookRepository.list());
    const events = (await eventRepository.list(2000));
    const monthKey = (d: string | null | undefined) => (d && d.length >= 7 ? d.slice(0, 7) : null);
    const bucket = (dates: (string | null | undefined)[]) => {
      const map = new Map<string, number>();
      for (const d of dates) {
        const k = monthKey(d);
        if (!k) continue;
        map.set(k, (map.get(k) ?? 0) + 1);
      }
      return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([month, count]) => ({ month, count }));
    };
    const named = (values: (string | null | undefined)[]) => {
      const map = new Map<string, number>();
      for (const v of values) {
        const name = (v ?? '').trim();
        if (!name) continue;
        map.set(name, (map.get(name) ?? 0) + 1);
      }
      return Array.from(map.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name, count]) => ({ name, count }));
    };
    const completed = all.filter((b) => b.completion_date);
    return {
      total_books: all.length,
      read_books: all.filter((b) => b.reading_status === 'read').length,
      unread_books: all.filter((b) => b.reading_status === 'unread').length,
      reading_books: all.filter((b) => b.reading_status === 'reading').length,
      abandoned_books: all.filter((b) => b.reading_status === 'abandoned').length,
      completed_over_time: bucket(completed.map((b) => b.completion_date)),
      activity_over_time: bucket(events.map((e) => e.eventDate)),
      added_over_time: bucket(all.map((b) => b.created_at.slice(0, 10))),
      genre_distribution: named(all.map((b) => b.genre)),
      category_distribution: named(all.flatMap((b) => b.categories ?? [])),
      tag_distribution: named(all.flatMap((b) => b.tags ?? [])),
      recently_added: [...all]
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .slice(0, 8)
        .map((b) => ({ id: b.id, title: b.title, author: b.author, reading_status: b.reading_status, created_at: b.created_at })),
      books_with_start_date: all.filter((b) => b.reading_start_date).length,
      books_with_completion_date: completed.length,
      reading_start_dates: all
        .filter((b) => b.reading_start_date)
        .map((b) => ({ id: b.id, title: b.title, reading_start_date: b.reading_start_date as string, completion_date: b.completion_date }))
        .sort((a, b) => b.reading_start_date.localeCompare(a.reading_start_date))
        .slice(0, 20),
      completion_dates: completed
        .map((b) => ({ id: b.id, title: b.title, completion_date: b.completion_date as string }))
        .sort((a, b) => b.completion_date.localeCompare(a.completion_date))
        .slice(0, 20),
    };
  },
};
