// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Book } from '../types/book';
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

function installFakeApi(initialBooks: Book[], options: { listFailures?: number } = {}) {
  let books = [...initialBooks];
  let listFailures = options.listFailures ?? 0;
  const calls: RecordedCall[] = [];

  const reply = (status: number, body?: unknown) =>
    new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
    calls.push({ method, path, body });

    if (path === '/api/books' && method === 'GET') {
      if (listFailures > 0) {
        listFailures -= 1;
        return reply(500, { detail: 'The catalogue drawer is stuck.' });
      }
      return reply(200, { items: books, total: books.length });
    }
    if (path === '/api/books' && method === 'POST') {
      const created = makeBook({ ...(body as Partial<Book>), id: `book-${books.length + 100}` });
      books = [...books, created];
      return reply(201, created);
    }

    const match = /^\/api\/books\/([^/]+)(\/status)?$/.exec(path);
    const existing = match ? books.find((book) => book.id === match[1]) : undefined;
    if (!match || !existing) return reply(404, { detail: 'That book is not in the library.' });

    if (method === 'DELETE') {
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

    expect(calls[0]).toMatchObject({ method: 'GET', path: '/api/books' });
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

  it('answers "Talk to the Librarian" with a coming-soon notice', async () => {
    installFakeApi(library);
    const user = userEvent.setup();
    render(<LibraryPage />);
    await screen.findByRole('region', { name: 'Unread' });

    await user.click(screen.getByRole('button', { name: 'Talk to the Librarian' }));
    const notice = await screen.findByRole('dialog', { name: 'The librarian is away from the desk' });
    expect(notice.textContent).toContain('next edition of The Little Library');

    await user.click(within(notice).getByRole('button', { name: 'Very well' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
