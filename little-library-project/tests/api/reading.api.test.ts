import { afterAll, afterEach, describe, expect, it } from 'vitest';
import type { Book, BookListResponse, StampStyle, StampType } from '@frontend/types/book';
import type {
  CategoryListResponse,
  LibraryStats,
  ProgressInput,
  ReadingHistoryResponse,
  TagListResponse,
} from '@frontend/types/reading';
import type { NotebookListResponse } from '@frontend/types/notebook';
import { pool } from '@/db';
import { callApi } from '../helpers/inProcessApi';

/**
 * Version 4 API tests: statuses, progress, categories, tags, search/sort,
 * history, statistics and stamps, plus the notebook/attachment regression.
 */

const marker = `v4-${Date.now()}`;
const createdIds = new Set<string>();
const createdCategoryIds = new Set<string>();
const createdTagIds = new Set<string>();
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

async function postBook(overrides: Record<string, unknown> = {}): Promise<Book> {
  const response = await callApi('POST', '/api/books', {
    title: `${marker} Volume`,
    author: 'A. Tester',
    ...overrides,
  });
  expect(response.status, await response.clone().text()).toBe(201);
  const book = (await response.json()) as Book;
  createdIds.add(book.id);
  return book;
}

async function listBooks(query = ''): Promise<BookListResponse> {
  const response = await callApi('GET', `/api/books${query ? `?${query}` : ''}`);
  expect(response.status).toBe(200);
  return (await response.json()) as BookListResponse;
}

async function patchStatus(id: string, reading_status: string): Promise<Response> {
  return callApi('PATCH', `/api/books/${id}/status`, { reading_status });
}

async function patchProgress(id: string, input: ProgressInput): Promise<Response> {
  return callApi('PATCH', `/api/books/${id}/progress`, input);
}

afterEach(async () => {
  if (createdIds.size) {
    await pool.query('DELETE FROM books WHERE id = ANY($1::uuid[])', [[...createdIds]]);
    createdIds.clear();
  }
  if (createdCategoryIds.size) {
    await pool.query('DELETE FROM categories WHERE id = ANY($1::uuid[])', [[...createdCategoryIds]]);
    createdCategoryIds.clear();
  }
  if (createdTagIds.size) {
    await pool.query('DELETE FROM tags WHERE id = ANY($1::uuid[])', [[...createdTagIds]]);
    createdTagIds.clear();
  }
});

afterAll(async () => {
  await pool.end();
});

describe('reading statuses and shelf placement', () => {
  it('supports all four statuses and keeps every book on the matching shelf', async () => {
    const book = await postBook();
    for (const status of ['reading', 'read', 'abandoned', 'unread'] as const) {
      const response = await patchStatus(book.id, status);
      expect(response.status, await response.clone().text()).toBe(200);
      expect(((await response.json()) as Book).reading_status).toBe(status);
      const shelf = await listBooks(`status=${status}`);
      expect(shelf.items.map((item) => item.id)).toContain(book.id);
    }
    expect((await patchStatus(book.id, 'lost')).status).toBe(422);
  });

  it('does not infer reading dates or page numbers when changing status', async () => {
    const book = await postBook({ reading_status: 'unread' });
    const reading = (await (await patchStatus(book.id, 'reading')).json()) as Book;
    expect(reading.reading_start_date).toBeNull();
    expect(reading.last_reading_date).toBeNull();
    const read = (await (await patchStatus(book.id, 'read')).json()) as Book;
    expect(read.completion_date).toBeNull();
    expect(read.reading_percentage).toBeNull();
    expect(read.total_pages).toBeNull();
  });

  it('preserves notebook entries and attachments across every status transition', async () => {
    const book = await postBook();
    const entryResponse = await callApi('POST', `/api/books/${book.id}/notebook`, {
      title: 'Margin notes',
      content: '<p>Keep this safe.</p>',
      entry_type: 'note',
      tags: ['important'],
    });
    expect(entryResponse.status).toBe(201);
    const entry = (await entryResponse.json()) as { id: string };

    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(PNG)]), 'diagram.png');
    const upload = await callApi('POST', `/api/books/${book.id}/notebook/${entry.id}/attachments`, form);
    expect(upload.status, await upload.clone().text()).toBe(201);
    const attachment = (await upload.json()) as { id: string; url: string };

    for (const status of ['reading', 'read', 'abandoned', 'unread', 'reading'] as const) {
      expect((await patchStatus(book.id, status)).status).toBe(200);
    }

    const notebook = (await (await callApi('GET', `/api/books/${book.id}/notebook`)).json()) as NotebookListResponse;
    expect(notebook.total).toBe(1);
    expect(notebook.items[0].title).toBe('Margin notes');
    expect(notebook.items[0].tags).toEqual(['important']);
    expect(notebook.items[0].attachments.map((item) => item.id)).toEqual([attachment.id]);
    const file = await callApi('GET', attachment.url);
    expect(file.status).toBe(200);
    expect(Buffer.from(await file.arrayBuffer()).equals(PNG)).toBe(true);
  });
});

describe('reading progress', () => {
  it('records optional progress, derives percentages and works without page numbers', async () => {
    const book = await postBook({ reading_status: 'reading' });
    const response = await patchProgress(book.id, {
      current_page: 50,
      total_pages: 200,
      reading_start_date: '2026-01-10',
      last_reading_date: '2026-01-12',
    });
    expect(response.status, await response.clone().text()).toBe(200);
    const updated = (await response.json()) as Book;
    expect(updated).toMatchObject({
      current_page: 50,
      total_pages: 200,
      reading_percentage: 25,
      reading_start_date: '2026-01-10',
      last_reading_date: '2026-01-12',
    });

    // A book without conventional pages may still carry an explicit percentage.
    const noPages = await patchProgress(book.id, {
      current_page: null,
      total_pages: null,
      reading_percentage: 60,
      completion_date: '2026-02-01',
    });
    expect(noPages.status).toBe(200);
    expect(await noPages.json()).toMatchObject({
      current_page: null,
      total_pages: null,
      reading_percentage: 60,
      completion_date: '2026-02-01',
    });
  });

  it('rejects impossible progress values', async () => {
    const book = await postBook();
    const tooManyPages = await patchProgress(book.id, { current_page: 30, total_pages: 20 });
    expect(tooManyPages.status).toBe(422);
    expect((await tooManyPages.json()).errors.map((e: { field: string }) => e.field)).toEqual(['current_page']);

    const badPercent = await patchProgress(book.id, { reading_percentage: 120 });
    expect(badPercent.status).toBe(422);

    const badDate = await patchProgress(book.id, { reading_start_date: '2026-02-30' });
    expect(badDate.status).toBe(422);
  });
});

describe('categories and tags', () => {
  it('seeds the presets, supports custom categories and editing them on books', async () => {
    const initial = (await (await callApi('GET', '/api/categories')).json()) as CategoryListResponse;
    expect(initial.items.map((item) => item.name)).toEqual(
      expect.arrayContaining(['Fiction', 'Fantasy', 'Mystery', 'History', 'Science', 'Programming',
        'Artificial Intelligence', 'Mathematics', 'Philosophy', 'Other']),
    );
    expect(initial.items.filter((item) => item.is_preset).map((item) => item.name)).toEqual(
      expect.arrayContaining(['Fiction', 'Other']),
    );

    const created = await callApi('POST', '/api/categories', { name: `${marker} Custom` });
    expect(created.status).toBe(201);
    const category = (await created.json()) as { id: string; name: string; is_preset: boolean };
    createdCategoryIds.add(category.id);
    expect(category.is_preset).toBe(false);

    const renamed = await callApi('PUT', `/api/categories/${category.id}`, { name: `${marker} Renamed` });
    expect(renamed.status).toBe(200);
    expect(((await renamed.json()) as { name: string }).name).toBe(`${marker} Renamed`);

    const book = await postBook({ categories: ['Fiction', `${marker} Renamed`] });
    expect(book.categories).toEqual(['Fiction', `${marker} Renamed`]);

    const byCategory = await listBooks(`category=${encodeURIComponent(`${marker} Renamed`)}`);
    expect(byCategory.items.map((item) => item.id)).toContain(book.id);

    // Renaming a category keeps books' category arrays consistent.
    expect((await callApi('PUT', `/api/categories/${category.id}`, { name: `${marker} Final` })).status).toBe(200);
    expect((await (await callApi('GET', `/api/books/${book.id}`)).json() as Book).categories).toEqual(
      ['Fiction', `${marker} Final`],
    );

    expect((await callApi('DELETE', `/api/categories/${category.id}`)).status).toBe(200);
    expect((await callApi('DELETE', `/api/categories/${initial.items[0].id}`)).status).toBe(404);
  });

  it('creates tags, links several to a book and filters by tag', async () => {
    const created = await callApi('POST', '/api/tags', { name: `${marker} ToStudy` });
    expect(created.status).toBe(201);
    const tag = (await created.json()) as { id: string; name: string };
    createdTagIds.add(tag.id);

    const book = await postBook({ tags: ['Important', `${marker} ToStudy`] });
    expect(book.tags.sort()).toEqual(['Important', `${marker} ToStudy`].sort());

    const filtered = await listBooks(`tag=${encodeURIComponent(`${marker} ToStudy`)}`);
    expect(filtered.items.map((item) => item.id)).toEqual([book.id]);

    const renamed = await callApi('PUT', `/api/tags/${tag.id}`, { name: `${marker} Studied` });
    expect(renamed.status).toBe(200);
    expect((await (await callApi('GET', `/api/books/${book.id}`)).json() as Book).tags.sort()).toEqual(
      ['Important', `${marker} Studied`].sort(),
    );

    expect((await callApi('DELETE', `/api/tags/${tag.id}`)).status).toBe(200);
  });
});

describe('search, filtering and sorting', () => {
  it('searches title, author, ISBN, genre, category and tags, and sorts deterministically', async () => {
    const uniqueIsbn = `978${String(Date.now()).slice(-10)}`;
    const uniqueGenre = `Gothic-${marker}`;
    const uniqueCategory = `Fiction-${marker}`;
    const uniqueTag = `To-study-${marker}`;
    const bookA = await postBook({
      title: `${marker} Alpha`,
      author: 'Zoe Writer',
      isbn: uniqueIsbn,
      genre: uniqueGenre,
      categories: [uniqueCategory],
      tags: [uniqueTag],
      publication_date: '1897',
    });
    const bookB = await postBook({
      title: `${marker} Beta`,
      author: 'Anna Author',
      genre: 'Science',
      categories: ['Science'],
      tags: ['Research'],
      publication_date: '2001',
    });

    for (const needle of [bookA.title, 'Zoe Writer', uniqueIsbn, uniqueGenre, uniqueCategory, uniqueTag]) {
      const result = await listBooks(`q=${encodeURIComponent(needle)}`);
      expect(result.items.map((item) => item.id), needle).toEqual([bookA.id]);
    }

    const sortedTitle = await listBooks(`q=${marker}&sort=title&direction=asc`);
    expect(sortedTitle.items.map((item) => item.id)).toEqual([bookA.id, bookB.id]);
    const sortedTitleDesc = await listBooks(`q=${marker}&sort=title&direction=desc`);
    expect(sortedTitleDesc.items.map((item) => item.id)).toEqual([bookB.id, bookA.id]);
    const sortedAuthor = await listBooks(`q=${marker}&sort=author&direction=asc`);
    expect(sortedAuthor.items.map((item) => item.id)).toEqual([bookB.id, bookA.id]);
    const sortedPublication = await listBooks(`q=${marker}&sort=publication_date&direction=desc`);
    expect(sortedPublication.items.map((item) => item.id)).toEqual([bookB.id, bookA.id]);

    expect((await callApi('GET', '/api/books?sort=unknown')).status).toBe(422);
    expect((await callApi('GET', '/api/books?direction=sideways')).status).toBe(422);
  });
});

describe('reading history and statistics', () => {
  it('records real status changes and keeps statistics consistent with the database', async () => {
    const book = await postBook({
      title: `${marker} Stats Volume`,
      author: 'A. Tester',
      genre: 'History',
      categories: ['History'],
      tags: ['Research'],
    });
    await patchStatus(book.id, 'reading');
    await patchProgress(book.id, { completion_date: '2026-03-15', reading_percentage: 100 });
    await patchStatus(book.id, 'read');
    const abandoned = await postBook({ title: `${marker} Abandoned`, author: 'A. Tester', reading_status: 'abandoned' });

    const history = (await (await callApi('GET', '/api/history')).json()) as ReadingHistoryResponse;
    const bookEvents = history.items.filter((item) => item.book_id === book.id);
    expect(bookEvents.map((item) => item.event_type)).toEqual(
      expect.arrayContaining(['added', 'status_changed', 'reading_started', 'progress_updated', 'completed']),
    );
    expect(history.summary.books_added).toBeGreaterThanOrEqual(2);
    expect(history.summary.completed_events).toBeGreaterThanOrEqual(1);
    expect(history.summary.abandoned_events).toBeGreaterThanOrEqual(1);

    const stats = (await (await callApi('GET', '/api/stats')).json()) as LibraryStats;
    expect(stats.read_books).toBeGreaterThanOrEqual(1);
    expect(stats.abandoned_books).toBeGreaterThanOrEqual(1);
    expect(stats.genre_distribution).toEqual(expect.arrayContaining([{ name: 'History', count: 1 }]));
    expect(stats.category_distribution).toEqual(expect.arrayContaining([{ name: 'History', count: 1 }]));
    expect(stats.tag_distribution).toEqual(expect.arrayContaining([{ name: 'Research', count: 1 }]));
    expect(stats.recently_added.map((item) => item.id)).toEqual(expect.arrayContaining([book.id, abandoned.id]));
    expect(stats.completed_over_time).toEqual(expect.arrayContaining([{ month: '2026-03', count: 1 }]));
    expect(stats.activity_over_time.length).toBeGreaterThan(0);
    expect(stats.books_with_completion_date).toBe(stats.completed_over_time.reduce((sum, b) => sum + b.count, 0));

    // Status changes never fabricate a completion date.
    expect((await (await callApi('GET', `/api/books/${abandoned.id}`)).json() as Book).completion_date).toBeNull();
  });
});

describe('personal book stamps', () => {
  it('adds decorative stamps with dates and styles, and removes them', async () => {
    const book = await postBook();
    const addedStamps = (await (await callApi('GET', `/api/books/${book.id}/stamps`)).json()) as {
      items: Array<{ id: string; stamp_type: StampType; style: StampStyle; stamp_date: string | null }>;
      total: number;
    };
    expect(addedStamps.items.some((stamp) => stamp.stamp_type === 'added')).toBe(true);

    const response = await callApi('POST', `/api/books/${book.id}/stamps`, {
      stamp_type: 'favourite',
      label: 'A treasured volume',
      stamp_date: '2026-04-01',
      style: 'ribbon',
    });
    expect(response.status, await response.clone().text()).toBe(201);
    const stamp = (await response.json()) as { id: string; label: string; style: StampStyle; stamp_date: string };
    expect(stamp).toMatchObject({ label: 'A treasured volume', style: 'ribbon', stamp_date: '2026-04-01' });

    const onBook = (await (await callApi('GET', `/api/books/${book.id}`)).json()) as Book;
    expect(onBook.stamps.some((item) => item.id === stamp.id)).toBe(true);
    expect((await callApi('DELETE', `/api/books/${book.id}/stamps/${stamp.id}`)).status).toBe(204);
    expect((await (await callApi('GET', `/api/books/${book.id}/stamps`)).json() as { total: number }).total).toBe(1);

    const invalid = await callApi('POST', `/api/books/${book.id}/stamps`, { stamp_type: 'unknown', style: 'gold' });
    expect(invalid.status).toBe(422);
  });
});
