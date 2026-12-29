// @vitest-environment jsdom
import { beforeAll, beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { installFakeIndexedDb } from '../helpers/fakeIndexedDb';
import type { Book } from '@frontend/types/book';
import type { NotebookEntry } from '@frontend/types/notebook';
import type { ReadingHistoryResponse } from '@frontend/types/reading';
import { offlineDb } from '@frontend/features/sync/offlineDb';
import {
  captureServerState,
  flushOutbox,
  getBookRevision,
  getEntryRevision,
  hasOfflineSnapshot,
  resolveConflict,
  syncEngine,
} from '@frontend/features/sync/syncEngine';
import { booksApi } from '@frontend/services/booksApi';
import { notebookApi } from '@frontend/services/notebookApi';

const BOOK_ID = '11111111-1111-4111-8111-111111111111';
const ENTRY_ID = '22222222-2222-4222-8222-222222222222';

function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    id: BOOK_ID,
    title: 'Jane Eyre',
    subtitle: null,
    author: 'Charlotte Brontë',
    description: null,
    cover_image_url: null,
    isbn: null,
    publisher: null,
    publication_date: null,
    language: null,
    genre: null,
    source_provider: null,
    source_id: null,
    source_url: null,
    categories: null,
    tags: [],
    current_page: null,
    total_pages: null,
    reading_percentage: null,
    reading_start_date: null,
    last_reading_date: null,
    completion_date: null,
    stamps: [],
    reading_status: 'unread',
    revision: 1,
    created_at: '2025-01-01T10:00:00.000Z',
    updated_at: '2025-01-01T10:00:00.000Z',
    ...overrides,
  };
}

function makeEntry(overrides: Partial<NotebookEntry> = {}): NotebookEntry {
  return {
    id: ENTRY_ID,
    book_id: BOOK_ID,
    title: 'Opening line',
    content: '<p>There was no possibility of taking a walk that day.</p>',
    entry_type: 'note',
    language: null,
    category: null,
    tags: [],
    attachments: [],
    revision: 1,
    created_at: '2025-01-02T10:00:00.000Z',
    updated_at: '2025-01-02T10:00:00.000Z',
    ...overrides,
  };
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/** In-memory server that enforces idempotency keys and optimistic concurrency. */
class FakeServer {
  books = new Map<string, Book>([[BOOK_ID, makeBook()]]);
  notebooks = new Map<string, NotebookEntry>([[`${BOOK_ID}:${ENTRY_ID}`, makeEntry()]]);
  ledger = new Map<string, { status: number; body: unknown }>();
  events: ReadingHistoryResponse['items'] = [];
  offline = false;
  /** Applies the mutation on the server, then simulates the connection dropping before the reply. */
  dropNextResponse = false;
  /** Simulates a second device editing the same book. */
  remoteBump = false;
  /** Fails the next request with a transient 503, as during a server restart. */
  failNextWith503 = false;

  private mutate(key: string | null, work: () => { status: number; body: unknown }): { status: number; body: unknown } {
    if (key && this.ledger.has(key)) return this.ledger.get(key)!;
    const result = work();
    if (key && result.status >= 200 && result.status < 300) this.ledger.set(key, result);
    return result;
  }

  async fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    if (this.offline) throw new TypeError('Failed to fetch');
    const url = new URL(String(input), 'http://library.test');
    const method = (init?.method ?? 'GET').toUpperCase();
    const headers = new Headers(init?.headers);
    const key = headers.get('Idempotency-Key');
    const base = headers.get('X-Base-Revision');
    const path = url.pathname.replace(/^\/api/, '');

    if (this.failNextWith503) {
      this.failNextWith503 = false;
      return jsonResponse(503, { detail: 'The library server is starting up.' });
    }

    if (method === 'GET' && path === '/sync/state') {
      return jsonResponse(200, {
        books: [...this.books.values()],
        categories: [],
        tags: [],
        history: { items: this.events, total: this.events.length, summary: null },
        stats: null,
        notebooks: [
          { bookId: BOOK_ID, entries: [...this.notebooks.values()].filter((entry) => entry.book_id === BOOK_ID) },
        ],
        preferences: {},
      });
    }

    const statusMatch = /^\/books\/([^/]+)\/status$/.exec(path);
    if (method === 'PATCH' && statusMatch) {
      const result = this.mutate(key, () => {
        const book = this.books.get(statusMatch[1]);
        if (!book) return { status: 404, body: { detail: 'Not found.' } };
        if (this.remoteBump) book.revision = (book.revision ?? 1) + 1;
        if (base !== null && Number(base) !== book.revision) {
          return { status: 409, body: { code: 'sync_conflict', detail: 'Conflict', server: book } };
        }
        const body = JSON.parse(String(init?.body)) as { reading_status: Book['reading_status'] };
        const updated = { ...book, reading_status: body.reading_status, revision: (book.revision ?? 1) + 1 };
        this.books.set(book.id, updated);
        this.events.push({
          id: `event-${this.events.length + 1}`,
          book_id: book.id,
          book_title: book.title,
          book_author: book.author,
          event_type: 'status_changed',
          from_status: book.reading_status,
          to_status: updated.reading_status,
          detail: null,
          event_date: new Date().toISOString().slice(0, 10),
          created_at: new Date().toISOString(),
        });
        return { status: 200, body: updated };
      });
      if (this.dropNextResponse) {
        this.dropNextResponse = false;
        throw new TypeError('Connection dropped after the server saved the change.');
      }
      return jsonResponse(result.status, result.body);
    }

    const createNoteMatch = /^\/books\/([^/]+)\/notebook$/.exec(path);
    if (method === 'POST' && createNoteMatch) {
      const result = this.mutate(key, () => {
        const body = JSON.parse(String(init?.body)) as NotebookEntryInput;
        const entry = makeEntry({ ...body, id: body.id, book_id: createNoteMatch[1], revision: 1 });
        this.notebooks.set(`${entry.book_id}:${entry.id}`, entry);
        return { status: 201, body: entry };
      });
      return jsonResponse(result.status, result.body);
    }

    const editNoteMatch = /^\/books\/([^/]+)\/notebook\/([^/]+)$/.exec(path);
    if (method === 'PUT' && editNoteMatch) {
      const result = this.mutate(key, () => {
        const entry = this.notebooks.get(`${editNoteMatch[1]}:${editNoteMatch[2]}`);
        if (!entry) return { status: 404, body: { detail: 'Not found.' } };
        if (base !== null && Number(base) !== entry.revision) {
          return { status: 409, body: { code: 'sync_conflict', detail: 'Conflict', server: entry } };
        }
        const body = JSON.parse(String(init?.body)) as Partial<NotebookEntry>;
        const updated = { ...entry, ...body, revision: (entry.revision ?? 1) + 1 };
        this.notebooks.set(`${entry.book_id}:${entry.id}`, updated);
        return { status: 200, body: updated };
      });
      return jsonResponse(result.status, result.body);
    }

    const attachmentMatch = /^\/books\/([^/]+)\/notebook\/([^/]+)\/attachments$/.exec(path);
    if (method === 'POST' && attachmentMatch) {
      const entry = this.notebooks.get(`${attachmentMatch[1]}:${attachmentMatch[2]}`);
      if (!entry) return jsonResponse(404, { detail: 'Not found.' });
      const result = this.mutate(key, () => {
        const attachment = {
          id: '44444444-4444-4444-8444-444444444444',
          entry_id: entry.id,
          book_id: entry.book_id,
          filename: 'page.txt',
          content_type: 'text/plain',
          byte_size: 12,
          url: `/api/uploads/notebook/44444444-4444-4444-8444-444444444444`,
          created_at: new Date().toISOString(),
        };
        this.notebooks.set(`${entry.book_id}:${entry.id}`, {
          ...entry,
          attachments: [...entry.attachments.filter((item) => item.id !== attachment.id), attachment],
        });
        return { status: 201, body: attachment };
      });
      return jsonResponse(result.status, result.body);
    }

    return jsonResponse(404, { detail: 'Not found.' });
  }
}

type NotebookEntryInput = Omit<NotebookEntry, 'revision' | 'created_at' | 'updated_at' | 'attachments'>;

let server: FakeServer;
let removeIndexedDb: () => void;

beforeAll(() => {
  removeIndexedDb = installFakeIndexedDb();
});

beforeEach(async () => {
  server = new FakeServer();
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => server.fetch(input, init));
  await offlineDb.clearAll();
  expect(await captureServerState()).toBe(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Version 6 offline-first synchronization', () => {
  it('hydrates a queryable offline snapshot with revisions and notebook entries', async () => {
    expect(hasOfflineSnapshot()).toBe(true);
    expect(getBookRevision(BOOK_ID)).toBe(1);
    expect(getEntryRevision(ENTRY_ID)).toBe(1);
    expect((await offlineDb.snapshot())?.books).toHaveLength(1);
    expect(await offlineDb.notebooksForBook(BOOK_ID)).toHaveLength(1);
  });

  it('launches and reads books, history, stats and notes while offline', async () => {
    server.offline = true;
    const list = await booksApi.list();
    expect(list.items[0].title).toBe('Jane Eyre');
    expect(await booksApi.get(BOOK_ID)).toMatchObject({ id: BOOK_ID });
    expect((await booksApi.stats()).total_books).toBe(1);
    expect((await notebookApi.list(BOOK_ID)).items[0].title).toBe('Opening line');
    expect(await notebookApi.summary(BOOK_ID)).toEqual({ entries: 1, attachments: 0 });
  });

  it('queues offline status changes and notes, then syncs them in order on reconnect', async () => {
    server.offline = true;
    const statusUpdate = await booksApi.updateStatus(BOOK_ID, 'reading');
    expect(statusUpdate.reading_status).toBe('reading');
    const note = await notebookApi.create(BOOK_ID, {
      title: 'Offline thought',
      content: '<p>Written on the train.</p>',
      entry_type: 'note',
      language: null,
      category: null,
      tags: [],
    });
    expect(note.id).toBeTruthy();

    const pending = await offlineDb.pending();
    expect(pending).toHaveLength(2);
    expect(pending[0].clientMutationId).not.toBe(pending[1].clientMutationId);

    server.offline = false;
    await flushOutbox();
    expect(await offlineDb.pending()).toHaveLength(0);
    expect(server.books.get(BOOK_ID)?.reading_status).toBe('reading');
    expect([...server.notebooks.values()].some((entry) => entry.title === 'Offline thought')).toBe(true);
    expect(getBookRevision(BOOK_ID)).toBe(2);
  });

  it('never duplicates a mutation when the connection drops after the server applied it', async () => {
    server.offline = true;
    await booksApi.updateStatus(BOOK_ID, 'read');
    const [queued] = await offlineDb.pending();
    const key = queued.clientMutationId;

    server.offline = false;
    server.dropNextResponse = true;
    // First attempt is saved by the server, but the reply is lost.
    await flushOutbox();
    expect(server.books.get(BOOK_ID)?.reading_status).toBe('read');
    expect(server.ledger.size).toBe(1);
    expect((await offlineDb.pending())[0].clientMutationId).toBe(key);

    // Automatic retry reuses the same Idempotency-Key and does not create another event.
    await flushOutbox();
    expect(server.ledger.size).toBe(1);
    expect(server.events.filter((event) => event.event_type === 'status_changed')).toHaveLength(1);
    expect(await offlineDb.pending()).toHaveLength(0);
  });

  it('records conflicts from another device and lets the reader choose server or local', async () => {
    server.offline = true;
    await booksApi.updateStatus(BOOK_ID, 'abandoned');
    server.offline = false;
    server.remoteBump = true;

    await flushOutbox();
    const conflicts = await offlineDb.conflicts();
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].server).toMatchObject({ code: 'sync_conflict' });

    await resolveConflict(conflicts[0].mutation.clientMutationId, 'server');
    expect(await offlineDb.conflicts()).toHaveLength(0);
    expect(server.books.get(BOOK_ID)?.reading_status).toBe('unread');
    expect((await offlineDb.snapshot())?.books[0].reading_status).toBe('unread');

    // A local edit on the same stale record is kept by rebasing onto the server copy.
    server.remoteBump = false;
    server.offline = true;
    await booksApi.updateStatus(BOOK_ID, 'reading');
    server.offline = false;
    server.remoteBump = true;
    await flushOutbox();
    const [second] = await offlineDb.conflicts();
    await resolveConflict(second.mutation.clientMutationId, 'local');
    expect(server.books.get(BOOK_ID)?.reading_status).toBe('reading');
    expect(await offlineDb.conflicts()).toHaveLength(0);
  });

  it('syncs an offline attachment upload without corrupting the cached note', async () => {
    server.offline = true;
    const entry = await notebookApi.create(BOOK_ID, {
      title: 'Annotated',
      content: '<p>Keep this text</p>',
      entry_type: 'note',
      language: null,
      category: null,
      tags: ['margin'],
    });
    const upload = await notebookApi.uploadAttachment(
      BOOK_ID,
      entry.id,
      new File(['hello pages'], 'page.txt', { type: 'text/plain' }),
    );
    expect(upload.id).toContain('pending:');
    const cachedBefore = (await offlineDb.notebooksForBook(BOOK_ID)).find((item) => item.id === entry.id)!;
    expect(cachedBefore.attachments).toHaveLength(1);
    expect(await offlineDb.getBlob(`pending:${(await offlineDb.pending())[1].clientMutationId}`)).toBeTruthy();

    server.offline = false;
    await flushOutbox();
    const cachedAfter = (await offlineDb.notebooksForBook(BOOK_ID)).find((item) => item.id === entry.id)!;
    expect(cachedAfter.title).toBe('Annotated');
    expect(cachedAfter.content).toBe('<p>Keep this text</p>');
    expect(cachedAfter.tags).toEqual(['margin']);
    expect(cachedAfter.attachments).toHaveLength(1);
    expect(cachedAfter.attachments[0].id).toBe('44444444-4444-4444-8444-444444444444');
    expect(await offlineDb.getBlob('44444444-4444-4444-8444-444444444444')).toBeTruthy();
  });

  it('keeps offline work queued through a transient 503 and retries successfully', async () => {
    server.offline = true;
    await booksApi.updateStatus(BOOK_ID, 'reading');
    server.offline = false;
    server.failNextWith503 = true;

    await flushOutbox();
    expect(await offlineDb.pending()).toHaveLength(1);
    expect((await offlineDb.pending())[0].lastError).toContain('starting up');
    expect(syncEngine.getStatus().error).toContain('saved on this device');
    expect(server.books.get(BOOK_ID)?.reading_status).toBe('unread');

    await flushOutbox();
    expect(await offlineDb.pending()).toHaveLength(0);
    expect(server.books.get(BOOK_ID)?.reading_status).toBe('reading');
    expect(syncEngine.getStatus().error).toBeNull();
  });

  it('shows the same collection on a second device after synchronization', async () => {
    server.offline = true;
    await booksApi.updateStatus(BOOK_ID, 'read');
    await notebookApi.create(BOOK_ID, {
      title: 'Shared note',
      content: '<p>From phone.</p>',
      entry_type: 'note',
      language: null,
      category: null,
      tags: [],
    });
    server.offline = false;
    await syncEngine.flushOutbox();

    // Device B starts from an empty local cache and captures the server state.
    await offlineDb.clearAll();
    expect(await captureServerState()).toBe(true);
    const books = (await offlineDb.snapshot())?.books ?? [];
    const entries = await offlineDb.notebooksForBook(BOOK_ID);
    expect(books[0].reading_status).toBe('read');
    expect(entries.map((entry) => entry.title).sort()).toEqual(['Opening line', 'Shared note']);
  });
});
