#!/usr/bin/env node
/**
 * HTTP contract check for a running server. Works against either API
 * implementation because both expose the same REST contract:
 *
 *   node scripts/api-smoke.mjs http://localhost:3000    (Next.js host)
 *   node scripts/api-smoke.mjs http://localhost:8000    (FastAPI backend)
 *
 * It creates one book, exercises every endpoint and deletes the book again.
 */
const base = (process.argv[2] ?? 'http://localhost:3000').replace(/\/+$/, '');
let failures = 0;

function check(name, passed, detail = '') {
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name}${passed || !detail ? '' : `  -> ${detail}`}`);
  if (!passed) failures += 1;
}

async function call(method, path, body) {
  const response = await fetch(`${base}/api${path}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  return { status: response.status, data };
}

const title = `Smoke Test Volume ${Date.now()}`;

const health = await call('GET', '/health');
check('GET /health reports ok', health.status === 200 && health.data?.ok === true, JSON.stringify(health));

const created = await call('POST', '/books', { title, author: 'S. Moke', isbn: '978-0-14-143951-8' });
check('POST /books creates a book (201)', created.status === 201 && created.data?.title === title, JSON.stringify(created));
const id = created.data?.id;
check('new books default to unread and normalise the ISBN', created.data?.reading_status === 'unread' && created.data?.isbn === '9780141439518');

const fetched = await call('GET', `/books/${id}`);
check('GET /books/:id returns the book', fetched.status === 200 && fetched.data?.id === id);

const listed = await call('GET', '/books');
check('GET /books lists it', listed.status === 200 && listed.data?.items?.some((book) => book.id === id) && listed.data.total === listed.data.items.length);

const updated = await call('PUT', `/books/${id}`, { title: `${title} (revised)`, author: 'S. Moke', genre: 'Essays' });
check('PUT /books/:id updates it and keeps its shelf', updated.status === 200 && updated.data?.genre === 'Essays' && updated.data?.isbn === null && updated.data?.reading_status === 'unread', JSON.stringify(updated));

const moved = await call('PATCH', `/books/${id}/status`, { reading_status: 'read' });
check('PATCH /books/:id/status changes the shelf', moved.status === 200 && moved.data?.reading_status === 'read');

const readShelf = await call('GET', '/books?status=read');
const unreadShelf = await call('GET', '/books?status=unread');
check('the book is listed on the read shelf only', readShelf.data?.items?.some((book) => book.id === id) && !unreadShelf.data?.items?.some((book) => book.id === id));

const invalid = await call('POST', '/books', { title: '  ' });
const invalidFields = (invalid.data?.errors ?? []).map((error) => error.field).sort().join(',');
check('invalid books are rejected with field errors (422)', invalid.status === 422 && invalidFields === 'author,title', JSON.stringify(invalid));

const badStatus = await call('PATCH', `/books/${id}/status`, { reading_status: 'lost' });
check('invalid statuses are rejected (422)', badStatus.status === 422);

const badId = await call('GET', '/books/not-a-uuid');
check('malformed ids are rejected (422)', badId.status === 422);

const unknown = await call('GET', '/books/00000000-0000-4000-8000-000000000000');
check('unknown books answer 404 with a detail message', unknown.status === 404 && typeof unknown.data?.detail === 'string');

const removed = await call('DELETE', `/books/${id}`);
check('DELETE /books/:id removes it (204)', removed.status === 204);

const gone = await call('GET', `/books/${id}`);
check('the removed book is gone (404)', gone.status === 404);

console.log(failures === 0 ? `\nAll checks passed against ${base}` : `\n${failures} check(s) failed against ${base}`);
process.exit(failures === 0 ? 0 : 1);
