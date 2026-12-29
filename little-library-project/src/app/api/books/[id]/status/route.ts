import { bookService } from '@/server/books/book.service';
import { assertRevision, baseRevision, guardRoute } from '@/server/http/guards';
import { json, readJsonBody  } from '@/server/http/route';

export const dynamic = 'force-dynamic';

type BookRouteContext = { params: Promise<{ id: string }> };

/** PATCH /api/books/:id/status  { "reading_status": "unread" | "reading" | "read" | "abandoned" } */
export function PATCH(request: Request, { params }: BookRouteContext) {
  return guardRoute(request, async () => {
    const id = (await params).id;
    const expected = baseRevision(request);
    if (expected !== null) {
      const current = await bookService.get(id);
      assertRevision(request, expected, current.revision ?? 1, 'book', current);
    }
    return json(await bookService.changeStatus(id, await readJsonBody(request)));
  });
}
