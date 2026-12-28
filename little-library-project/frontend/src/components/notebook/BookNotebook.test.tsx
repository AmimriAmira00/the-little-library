// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Book } from '../../types/book';
import type { NotebookAttachment, NotebookEntry, NotebookEntryType } from '../../types/notebook';
import { BookNotebook } from './BookNotebook';

const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0,
]);

const book: Book = {
  id: '11111111-1111-4111-8111-111111111111',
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
  reading_status: 'reading',
  created_at: '2025-01-01T10:00:00.000Z',
  updated_at: '2025-01-01T10:00:00.000Z',
};

let entries: NotebookEntry[] = [];
let counter = 0;

function makeEntry(overrides: Partial<NotebookEntry> = {}): NotebookEntry {
  const id = `entry-${++counter}`;
  return {
    id,
    book_id: book.id,
    title: 'A note',
    content: '<p>Some thoughts.</p>',
    entry_type: 'note',
    language: null,
    category: null,
    tags: [],
    attachments: [],
    created_at: '2025-02-01T10:00:00.000Z',
    updated_at: '2025-02-01T10:00:00.000Z',
    ...overrides,
  };
}

function reply(status: number, body?: unknown): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** A small in-memory stand-in for the notebook REST contract. */
function installFakeNotebookApi() {
  entries = [];
  counter = 0;

  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = String(input);
    const pathname = raw.split('?')[0];
    const query = new URLSearchParams(raw.split('?')[1] ?? '');
    const method = (init?.method ?? 'GET').toUpperCase();

    if (pathname === `/api/books/${book.id}/notebook/summary` && method === 'GET') {
      return reply(200, {
        entries: entries.length,
        attachments: entries.reduce((sum, entry) => sum + entry.attachments.length, 0),
      });
    }

    if (pathname === `/api/books/${book.id}/notebook` && method === 'GET') {
      const needle = (query.get('q') ?? '').trim().toLocaleLowerCase();
      const filtered = entries.filter((entry) => {
        if (query.get('entry_type') && entry.entry_type !== query.get('entry_type')) return false;
        if (query.get('category') && (entry.category ?? '') !== query.get('category')) return false;
        if (query.get('tag') && !entry.tags.includes(query.get('tag') ?? '')) return false;
        if (needle) {
          const text = [entry.title, entry.content ?? '', ...entry.tags, ...entry.attachments.map((a) => a.filename)]
            .join(' ')
            .toLocaleLowerCase();
          if (!text.includes(needle)) return false;
        }
        return true;
      });
      return reply(200, { items: filtered, total: filtered.length });
    }

    if (pathname === `/api/books/${book.id}/notebook` && method === 'POST') {
      const body = JSON.parse(String(init?.body)) as Partial<NotebookEntry>;
      const created = makeEntry({
        ...body,
        entry_type: (body.entry_type ?? 'note') as NotebookEntryType,
        attachments: [],
      });
      entries = [created, ...entries];
      return reply(201, created);
    }

    const entryMatch = /^\/api\/books\/[^/]+\/notebook\/([^/]+)$/.exec(pathname);
    if (entryMatch) {
      const index = entries.findIndex((entry) => entry.id === entryMatch[1]);
      if (index < 0) return reply(404, { detail: 'That notebook entry does not exist.' });
      if (method === 'PUT') {
        const body = JSON.parse(String(init?.body)) as Partial<NotebookEntry>;
        entries[index] = { ...entries[index], ...body, updated_at: new Date().toISOString() };
        return reply(200, entries[index]);
      }
      if (method === 'DELETE') {
        const [removed] = entries.splice(index, 1);
        void removed;
        return reply(204);
      }
    }

    const uploadMatch = /^\/api\/books\/[^/]+\/notebook\/([^/]+)\/attachments$/.exec(pathname);
    if (uploadMatch && method === 'POST') {
      const entry = entries.find((item) => item.id === uploadMatch[1]);
      if (!entry) return reply(404, { detail: 'That notebook entry does not exist.' });
      const form = init?.body as FormData;
      const file = form.get('file') as File;
      const attachment: NotebookAttachment = {
        id: `att-${++counter}`,
        entry_id: entry.id,
        book_id: book.id,
        filename: file.name,
        content_type: file.name.endsWith('.txt') ? 'text/plain' : 'image/png',
        byte_size: file.size,
        url: `/api/uploads/notebook/att-${counter}`,
        created_at: new Date().toISOString(),
      };
      entry.attachments = [...entry.attachments, attachment];
      return reply(201, attachment);
    }

    const removeAttachmentMatch =
      /^\/api\/books\/[^/]+\/notebook\/([^/]+)\/attachments\/([^/]+)$/.exec(pathname);
    if (removeAttachmentMatch && method === 'DELETE') {
      const entry = entries.find((item) => item.id === removeAttachmentMatch[1]);
      const attachment = entry?.attachments.find((item) => item.id === removeAttachmentMatch[2]);
      if (!entry || !attachment) return reply(404, { detail: 'That attachment does not exist.' });
      entry.attachments = entry.attachments.filter((item) => item.id !== attachment.id);
      return reply(204);
    }

    return reply(404, { detail: 'Not found.' });
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe('the personal book notebook', () => {
  it('creates, edits, formats and deletes a note without deleting the book', async () => {
    installFakeNotebookApi();
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(<BookNotebook book={book} onClose={onClose} />);

    await screen.findByRole('button', { name: 'New entry' });
    await user.click(screen.getByRole('button', { name: 'New entry' }));
    await user.type(screen.getByLabelText('Title'), 'Chapter one');
    await user.type(screen.getByLabelText('Category'), 'Reading journal');
    await user.type(screen.getByLabelText('Tags'), 'gothic, opening');
    const editor = await screen.findByRole('textbox', { name: 'Entry text' });
    await user.type(editor, 'A Gothic opening');
    await user.keyboard('{Control>}a{/Control}');
    await user.click(screen.getByRole('button', { name: 'Bold' }));
    await user.click(screen.getByRole('button', { name: 'Save entry' }));

    await waitFor(() => expect(entries).toHaveLength(1));
    expect(entries[0]).toMatchObject({
      book_id: book.id,
      title: 'Chapter one',
      entry_type: 'note',
      category: 'Reading journal',
      tags: ['gothic', 'opening'],
    });
    expect(entries[0].content).toContain('<strong>A Gothic opening</strong>');
    expect(await screen.findByRole('heading', { name: 'Chapter one' })).toBeTruthy();
    expect(screen.getByText('A Gothic opening').tagName).toBe('STRONG');

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.clear(screen.getByLabelText('Title'));
    await user.type(screen.getByLabelText('Title'), 'Chapter two');
    await user.click(screen.getByRole('button', { name: 'Save entry' }));
    expect(await screen.findByRole('heading', { name: 'Chapter two' })).toBeTruthy();
    expect(entries[0].title).toBe('Chapter two');

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    const confirm = await screen.findByRole('dialog', { name: 'Delete this entry?' });
    expect(within(confirm).getByText(/will remain in your library/).textContent).toContain('Jane Eyre');
    await user.click(within(confirm).getByRole('button', { name: 'Delete permanently' }));
    await waitFor(() => expect(entries).toHaveLength(0));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('highlights code snippets and copies their content verbatim without executing them', async () => {
    installFakeNotebookApi();
    const user = userEvent.setup();
    render(<BookNotebook book={book} onClose={vi.fn()} />);

    await user.click(await screen.findByRole('button', { name: 'New entry' }));
    await user.type(screen.getByLabelText('Title'), 'A small function');
    await user.selectOptions(screen.getByLabelText('Entry type'), 'code');
    await user.selectOptions(screen.getByLabelText('Programming language'), 'python');
    await user.type(screen.getByLabelText('Code snippet (never executed)'), 'def greet():\n    return "hello"');
    expect(screen.getByLabelText('Syntax highlighted preview').innerHTML).toContain('hljs-keyword');
    await user.click(screen.getByRole('button', { name: 'Save entry' }));

    await waitFor(() => expect(entries).toHaveLength(1));
    expect(entries[0]).toMatchObject({ entry_type: 'code', language: 'python' });
    expect(entries[0].content).toBe('def greet():\n    return "hello"');
    expect(screen.getByLabelText('Syntax highlighted preview').textContent).toBe('def greet():\n    return "hello"');

    await user.click(screen.getByRole('button', { name: 'Copy content' }));
    await waitFor(async () => expect(await navigator.clipboard.readText()).toBe('def greet():\n    return "hello"'));
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();
  });

  it('uploads, previews, downloads and removes image and TXT attachments', async () => {
    installFakeNotebookApi();
    const user = userEvent.setup();
    render(<BookNotebook book={book} onClose={vi.fn()} />);

    await user.click(await screen.findByRole('button', { name: 'New entry' }));
    await user.type(screen.getByLabelText('Title'), 'Illustrations');
    await user.selectOptions(screen.getByLabelText('Entry type'), 'image');
    await user.click(screen.getByRole('button', { name: 'Save entry' }));
    await waitFor(() => expect(entries).toHaveLength(1));

    const png = new File([PNG], 'frontispiece.png', { type: 'image/png' });
    await user.upload(screen.getByLabelText('Attach PNG, JPEG, WebP or TXT file'), png);
    await waitFor(() => expect(entries[0].attachments).toHaveLength(1));
    expect(await screen.findByAltText('frontispiece.png')).toBeTruthy();
    const download = screen.getByRole('link', { name: 'Download' });
    expect(download.getAttribute('href')).toContain('?download=true');
    const open = screen.getByRole('link', { name: 'Open original' });
    expect(open.getAttribute('href')).toBe('/api/uploads/notebook/att-2');

    // A .txt name with binary bytes is rejected by content sniffing.
    const bad = new File([new Uint8Array([0x4d, 0x5a, 0x90, 0x00])], 'disguised.txt', { type: 'text/plain' });
    await user.upload(screen.getByLabelText('Attach PNG, JPEG, WebP or TXT file'), bad);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(entries[0].attachments).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(entries[0].attachments).toHaveLength(0));

    const text = new File(['Lines from the margin\n'], 'margin.txt', { type: 'text/plain' });
    await user.upload(screen.getByLabelText('Attach PNG, JPEG, WebP or TXT file'), text);
    await waitFor(() => expect(entries[0].attachments).toHaveLength(1));
    expect(entries[0].attachments[0].content_type).toBe('text/plain');
    expect(screen.getByText('margin.txt')).toBeTruthy();
  });

  it('filters and searches within the book’s notebook', async () => {
    installFakeNotebookApi();
    entries = [
      makeEntry({ id: 'e1', title: 'A favourite line', entry_type: 'quote', category: 'Style', tags: ['quotes'] }),
      makeEntry({ id: 'e2', title: 'A SQL query', entry_type: 'code', language: 'sql', category: 'Technical' }),
    ];
    const user = userEvent.setup();
    render(<BookNotebook book={book} onClose={vi.fn()} />);

    await screen.findByRole('button', { name: /A favourite line/ });
    await user.click(screen.getByRole('button', { name: 'Code' }));
    expect(await screen.findByRole('button', { name: /A SQL query/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /A favourite line/ })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'All notes' }));
    await user.selectOptions(screen.getByLabelText('Filter by category'), 'Style');
    expect(await screen.findByRole('button', { name: /A favourite line/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /A SQL query/ })).toBeNull();

    await user.selectOptions(screen.getByLabelText('Filter by category'), '');
    await user.type(screen.getByLabelText('Search this notebook'), 'SQL');
    await waitFor(() => expect(screen.queryByRole('button', { name: /A favourite line/ })).toBeNull());
    expect(screen.getByRole('button', { name: /A SQL query/ })).toBeTruthy();
  });

  it('guards unsaved writing and offers recovery after a restart', async () => {
    installFakeNotebookApi();
    const onClose = vi.fn();
    const user = userEvent.setup();
    const { unmount } = render(<BookNotebook book={book} onClose={onClose} />);

    await user.click(await screen.findByRole('button', { name: 'New entry' }));
    await user.type(screen.getByLabelText('Title'), 'Unfinished thought');
    await user.click(screen.getByRole('button', { name: 'Close notebook' }));
    const unsaved = await screen.findByRole('dialog', { name: 'Keep your changes?' });
    await user.click(within(unsaved).getByRole('button', { name: 'Keep writing' }));
    expect(onClose).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Close notebook' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Keep your changes?' })).getByRole('button', { name: 'Discard changes' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(`little-library:notebook-draft:${book.id}`)).toBeNull();

    // Write again and leave the draft behind, as if the tab were closed unexpectedly.
    unmount();
    installFakeNotebookApi();
    const second = render(<BookNotebook book={book} onClose={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: 'New entry' }));
    await user.type(screen.getByLabelText('Title'), 'Saved for later');
    await waitFor(() =>
      expect(window.localStorage.getItem(`little-library:notebook-draft:${book.id}`)).toContain('Saved for later'),
    );
    second.unmount();

    installFakeNotebookApi();
    render(<BookNotebook book={book} onClose={vi.fn()} />);
    expect(await screen.findByText(/Unsaved writing found/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Restore draft' }));
    expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('Saved for later');
  });
});
