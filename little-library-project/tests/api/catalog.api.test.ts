import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import type { Book } from '@frontend/types/book';
import type { CatalogEdition, CatalogSearchResponse, DuplicateBookErrorBody } from '@frontend/types/catalog';
import { pool } from '@/db';
import {
  cleanText,
  dedupeEditions,
  enrichOpenLibraryWork,
  normalizeGoogleVolume,
  normalizeOpenLibraryDoc,
  normalizePublicationDate,
  providerFailureMessage,
} from '@/server/catalog/catalogNormalization';
import { callApi } from '../helpers/inProcessApi';

/**
 * Next.js catalogue API tests. External provider HTTP is replaced with
 * deterministic Responses; every database write goes through the real
 * in-process route handlers and PostgreSQL.
 */

const marker = `vitest-catalog-${Date.now()}`;
const googleId = `g${Date.now()}`;
const olWork = `/works/OL${Date.now()}W`;
const createdIds = new Set<string>();
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

function googleVolume(id: string = googleId, volumeInfo: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    infoLink: `https://books.google.com/books?id=${id}`,
    volumeInfo: {
      title: 'The Picture of Dorian Gray',
      authors: ['Oscar Wilde'],
      publishedDate: 'July 1890',
      publisher: 'Penguin Classics',
      description: '<p>A study of <b>vanity</b>.</p>',
      language: 'en',
      categories: ['Fiction', 'Classics'],
      industryIdentifiers: [
        { type: 'ISBN_10', identifier: '0141439572' },
        { type: 'ISBN_13', identifier: '978-0-14-143957-0' },
      ],
      imageLinks: { thumbnail: 'http://books.google.com/thumbs/dorian.jpg' },
      ...volumeInfo,
    },
  };
}

function openLibraryDoc(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    key: olWork,
    title: 'The Picture of Dorian Gray',
    author_name: ['Oscar Wilde'],
    first_publish_year: 1890,
    publisher: ['Oxford University Press'],
    publish_date: ['1890-07-01'],
    isbn: ['9780199535989'],
    cover_i: 827924,
    subject: ['Fiction'],
    language: ['eng'],
    ...overrides,
  };
}

function stubCatalog(handler: (url: string) => Response): void {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => handler(String(input)));
}

async function postBook(overrides: Record<string, unknown> = {}): Promise<Book> {
  const response = await callApi('POST', '/api/books', {
    title: `${marker} Local Volume`,
    author: 'A. Tester',
    ...overrides,
  });
  expect(response.status).toBe(201);
  const book = (await response.json()) as Book;
  createdIds.add(book.id);
  return book;
}

async function cleanupBooks(): Promise<void> {
  for (const id of createdIds) {
    await callApi('DELETE', `/api/books/${id}`);
  }
  createdIds.clear();
}

afterEach(async () => {
  vi.unstubAllGlobals();
  await cleanupBooks();
});

afterAll(async () => {
  await cleanupBooks();
  await pool.end();
});

describe('catalogue normalisation', () => {
  it('maps Google Books fields without inventing missing ones', () => {
    const edition = normalizeGoogleVolume(googleVolume());
    expect(edition).toMatchObject({
      provider: 'google_books',
      external_id: googleId,
      title: 'The Picture of Dorian Gray',
      author: 'Oscar Wilde',
      description: 'A study of vanity.',
      isbn: '9780141439570',
      publisher: 'Penguin Classics',
      publication_date: '1890-07',
      language: 'English',
      categories: ['Fiction', 'Classics'],
      cover_image_url: 'https://books.google.com/thumbs/dorian.jpg',
    });

    const sparse = normalizeGoogleVolume(googleVolume('g2', { description: undefined, imageLinks: undefined }));
    expect(sparse?.description).toBeNull();
    expect(sparse?.cover_image_url).toBeNull();
    expect(normalizeGoogleVolume({ id: 'x', volumeInfo: { title: 'No Author' } })).toBeNull();
  });

  it('maps Open Library records and leaves description null until enrichment', () => {
    const edition = normalizeOpenLibraryDoc(openLibraryDoc({ isbn: [], cover_i: null, publisher: [] }));
    expect(edition).toMatchObject({
      provider: 'open_library',
      external_id: olWork,
      publication_date: '1890-07-01',
      language: 'English',
      description: null,
      isbn: null,
      cover_image_url: null,
      publisher: null,
    });
    const enriched = enrichOpenLibraryWork({ description: { value: 'A portrait and a pact.' } }, edition!);
    expect(enriched.description).toBe('A portrait and a pact.');
  });

  it('normalises dates and text honestly', () => {
    expect(normalizePublicationDate('July 1890')).toBe('1890-07');
    expect(normalizePublicationDate('1890')).toBe('1890');
    expect(normalizePublicationDate('not a date')).toBeNull();
    expect(cleanText('<p>One</p><p><b>Two</b>.</p>', 100)).toBe('One Two.');
  });

  it('deduplicates identical editions while keeping distinct ones', () => {
    const google = normalizeGoogleVolume(googleVolume())!;
    const same = normalizeOpenLibraryDoc(openLibraryDoc({ isbn: ['9780141439570'] }))!;
    const other = normalizeOpenLibraryDoc(openLibraryDoc({ key: `${olWork}2`, isbn: ['9780141439846'] }))!;
    const result = dedupeEditions([google, same, other]);
    expect(result).toHaveLength(2);
    expect(new Set(result.map((edition) => edition.isbn))).toEqual(new Set(['9780141439570', '9780141439846']));
  });

  it('reports rate limits and server errors distinctly', () => {
    const rate = new Error('429') as Error & { status: number };
    rate.status = 429;
    const server = new Error('503') as Error & { status: number };
    server.status = 503;
    expect(providerFailureMessage('google_books', rate)).toContain('limiting requests');
    expect(providerFailureMessage('open_library', server)).toContain('having trouble');
    expect(providerFailureMessage('open_library', new Error('offline'))).toContain('could not be reached');
  });
});

describe('catalogue API', () => {
  it('searches both providers and normalizes their responses', async () => {
    const seen: string[] = [];
    stubCatalog((url) => {
      seen.push(url);
      if (url.includes('googleapis.com/books/v1/volumes')) {
        return Response.json({ items: [googleVolume()] });
      }
      if (url.includes('openlibrary.org/search.json')) {
        return Response.json({ docs: [openLibraryDoc()] });
      }
      return new Response(null, { status: 404 });
    });

    const response = await callApi('GET', '/api/catalog/search?q=Dorian%20Gray');
    expect(response.status).toBe(200);
    const body = (await response.json()) as CatalogSearchResponse;
    expect(body.query).toBe('Dorian Gray');
    expect(body.providers.map((status) => status.provider)).toEqual(['google_books', 'open_library']);
    expect(body.editions).toHaveLength(2);
    expect(body.warnings).toEqual([]);
    expect(seen.some((url) => url.includes('googleapis.com'))).toBe(true);
    expect(seen.some((url) => url.includes('openlibrary.org/search.json'))).toBe(true);
  });

  it('targets one provider, warns about skipped records, and surfaces rate limits', async () => {
    stubCatalog((url) => {
      if (url.includes('429')) return new Response(null, { status: 429 });
      if (url.includes('googleapis.com/books/v1/volumes')) {
        return Response.json({ items: [googleVolume(), { id: 'bad', volumeInfo: { title: 'No Author' } }] });
      }
      return new Response(null, { status: 503 });
    });

    const single = await callApi('GET', '/api/catalog/search?q=Dorian&provider=google_books');
    expect(single.status).toBe(200);
    const body = (await single.json()) as CatalogSearchResponse;
    expect(body.editions).toHaveLength(1);
    expect(body.warnings[0]).toContain('skipped');

    const failing = await callApi('GET', '/api/catalog/search?q=429');
    expect(failing.status).toBe(502);
    expect((await failing.json() as { detail: string }).detail).toContain('limiting requests');

    expect((await callApi('GET', '/api/catalog/search?q=%20%20')).status).toBe(422);
    expect((await callApi('GET', '/api/catalog/search?q=Dorian&provider=bogus')).status).toBe(422);
  });

  it('flags editions already on the shelf without hiding other editions', async () => {
    await postBook({
      title: 'The Picture of Dorian Gray',
      author: 'Oscar Wilde',
      isbn: '9780141439570',
      source_provider: 'google_books',
      source_id: googleId,
    });
    stubCatalog((url) =>
      url.includes('googleapis.com')
        ? Response.json({ items: [googleVolume()] })
        : Response.json({ docs: [openLibraryDoc()] }),
    );

    const response = await callApi('GET', '/api/catalog/search?q=Dorian');
    expect(response.status).toBe(200);
    const body = (await response.json()) as CatalogSearchResponse;
    const flagged = body.editions.filter((edition) => edition.already_in_library);
    expect(flagged).toHaveLength(1);
    expect(flagged[0].provider).toBe('google_books');
    expect(flagged[0].existing_book_id).toBeTruthy();
  });

  it('imports a chosen edition with provenance and stores its cover', async () => {
    stubCatalog((url) => {
      if (url.includes(`googleapis.com/books/v1/volumes/${googleId}`)) {
        return Response.json(googleVolume());
      }
      if (url.includes('books.google.com/thumbs')) {
        return new Response(PNG, { headers: { 'Content-Type': 'image/png' } });
      }
      return new Response(null, { status: 404 });
    });

    const edition = normalizeGoogleVolume(googleVolume())!;
    const response = await callApi('POST', '/api/catalog/import', { edition });
    expect(response.status).toBe(201);
    const book = (await response.json()) as Book;
    createdIds.add(book.id);
    expect(book).toMatchObject({
      title: 'The Picture of Dorian Gray',
      author: 'Oscar Wilde',
      description: 'A study of vanity.',
      isbn: '9780141439570',
      publisher: 'Penguin Classics',
      publication_date: '1890-07',
      language: 'English',
      genre: 'Fiction',
      categories: ['Fiction', 'Classics'],
      source_provider: 'google_books',
      source_id: googleId,
      reading_status: 'unread',
    });
    expect(book.cover_image_url).toMatch(/^\/api\/uploads\/covers\//);
    const cover = await callApi('GET', book.cover_image_url!);
    expect(cover.status).toBe(200);
    expect(Buffer.from(await cover.arrayBuffer()).equals(PNG)).toBe(true);
  });

  it('enriches an Open Library work and keeps the remote cover if storing fails', async () => {
    stubCatalog((url) => {
      if (url.endsWith(`${olWork}.json`)) {
        return Response.json({ description: { value: 'A portrait and a pact.' } });
      }
      if (url.includes('/editions.json')) return Response.json({ entries: [] });
      return new Response(null, { status: 502 });
    });

    const edition: CatalogEdition = normalizeOpenLibraryDoc(openLibraryDoc())!;
    const response = await callApi('POST', '/api/catalog/import', { edition });
    expect(response.status).toBe(201);
    const book = (await response.json()) as Book;
    createdIds.add(book.id);
    expect(book.description).toBe('A portrait and a pact.');
    expect(book.source_provider).toBe('open_library');
    expect(book.source_id).toBe(olWork);
    expect(book.cover_image_url).toBe('https://covers.openlibrary.org/b/id/827924-L.jpg');
  });

  it('returns 409 with the existing book instead of adding a duplicate', async () => {
    const existing = await postBook({ title: 'The Picture of Dorian Gray', author: 'Oscar Wilde' });
    stubCatalog(() => new Response(null, { status: 404 }));

    const edition: CatalogEdition = {
      provider: 'open_library',
      external_id: `/works/OL${marker}W`,
      title: 'Picture of Dorian Gray!',
      author: 'Oscar Wilde',
      subtitle: null,
      description: null,
      cover_image_url: null,
      isbn: null,
      publisher: null,
      publication_date: null,
      language: null,
      categories: [],
      source_url: null,
      already_in_library: false,
      existing_book_id: null,
    };
    const response = await callApi('POST', '/api/catalog/import', { edition });
    expect(response.status).toBe(409);
    const body = (await response.json()) as DuplicateBookErrorBody;
    expect(body.duplicate.id).toBe(existing.id);

    const otherEdition: CatalogEdition = {
      ...edition,
      external_id: `/works/OL${marker}-otherW`,
      title: `A Different Work ${marker}`,
      author: 'Someone Else',
    };
    const second = await callApi('POST', '/api/catalog/import', { edition: otherEdition });
    const secondText = await second.text();
    expect(second.status, secondText).toBe(201);
    createdIds.add((JSON.parse(secondText) as Book).id);
  });

  it('searches local books for showing and disambiguating deletions', async () => {
    await postBook({ title: 'Dracula', author: 'Bram Stoker' });
    await postBook({ title: 'Dracula', author: 'Bram Stoker', isbn: '9780141439846' });

    const matches = await (await callApi('GET', '/api/books/search?q=Dracula')).json() as { items: Book[]; total: number };
    expect(matches.total).toBe(2);
    expect(new Set(matches.items.map((book) => book.id)).size).toBe(2);
    expect((await (await callApi('GET', '/api/books/search?q=No%20Such%20Title')).json()).total).toBe(0);
  });
});
