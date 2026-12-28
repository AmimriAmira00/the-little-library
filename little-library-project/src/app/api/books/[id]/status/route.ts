import { bookService } from '@/server/books/book.service';
import { handleRoute, json, readJsonBody } from '@/server/http/route';

export const dynamic = 'force-dynamic';

type BookRouteContext = { params: Promise<{ id: string }> };

/** PATCH /api/books/:id/status  { "reading_status": "unread" | "reading" | "read" | "abandoned" } */
export function PATCH(request: Request, { params }: BookRouteContext) {
  return handleRoute(async () =>
    json(await bookService.changeStatus((await params).id, await readJsonBody(request))),
  );
}
