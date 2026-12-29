import { bookService } from '@/server/books/book.service';
import { guardRoute } from '@/server/http/guards';
import { json  } from '@/server/http/route';

export const dynamic = 'force-dynamic';

/** GET /api/books/search?q=...&limit=12 */
export function GET(request: Request) {
  return guardRoute(request, async () => {
    const params = new URL(request.url).searchParams;
    const limit = Number(params.get('limit') ?? '12');
    const items = await bookService.search(params.get('q') ?? '', Number.isFinite(limit) ? limit : 12);
    return json({ items, total: items.length });
  });
}
