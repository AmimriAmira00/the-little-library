import { bookService } from '@/server/books/book.service';
import { guardRoute } from '@/server/http/guards';
import { json, readJsonBody  } from '@/server/http/route';

export const dynamic = 'force-dynamic';

/** GET /api/books?status=&q=&category=&tag=&sort=&direction= */
export function GET(request: Request) {
  return guardRoute(request, async () => {
    const params = new URL(request.url).searchParams;
    return json(
      await bookService.list({
        status: params.get('status'),
        q: params.get('q'),
        category: params.get('category'),
        tag: params.get('tag'),
        sort: params.get('sort'),
        direction: params.get('direction'),
      }),
    );
  });
}

/** POST /api/books */
export function POST(request: Request) {
  return guardRoute(request, async () => json(await bookService.create(await readJsonBody(request)), 201));
}
