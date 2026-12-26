// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { pool } from '@/db';
import { bookService } from '@/server/books/book.service';
import { LibraryPage } from '@frontend/pages/LibraryPage';
import type { Book } from '@frontend/types/book';
import { callApi } from '../helpers/inProcessApi';

/**
 * The interface against the real API and the real database: fetch is wired
 * straight into the Next.js route handlers, which read and write PostgreSQL.
 * No book data is mocked anywhere in this file.
 */

const title = `Integration Volume ${Date.now()}`;
let book: Book;

beforeAll(async () => {
  book = await bookService.create({ title, author: 'I. N. Tegration', reading_status: 'unread' });
});

afterAll(async () => {
  await bookService.remove(book.id).catch(() => undefined);
  await pool.end();
});

beforeEach(() => {
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
    callApi((init?.method ?? 'GET').toUpperCase(), String(input), init?.body ?? undefined),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const spineName = (status: string) => new RegExp(`^${title} by I\\. N\\. Tegration\\. ${status}\\.$`);

describe('the library against the real API and database', () => {
  it('loads books from the API and still shows them after a reload', async () => {
    const firstVisit = render(<LibraryPage />);
    const unreadShelf = await screen.findByRole('region', { name: 'Unread' });
    expect(within(unreadShelf).getByRole('button', { name: spineName('Unread') })).toBeTruthy();

    // A reload: throw the whole interface away and start again from the API.
    firstVisit.unmount();
    render(<LibraryPage />);
    const reloadedShelf = await screen.findByRole('region', { name: 'Unread' });
    expect(within(reloadedShelf).getByRole('button', { name: spineName('Unread') })).toBeTruthy();
  });

  it('moves a book to another shelf and persists the change in PostgreSQL', async () => {
    const user = userEvent.setup();
    const visit = render(<LibraryPage />);

    await user.click(await screen.findByRole('button', { name: spineName('Unread') }));
    const detail = await screen.findByRole('dialog', { name: title });
    await user.click(within(detail).getByRole('radio', { name: 'Read' }));

    const readShelf = screen.getByRole('region', { name: 'Read' });
    await waitFor(() => expect(within(readShelf).getByRole('button', { name: spineName('Read') })).toBeTruthy());

    // The database itself now says "read"…
    expect((await bookService.get(book.id)).reading_status).toBe('read');

    // …and a fresh visit puts the book on the Read shelf.
    visit.unmount();
    render(<LibraryPage />);
    const reloadedReadShelf = await screen.findByRole('region', { name: 'Read' });
    expect(within(reloadedReadShelf).getByRole('button', { name: spineName('Read') })).toBeTruthy();
  });
});
