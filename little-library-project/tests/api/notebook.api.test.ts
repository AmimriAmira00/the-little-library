import { existsSync } from 'node:fs';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import type { Book } from '@frontend/types/book';
import type {
  NotebookAttachment,
  NotebookEntry,
  NotebookListResponse,
  NotebookSummary,
} from '@frontend/types/notebook';
import { pool } from '@/db';
import { TEST_NOTEBOOK_STORAGE } from '../setup';
import { callApi } from '../helpers/inProcessApi';

const marker = `vitest-notebook-${Date.now()}`;
const createdIds = new Set<string>();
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
  expect(response.status).toBe(201);
  const book = (await response.json()) as Book;
  createdIds.add(book.id);
  return book;
}

async function postEntry(bookId: string, overrides: Record<string, unknown> = {}): Promise<NotebookEntry> {
  const response = await callApi('POST', `/api/books/${bookId}/notebook`, {
    title: 'A quiet note',
    content: '<p>Some thoughts.</p>',
    entry_type: 'note',
    ...overrides,
  });
  expect(response.status, await response.clone().text()).toBe(201);
  return (await response.json()) as NotebookEntry;
}

function fileForm(filename: string, data: Buffer): FormData {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(data)]), filename);
  return form;
}

async function upload(bookId: string, entryId: string, filename: string, data: Buffer): Promise<Response> {
  return callApi('POST', `/api/books/${bookId}/notebook/${entryId}/attachments`, fileForm(filename, data));
}

afterEach(async () => {
  // Cascade removes notebook rows; keep the test database clean.
  if (createdIds.size) {
    await pool.query('DELETE FROM books WHERE id = ANY($1::uuid[])', [[...createdIds]]);
    createdIds.clear();
  }
});

afterAll(async () => {
  await pool.end();
});

describe('personal book notebook API', () => {
  it('creates, edits and deletes entries scoped to the right book', async () => {
    const book = await postBook();
    const other = await postBook({ title: `${marker} Other` });
    const entry = await postEntry(book.id, {
      title: 'Chapter one',
      content: '<p><strong>Gothic</strong> opening.</p>',
      category: 'Reading journal',
      tags: ['gothic', 'Gothic'],
    });
    expect(entry.book_id).toBe(book.id);
    expect(entry.tags).toEqual(['gothic']);
    expect(entry.created_at).toBeTruthy();
    expect(entry.updated_at).toBeTruthy();

    expect(((await (await callApi('GET', `/api/books/${other.id}/notebook`)).json()) as NotebookListResponse).total).toBe(0);
    expect((await callApi('GET', `/api/books/${other.id}/notebook/${entry.id}`)).status).toBe(404);

    const updated = await callApi('PUT', `/api/books/${book.id}/notebook/${entry.id}`, {
      title: 'Chapter two',
      content: '<h2>Revised</h2><ul><li>Item</li></ul>',
      tags: ['revised'],
    });
    expect(updated.status).toBe(200);
    const edited = (await updated.json()) as NotebookEntry;
    expect(edited.title).toBe('Chapter two');
    expect(edited.tags).toEqual(['revised']);
    expect(edited.entry_type).toBe('note');

    expect((await callApi('DELETE', `/api/books/${book.id}/notebook/${entry.id}`)).status).toBe(204);
    expect((await (await callApi('GET', `/api/books/${book.id}/notebook`)).json() as NotebookListResponse).total).toBe(0);
    expect((await callApi('GET', `/api/books/${book.id}`)).status).toBe(200);
  });

  it('sanitises rich HTML and stores code verbatim with its language', async () => {
    const book = await postBook();
    const note = await postEntry(book.id, {
      content: '<p>Hello <a href="https://example.org">link</a></p><script>alert(1)</script><img onerror=alert(1)>',
    });
    expect(note.content).not.toContain('<script>');
    expect(note.content).not.toContain('onerror');
    expect(note.content).toContain('<a href="https://example.org">link</a>');

    const code = await postEntry(book.id, {
      title: 'Parser',
      entry_type: 'code',
      language: 'python',
      content: "print('<script>not html</script>')\n",
    });
    expect(code.entry_type).toBe('code');
    expect(code.language).toBe('python');
    expect(code.content).toBe("print('<script>not html</script>')");

    const bad = await callApi('POST', `/api/books/${book.id}/notebook`, {
      title: 'Oops',
      entry_type: 'code',
      language: 'csharp; DROP',
    });
    expect(bad.status).toBe(422);
  });

  it('stores original images and TXT files and serves them for preview and download', async () => {
    const book = await postBook();
    const entry = await postEntry(book.id, { title: 'Illustrations', entry_type: 'image' });
    const imageResponse = await upload(book.id, entry.id, 'plate.png', PNG);
    expect(imageResponse.status).toBe(201);
    const image = (await imageResponse.json()) as NotebookAttachment;
    expect(image.content_type).toBe('image/png');
    expect(image.byte_size).toBe(PNG.length);
    expect(existsSync(TEST_NOTEBOOK_STORAGE)).toBe(true);

    const served = await callApi('GET', image.url);
    expect(served.status).toBe(200);
    expect(Buffer.from(await served.arrayBuffer())).toEqual(PNG);
    expect(served.headers.get('content-disposition')).toContain('inline');
    const downloaded = await callApi('GET', `${image.url}?download=true`);
    expect(downloaded.headers.get('content-disposition')).toContain('attachment');

    const txtEntry = await postEntry(book.id, { title: 'Notes', entry_type: 'attachment' });
    const text = Buffer.from('Chapter notes\nLine two — café\n', 'utf-8');
    const textResponse = await upload(book.id, txtEntry.id, 'notes.txt', text);
    expect(textResponse.status).toBe(201);
    const attachment = (await textResponse.json()) as NotebookAttachment;
    const servedText = await callApi('GET', attachment.url);
    expect(Buffer.from(await servedText.arrayBuffer())).toEqual(text);
    expect(servedText.headers.get('content-disposition')).toContain('attachment');

    const listed = (await (await callApi('GET', `/api/books/${book.id}/notebook`)).json()) as NotebookListResponse;
    expect(listed.items.find((item) => item.id === entry.id)?.attachments).toHaveLength(1);
    expect(listed.items.find((item) => item.id === txtEntry.id)?.attachments).toHaveLength(1);

    expect((await callApi('DELETE', `/api/books/${book.id}/notebook/${entry.id}/attachments/${image.id}`)).status).toBe(204);
    expect((await callApi('GET', image.url)).status).toBe(404);
    expect((await callApi('DELETE', `/api/books/${book.id}/notebook/${txtEntry.id}`)).status).toBe(204);
    expect((await callApi('GET', attachment.url)).status).toBe(404);
  });

  it('rejects invalid and oversized files', async () => {
    const book = await postBook();
    const entry = await postEntry(book.id);
    expect((await upload(book.id, entry.id, 'malware.exe', Buffer.from('MZ\x90\x00'))).status).toBe(415);
    expect((await upload(book.id, entry.id, 'binary.txt', Buffer.from('a\x00b'))).status).toBe(415);
    expect((await upload(book.id, entry.id, 'empty.txt', Buffer.alloc(0))).status).toBe(422);
    expect((await upload(book.id, entry.id, 'huge.txt', Buffer.alloc(10 * 1024 * 1024 + 1))).status).toBe(413);
    const listed = (await (await callApi('GET', `/api/books/${book.id}/notebook`)).json()) as NotebookListResponse;
    expect(listed.items[0].attachments).toEqual([]);
  });

  it('filters and searches within one book', async () => {
    const book = await postBook();
    await postEntry(book.id, { title: 'Opening lines', entry_type: 'quote', category: 'Style', tags: ['quotes'] });
    await postEntry(book.id, { title: 'A solver in SQL', entry_type: 'code', language: 'sql', category: 'Technical' });
    const idea = await postEntry(book.id, { title: 'Ending idea', entry_type: 'idea', content: '<p>A twist</p>' });
    const webp = Buffer.from('RIFF' + '\x00'.repeat(4) + 'WEBP' + '\x00'.repeat(12));
    expect((await upload(book.id, idea.id, 'diagram.webp', webp)).status).toBe(201);

    const path = `/api/books/${book.id}/notebook`;
    expect(((await (await callApi('GET', `${path}?entry_type=quote`)).json()) as NotebookListResponse).total).toBe(1);
    expect(((await (await callApi('GET', `${path}?category=Technical`)).json()) as NotebookListResponse).items[0].entry_type).toBe('code');
    expect(((await (await callApi('GET', `${path}?tag=quotes`)).json()) as NotebookListResponse).items[0].title).toBe('Opening lines');
    expect(((await (await callApi('GET', `${path}?q=solver`)).json()) as NotebookListResponse).total).toBe(1);
    expect(((await (await callApi('GET', `${path}?q=diagram.webp`)).json()) as NotebookListResponse).items[0].id).toBe(idea.id);
    expect((await callApi('GET', `${path}?entry_type=unknown`)).status).toBe(422);
  });

  it('requires explicit confirmation before deleting a book with a notebook', async () => {
    const book = await postBook();
    const entry = await postEntry(book.id, { title: 'Margin notes' });
    const uploadResponse = await upload(book.id, entry.id, 'plate.png', PNG);
    expect(uploadResponse.status).toBe(201);
    const attachment = (await uploadResponse.json()) as NotebookAttachment;

    const blocked = await callApi('DELETE', `/api/books/${book.id}`);
    expect(blocked.status).toBe(409);
    expect((await blocked.json()).notebook_summary).toEqual({ entries: 1, attachments: 1 });
    expect((await callApi('GET', `/api/books/${book.id}`)).status).toBe(200);

    const confirmed = await callApi('DELETE', `/api/books/${book.id}`, { confirm_notebook_deletion: true });
    expect(confirmed.status).toBe(204);
    expect((await callApi('GET', attachment.url)).status).toBe(404);
    expect((await callApi('GET', `/api/books/${book.id}/notebook/summary`)).status).toBe(404);
  });

  it('persists entries and original files across service instances', async () => {
    const book = await postBook();
    const entry = await postEntry(book.id, { title: 'Persistent entry', content: '<p>Saved</p>' });
    const response = await upload(book.id, entry.id, 'kept.txt', Buffer.from('original bytes\n'));
    const attachment = (await response.json()) as NotebookAttachment;

    const summary = (await (await callApi('GET', `/api/books/${book.id}/notebook/summary`)).json()) as NotebookSummary;
    expect(summary).toEqual({ entries: 1, attachments: 1 });
    const listed = (await (await callApi('GET', `/api/books/${book.id}/notebook`)).json()) as NotebookListResponse;
    expect(listed.items[0].title).toBe('Persistent entry');
    expect(Buffer.from(await (await callApi('GET', attachment.url)).arrayBuffer())).toEqual(
      Buffer.from('original bytes\n'),
    );
  });
});
