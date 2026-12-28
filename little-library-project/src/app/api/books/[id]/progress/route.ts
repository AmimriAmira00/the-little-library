import { bookService } from '@/server/books/book.service';
import { handleRoute, json, readJsonBody } from '@/server/http/route';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** PATCH /api/books/:id/progress */
export function PATCH(request: Request, { params }: Ctx) {
  return handleRoute(async () => json(await bookService.updateProgress((await params).id, await readJsonBody(request))));
}