// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Book } from '../types/book';
import type { CatalogEdition } from '../types/catalog';
import { LibraryPage } from './LibraryPage';

/**
 * Interaction tests for the interface. The network boundary (fetch) is
 * replaced by a small in-memory stand-in for the REST API so these tests are
 * about behaviour on screen. Persistence is proven elsewhere, against the
 * real database (tests/api, tests/integration and backend/tests).
 */

function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    id: 'book-1',
    title: 'Dracula',
    subtitle: null,
    author: 'Bram Stoker',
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
    created_at: '2025-01-01T10:00:00.000Z',
    updated_at: '2025-01-01T10:00:00.000Z',
    ...overrides,
  };
}

interface RecordedCall {
  method: string;
  path: string;
  body: Record<string, unknown> | undefined;
}

function makeEdition(overrides: Partial<CatalogEdition> = {}): CatalogEdition {
  return {
    provider: 'google_books',
    external_id: 'gb:dorian-1',
    title: 'The Picture of Dorian Gray',
    subtitle: null,
    author: 'Oscar Wilde',
    description: 'A study of vanity and eternal youth.',
    cover_image_url: null,
    isbn: '9780141439570',
    publisher: 'Penguin Classics',
    publication_date: '2003',
    language: 'en',
    categories: ['Fiction'],
    source_url: 'https://books.google.com/books?id=dorian-1',
    already_in_library: false,
    existing_book_id: null,
    ...overrides,
  };
}

interface FakeApiOptions {
  listFailures?: number;
  editions?: CatalogEdition[];
  catalogFailures?: number;
  importFailures?: number;
  duplicateBook?: Book;
  notebookSummary?: { entries: number; attachments: number };
}

function installFakeApi(initialBooks: Book[], options: FakeApiOptions = {}) {
  let books = [...initialBooks];
  let listFailures = options.listFailures ?? 0;
  let catalogFailures = options.catalogFailures ?? 0;
  let importFailures = options.importFailures ?? 0;
  const editions = options.editions ?? [makeEdition(), makeEdition({
    provider: 'open_library',
    external_id: 'OL:dorian-2',
    publisher: 'Oxford University Press',
    publication_date: '2008',
    isbn: '9780199535989',
    source_url: 'https://openlibrary.org/books/OL:dorian-2',
  })];
  const calls: RecordedCall[] = [];

  const reply = (status: number, body?: unknown) =>
    new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    const pathname = path.split('?')[0];
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
    calls.push({ method, path: pathname, body });

    if (pathname === '/api/books' && method === 'GET') {
      if (listFailures > 0) {
        listFailures -= 1;
        return reply(500, { detail: 'The catalogue drawer is stuck.' });
      }
      const params = new URLSearchParams(path.split('?')[1] ?? '');
      const q = (params.get('q') ?? '').toLocaleLowerCase().trim();
      const status = params.get('status');
      const category = params.get('category')?.toLocaleLowerCase();
      const tag = params.get('tag')?.toLocaleLowerCase();
      const filtered = books.filter((book) => {
        if (status && book.reading_status !== status) return false;
        if (category && !(book.categories ?? []).some((c) => c.toLocaleLowerCase() === category)) return false;
        if (tag && !book.tags.some((t) => t.toLocaleLowerCase() === tag)) return false;
        if (q) {
          const haystack = [book.title, book.author, book.isbn, book.genre, ...(book.categories ?? []), ...book.tags]
            .filter(Boolean)
            .join(' ')
            .toLocaleLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      });
      const sort = params.get('sort') ?? 'created_at';
      const sign = params.get('direction') === 'asc' ? 1 : -1;
      filtered.sort((a, b) => {
        const left = String(a[sort as keyof Book] ?? '');
        const right = String(b[sort as keyof Book] ?? '');
        return sign * left.localeCompare(right);
      });
      return reply(200, { items: filtered, total: filtered.length });
    }
    if (pathname === '/api/books' && method === 'POST') {
      const created = makeBook({ ...(body as Partial<Book>), id: `book-${books.length + 100}` });
      books = [...books, created];
      return reply(201, created);
    }
    if (pathname === '/api/categories' && method === 'GET') {
      return reply(200, {
        items: [
          { id: 'cat-1', name: 'Fiction', is_preset: true, created_at: '2025-01-01T00:00:00.000Z' },
          { id: 'cat-2', name: 'Fantasy', is_preset: false, created_at: '2025-01-01T00:00:00.000Z' },
        ],
        total: 2,
      });
    }
    if (pathname === '/api/tags' && method === 'GET') {
      return reply(200, {
        items: [{ id: 'tag-1', name: 'Favourite', created_at: '2025-01-01T00:00:00.000Z' }],
        total: 1,
      });
    }
    if (pathname === '/api/history' && method === 'GET') {
      return reply(200, {
        items: [
          {
            id: 'event-1',
            book_id: 'book-1',
            book_title: 'Dracula',
            book_author: 'Bram Stoker',
            event_type: 'added',
            from_status: null,
            to_status: 'unread',
            detail: 'Added to the collection',
            event_date: '2025-01-01',
            created_at: '2025-01-01T10:00:00.000Z',
          },
        ],
        total: 1,
        summary: {
          books_added: 1,
          status_changes: 0,
          progress_updates: 0,
          completed_events: 0,
          abandoned_events: 0,
        },
      });
    }
    if (pathname === '/api/stats' && method === 'GET') {
      return reply(200, {
        total_books: books.length,
        read_books: books.filter((b) => b.reading_status === 'read').length,
        unread_books: books.filter((b) => b.reading_status === 'unread').length,
        reading_books: books.filter((b) => b.reading_status === 'reading').length,
        abandoned_books: books.filter((b) => b.reading_status === 'abandoned').length,
        completed_over_time: [],
        activity_over_time: [],
        added_over_time: [],
        genre_distribution: [],
        category_distribution: [],
        tag_distribution: [],
        recently_added: [],
        books_with_start_date: 0,
        books_with_completion_date: 0,
        reading_start_dates: [],
        completion_dates: [],
      });
    }

    if (path.startsWith('/api/catalog/search') && method === 'GET') {
      if (catalogFailures > 0) {
        catalogFailures -= 1;
        return reply(503, { detail: 'The external catalogues are temporarily unavailable.' });
      }
      return reply(200, {
        query: new URLSearchParams(path.split('?')[1]).get('q') ?? '',
        editions,
        providers: [
          { provider: 'google_books', ok: true, count: editions.length, message: null },
          { provider: 'open_library', ok: true, count: 0, message: null },
        ],
        warnings: [],
      });
    }
    if (path === '/api/catalog/import' && method === 'POST') {
      if (options.duplicateBook) {
        return reply(409, {
          detail: 'That book is already in the library.',
          duplicate: options.duplicateBook,
        });
      }
      if (importFailures > 0) {
        importFailures -= 1;
        return reply(502, { detail: 'The cover could not be retrieved.' });
      }
      const edition = (body as { edition: CatalogEdition }).edition;
      const created = makeBook({
        id: `book-${books.length + 100}`,
        title: edition.title,
        subtitle: edition.subtitle,
        author: edition.author,
        description: edition.description,
        cover_image_url: edition.cover_image_url,
        isbn: edition.isbn,
        publisher: edition.publisher,
        publication_date: edition.publication_date,
        language: edition.language,
        genre: edition.categories[0] ?? null,
        source_provider: edition.provider,
        source_id: edition.external_id,
        source_url: edition.source_url,
        categories: edition.categories,
        reading_status: 'unread',
      });
      books = [...books, created];
      return reply(201, created);
    }
    if (path.startsWith('/api/books/search') && method === 'GET') {
      const query = (new URLSearchParams(path.split('?')[1]).get('q') ?? '').toLowerCase();
      const matches = books.filter((book) =>
        `${book.title} ${book.author} ${book.isbn ?? ''}`.toLowerCase().includes(query),
      );
      return reply(200, { items: matches, total: matches.length });
    }

    const summaryMatch = /^\/api\/books\/([^/]+)\/notebook\/summary$/.exec(pathname);
    if (summaryMatch && method === 'GET') {
      return reply(200, options.notebookSummary ?? { entries: 0, attachments: 0 });
    }

    const detailMatch = /^\/api\/books\/([^/]+)$/.exec(pathname);
    if (detailMatch && method === 'GET') {
      const found = books.find((book) => book.id === detailMatch[1]);
      return found ? reply(200, found) : reply(404, { detail: 'That book is not in the library.' });
    }
    const progressMatch = /^\/api\/books\/([^/]+)\/progress$/.exec(pathname);
    if (progressMatch && method === 'PATCH') {
      books = books.map((book) => {
        if (book.id !== progressMatch[1]) return book;
        const patch = body as Partial<Book>;
        const current = patch.current_page ?? null;
        const total = patch.total_pages ?? null;
        const percentage =
          patch.reading_percentage ??
          (current !== null && total ? Math.min(100, Math.round((current / total) * 100)) : null);
        return {
          ...book,
          ...patch,
          reading_percentage: percentage,
          stamps: [
            ...book.stamps.filter((s) => s.stamp_type !== 'added'),
            ...(patch.completion_date ? [] : []),
          ],
        };
      });
      const updated = books.find((book) => book.id === progressMatch[1]);
      return updated ? reply(200, updated) : reply(404, { detail: 'That book is not in the library.' });
    }
    const stampsMatch = /^\/api\/books\/([^/]+)\/stamps(?:\/([^/]+))?$/.exec(pathname);
    if (stampsMatch && method === 'POST') {
      books = books.map((book) => {
        if (book.id !== stampsMatch[1]) return book;
        const stamp = {
          id: `stamp-${book.stamps.length + 1}`,
          book_id: book.id,
          ...(body as Record<string, unknown>),
          stamp_date: (body as { stamp_date?: string | null }).stamp_date ?? null,
          created_at: '2025-01-01T00:00:00.000Z',
        } as Book['stamps'][number];
        return { ...book, stamps: [...book.stamps, stamp] };
      });
      const updated = books.find((book) => book.id === stampsMatch[1]);
      return reply(201, updated?.stamps.at(-1));
    }
    if (stampsMatch && stampsMatch[2] && method === 'DELETE') {
      books = books.map((book) =>
        book.id === stampsMatch[1]
          ? { ...book, stamps: book.stamps.filter((stamp) => stamp.id !== stampsMatch[2]) }
          : book,
      );
      return new Response(null, { status: 204 });
    }

    const match = /^\/api\/books\/([^/]+)(\/status)?$/.exec(pathname);
    const existing = match ? books.find((book) => book.id === match[1]) : undefined;
    if (!match || !existing) return reply(404, { detail: 'That book is not in the library.' });

    if (method === 'DELETE') {
      const confirmed = new URLSearchParams(path.split('?')[1]).get('confirm_notebook_deletion') === 'true';
      const summary = options.notebookSummary ?? { entries: 0, attachments: 0 };
      if (summary.entries > 0 && !confirmed) {
        return reply(409, {
          detail: 'This book has a notebook. Confirm that its notes and attachments will also be removed.',
          notebook_summary: summary,
        });
      }
      books = books.filter((book) => book.id !== existing.id);
      return new Response(null, { status: 204 });
    }
    if (method === 'PUT' || (method === 'PATCH' && match[2])) {
      const updated = { ...existing, ...(body as Partial<Book>) };
      books = books.map((book) => (book.id === existing.id ? updated : book));
      return reply(200, updated);
    }
    return reply(404, { detail: 'Not found.' });
  });

  return { calls };
}

const library = [
  makeBook({ id: 'book-1', title: 'Dracula', author: 'Bram Stoker', reading_status: 'unread' }),
  makeBook({
    id: 'book-2',
    title: 'Piranesi',
    author: 'Susanna Clarke',
    reading_status: 'reading',
    description: 'A House of endless halls, statues and tides.',
    publisher: 'Bloomsbury Publishing',
    publication_date: '2020-09-15',
    isbn: '9781635575637',
  }),
  makeBook({ id: 'book-3', title: 'Jane Eyre', author: 'Charlotte Brontë', reading_status: 'read' }),
];

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe('the library', () => {
  it('loads books from the API and stands each on the shelf for its status', async () => {
    const { calls } = installFakeApi(library);
    render(<LibraryPage />);

    expect(screen.getByText(/fetching the catalogue/)).toBeTruthy();

    const unread = await screen.findByRole('region', { name: 'Unread' });
    const reading = screen.getByRole('region', { name: 'Currently Reading' });
    const read = screen.getByRole('region', { name: 'Read' });

    expect(within(unread).getByRole('button', { name: 'Dracula by Bram Stoker. Unread.' })).toBeTruthy();
    expect(within(reading).getByRole('button', { name: 'Piranesi by Susanna Clarke. Currently reading.' })).toBeTruthy();
    expect(within(read).getByRole('button', { name: 'Jane Eyre by Charlotte Brontë. Read.' })).toBeTruthy();
    expect(within(unread).queryByRole('button', { name: /Jane Eyre/ })).toBeNull();

    expect(calls).toEqual(expect.arrayContaining([expect.objectContaining({ method: 'GET', path: '/api/books' })]));
    const overview = screen.getByRole('heading', { name: 'The Little Library' });
    expect(overview).toBeTruthy();
    expect(document.querySelector('.overview__total dd')?.textContent).toBe('3');
  });

  it('shows the error state when the catalogue cannot be loaded, and recovers on retry', async () => {
    installFakeApi(library, { listFailures: 1 });
    const user = userEvent.setup();
    render(<LibraryPage />);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('The catalogue could not be opened');
    expect(alert.textContent).toContain('The catalogue drawer is stuck.');

    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: /^Dracula by Bram Stoker/ })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('opens a book, shows its cover and details, turns it around and returns it', async () => {
    installFakeApi(library);
    const user = userEvent.setup();
    render(<LibraryPage />);

    await user.click(await screen.findByRole('button', { name: /^Piranesi by Susanna Clarke/ }));
    const detail = await screen.findByRole('dialog', { name: 'Piranesi' });

    // Front cover, title, author and bibliographic details.
    expect(await within(detail).findByRole('img', { name: 'Front cover of Piranesi by Susanna Clarke' })).toBeTruthy();
    expect(within(detail).getByText('by Susanna Clarke')).toBeTruthy();
    expect(within(detail).getByText('Bloomsbury Publishing', { selector: 'dd' })).toBeTruthy();
    expect(within(detail).getByText('15 September 2020')).toBeTruthy();
    expect(within(detail).getByText('9781635575637', { selector: 'dd' })).toBeTruthy();

    // Turn the book around: the back cover carries the description.
    const back = detail.querySelector('.book3d__face--back');
    expect(back?.getAttribute('aria-hidden')).toBe('true');
    await user.click(within(detail).getByRole('button', { name: 'Turn the book around' }));
    expect(back?.getAttribute('aria-hidden')).toBe('false');
    expect(back?.textContent).toContain('A House of endless halls, statues and tides.');
    expect(within(detail).getByRole('button', { name: 'Show the front cover' })).toBeTruthy();

    await user.click(within(detail).getByRole('button', { name: /Return to the shelves/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 3000 });
    expect(screen.getByRole('button', { name: /^Piranesi by Susanna Clarke/ })).toBeTruthy();
  });

  it('moves a book to the matching shelf when its reading status changes', async () => {
    const { calls } = installFakeApi(library);
    const user = userEvent.setup();
    render(<LibraryPage />);

    await user.click(await screen.findByRole('button', { name: /^Dracula by Bram Stoker/ }));
    const detail = await screen.findByRole('dialog', { name: 'Dracula' });
    await user.click(within(detail).getByRole('radio', { name: 'Read' }));

    const read = screen.getByRole('region', { name: 'Read' });
    await waitFor(() =>
      expect(within(read).getByRole('button', { name: 'Dracula by Bram Stoker. Read.' })).toBeTruthy(),
    );
    expect(within(screen.getByRole('region', { name: 'Unread' })).queryByRole('button', { name: /Dracula/ })).toBeNull();
    expect(await within(detail).findByText('Moved to the “Read” shelf.')).toBeTruthy();
    expect(calls).toContainEqual({
      method: 'PATCH',
      path: '/api/books/book-1/status',
      body: { reading_status: 'read' },
    });
  });

  it('validates the add-book form and shelves the new book where it belongs', async () => {
    const { calls } = installFakeApi(library);
    const user = userEvent.setup();
    render(<LibraryPage />);
    await screen.findByRole('region', { name: 'Unread' });

    await user.click(screen.getByRole('button', { name: 'Add a book' }));
    const form = await screen.findByRole('dialog', { name: 'Add a book to the library' });

    // Submitting an empty form explains what is missing and sends nothing.
    await user.click(within(form).getByRole('button', { name: 'Shelve this book' }));
    expect(within(form).getByText('A title is required.')).toBeTruthy();
    expect(within(form).getByText('An author is required.')).toBeTruthy();
    expect(calls.some((call) => call.method === 'POST')).toBe(false);

    await user.type(within(form).getByLabelText(/^Title/), '  Rebecca ');
    await user.type(within(form).getByLabelText(/^Author/), 'Daphne du Maurier');
    await user.type(within(form).getByLabelText(/^ISBN/), '12345');
    await user.click(within(form).getByRole('button', { name: 'Shelve this book' }));
    expect(within(form).getByText('An ISBN has 10 or 13 digits (hyphens and spaces are fine).')).toBeTruthy();

    await user.clear(within(form).getByLabelText(/^ISBN/));
    await user.type(within(form).getByLabelText(/^ISBN/), '978-0-380-73040-7');
    await user.click(within(form).getByRole('radio', { name: 'Currently Reading' }));
    await user.click(within(form).getByRole('button', { name: 'Shelve this book' }));

    const reading = screen.getByRole('region', { name: 'Currently Reading' });
    expect(
      await within(reading).findByRole('button', { name: 'Rebecca by Daphne du Maurier. Currently reading.' }),
    ).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    const post = calls.find((call) => call.method === 'POST');
    expect(post?.body).toMatchObject({
      title: 'Rebecca',
      author: 'Daphne du Maurier',
      isbn: '9780380730407',
      reading_status: 'reading',
      subtitle: null,
    });
  });

  it('asks for confirmation before removing a book', async () => {
    const { calls } = installFakeApi(library);
    const user = userEvent.setup();
    render(<LibraryPage />);

    await user.click(await screen.findByRole('button', { name: /^Jane Eyre by Charlotte Brontë/ }));
    const detail = await screen.findByRole('dialog', { name: 'Jane Eyre' });

    // Changing one's mind keeps the book.
    await user.click(within(detail).getByRole('button', { name: 'Remove from library' }));
    const confirmation = await screen.findByRole('dialog', { name: 'Remove this book?' });
    await user.click(within(confirmation).getByRole('button', { name: 'Keep the book' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Remove this book?' })).toBeNull());
    expect(calls.some((call) => call.method === 'DELETE')).toBe(false);

    // Confirming removes it from the shelves.
    await user.click(within(detail).getByRole('button', { name: 'Remove from library' }));
    const secondConfirmation = await screen.findByRole('dialog', { name: 'Remove this book?' });
    await user.click(within(secondConfirmation).getByRole('button', { name: 'Remove permanently' }));

    await waitFor(() => expect(screen.queryByRole('button', { name: /^Jane Eyre/ })).toBeNull());
    expect(calls).toContainEqual({ method: 'DELETE', path: '/api/books/book-3', body: undefined });
    expect(await screen.findByText('“Jane Eyre” was removed from the library.')).toBeTruthy();
  });

  it('describes notebook loss before removing a book that has a notebook', async () => {
    installFakeApi(library, { notebookSummary: { entries: 3, attachments: 2 } });
    const user = userEvent.setup();
    render(<LibraryPage />);

    await user.click(await screen.findByRole('button', { name: /^Jane Eyre by Charlotte Brontë/ }));
    const detail = await screen.findByRole('dialog', { name: 'Jane Eyre' });
    expect(within(detail).getByRole('button', { name: 'Open notebook (3)' })).toBeTruthy();

    await user.click(within(detail).getByRole('button', { name: 'Remove from library' }));
    const confirmation = await screen.findByRole('dialog', { name: 'Remove this book?' });
    await waitFor(() =>
      expect(within(confirmation).getByText(/3 notebook entries and 2 attached files/)).toBeTruthy(),
    );
    await user.click(within(confirmation).getByRole('button', { name: 'Remove permanently' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Jane Eyre/ })).toBeNull());
  });

  it('edits a book and shows the amended details', async () => {
    const { calls } = installFakeApi(library);
    const user = userEvent.setup();
    render(<LibraryPage />);

    await user.click(await screen.findByRole('button', { name: /^Piranesi by Susanna Clarke/ }));
    const detail = await screen.findByRole('dialog', { name: 'Piranesi' });
    await user.click(within(detail).getByRole('button', { name: 'Edit details' }));

    // The form opens filled in with the book's current details.
    const form = await screen.findByRole('dialog', { name: 'Amend the details of this book' });
    const titleField = within(form).getByLabelText(/^Title/) as HTMLInputElement;
    expect(titleField.value).toBe('Piranesi');
    expect((within(form).getByLabelText(/^ISBN/) as HTMLInputElement).value).toBe('9781635575637');

    await user.clear(titleField);
    await user.type(titleField, 'Piranesi (Illustrated)');
    await user.click(within(form).getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('dialog', { name: 'Piranesi (Illustrated)' })).toBeTruthy();
    expect(calls.find((call) => call.method === 'PUT')).toMatchObject({
      path: '/api/books/book-2',
      body: {
        title: 'Piranesi (Illustrated)',
        author: 'Susanna Clarke',
        isbn: '9781635575637',
        publication_date: '2020-09-15',
        reading_status: 'reading',
      },
    });
    expect(
      screen.getByRole('button', { name: 'Piranesi (Illustrated) by Susanna Clarke. Currently reading.' }),
    ).toBeTruthy();
  });

  it('invites the reader to add a first book when the library is empty', async () => {
    installFakeApi([]);
    const user = userEvent.setup();
    render(<LibraryPage />);

    expect(await screen.findByText('The shelves are bare')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Unread' })).queryAllByRole('button')).toHaveLength(0);
    expect(screen.getByText('No book is open at the moment.')).toBeTruthy();
    expect(document.querySelector('.overview__total dd')?.textContent).toBe('0');

    await user.click(screen.getByRole('button', { name: 'Add your first book' }));
    expect(await screen.findByRole('dialog', { name: 'Add a book to the library' })).toBeTruthy();
  });

  describe('the librarian', () => {
    async function openDesk(user: ReturnType<typeof userEvent.setup>) {
      await user.click(await screen.findByRole('button', { name: 'Talk to the Librarian' }));
      return screen.findByRole('dialog', { name: 'Miss Beatrice Wren' });
    }

    /** The conversation log, ignoring the speech bubble that repeats the latest line. */
    function log(desk: HTMLElement) {
      return within(within(desk).getByRole('log', { name: 'Conversation with the librarian' }));
    }

    it('greets the reader from her desk inside the library with her sprite and quick actions', async () => {
      installFakeApi(library);
      const user = userEvent.setup();
      render(<LibraryPage />);
      await screen.findByRole('region', { name: 'Unread' });

      const desk = await openDesk(user);
      expect(within(desk).getByText('Keeper of the Catalogue')).toBeTruthy();
      expect(desk.querySelector('.librarian-sprite')).toBeTruthy();
      expect(log(desk).getByText(/I see 3 volumes in your care/)).toBeTruthy();
      expect(within(desk).getByRole('button', { name: 'I want to add a book' })).toBeTruthy();
      expect(screen.getByRole('region', { name: 'Unread' })).toBeTruthy();

      await user.click(within(desk).getByRole('button', { name: 'Leave the desk' }));
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Miss Beatrice Wren' })).toBeNull());
    });

    it('shows matching editions, asks which one, then asks for confirmation before shelving', async () => {
      const { calls } = installFakeApi(library);
      const user = userEvent.setup();
      render(<LibraryPage />);
      await screen.findByRole('region', { name: 'Unread' });

      const desk = await openDesk(user);
      await user.click(within(desk).getByRole('button', { name: 'I want to add a book' }));
      expect(await log(desk).findByText(/What title shall I look for/)).toBeTruthy();

      await user.type(within(desk).getByLabelText('Message to the librarian'), 'Find The Picture of Dorian Gray');
      await user.click(within(desk).getByRole('button', { name: 'Send' }));

      expect(await log(desk).findByText(/I found 2 editions for/)).toBeTruthy();
      const editions = log(desk).getAllByRole('button', { name: 'Choose this edition' });
      expect(editions).toHaveLength(2);
      expect(calls.some((call) => call.path === '/api/catalog/import')).toBe(false);

      await user.click(editions[1]);
      expect(await log(desk).findByText(/Shall I add “The Picture of Dorian Gray”/)).toBeTruthy();
      expect(calls.some((call) => call.path === '/api/catalog/import')).toBe(false);

      await user.click(within(desk).getByRole('button', { name: 'Yes, shelve this edition' }));
      expect(await log(desk).findByText(/is now on the Unread shelf/)).toBeTruthy();

      const imports = calls.filter((call) => call.path === '/api/catalog/import');
      expect(imports).toHaveLength(1);
      expect(imports[0].body).toMatchObject({
        edition: { provider: 'open_library', external_id: 'OL:dorian-2', isbn: '9780199535989' },
      });
      expect(calls.some((call) => call.path === '/api/books' && call.method === 'POST')).toBe(false);
      await waitFor(() =>
        expect(
          within(screen.getByRole('region', { name: 'Unread' })).getByRole('button', {
            name: 'The Picture of Dorian Gray by Oscar Wilde. Unread.',
          }),
        ).toBeTruthy(),
      );
    });

    it('cancels an add at both steps without changing the collection', async () => {
      const { calls } = installFakeApi(library);
      const user = userEvent.setup();
      render(<LibraryPage />);
      await screen.findByRole('region', { name: 'Unread' });

      const desk = await openDesk(user);
      await user.click(within(desk).getByRole('button', { name: 'Find The Picture of Dorian Gray' }));
      await log(desk).findByText(/Please choose the one you meant/);
      await user.click(within(desk).getByRole('button', { name: 'Cancel' }));
      expect(await log(desk).findByText('No problem. Nothing has been added or changed.')).toBeTruthy();

      await user.click(within(desk).getByRole('button', { name: 'Find The Picture of Dorian Gray' }));
      const editions = await log(desk).findAllByRole('button', { name: 'Choose this edition' });
      await user.click(editions[0]);
      await log(desk).findByRole('button', { name: 'Yes, shelve this edition' });
      await user.click(within(desk).getByRole('button', { name: 'Cancel' }));
      expect(log(desk).getAllByText('No problem. Nothing has been added or changed.')).toHaveLength(2);
      expect(calls.some((call) => call.path === '/api/catalog/import')).toBe(false);
      expect(document.querySelectorAll('[data-book-id]')).toHaveLength(3);
    });

    it('offers to open the existing entry when a duplicate is detected on import', async () => {
      installFakeApi(library, { editions: [makeEdition()], duplicateBook: library[0] });
      const user = userEvent.setup();
      render(<LibraryPage />);
      await screen.findByRole('region', { name: 'Unread' });

      const desk = await openDesk(user);
      await user.click(within(desk).getByRole('button', { name: 'Find The Picture of Dorian Gray' }));
      await user.click(await log(desk).findByRole('button', { name: 'Choose this edition' }));
      await user.click(await log(desk).findByRole('button', { name: 'Yes, shelve this edition' }));

      expect(await log(desk).findByText(/“Dracula” is already on your unread shelf/)).toBeTruthy();
      await user.click(log(desk).getByRole('button', { name: 'Open existing book' }));
      expect(await screen.findByRole('dialog', { name: 'Dracula' })).toBeTruthy();
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Miss Beatrice Wren' })).toBeNull());
    });

    it('shows a search failure and lets the reader retry', async () => {
      installFakeApi(library, { catalogFailures: 1 });
      const user = userEvent.setup();
      render(<LibraryPage />);
      await screen.findByRole('region', { name: 'Unread' });

      const desk = await openDesk(user);
      await user.click(within(desk).getByRole('button', { name: 'Find The Picture of Dorian Gray' }));
      expect(await log(desk).findByRole('alert')).toBeTruthy();
      expect(log(desk).getByRole('alert').textContent).toContain('temporarily unavailable');

      await user.click(log(desk).getByRole('button', { name: 'Try searching again' }));
      expect(await log(desk).findAllByRole('button', { name: 'Choose this edition' })).toHaveLength(2);
    });

    it('shows a book already in the collection and opens its entry', async () => {
      installFakeApi(library);
      const user = userEvent.setup();
      render(<LibraryPage />);
      await screen.findByRole('region', { name: 'Unread' });

      const desk = await openDesk(user);
      await user.click(within(desk).getByRole('button', { name: 'Show me a book I already have' }));
      expect(await log(desk).findByText('Here is “Dracula” from your collection:')).toBeTruthy();
      await user.click(log(desk).getByRole('button', { name: 'Open book' }));
      expect(await screen.findByRole('dialog', { name: 'Dracula' })).toBeTruthy();
    });

    it('identifies an ambiguous deletion, asks which book, and deletes only after explicit confirmation', async () => {
      const ambiguous = [
        makeBook({ id: 'book-1', title: 'Dracula', author: 'Bram Stoker' }),
        makeBook({ id: 'book-4', title: 'Dracula', author: 'Bram Stoker', isbn: '9780141439846', publication_date: '1992' }),
      ];
      const { calls } = installFakeApi(ambiguous);
      const user = userEvent.setup();
      render(<LibraryPage />);
      await screen.findByRole('region', { name: 'Unread' });

      const desk = await openDesk(user);
      await user.type(within(desk).getByLabelText('Message to the librarian'), 'Delete Dracula');
      await user.click(within(desk).getByRole('button', { name: 'Send' }));

      expect(await log(desk).findByText('I found 2 books that could be “Dracula”. Which one did you mean?')).toBeTruthy();
      expect(calls.some((call) => call.method === 'DELETE')).toBe(false);
      const removeButtons = log(desk).getAllByRole('button', { name: 'Remove this book' });
      expect(removeButtons).toHaveLength(2);

      await user.click(removeButtons[1]);
      expect(await log(desk).findByText(/Shall I remove “Dracula” by Bram Stoker/)).toBeTruthy();
      expect(calls.some((call) => call.method === 'DELETE')).toBe(false);

      await user.click(log(desk).getByRole('button', { name: 'Yes, remove it' }));
      expect(await log(desk).findByText('“Dracula” has been removed from the library.')).toBeTruthy();
      expect(calls.filter((call) => call.method === 'DELETE')).toEqual([
        { method: 'DELETE', path: '/api/books/book-4', body: undefined },
      ]);
      expect(screen.getByRole('button', { name: 'Dracula by Bram Stoker. Unread.' })).toBeTruthy();
    });

    it('cancels a deletion and leaves the collection unchanged', async () => {
      const { calls } = installFakeApi(library);
      const user = userEvent.setup();
      render(<LibraryPage />);
      await screen.findByRole('region', { name: 'Unread' });

      const desk = await openDesk(user);
      await user.click(within(desk).getByRole('button', { name: 'I want to delete a book' }));
      expect(await log(desk).findByText(/Which book would you like me to remove/)).toBeTruthy();
      await user.type(within(desk).getByLabelText('Message to the librarian'), 'Jane Eyre');
      await user.click(within(desk).getByRole('button', { name: 'Send' }));

      expect(await log(desk).findByText(/Shall I remove “Jane Eyre”/)).toBeTruthy();
      await user.click(log(desk).getByRole('button', { name: 'Keep the book' }));
      expect(await log(desk).findByText('Very well, I shall leave your collection exactly as it is.')).toBeTruthy();
      expect(calls.some((call) => call.method === 'DELETE')).toBe(false);
      expect(screen.getByRole('button', { name: 'Jane Eyre by Charlotte Brontë. Read.' })).toBeTruthy();
    });
  });

  describe('reading management', () => {
    it('shelves a book as Abandoned while keeping its notebook', async () => {
      const { calls } = installFakeApi(library, { notebookSummary: { entries: 3, attachments: 1 } });
      const user = userEvent.setup();
      render(<LibraryPage />);

      await user.click(await screen.findByRole('button', { name: /^Dracula by Bram Stoker/ }));
      const detail = await screen.findByRole('dialog', { name: 'Dracula' });
      expect(within(detail).getByRole('button', { name: 'Open notebook (3)' })).toBeTruthy();

      await user.click(within(detail).getByRole('radio', { name: 'Abandoned' }));
      const abandoned = screen.getByRole('region', { name: 'Abandoned' });
      await waitFor(() =>
        expect(within(abandoned).getByRole('button', { name: 'Dracula by Bram Stoker. Abandoned.' })).toBeTruthy(),
      );
      expect(within(detail).getByRole('button', { name: 'Open notebook (3)' })).toBeTruthy();
      expect(calls).toContainEqual({
        method: 'PATCH',
        path: '/api/books/book-1/status',
        body: { reading_status: 'abandoned' },
      });
    });

    it('records optional reading progress and custom stamps', async () => {
      const { calls } = installFakeApi(library);
      const user = userEvent.setup();
      render(<LibraryPage />);

      await user.click(await screen.findByRole('button', { name: /^Piranesi by Susanna Clarke/ }));
      const detail = await screen.findByRole('dialog', { name: 'Piranesi' });

      await user.click(within(detail).getByText('Edit reading progress'));
      await user.type(within(detail).getByLabelText('Current page'), '50');
      await user.type(within(detail).getByLabelText('Total pages'), '200');
      await user.type(within(detail).getByLabelText('Date started'), '2026-01-10');
      await user.click(within(detail).getByRole('button', { name: 'Save progress' }));

      await waitFor(() => expect(within(detail).getByText('Reading progress saved.')).toBeTruthy());
      expect(within(detail).getByText('Page 50 of 200 · 25% read')).toBeTruthy();
      expect(within(detail).getByText('Started: 2026-01-10')).toBeTruthy();
      expect(calls).toContainEqual({
        method: 'PATCH',
        path: '/api/books/book-2/progress',
        body: {
          current_page: 50,
          total_pages: 200,
          reading_percentage: 25,
          reading_start_date: '2026-01-10',
          last_reading_date: null,
          completion_date: null,
        },
      });

      await user.click(within(detail).getByText('Customize stamps'));
      await user.type(within(detail).getByLabelText('Custom wording'), 'Signed copy');
      await user.type(within(detail).getByLabelText('Date (optional)'), '2026-02-03');
      await user.click(within(detail).getByRole('button', { name: 'Place stamp' }));

      expect(await within(detail).findByText('Signed copy')).toBeTruthy();
      expect(within(detail).getByText('2026-02-03')).toBeTruthy();
      expect(calls.some((call) => call.method === 'POST' && call.path === '/api/books/book-2/stamps')).toBe(true);

      await user.click(within(detail).getByRole('button', { name: 'Remove stamp: Signed copy' }));
      await waitFor(() => expect(within(detail).queryByText('Signed copy')).toBeNull());
      expect(calls.some((call) => call.method === 'DELETE' && call.path.startsWith('/api/books/book-2/stamps/'))).toBe(true);
    });

    it('searches, filters, sorts and shows the recorded reading ledger', async () => {
      installFakeApi(library);
      const user = userEvent.setup();
      render(<LibraryPage />);
      await screen.findByRole('region', { name: 'Unread' });

      await user.type(screen.getByLabelText('Search the collection'), 'Susanna');
      await waitFor(() => expect(document.querySelectorAll('[data-book-id]')).toHaveLength(1));
      expect(screen.getByRole('button', { name: /^Piranesi by Susanna Clarke/ })).toBeTruthy();
      await user.clear(screen.getByLabelText('Search the collection'));

      await user.selectOptions(screen.getByLabelText('Filter by status'), 'read');
      await waitFor(() => expect(document.querySelectorAll('[data-book-id]')).toHaveLength(1));
      expect(screen.getByRole('button', { name: /^Jane Eyre/ })).toBeTruthy();
      await user.selectOptions(screen.getByLabelText('Filter by status'), '');

      await user.selectOptions(screen.getByLabelText('Sort by'), 'title');
      await user.click(screen.getByRole('button', { name: /^Sort (ascending|descending)$/ }));
      await waitFor(() => expect(document.querySelectorAll('[data-book-id]')).toHaveLength(3));

      await user.click(screen.getByRole('button', { name: 'Ledger & stats' }));
      const ledger = await screen.findByRole('dialog', { name: 'Reading ledger & statistics' });
      expect(within(ledger).getByText('Dracula')).toBeTruthy();
      expect(within(ledger).getByText('Added to the library')).toBeTruthy();
      await user.click(within(ledger).getByRole('tab', { name: 'Statistics' }));
      expect(within(ledger).getByText('Total volumes')).toBeTruthy();
      expect(within(ledger).getByText('Completed over time (recorded dates only)')).toBeTruthy();
    });

    it('lets the reader choose multiple preset and custom categories and tags', async () => {
      const { calls } = installFakeApi(library);
      const user = userEvent.setup();
      render(<LibraryPage />);
      await screen.findByRole('region', { name: 'Unread' });

      await user.click(screen.getByRole('button', { name: 'Add a book' }));
      const form = await screen.findByRole('dialog', { name: 'Add a book to the library' });
      await user.type(within(form).getByLabelText(/^Title/), 'The Left Hand of Darkness');
      await user.type(within(form).getByLabelText(/^Author/), 'Ursula K. Le Guin');
      await user.click(within(form).getByRole('checkbox', { name: 'Fiction' }));
      await user.type(within(form).getByLabelText('New category'), 'Classic');
      await user.click(within(form).getAllByRole('button', { name: 'Add' })[0]);
      await user.click(within(form).getByRole('checkbox', { name: 'Favourite' }));
      await user.type(within(form).getByLabelText('New tag'), 'Signed');
      await user.click(within(form).getAllByRole('button', { name: 'Add' })[1]);
      await user.click(within(form).getByRole('button', { name: 'Shelve this book' }));

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      const post = calls.find((call) => call.method === 'POST' && call.path === '/api/books');
      expect(post?.body).toMatchObject({
        categories: ['Fiction', 'Classic'],
        tags: ['Favourite', 'Signed'],
      });
    });
  });

  describe('atmospheres, animation and ambience', () => {
    const PRESET_NAMES = [
      'Rainy Afternoon',
      'Golden Morning',
      'Midnight Library',
      'Autumn Evening',
      'Winter Evening',
      'Spring Morning',
      'Foggy Library',
      'Candlelight',
      'Summer Afternoon',
    ];

    async function openAtmosphere(user: ReturnType<typeof userEvent.setup>) {
      installFakeApi(library);
      render(<LibraryPage />);
      await screen.findByRole('region', { name: 'Unread' });
      await user.click(screen.getByRole('button', { name: 'Atmosphere' }));
      return screen.findByRole('dialog', { name: 'Atmosphere & ambience' });
    }

    it('offers all nine presets, applies them to the room and persists the choice', async () => {
      const user = userEvent.setup();
      const dialog = await openAtmosphere(user);
      const radios = within(dialog).getAllByRole('radio', { name: /./ });
      expect(radios).toHaveLength(9);
      expect(PRESET_NAMES.every((name) => within(dialog).queryByText(name))).toBe(true);

      for (const name of PRESET_NAMES) {
        await user.click(within(dialog).getByText(name));
        expect(document.querySelector('.library')?.getAttribute('data-atmosphere')).toBeTruthy();
      }

      await user.click(within(dialog).getByText('Candlelight'));
      await user.click(within(dialog).getByRole('button', { name: 'Return to the library' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(document.querySelector('.library')?.getAttribute('data-atmosphere')).toBe('candlelight');
      expect(document.querySelector('.weather-layer')?.getAttribute('data-effect')).toBe('embers');
      expect(document.querySelector('.room-details')).toBeTruthy();
      expect(document.querySelector('.room-details__clock')).toBeTruthy();
      expect(document.querySelector('.room-details__window')).toBeTruthy();
      expect(document.querySelector('.room-details__desk')).toBeTruthy();
      expect(document.querySelector('.room-details__ladder')).toBeTruthy();
      expect(document.querySelector('.desk__candle')).toBeTruthy();
      expect(document.querySelector('.bookcase')).toBeTruthy();

      const stored = JSON.parse(window.localStorage.getItem('little-library:atmosphere:v1') ?? '{}');
      expect(stored).toMatchObject({ atmosphere: 'candlelight', soundEnabled: false, intensity: 0.7, volume: 0.5 });

      // Remounting restores the persisted atmosphere, with sound still off.
      cleanup();
      installFakeApi(library);
      render(<LibraryPage />);
      await screen.findByRole('region', { name: 'Unread' });
      expect(document.querySelector('.library')?.getAttribute('data-atmosphere')).toBe('candlelight');
    });

    it('keeps sound off by default and controls sound, intensity and volume', async () => {
      const user = userEvent.setup();
      const dialog = await openAtmosphere(user);
      const sound = within(dialog).getByRole('checkbox', { name: /Enable ambient sound/ }) as HTMLInputElement;
      expect(sound.checked).toBe(false);
      expect((within(dialog).getByLabelText('Ambient volume: 50%') as HTMLInputElement).disabled).toBe(true);

      await user.click(sound);
      expect(sound.checked).toBe(true);
      const volume = within(dialog).getByLabelText('Ambient volume: 50%') as HTMLInputElement;
      expect(volume.disabled).toBe(false);
      fireEvent.change(volume, { target: { value: '25' } });
      expect(within(dialog).getByLabelText('Ambient volume: 25%')).toBeTruthy();

      const intensity = within(dialog).getByLabelText('Effect intensity: 70%') as HTMLInputElement;
      fireEvent.change(intensity, { target: { value: '30' } });
      expect(within(dialog).getByLabelText('Effect intensity: 30%')).toBeTruthy();

      const stored = JSON.parse(window.localStorage.getItem('little-library:atmosphere:v1') ?? '{}');
      expect(stored).toMatchObject({ soundEnabled: true, intensity: 0.3, volume: 0.25 });

      await user.click(within(dialog).getByRole('button', { name: 'Reset defaults' }));
      expect(within(dialog).getByLabelText('Effect intensity: 70%')).toBeTruthy();
      expect(within(dialog).getByRole('radio', { name: /Rainy Afternoon/ }).hasAttribute('checked')).toBe(true);
      await waitFor(() => {
        const reset = JSON.parse(window.localStorage.getItem('little-library:atmosphere:v1') ?? '{}');
        expect(reset).toMatchObject({
          atmosphere: 'rainy-afternoon',
          soundEnabled: false,
          intensity: 0.7,
          volume: 0.5,
        });
      });
    });

    it('animates selection, turning the cover and returning to the shelf without breaking controls', async () => {
      installFakeApi(library);
      const user = userEvent.setup();
      render(<LibraryPage />);
      await screen.findByRole('region', { name: 'Unread' });

      await user.click(screen.getByRole('button', { name: /^Dracula by Bram Stoker/ }));
      const detail = await screen.findByRole('dialog', { name: 'Dracula' });
      expect(detail.querySelector('.book3d')).toBeTruthy();
      await user.click(within(detail).getByRole('button', { name: 'Turn the book around' }));
      expect(within(detail).getByRole('button', { name: 'Show the front cover' })).toBeTruthy();
      expect(within(detail).getByRole('button', { name: 'Open notebook' })).toBeTruthy();
      await user.click(within(detail).getByRole('button', { name: 'Return to the shelves' }));
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Dracula' })).toBeNull());
      expect(screen.getByRole('button', { name: 'Dracula by Bram Stoker. Unread.' })).toBeTruthy();
    });
  });
});
