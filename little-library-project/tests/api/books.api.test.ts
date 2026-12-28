import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { db, pool } from '@/db';
import type { ApiErrorBody, Book, BookListResponse } from '@frontend/types/book';
import { callApi } from '../helpers/inProcessApi';

/**
 * Backend tests for the Next.js API. They run against the real PostgreSQL
 * database (DATABASE_URL); every book they create carries a unique marker and
 * is deleted afterwards, so existing data is never touched.
 */

const marker = `vitest-${Date.now()}`;
const createdIds = new Set<string>();
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

async function createBook(overrides: Record<string, unknown> = {}): Promise<Book> {
  const response = await callApi('POST', '/api/books', {
    title: `${marker} The Test Volume`,
    author: 'A. Tester',
    ...overrides,
  });
  expect(response.status).toBe(201);
  const book = (await response.json()) as Book;
  createdIds.add(book.id);
  return book;
}

async function errorFields(response: Response): Promise<string[]> {
  const body = (await response.json()) as ApiErrorBody;
  expect(typeof body.detail).toBe('string');
  return (body.errors ?? []).map((error) => error.field);
}

afterAll(async () => {
  for (const id of createdIds) {
    await callApi('DELETE', `/api/books/${id}`);
  }
  await pool.end();
});

describe('database', () => {
  it('connects to PostgreSQL', async () => {
    const result = await db.execute(sql`select 1 as ok`);
    expect(result.rows[0]).toEqual({ ok: 1 });
  });

  it('reports a healthy database on /api/health', async () => {
    const response = await callApi('GET', '/api/health');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  it('enforces the reading-status constraint in the database itself', async () => {
    await expect(
      pool.query(`insert into books (title, author, reading_status) values ($1, 'A. Tester', 'lost')`, [marker]),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('refuses blank titles in the database itself', async () => {
    await expect(pool.query(`insert into books (title, author) values ('   ', 'A. Tester')`)).rejects.toMatchObject({
      code: '23514',
    });
  });
});

describe('creating books', () => {
  it('creates a book with sensible defaults', async () => {
    const book = await createBook();
    expect(book.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(book.reading_status).toBe('unread');
    expect(book.subtitle).toBeNull();
    expect(book.cover_image_url).toBeNull();
    expect(Number.isNaN(Date.parse(book.created_at))).toBe(false);
    expect(book.updated_at).toBe(book.created_at);
  });

  it('stores every field and normalises the input', async () => {
    const book = await createBook({
      title: `  ${marker} Complete Record  `,
      subtitle: 'A Subtitle',
      author: '  Ann Author ',
      description: 'Line one.\n\nLine two.',
      cover_image_url: 'https://example.org/cover.jpg',
      isbn: '978-0-14-143951-8',
      publisher: 'Test Press',
      publication_date: '1890-07',
      language: 'English',
      genre: '   ',
      reading_status: 'reading',
    });
    expect(book).toMatchObject({
      title: `${marker} Complete Record`,
      subtitle: 'A Subtitle',
      author: 'Ann Author',
      description: 'Line one.\n\nLine two.',
      cover_image_url: 'https://example.org/cover.jpg',
      isbn: '9780141439518',
      publisher: 'Test Press',
      publication_date: '1890-07',
      language: 'English',
      genre: null,
      reading_status: 'reading',
    });
  });
});

describe('retrieving books', () => {
  it('returns a single book by id', async () => {
    const created = await createBook();
    const response = await callApi('GET', `/api/books/${created.id}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(created);
  });

  it('lists books and filters them by reading status', async () => {
    const unread = await createBook({ reading_status: 'unread' });
    const read = await createBook({ reading_status: 'read' });

    const all = (await (await callApi('GET', '/api/books')).json()) as BookListResponse;
    expect(all.total).toBe(all.items.length);
    expect(all.items.map((book) => book.id)).toEqual(expect.arrayContaining([unread.id, read.id]));

    const onlyRead = (await (await callApi('GET', '/api/books?status=read')).json()) as BookListResponse;
    expect(onlyRead.items.every((book) => book.reading_status === 'read')).toBe(true);
    expect(onlyRead.items.map((book) => book.id)).toContain(read.id);
    expect(onlyRead.items.map((book) => book.id)).not.toContain(unread.id);
  });

  it('answers 404 for a book that does not exist', async () => {
    const response = await callApi('GET', `/api/books/${UNKNOWN_ID}`);
    expect(response.status).toBe(404);
    expect(((await response.json()) as ApiErrorBody).detail).toBe('That book is not in the library.');
  });
});

describe('updating books', () => {
  it('replaces the details and keeps the shelf when no status is sent', async () => {
    const created = await createBook({ reading_status: 'reading', publisher: 'Old Press' });
    const response = await callApi('PUT', `/api/books/${created.id}`, {
      title: `${marker} Revised Title`,
      author: 'B. Editor',
      genre: 'Essays',
    });
    expect(response.status).toBe(200);
    const updated = (await response.json()) as Book;
    expect(updated).toMatchObject({
      id: created.id,
      title: `${marker} Revised Title`,
      author: 'B. Editor',
      genre: 'Essays',
      publisher: null,
      reading_status: 'reading',
      created_at: created.created_at,
    });
    expect(Date.parse(updated.updated_at)).toBeGreaterThanOrEqual(Date.parse(created.updated_at));
  });

  it('answers 404 when updating a book that does not exist', async () => {
    const response = await callApi('PUT', `/api/books/${UNKNOWN_ID}`, { title: 'x', author: 'y' });
    expect(response.status).toBe(404);
  });
});

describe('changing the reading status', () => {
  it('moves a book from one shelf to another', async () => {
    const created = await createBook({ reading_status: 'unread' });

    const response = await callApi('PATCH', `/api/books/${created.id}/status`, { reading_status: 'read' });
    expect(response.status).toBe(200);
    expect(((await response.json()) as Book).reading_status).toBe('read');

    const unread = (await (await callApi('GET', '/api/books?status=unread')).json()) as BookListResponse;
    const read = (await (await callApi('GET', '/api/books?status=read')).json()) as BookListResponse;
    expect(unread.items.map((book) => book.id)).not.toContain(created.id);
    expect(read.items.map((book) => book.id)).toContain(created.id);
  });

  it('supports abandoning a book, rejects an unknown status and an unknown book', async () => {
    const created = await createBook();
    const abandoned = await callApi('PATCH', `/api/books/${created.id}/status`, { reading_status: 'abandoned' });
    expect(abandoned.status).toBe(200);
    expect(((await abandoned.json()) as Book).reading_status).toBe('abandoned');

    const invalid = await callApi('PATCH', `/api/books/${created.id}/status`, { reading_status: 'lost' });
    expect(invalid.status).toBe(422);
    expect(await errorFields(invalid)).toEqual(['reading_status']);

    const missing = await callApi('PATCH', `/api/books/${UNKNOWN_ID}/status`, { reading_status: 'read' });
    expect(missing.status).toBe(404);
  });
});

describe('deleting books', () => {
  it('deletes a book once, then reports it as gone', async () => {
    const created = await createBook();

    const first = await callApi('DELETE', `/api/books/${created.id}`);
    expect(first.status).toBe(204);
    expect(await first.text()).toBe('');

    expect((await callApi('GET', `/api/books/${created.id}`)).status).toBe(404);
    expect((await callApi('DELETE', `/api/books/${created.id}`)).status).toBe(404);
  });
});

describe('invalid requests', () => {
  it('requires a title and an author', async () => {
    const response = await callApi('POST', '/api/books', { title: '   ', subtitle: 'Only a subtitle' });
    expect(response.status).toBe(422);
    const body = (await response.json()) as ApiErrorBody;
    expect(body.errors).toEqual([
      { field: 'title', message: 'A title is required.' },
      { field: 'author', message: 'An author is required.' },
    ]);
  });

  it('rejects malformed field values', async () => {
    const response = await callApi('POST', '/api/books', {
      title: 'x'.repeat(301),
      author: 'A. Tester',
      isbn: '12345',
      publication_date: '1890-13',
      cover_image_url: 'ftp://example.org/cover.jpg',
      reading_status: 'lost',
    });
    expect(response.status).toBe(422);
    expect((await errorFields(response)).sort()).toEqual(
      ['cover_image_url', 'isbn', 'publication_date', 'reading_status', 'title'].sort(),
    );
  });

  it('rejects bodies that are not JSON objects', async () => {
    const notJson = await callApi('POST', '/api/books', '{"title": ');
    expect(notJson.status).toBe(422);
    expect(await errorFields(notJson)).toEqual(['body']);

    const notAnObject = await callApi('POST', '/api/books', ['a', 'b']);
    expect(notAnObject.status).toBe(422);
  });

  it('rejects malformed identifiers and unknown status filters', async () => {
    const badId = await callApi('GET', '/api/books/not-a-uuid');
    expect(badId.status).toBe(422);
    expect(await errorFields(badId)).toEqual(['book_id']);

    const badFilter = await callApi('GET', '/api/books?status=lost');
    expect(badFilter.status).toBe(422);
    expect(await errorFields(badFilter)).toEqual(['status']);
  });
});

describe('persistence', () => {
  it('stores books in PostgreSQL, visible to a completely separate connection', async () => {
    const created = await createBook({ title: `${marker} Kept For Good`, reading_status: 'read' });

    // A brand-new connection that shares nothing with the application's pool.
    const outsider = new Client({ connectionString: process.env.DATABASE_URL });
    await outsider.connect();
    try {
      const result = await outsider.query('select title, author, reading_status from books where id = $1', [
        created.id,
      ]);
      expect(result.rows).toEqual([
        { title: `${marker} Kept For Good`, author: 'A. Tester', reading_status: 'read' },
      ]);
    } finally {
      await outsider.end();
    }
  });
});

describe('cover uploads', () => {
  it('stores an uploaded cover, serves it, and removes it with its book', async () => {
    const form = new FormData();
    form.append('file', new File([TINY_PNG], 'cover.png', { type: 'image/png' }));
    const upload = await callApi('POST', '/api/uploads/covers', form);
    expect(upload.status).toBe(201);
    const { url } = (await upload.json()) as { url: string };
    expect(url).toMatch(/^\/api\/uploads\/covers\/[0-9a-f-]{36}$/);

    const served = await callApi('GET', url);
    expect(served.status).toBe(200);
    expect(served.headers.get('content-type')).toBe('image/png');
    expect(Buffer.from(await served.arrayBuffer()).equals(TINY_PNG)).toBe(true);

    const book = await createBook({ cover_image_url: url });
    expect(book.cover_image_url).toBe(url);

    expect((await callApi('DELETE', `/api/books/${book.id}`)).status).toBe(204);
    expect((await callApi('GET', url)).status).toBe(404);
  });

  it('rejects files that are not images', async () => {
    const form = new FormData();
    form.append('file', new File(['just some text'], 'notes.png', { type: 'image/png' }));
    const response = await callApi('POST', '/api/uploads/covers', form);
    expect(response.status).toBe(415);
  });

  it('answers 404 for an unknown cover and 422 for a malformed cover id', async () => {
    expect((await callApi('GET', `/api/uploads/covers/${UNKNOWN_ID}`)).status).toBe(404);
    const malformed = await callApi('GET', '/api/uploads/covers/not-a-uuid');
    expect(malformed.status).toBe(422);
    expect(((await malformed.json()) as ApiErrorBody).errors).toEqual([
      { field: 'cover_id', message: 'The cover identifier is not valid.' },
    ]);
  });
});
