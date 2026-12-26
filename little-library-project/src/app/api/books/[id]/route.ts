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

/** DELETE /api/books/:id — requires confirmation when the book has a notebook. */
export function DELETE(request: Request, { params }: BookRouteContext) {
  return handleRoute(async () => {
    const url = new URL(request.url);
    let bodyConfirm = false;
    const text = await request.text();
    if (text.trim()) {
      try {
        const parsed = JSON.parse(text) as { confirm_notebook_deletion?: unknown };
        bodyConfirm = parsed.confirm_notebook_deletion === true;
      } catch {
        bodyConfirm = false;
      }
    }
    const queryConfirm = url.searchParams.get('confirm_notebook_deletion') === 'true';
    await bookService.remove((await params).id, bodyConfirm || queryConfirm);
    return new Response(null, { status: 204 });
  });
}
