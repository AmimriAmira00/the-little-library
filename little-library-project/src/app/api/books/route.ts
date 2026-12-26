import { bookService } from '@/server/books/book.service';
import { handleRoute, json, readJsonBody } from '@/server/http/route';

export const dynamic = 'force-dynamic';

/** GET /api/books?status=unread|reading|read */
export function GET(request: Request) {
  return handleRoute(async () => {
    const status = new URL(request.url).searchParams.get('status');
    return json(await bookService.list({ status }));
  });
}

/** POST /api/books */
export function POST(request: Request) {
  return handleRoute(async () => json(await bookService.create(await readJsonBody(request)), 201));
}
