import * as bookSearchRoute from '@/app/api/books/search/route';
import * as bookRoute from '@/app/api/books/[id]/route';
import * as catalogImportRoute from '@/app/api/catalog/import/route';
import * as catalogSearchRoute from '@/app/api/catalog/search/route';
import * as statusRoute from '@/app/api/books/[id]/status/route';
import * as progressRoute from '@/app/api/books/[id]/progress/route';
import * as stampsRoute from '@/app/api/books/[id]/stamps/route';
import * as stampRoute from '@/app/api/books/[id]/stamps/[stampId]/route';
import * as booksRoute from '@/app/api/books/route';
import * as categoriesRoute from '@/app/api/categories/route';
import * as categoryRoute from '@/app/api/categories/[id]/route';
import * as tagsRoute from '@/app/api/tags/route';
import * as tagRoute from '@/app/api/tags/[id]/route';
import * as historyRoute from '@/app/api/history/route';
import * as statsRoute from '@/app/api/stats/route';
import * as healthRoute from '@/app/api/health/route';
import * as coverRoute from '@/app/api/uploads/covers/[id]/route';
import * as coversRoute from '@/app/api/uploads/covers/route';
import * as notebookRoute from '@/app/api/books/[id]/notebook/route';
import * as notebookSummaryRoute from '@/app/api/books/[id]/notebook/summary/route';
import * as notebookEntryRoute from '@/app/api/books/[id]/notebook/[entryId]/route';
import * as notebookAttachmentRoute from '@/app/api/books/[id]/notebook/[entryId]/attachments/route';
import * as notebookAttachmentItemRoute from '@/app/api/books/[id]/notebook/[entryId]/attachments/[attachmentId]/route';
import * as notebookUploadRoute from '@/app/api/uploads/notebook/[attachmentId]/route';

const ORIGIN = 'http://library.test';

const notFound = () => Response.json({ detail: 'Not found.' }, { status: 404 });

/**
 * Calls the real Next.js route handlers in-process, with real Request and
 * Response objects. Nothing is mocked: the handlers run the real services
 * against the PostgreSQL database named in DATABASE_URL.
 */
export async function callApi(method: string, path: string, body?: unknown): Promise<Response> {
  const url = new URL(path, ORIGIN).toString();
  const init: RequestInit = { method };
  if (typeof FormData !== 'undefined' && body instanceof FormData) {
    init.body = body;
  } else if (body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
    init.headers = { 'Content-Type': 'application/json' };
  }
  const request = new Request(url, init);

  const [prefix, resource, ...rest] = new URL(url).pathname.split('/').filter(Boolean);
  if (prefix !== 'api') return notFound();
  const context = (id: string) => ({ params: Promise.resolve({ id }) });

  if (resource === 'health' && rest.length === 0 && method === 'GET') return healthRoute.GET();

  if (resource === 'catalog') {
    if (rest.length === 1 && rest[0] === 'search' && method === 'GET') return catalogSearchRoute.GET(request);
    if (rest.length === 1 && rest[0] === 'import' && method === 'POST') return catalogImportRoute.POST(request);
  }

  if (resource === 'books') {
    if (rest.length === 1 && rest[0] === 'search' && method === 'GET') return bookSearchRoute.GET(request);
    if (rest.length === 0) {
      if (method === 'GET') return booksRoute.GET(request);
      if (method === 'POST') return booksRoute.POST(request);
    }
    if (rest.length === 1) {
      if (method === 'GET') return bookRoute.GET(request, context(rest[0]));
      if (method === 'PUT') return bookRoute.PUT(request, context(rest[0]));
      if (method === 'DELETE') return bookRoute.DELETE(request, context(rest[0]));
    }
    if (rest.length === 2 && rest[1] === 'status' && method === 'PATCH') {
      return statusRoute.PATCH(request, context(rest[0]));
    }
    if (rest.length === 2 && rest[1] === 'progress' && method === 'PATCH') {
      return progressRoute.PATCH(request, context(rest[0]));
    }
    if (rest.length === 2 && rest[1] === 'stamps') {
      if (method === 'GET') return stampsRoute.GET(request, context(rest[0]));
      if (method === 'POST') return stampsRoute.POST(request, context(rest[0]));
    }
    if (rest.length === 3 && rest[1] === 'stamps' && method === 'DELETE') {
      return stampRoute.DELETE(request, { params: Promise.resolve({ id: rest[0], stampId: rest[2] }) });
    }
    if (rest.length >= 2 && rest[1] === 'notebook') {
      const bookContext = (entryId = '', attachmentId = '') => ({
        params: Promise.resolve({ id: rest[0], entryId, attachmentId }),
      });
      if (rest.length === 2) {
        if (method === 'GET') return notebookRoute.GET(request, bookContext());
        if (method === 'POST') return notebookRoute.POST(request, bookContext());
      }
      if (rest.length === 3 && rest[2] === 'summary' && method === 'GET') {
        return notebookSummaryRoute.GET(request, bookContext());
      }
      if (rest.length === 3) {
        if (method === 'GET') return notebookEntryRoute.GET(request, bookContext(rest[2]));
        if (method === 'PUT') return notebookEntryRoute.PUT(request, bookContext(rest[2]));
        if (method === 'DELETE') return notebookEntryRoute.DELETE(request, bookContext(rest[2]));
      }
      if (rest.length === 4 && rest[3] === 'attachments' && method === 'POST') {
        return notebookAttachmentRoute.POST(request, bookContext(rest[2]));
      }
      if (rest.length === 5 && rest[3] === 'attachments' && method === 'DELETE') {
        return notebookAttachmentItemRoute.DELETE(request, bookContext(rest[2], rest[4]));
      }
    }
  }

  if (resource === 'categories') {
    if (rest.length === 0) {
      if (method === 'GET') return categoriesRoute.GET();
      if (method === 'POST') return categoriesRoute.POST(request);
    }
    if (rest.length === 1) {
      if (method === 'PUT') return categoryRoute.PUT(request, context(rest[0]));
      if (method === 'DELETE') return categoryRoute.DELETE(request, context(rest[0]));
    }
  }

  if (resource === 'tags') {
    if (rest.length === 0) {
      if (method === 'GET') return tagsRoute.GET();
      if (method === 'POST') return tagsRoute.POST(request);
    }
    if (rest.length === 1) {
      if (method === 'PUT') return tagRoute.PUT(request, context(rest[0]));
      if (method === 'DELETE') return tagRoute.DELETE(request, context(rest[0]));
    }
  }

  if (resource === 'history' && rest.length === 0 && method === 'GET') return historyRoute.GET();
  if (resource === 'stats' && rest.length === 0 && method === 'GET') return statsRoute.GET();

  if (resource === 'uploads') {
    if (rest[0] === 'covers') {
      if (rest.length === 1 && method === 'POST') return coversRoute.POST(request);
      if (rest.length === 2 && method === 'GET') return coverRoute.GET(request, context(rest[1]));
    }
    if (rest[0] === 'notebook' && rest.length === 2 && method === 'GET') {
      return notebookUploadRoute.GET(request, { params: Promise.resolve({ attachmentId: rest[1] }) });
    }
  }

  return notFound();
}
