import { bookService } from '@/server/books/book.service';
import { handleRoute, json, readJsonBody } from '@/server/http/route';

export const dynamic = 'force-dynamic';

type BookRouteContext = { params: Promise<{ id: string }> };

/** GET /api/books/:id */
export function GET(_request: Request, { params }: BookRouteContext) {
  return handleRoute(async () => json(await bookService.get((await params).id)));
}

/** PUT /api/books/:id */
export function PUT(request: Request, { params }: BookRouteContext) {
  return handleRoute(async () =>
    json(await bookService.update((await params).id, await readJsonBody(request))),
  );
}

/** DELETE /api/books/:id */
export function DELETE(_request: Request, { params }: BookRouteContext) {
  return handleRoute(async () => {
    await bookService.remove((await params).id);
    return new Response(null, { status: 204 });
  });
}
