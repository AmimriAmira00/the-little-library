import { bookService } from '@/server/books/book.service';
import { assertRevision, baseRevision, guardRoute } from '@/server/http/guards';
import { json, readJsonBody  } from '@/server/http/route';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** PATCH /api/books/:id/progress */
export function PATCH(request: Request, { params }: Ctx) {
  return guardRoute(request, async () => {
    const id = (await params).id;
    const expected = baseRevision(request);
    if (expected !== null) {
      const current = await bookService.get(id);
      assertRevision(request, expected, current.revision ?? 1, 'book', current);
    }
    return json(await bookService.updateProgress(id, await readJsonBody(request)));
  });
}